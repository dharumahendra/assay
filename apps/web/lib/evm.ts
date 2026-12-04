/**
 * Read-only access to Assay on Ethereum (AssayEvaluator + ERC-8183 kernel), shared by server pages and the
 * browser-side "Verify against chain". Nothing is hard-coded: addresses come from public env vars that mirror
 * contracts/evm/deployments/<chainId>.json. No keys are used here.
 */
import { agenticCommerceAbi, assayEvaluatorAbi, buildReasonHash, ERC8183_JOB_STATUS, EVM_CASE_STATUS } from "@juri/shared/evm";
import { createPublicClient, defineChain, http, namehash, type Address, type Hex, type PublicClient } from "viem";
import { sepolia } from "viem/chains";

export const evmConfig = {
  chainId: Number(process.env.NEXT_PUBLIC_EVM_CHAIN_ID || 11155111),
  rpcUrl: process.env.NEXT_PUBLIC_EVM_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com",
  assay: (process.env.NEXT_PUBLIC_ASSAY_ADDRESS || "") as Address,
  kernel: (process.env.NEXT_PUBLIC_KERNEL_ADDRESS || "") as Address,
  deployBlock: BigInt(process.env.NEXT_PUBLIC_EVM_DEPLOY_BLOCK || 0),
  explorer: process.env.NEXT_PUBLIC_EVM_EXPLORER || "https://sepolia.etherscan.io",
  // ENSv2 Universal Resolver (same address on mainnet and Sepolia; also valid on a Sepolia fork).
  ensUniversalResolver: (process.env.NEXT_PUBLIC_ENS_UNIVERSAL_RESOLVER || "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe") as Address,
  // ERC-8004 IdentityRegistry the juror ids live in (ENSIP-25 record key), and the chain it is on.
  identityRegistry: (process.env.NEXT_PUBLIC_ERC8004_IDENTITY || "0x8004A818BFB912233c491871b3d84c89A494BD9e") as Address,
  identityChainId: Number(process.env.NEXT_PUBLIC_ERC8004_CHAIN_ID || 11155111),
};
export const evmConfigured = () => /^0x[0-9a-fA-F]{40}$/.test(evmConfig.assay) && /^0x[0-9a-fA-F]{40}$/.test(evmConfig.kernel);

export function evmClient(): PublicClient {
  const contracts = { ensUniversalResolver: { address: evmConfig.ensUniversalResolver } };
  const chain =
    evmConfig.chainId === sepolia.id
      ? { ...sepolia, rpcUrls: { default: { http: [evmConfig.rpcUrl] } }, contracts: { ...sepolia.contracts, ...contracts } }
      : defineChain({ id: evmConfig.chainId, name: `chain ${evmConfig.chainId}`, nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [evmConfig.rpcUrl] } }, contracts });
  return createPublicClient({ chain, transport: http(evmConfig.rpcUrl) }) as PublicClient;
}

export const txUrl = (h: string) => `${evmConfig.explorer}/tx/${h}`;
export const addrUrl = (a: string) => `${evmConfig.explorer}/address/${a}`;
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export interface EvmCase {
  id: number;
  kernel: Address;
  jobId: string;
  client: Address;
  provider: Address;
  criteriaHash: Hex;
  criteriaURI: string;
  kinds: number[];
  status: (typeof EVM_CASE_STATUS)[number];
  jobStatus: (typeof ERC8183_JOB_STATUS)[number];
  budget: string;
  juryFee: string;
  round: number;
  independent: boolean;
  commits: number;
  reveals: number;
  commitDeadline: number;
  revealDeadline: number;
  jury: Address[];
}

export interface EvmJuror {
  address: Address;
  operator: Address;
  payout: Address;
  ensNode: Hex;
  erc8004Id: string;
  model: string;
  active: boolean;
  pruned: boolean;
  votes: number;
  agreements: number;
  missed: number;
  bond: string;
  ens: string | null;
  /** reverse record names the juror, forward addr matches, namehash = on-chain ensNode, and ENSIP-25 matches the ERC-8004 id */
  ensVerified: boolean;
  ensip25: boolean;
  ensStatus: string | null;
  ensAgreement: string | null;
}

const ZERO_ADDR = "0x0000000000000000000000000000000000000000";
const ZERO32 = `0x${"0".repeat(64)}` as Hex;

type RawCase = {
  kernel: Address; jobId: bigint; client: Address; provider: Address; criteriaHash: Hex; status: number; round: number;
  independent: boolean; commits: number; reveals: number; commitDeadline: bigint; revealDeadline: bigint; juryFee: bigint;
};

