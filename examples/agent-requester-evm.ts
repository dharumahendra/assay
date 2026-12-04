/**
 * Example requester agent on Ethereum: hire a provider through any ERC-8183 kernel and name Assay as the evaluator.
 * Standalone on purpose: the public Assay HTTP API (criteria compile + blob store) and viem, no Assay packages.
 *
 *   SEPOLIA_RPC_URL=…  EVM_CLIENT_KEY=0x…  ASSAY_API=https://<api>   (addresses: contracts/evm/deployments/<chainId>.json
 *                                                                     or ASSAY_ADDRESS / KERNEL_ADDRESS / FEE_TOKEN / HOOK_ADDRESS)
 *   pnpm --filter @juri/examples agent-requester-evm -- --provider 0x… --text "Write a 300-word …" [options]
 *
 * Options
 *   --criteria <file>        use this CriteriaDoc JSON instead of POST /api/criteria/compile (no LLM key needed)
 *   --budget <USDC>          escrow (default 5)
 *   --expires <secs>         job expiry (default 86400)
 *   --no-hook                do not attach the SpecLock hook (fund() would then not check the criteria lock)
 *   --deliverable <file>     demo only: also act as the provider (EVM_PROVIDER_KEY) - set budget, upload, submit
 *   --wait                   follow the jury until the case settles (after the appeal window, or after an appeal)
 *   --until-decided          with --wait: stop at the first decision (Decided), e.g. to appeal it
 *   --dry-run                stop before any transaction
 *
 * Flow (ERC-8183 + Assay):
 *   createJob(provider, evaluator = AssayEvaluator, expiredAt, description, hook = SpecLock)
 *   → AssayEvaluator.registerCase(kernel, jobId, sha256(criteria), kinds, uri)   criteria hash-locked, jury fee paid
 *   → provider setBudget → client fund (the hook reverts if criteria were not locked first)
 *   → provider submit(jobId, sha256(deliverable)) → jury commit/reveal → anyone finalize → kernel complete or reject
 * Testnet only. Keys never leave this process.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import {
  createPublicClient,
  createWalletClient,
  formatUnits,
  http as viemHttp,
  parseAbi,
  parseEventLogs,
  parseUnits,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";

const argv = process.argv.slice(2);
const opt = (n: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : undefined);
const flag = (n: string) => argv.includes(`--${n}`);
const API = (process.env.ASSAY_API ?? "http://localhost:8787").replace(/\/$/, "") + "/api";
const RPC = process.env.EVM_RPC_URL || process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";

const kernelAbi = parseAbi([
  "function createJob(address provider, address evaluator, uint256 expiredAt, string description, address hook) returns (uint256)",
  "function setBudget(uint256 jobId, uint256 amount, bytes optParams)",
  "function fund(uint256 jobId, bytes optParams)",
  "function submit(uint256 jobId, bytes32 deliverable, bytes optParams)",
  "event JobCreated(uint256 indexed jobId, address indexed client, address indexed provider, address evaluator, uint256 expiredAt, address hook)",
  "function getJob(uint256) view returns ((uint256 id, address client, address provider, address evaluator, string description, uint256 budget, uint256 expiredAt, uint8 status, address hook))",
]);
const assayAbi = parseAbi([
  "function registerCase(address kernel, uint256 jobId, bytes32 criteriaHash, uint8[] kinds, string uri) returns (uint256)",
  "function caseOf(address kernel, uint256 jobId) view returns (uint256)",
  "function params() view returns (uint96 juryFee, uint96 jurorBond, uint96 slashAmount, uint32 commitWindow, uint32 revealWindow, uint32 exitDelay, uint16 maxMisses, uint16 pruneMinVotes, uint16 pruneMinAgreementBps)",
  "function getJury(uint256) view returns (address[3])",
  "function getCase(uint256) view returns ((address kernel, uint256 jobId, address client, address provider, bytes32 criteriaHash, uint8 status, uint8 round, bool independent, uint8 commits, uint8 reveals, uint64 commitDeadline, uint64 revealDeadline, uint96 juryFee, uint96 slashAmount, uint32 commitWindow, uint32 revealWindow))",
]);
const erc20Abi = parseAbi([
  "function approve(address, uint256) returns (bool)",
  "function allowance(address, address) view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function faucet()",
]);
const CASE_STATUS = ["None", "Registered", "Committing", "Completed", "Rejected", "Voided", "Decided"];
const JOB_STATUS = ["Open", "Funded", "Submitted", "Completed", "Rejected", "Expired"];

interface Criterion { id: string; text: string; kind: "MUST" | "SHOULD"; method: string }
interface CriteriaDoc { version: "1"; criteria: Criterion[] }

async function http<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const r = await fetch(API + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${text.slice(0, 300)}`);
  return JSON.parse(text) as T;
}

/** The hash that goes on-chain must be the hash of the bytes the jury will read: re-download and check. */
async function storeBlob(kind: "criteria" | "deliverable", content: unknown): Promise<{ sha256: string; uri: string }> {
  const b = await http<{ sha256: string; uri: string }>("POST", "/blobs", { kind, content });
  const r = await fetch(`${API}/blobs/${b.sha256}`);
  const got = createHash("sha256").update(Buffer.from(await r.arrayBuffer())).digest("hex");
  if (got !== b.sha256) throw new Error(`blob ${b.sha256} does not match its hash (${got})`);
  return b;
}

