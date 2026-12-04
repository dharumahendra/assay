import {
  agenticCommerceAbi,
  assayEvaluatorAbi,
  buildCommitmentEvm,
  EVM_CASE_STATUS,
  fromBytes32,
  toBytes32,
  type ContractJob,
  type VerdictCode,
} from "@juri/shared";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  type Address,
  type Chain as ViemChain,
  type Hex,
  type PublicClient,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { REPO_ROOT } from "./db/index.js";
import type { Chain } from "./jury-runner.js";

/**
 * `Chain` for an AssayEvaluator on any EVM network (Sepolia, Tachi Signet, local anvil).
 * Each case is mapped onto the runner's ContractJob shape, so jury-runner.ts runs unchanged:
 *   Registered + kernel Submitted → "Submitted"   Committing → "Committing"
 *   Completed / Rejected → "Settled"             Voided → "Cancelled"
 * Hashes that the NEAR side keeps as 64 hex (criteria, deliverable, evidence, salt) are bytes32 here.
 * Restarts happen inside `finalize` on EVM, so the runner never sees "Stalled".
 */

export interface EvmDeployment {
  chainId: number;
  deployBlock?: number;
  assay: Address;
  kernel: Address;
  feeToken: Address;
  hook?: Address;
}

export function chainFor(name: string, chainId: number, rpc: string): ViemChain {
  if (name === "sepolia" || chainId === sepolia.id) return { ...sepolia, rpcUrls: { default: { http: [rpc] } } };
  return defineChain({ id: chainId, name, nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [rpc] } } });
}

/** contracts/evm/deployments/<chainId>.json, overridable field by field with ASSAY_ADDRESS / KERNEL_ADDRESS / FEE_TOKEN. */
export function loadDeployment(chainId: number, env = process.env): EvmDeployment {
  const file = resolve(REPO_ROOT, "contracts/evm/deployments", `${chainId}.json`);
  const fromFile = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as EvmDeployment) : null;
  const d = {
    chainId,
    deployBlock: fromFile?.deployBlock ?? 0,
    assay: (env.ASSAY_ADDRESS || fromFile?.assay) as Address,
    kernel: (env.KERNEL_ADDRESS || fromFile?.kernel) as Address,
    feeToken: (env.FEE_TOKEN || fromFile?.feeToken) as Address,
    hook: fromFile?.hook,
  };
  if (!d.assay || !d.kernel) throw new Error(`no deployment for chain ${chainId}: run the Deploy script or set ASSAY_ADDRESS and KERNEL_ADDRESS`);
  return d;
}

/**
 * Hosted EVM jurors v4–v6 (added for appeals, PRD-v2 F2): three more model families, so an appeal is judged by
 * different models than v1–v3. They are third-party models on NEAR AI Cloud without a per-model TEE signing key, so
 * their reveals carry no attestation hash. v1–v3 keep DEFAULT_VERIFIER_MODELS. VERIFIER_MODELS_JSON still overrides.
 */
export const EVM_EXTRA_JUROR_MODELS: Record<string, string> = {
  v4: "openai/gpt-5.4-mini",
  v5: "google/gemini-3.8-flash",
  v6: "x-ai/grok-4.7",
};

/** VERIFIER_MODELS_JSON for the EVM hosted jurors: v4–v6 defaults merged under the env's own map. */
export function evmModelsEnv(env = process.env): NodeJS.ProcessEnv {
  return { ...env, VERIFIER_MODELS_JSON: JSON.stringify({ ...EVM_EXTRA_JUROR_MODELS, ...JSON.parse(env.VERIFIER_MODELS_JSON || "{}") }) };
}

/**
 * EVM_VERIFIER_KEYS_JSON = {"v1": "0x<pk>", "v2": "0x<pk>", "v3": "0x<pk>", …"v6"}.
 * The label (v1…) picks the model through VERIFIER_MODELS_JSON / DEFAULT_VERIFIER_MODELS, as on NEAR.
 */