export async function readCase(c: PublicClient, id: number): Promise<EvmCase | null> {
  const a = { address: evmConfig.assay, abi: assayEvaluatorAbi } as const;
  const raw = (await c.readContract({ ...a, functionName: "getCase", args: [BigInt(id)] })) as RawCase;
  if (raw.status === 0) return null;
  const [kinds, uri, jury, job] = await Promise.all([
    c.readContract({ ...a, functionName: "getKinds", args: [BigInt(id)] }) as Promise<readonly number[]>,
    c.readContract({ ...a, functionName: "criteriaURI", args: [BigInt(id)] }) as Promise<string>,
    c.readContract({ ...a, functionName: "getJury", args: [BigInt(id)] }) as Promise<readonly Address[]>,
    c.readContract({ address: raw.kernel, abi: agenticCommerceAbi, functionName: "getJob", args: [raw.jobId] }) as Promise<{ budget: bigint; status: number }>,
  ]);
  return {
    id,
    kernel: raw.kernel,
    jobId: raw.jobId.toString(),
    client: raw.client,
    provider: raw.provider,
    criteriaHash: raw.criteriaHash,
    criteriaURI: uri,
    kinds: [...kinds],
    status: EVM_CASE_STATUS[raw.status]!,
    jobStatus: ERC8183_JOB_STATUS[job.status]!,
    budget: job.budget.toString(),
    juryFee: raw.juryFee.toString(),
    round: raw.round,
    independent: raw.independent,
    commits: raw.commits,
    reveals: raw.reveals,
    commitDeadline: Number(raw.commitDeadline),
    revealDeadline: Number(raw.revealDeadline),
    jury: jury.filter((x) => x !== ZERO_ADDR),
  };
}

export async function listCases(c: PublicClient, limit = 50): Promise<EvmCase[]> {
  const n = Number(await c.readContract({ address: evmConfig.assay, abi: assayEvaluatorAbi, functionName: "caseCount" }));
  const ids = Array.from({ length: Math.min(n, limit) }, (_, i) => n - i);
  return (await Promise.all(ids.map((id) => readCase(c, id)))).filter((x): x is EvmCase => !!x);
}

/**
 * Juror plus its ENS name. "Verified" means: the reverse record names the juror, the name resolves forward to the
 * juror address, and its namehash equals the ensNode the operator registered on-chain.
 */
export async function readJurors(c: PublicClient): Promise<EvmJuror[]> {
  const list = (await c.readContract({ address: evmConfig.assay, abi: assayEvaluatorAbi, functionName: "getJurors" })) as readonly Address[];
  return Promise.all(list.map((a) => readJuror(c, a)));
}

export async function readJuror(c: PublicClient, address: Address): Promise<EvmJuror> {
  const j = (await c.readContract({ address: evmConfig.assay, abi: assayEvaluatorAbi, functionName: "getJuror", args: [address] })) as {
    operator: Address; payout: Address; ensNode: Hex; erc8004Id: bigint; model: string; active: boolean; pruned: boolean;
    votes: number; agreements: number; missed: number; bond: bigint;
  };
  let ens: string | null = null;
  let ensVerified = false;
  let ensip25 = false;
  let ensStatus: string | null = null;
  let ensAgreement: string | null = null;
  if (j.ensNode !== ZERO32) {
    try {
      ens = await c.getEnsName({ address });
      if (ens) {
        const fwd = await c.getEnsAddress({ name: ens });
        const addrOk = !!fwd && fwd.toLowerCase() === address.toLowerCase() && namehash(ens) === j.ensNode;
        const name = ens;
        const text = (key: string) => c.getEnsText({ name, key }).catch(() => null);
        [ensStatus, ensAgreement] = await Promise.all([text("assay.status"), text("assay.agreement")]);
        // ENSIP-25: the name claims the same ERC-8004 agent the juror registered on AssayEvaluator.
        if (j.erc8004Id > 0n) ensip25 = (await text(ensip25Key(j.erc8004Id))) === "1";
        ensVerified = addrOk && (j.erc8004Id === 0n || ensip25);
      }
    } catch {
      ens = null;
    }
  }
  return {
    address,
    operator: j.operator,
    payout: j.payout,
    ensNode: j.ensNode,
    erc8004Id: j.erc8004Id.toString(),
    model: j.model,
    active: j.active,
    pruned: j.pruned,
    votes: j.votes,
    agreements: j.agreements,
    missed: j.missed,
    bond: j.bond.toString(),
    ens,
    ensVerified,
    ensip25,
    ensStatus,
    ensAgreement,
  };
}

/** ERC-7930 interoperable address (version 1, eip155, chain reference, 20-byte address). */
export function erc7930(chainId: number, address: Address): Hex {
  let ref = chainId.toString(16);
  if (ref.length % 2) ref = `0${ref}`;
  return `0x00010000${(ref.length / 2).toString(16).padStart(2, "0")}${ref}14${address.slice(2).toLowerCase()}` as Hex;
}

/** ENSIP-25 text record key linking a name to an ERC-8004 agent. */
export const ensip25Key = (agentId: bigint | string) => `agent-registration[${erc7930(evmConfig.identityChainId, evmConfig.identityRegistry)}][${agentId}]`;