function addresses(chainId: number) {
  const f = new URL(`../contracts/evm/deployments/${chainId}.json`, import.meta.url);
  const d = existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as Record<string, string>) : {};
  const a = {
    assay: (process.env.ASSAY_ADDRESS || d.assay) as Address,
    kernel: (process.env.KERNEL_ADDRESS || d.kernel) as Address,
    feeToken: (process.env.FEE_TOKEN || d.feeToken) as Address,
    hook: (process.env.HOOK_ADDRESS || d.hook) as Address,
  };
  if (!a.assay || !a.kernel || !a.feeToken) throw new Error(`no addresses for chain ${chainId}`);
  return a;
}

async function main() {
  const provider = opt("provider") as Address | undefined;
  const text = opt("text");
  if (!provider || (!text && !opt("criteria"))) {
    console.error("usage: agent-requester-evm --provider 0x… (--text <description> | --criteria <file>) [--budget 5] [--deliverable <file>] [--wait] [--dry-run]");
    process.exit(2);
  }
  const pub = createPublicClient({ chain: sepolia, transport: viemHttp(RPC) });
  const chainId = await pub.getChainId();
  const A = addresses(chainId);
  const hook = flag("no-hook") ? ("0x0000000000000000000000000000000000000000" as Address) : A.hook;
  console.log(`Assay on chain ${chainId} · kernel ${A.kernel} · evaluator ${A.assay}`);

  // 1. criteria: compile (needs an LLM key on the API) or load a file; store and re-hash
  const file = opt("criteria");
  const doc: CriteriaDoc = file
    ? (JSON.parse(readFileSync(file, "utf8")) as CriteriaDoc)
    : (console.log("\n1. compiling criteria (up to a minute) …"), await http<CriteriaDoc>("POST", "/criteria/compile", { text }));
  for (const c of doc.criteria) console.log(`   ${c.id} ${c.kind.padEnd(6)} ${c.method === "deterministic" ? "[rule]" : "[jury]"} ${c.text}`);
  const crit = await storeBlob("criteria", doc);
  console.log(`   stored and re-hashed: ${crit.uri}`);
  const kinds = doc.criteria.map((c) => (c.kind === "MUST" ? 0 : 1));
  const budget = parseUnits(opt("budget") ?? "5", 6);
  const p = await pub.readContract({ address: A.assay, abi: assayAbi, functionName: "params" });
  console.log(`\n2. job: provider ${provider}, budget ${formatUnits(budget, 6)} USDC, jury fee ${formatUnits(p[0], 6)} USDC (paid up front, same for any verdict)`);
  if (flag("dry-run")) return console.log("\n--dry-run: stopping before any transaction");

  const client = privateKeyToAccount((process.env.EVM_CLIENT_KEY ?? "") as Hex);
  const w = createWalletClient({ account: client, chain: { ...sepolia, id: chainId }, transport: viemHttp(RPC) });
  // Gas estimate + 50%: on Sepolia an estimate for fund() through the SpecLock hook came out short and the tx ran out of
  // gas inside the hook call (4 Dec 2026, tx 0x6516d0f5…); a nested call only gets 63/64 of what is left.
  const withGas = async <R extends object>(req: R, from: Address) =>
    ({ ...req, gas: ((await pub.estimateContractGas({ ...(req as object), account: from } as never)) * 3n) / 2n }) as R;
  const tx = async (label: string, req: Parameters<typeof w.writeContract>[0]) => {
    const hash = await w.writeContract(await withGas(req, client.address));
    const r = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error(`${label} reverted: ${hash}`);
    console.log(`   ${label.padEnd(14)} ${hash}`);
    return r;
  };

  // balance + allowances (MockUSDC has a public faucet on testnet)
  const need = budget + p[0];
  if ((await pub.readContract({ address: A.feeToken, abi: erc20Abi, functionName: "balanceOf", args: [client.address] })) < need)
    await tx("faucet", { address: A.feeToken, abi: erc20Abi, functionName: "faucet", args: [] } as never);
  for (const spender of [A.kernel, A.assay])
    if ((await pub.readContract({ address: A.feeToken, abi: erc20Abi, functionName: "allowance", args: [client.address, spender] })) < need)
      await tx("approve", { address: A.feeToken, abi: erc20Abi, functionName: "approve", args: [spender, 2n ** 255n] } as never);

  // 3. createJob with Assay as evaluator, then lock the criteria with Assay
  const now = (await pub.getBlock()).timestamp;
  const rc = await tx("createJob", { address: A.kernel, abi: kernelAbi, functionName: "createJob", args: [provider, A.assay, now + BigInt(opt("expires") ?? 86_400), (text ?? "see criteria").slice(0, 200), hook] } as never);
  const jobId = parseEventLogs({ abi: kernelAbi, eventName: "JobCreated", logs: rc.logs })[0]!.args.jobId;
  await tx("registerCase", { address: A.assay, abi: assayAbi, functionName: "registerCase", args: [A.kernel, jobId, `0x${crit.sha256}`, kinds, crit.uri] } as never);
  const caseId = await pub.readContract({ address: A.assay, abi: assayAbi, functionName: "caseOf", args: [A.kernel, jobId] });
  console.log(`   job #${jobId} · Assay case #${caseId}`);

  // 4. demo: play the provider too (in production the provider is another agent with its own key)
  const delFile = opt("deliverable");
  if (delFile) {
    const prov = privateKeyToAccount((process.env.EVM_PROVIDER_KEY ?? "") as Hex);
    if (prov.address.toLowerCase() !== provider.toLowerCase()) throw new Error("EVM_PROVIDER_KEY is not --provider");
    const pw = createWalletClient({ account: prov, chain: { ...sepolia, id: chainId }, transport: viemHttp(RPC) });
    const ptx = async (label: string, req: Parameters<typeof pw.writeContract>[0]) => {
      const hash = await pw.writeContract(await withGas(req, prov.address));
      await pub.waitForTransactionReceipt({ hash });
      console.log(`   ${label.padEnd(14)} ${hash} (provider)`);
    };
    await ptx("setBudget", { address: A.kernel, abi: kernelAbi, functionName: "setBudget", args: [jobId, budget, "0x"] } as never);
    await tx("fund", { address: A.kernel, abi: kernelAbi, functionName: "fund", args: [jobId, "0x"] } as never);
    const del = await storeBlob("deliverable", readFileSync(delFile, "utf8"));
    await ptx("submit", { address: A.kernel, abi: kernelAbi, functionName: "submit", args: [jobId, `0x${del.sha256}`, "0x"] } as never);
  } else {
    console.log(`   next: the provider calls setBudget(${jobId}, ${budget}); then this agent calls fund(${jobId}); the provider uploads to ${API}/blobs and calls submit(${jobId}, sha256)`);
  }

  if (!flag("wait")) return;
  console.log("\n5. following the jury …");
  let last = "";
  for (;;) {
    const c = await pub.readContract({ address: A.assay, abi: assayAbi, functionName: "getCase", args: [caseId] });
    const j = await pub.readContract({ address: A.kernel, abi: kernelAbi, functionName: "getJob", args: [jobId] });
    const s = `case ${CASE_STATUS[c.status]} (commits ${c.commits}, reveals ${c.reveals}, independent ${c.independent}) · job ${JOB_STATUS[j.status]}`;
    if (s !== last) console.log(`   ${new Date().toISOString()} ${(last = s)}`);
    // 6 = Decided (v2): majority reached, appeal window open; the loser may appeal(caseId), anyone may settle(caseId) after
    if (c.status >= 3 && c.status <= 5) break;
    if (c.status === 6 && flag("until-decided")) break;
    await new Promise((r) => setTimeout(r, 10_000));
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