export function jurorKeys(env = process.env): { label: string; account: PrivateKeyAccount }[] {
  const raw = JSON.parse(env.EVM_VERIFIER_KEYS_JSON || "{}") as Record<string, string>;
  return Object.entries(raw).map(([label, pk]) => ({ label, account: privateKeyToAccount(pk as Hex) }));
}

const ZERO32 = `0x${"0".repeat(64)}` as Hex;
const lc = (a: string) => a.toLowerCase();
const s2ns = (s: bigint | number) => (BigInt(s) * 1_000_000_000n).toString();

/** Map custom-error reverts onto the NEAR "Exx: Name" texts the runner already treats as idempotent. */
function normalizeError(e: unknown): Error {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    const name = r instanceof ContractFunctionRevertedError ? r.data?.errorName : undefined;
    if (name === "AlreadyCommitted") return new Error("E08: AlreadyCommitted");
    if (name === "AlreadyRevealed") return new Error("E21: AlreadyRevealed");
    if (name) return new Error(`${name} (${e.shortMessage})`);
    return new Error(e.shortMessage);
  }
  return e instanceof Error ? e : new Error(String(e));
}

export interface EvmChainOptions {
  name: string;
  rpcUrl: string;
  deployment: EvmDeployment;
  jurors: { label: string; account: PrivateKeyAccount }[];
  /** Pays gas for startJudging/finalize; anyone may call them. Defaults to the first juror key. */
  keeper?: PrivateKeyAccount | null;
  /** Ignore cases below this id (old demo cases). */
  fromCase?: number;
  /** Assay API base (e.g. https://api.assay…): deliverables without a deliverableURI are fetched from <base>/api/blobs/<sha>. */
  blobBaseUrl?: string;
  /** Log scan window for the kernel's JobSubmitted events (public RPCs cap eth_getLogs ranges). */
  logChunk?: bigint;
}

export interface EvmChain extends Chain {
  publicClient: PublicClient;
  deployment: EvmDeployment;
  labelOf(addr: string): string | undefined;
}