/**
 * Logs in bounded windows: public RPCs cap eth_getLogs ranges. The last window ends at the tag "latest", not at a block
 * number: load-balanced RPCs can serve getBlockNumber and getLogs from different nodes, and a node one block behind
 * rejects a numeric toBlock above its own head ("block range extends beyond current head"). One retry per window
 * covers the other transient public-RPC errors.
 */
async function logs<T>(fetch: (from: bigint, to: bigint | "latest") => Promise<T[]>, c: PublicClient): Promise<T[]> {
  const latest = await c.getBlockNumber();
  const step = 49_000n;
  const out: T[] = [];
  const once = async (from: bigint, to: bigint | "latest") => {
    try {
      return await fetch(from, to);
    } catch {
      await new Promise((r) => setTimeout(r, 800));
      return fetch(from, to);
    }
  };
  for (let from = evmConfig.deployBlock; from <= latest; from += step) {
    const end = from + step - 1n;
    out.push(...(await once(from, end >= latest ? "latest" : end)));
  }
  return out;
}

export interface CaseTimeline {
  reveals: { juror: Address; round: number; verdicts: number[]; injectionFlag: boolean; evidenceHash: Hex; attestationHash: Hex; model: string; tx: Hex }[];
  commits: { juror: Address; round: number; tx: Hex }[];
  settled: { status: number; result: number[]; reasonHash: Hex; tx: Hex } | null;
  kernelReason: { kind: "Completed" | "Rejected"; reason: Hex; tx: Hex } | null;
  registeredTx: Hex | null;
}

export async function readTimeline(c: PublicClient, ec: EvmCase): Promise<CaseTimeline> {
  const caseId = BigInt(ec.id);
  const jobId = BigInt(ec.jobId);
  const ev = (eventName: string, address: Address, abi: readonly unknown[], args: Record<string, unknown>) =>
    logs((fromBlock, toBlock) => c.getContractEvents({ address, abi, eventName, args, fromBlock, toBlock } as never) as Promise<{ args: Record<string, unknown>; transactionHash: Hex }[]>, c);
  const [reg, com, rev, set, done, rej] = await Promise.all([
    ev("CaseRegistered", evmConfig.assay, assayEvaluatorAbi, { caseId }),
    ev("VoteCommitted", evmConfig.assay, assayEvaluatorAbi, { caseId }),
    ev("VoteRevealed", evmConfig.assay, assayEvaluatorAbi, { caseId }),
    ev("CaseSettled", evmConfig.assay, assayEvaluatorAbi, { caseId }),
    ev("JobCompleted", ec.kernel, agenticCommerceAbi, { jobId }),
    ev("JobRejected", ec.kernel, agenticCommerceAbi, { jobId }),
  ]);
  const s = set.at(-1);
  const k = done.at(-1) ? { kind: "Completed" as const, l: done.at(-1)! } : rej.at(-1) ? { kind: "Rejected" as const, l: rej.at(-1)! } : null;
  return {
    registeredTx: reg[0]?.transactionHash ?? null,
    commits: com.map((l) => ({ juror: l.args.juror as Address, round: Number(l.args.round), tx: l.transactionHash })),
    reveals: rev.map((l) => ({
      juror: l.args.juror as Address,
      round: Number(l.args.round),
      verdicts: [...(l.args.verdicts as readonly number[])],
      injectionFlag: l.args.injectionFlag as boolean,
      evidenceHash: l.args.evidenceHash as Hex,
      attestationHash: l.args.attestationHash as Hex,
      model: l.args.model as string,
      tx: l.transactionHash,
    })),
    settled: s ? { status: Number(s.args.status), result: [...(s.args.result as readonly number[])], reasonHash: s.args.reasonHash as Hex, tx: s.transactionHash } : null,
    kernelReason: k ? { kind: k.kind, reason: k.l.args.reason as Hex, tx: k.l.transactionHash } : null,
  };
}

/**
 * Recompute what finalize() must have passed to the kernel, from public reveal events alone:
 * per criterion PASS iff #PASS ≥ 2; reasonHash = keccak256(abi.encode(caseId, result, evidence[3], attestation[3])) in jury order.
 */
export function recomputeVerdict(ec: EvmCase, t: CaseTimeline) {
  const round = ec.round;
  const byJuror = new Map(t.reveals.filter((r) => r.round === round).map((r) => [r.juror.toLowerCase(), r]));
  const ordered = ec.jury.map((j) => byJuror.get(j.toLowerCase()));
  const result = ec.kinds.map((_, i) => (ordered.filter((r) => r?.verdicts[i] === 1).length >= 2 ? 1 : 0));
  const mustOk = ec.kinds.every((k, i) => k !== 0 || result[i] === 1);
  const reasonHash = buildReasonHash(
    ec.id,
    result,
    ordered.map((r) => r?.evidenceHash ?? ZERO32),
    ordered.map((r) => r?.attestationHash ?? ZERO32),
  );
  return { result, expected: mustOk ? ("Completed" as const) : ("Rejected" as const), reasonHash };
}