export async function evmChain(o: EvmChainOptions): Promise<EvmChain> {
  const chain = chainFor(o.name, o.deployment.chainId, o.rpcUrl);
  const publicClient = createPublicClient({ chain, transport: http(o.rpcUrl) }) as PublicClient;
  const chainId = await publicClient.getChainId();
  if (chainId !== o.deployment.chainId) throw new Error(`RPC is chain ${chainId}, deployment is for ${o.deployment.chainId}`);
  const { assay, kernel } = o.deployment;
  const byAddr = new Map(o.jurors.map((j) => [lc(j.account.address), j]));
  const keeper = o.keeper ?? o.jurors[0]?.account ?? null;
  const wallet = (acct: PrivateKeyAccount) => createWalletClient({ account: acct, chain, transport: http(o.rpcUrl) });

  // Block time vs wall clock: anvil can be warped, and deadlines are block timestamps.
  let clockOffsetMs = 0;
  const syncClock = async () => {
    const b = await publicClient.getBlock();
    clockOffsetMs = Number(b.timestamp) * 1000 - Date.now();
  };
  await syncClock();

  const deliverableCache = new Map<string, Hex | null>();
  const chunk = o.logChunk ?? 49_000n;
  async function deliverableOf(jobId: bigint): Promise<Hex | null> {
    const k = jobId.toString();
    if (deliverableCache.get(k)) return deliverableCache.get(k)!;
    const latest = await publicClient.getBlockNumber();
    const start = BigInt(o.deployment.deployBlock ?? 0);
    for (let from = start; from <= latest; from += chunk) {
      const to = from + chunk - 1n > latest ? latest : from + chunk - 1n;
      const logs = await publicClient.getContractEvents({
        address: kernel,
        abi: agenticCommerceAbi,
        eventName: "JobSubmitted",
        args: { jobId },
        fromBlock: from,
        toBlock: to,
      });
      const last = logs.at(-1);
      if (last) {
        const d = (last.args as { deliverable: Hex }).deliverable;
        deliverableCache.set(k, d);
        return d;
      }
    }
    return null;
  }

  const read = <T>(functionName: string, args: unknown[]) =>
    publicClient.readContract({ address: assay, abi: assayEvaluatorAbi, functionName, args } as never) as Promise<T>;

  type CaseT = {
    kernel: Address;
    jobId: bigint;
    client: Address;
    provider: Address;
    criteriaHash: Hex;
    status: number;
    round: number;
    independent: boolean;
    commits: number;
    reveals: number;
    commitDeadline: bigint;
    revealDeadline: bigint;
    juryFee: bigint;
  };
  type VoteT = { commitment: Hex; revealed: boolean; injectionFlag: boolean; evidenceHash: Hex; attestationHash: Hex; verdicts: readonly number[] };

  async function getJob(id: number): Promise<ContractJob> {
    const c = await read<CaseT>("getCase", [BigInt(id)]);
    const [kinds, uri, dUri, jury] = await Promise.all([
      read<readonly number[]>("getKinds", [BigInt(id)]),
      read<string>("criteriaURI", [BigInt(id)]),
      read<string>("deliverableURI", [BigInt(id)]),
      read<readonly Address[]>("getJury", [BigInt(id)]),
    ]);
    const job = (await publicClient.readContract({ address: c.kernel, abi: agenticCommerceAbi, functionName: "getJob", args: [c.jobId] })) as {
      budget: bigint;
      status: number;
      expiredAt: bigint;
    };
    const st = EVM_CASE_STATUS[c.status];
    const status: ContractJob["status"] =
      st === "Registered" ? (job.status === 2 ? "Submitted" : "Funded") : st === "Committing" ? "Committing" : st === "Voided" ? "Cancelled" : "Settled";
    const deliverable = job.status >= 2 ? await deliverableOf(c.jobId) : null;
    const seated = st === "Committing" || st === "Completed" || st === "Rejected" || st === "Decided" ? jury.map(lc) : [];
    const votes = await Promise.all(seated.map((j) => read<VoteT>("getVote", [BigInt(id), c.round, j])));
    return {
      id,
      requester: lc(c.client),
      worker: lc(c.provider),
      amount: job.budget.toString(),
      criteria_hash: fromBytes32(c.criteriaHash),
      criteria_uri: uri,
      criteria_kinds: [...kinds],
      market_job_id: `${lc(c.kernel)}#${c.jobId}`,
      payout_mode: "Binary",
      created_at: "0",
      submit_deadline: s2ns(job.expiredAt),
      deliverable_hash: deliverable ? fromBytes32(deliverable) : null,
      deliverable_uri: dUri || (deliverable && o.blobBaseUrl ? `${o.blobBaseUrl.replace(/\/$/, "")}/api/blobs/${fromBytes32(deliverable)}` : null),
      submitted_at: null,
      jury: seated,
      commit_deadline: s2ns(c.commitDeadline),
      reveal_deadline: s2ns(c.revealDeadline),
      restarts: c.round,
      commits: seated.flatMap((v, i) => (votes[i]!.commitment !== ZERO32 ? [{ verifier: v, commitment: votes[i]!.commitment }] : [])),
      reveals: seated.flatMap((v, i) =>
        votes[i]!.revealed
          ? [
              {
                verifier: v,
                verdicts: [...votes[i]!.verdicts],
                injection_flag: votes[i]!.injectionFlag,
                evidence_hash: fromBytes32(votes[i]!.evidenceHash),
                attestation_hash: votes[i]!.attestationHash === ZERO32 ? null : fromBytes32(votes[i]!.attestationHash),
                model: "",
              },
            ]
          : [],
      ),
      status,
      outcome: st === "Completed" ? "Released" : st === "Rejected" ? "Refunded" : null,
      criteria_result: [],
      injection_flagged: false,
      settlement: null,
    };
  }

  async function send(acct: PrivateKeyAccount, functionName: string, args: unknown[]): Promise<string> {
    try {
      const { request } = await publicClient.simulateContract({ account: acct, address: assay, abi: assayEvaluatorAbi, functionName, args } as never);
      const hash = await wallet(acct).writeContract(request as never);
      const r = await publicClient.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error(`${functionName} reverted in ${hash}`);
      await syncClock();
      return hash;
    } catch (e) {
      throw normalizeError(e);
    }
  }
  const juror = (v: string) => byAddr.get(lc(v))?.account ?? (() => { throw new Error(`no key for ${v}`); })();
  const keeperSend = (fn: string, id: number) => {
    if (!keeper) throw new Error("no keeper key");
    return send(keeper, fn, [BigInt(id)]);
  };

  return {
    publicClient,
    deployment: o.deployment,
    namespace: `evm:${chainId}:${lc(assay)}`,
    labelOf: (a) => byAddr.get(lc(a))?.label,
    async activeJobs() {
      await syncClock();
      const n = Number(await read<bigint>("caseCount", []));
      const out: ContractJob[] = [];
      for (let id = Math.max(1, o.fromCase ?? 1); id <= n; id++) {
        const c = await read<CaseT>("getCase", [BigInt(id)]);
        const st = EVM_CASE_STATUS[c.status];
        if (st !== "Registered" && st !== "Committing") continue;
        const j = await getJob(id);
        if (j.status === "Submitted" || j.status === "Committing") out.push(j);
      }
      return out;
    },
    getJob,
    ours: () => o.jurors.map((j) => lc(j.account.address)),
    hasKeeper: () => !!keeper,
    startJudging: (id) => keeperSend("startJudging", id),
    restartJury: async () => {
      throw new Error("EVM: restarts happen inside finalize()");
    },
    finalize: (id) => keeperSend("finalize", id),
    // v2: a Decided case is applied by settle() once its appeal window has passed with no appeal
    async dueSettlements() {
      const n = Number(await read<bigint>("caseCount", []));
      const nowS = BigInt(Math.floor((Date.now() + clockOffsetMs) / 1000));
      const due: number[] = [];
      for (let id = Math.max(1, o.fromCase ?? 1); id <= n; id++) {
        const c = await read<CaseT>("getCase", [BigInt(id)]);
        if (EVM_CASE_STATUS[c.status] !== "Decided") continue;
        const ap = await read<{ decidedAt: bigint; window: number }>("getAppeal", [BigInt(id)]);
        // decidedAt 0 with status Decided: two load-balanced RPC nodes at different heights answered the two reads
        // (seen on Sepolia: a settle sent 12 s after the decision). Skip; the next tick reads again.
        if (ap.decidedAt > 0n && nowS > ap.decidedAt + BigInt(ap.window)) due.push(id);
      }
      return due;
    },
    settle: (id) => keeperSend("settle", id),
    commit: (v, id, commitment) => send(juror(v), "commitVote", [BigInt(id), commitment as Hex]),
    reveal: (v, a) =>
      send(juror(v), "revealVote", [
        BigInt(a.job_id),
        a.verdicts,
        a.injection_flag,
        toBytes32(a.evidence_hash),
        toBytes32(a.salt),
        a.attestation_hash ? toBytes32(a.attestation_hash) : ZERO32,
        a.model,
      ]),
    nowNs: () => BigInt(Date.now() + clockOffsetMs) * 1_000_000n,
    commitmentFor: (c) =>
      buildCommitmentEvm({
        chainId,
        assay,
        caseId: BigInt(c.jobId),
        round: c.round,
        juror: c.verifierId as Address,
        verdicts: c.verdicts as VerdictCode[],
        injectionFlag: c.injectionFlag,
        evidenceHash: toBytes32(c.evidenceHash),
        salt: toBytes32(c.saltHex),
      }),
  };
}
