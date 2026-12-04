/**
 * The money ledger for /evm/ledger (PRD-v2 F3): every token movement AssayEvaluator and the ERC-8183 kernel recorded
 * for Assay cases, rebuilt from public events, and one check anyone can repeat: the mUSDC AssayEvaluator holds must equal
 *   juror bonds + fees earned and not yet withdrawn + fees still held by open cases.
 * The same equation is a Foundry invariant (contracts/evm/test/Invariant.t.sol); here it runs against the live chain.
 *
 * buildLedger and reconcile are pure (tested in ledger.test.ts); readLedger does the RPC reads.
 */
import { agenticCommerceAbi, assayEvaluatorAbi, mockUsdcAbi } from "@juri/shared/evm";
import type { Address, Hex, PublicClient } from "viem";
import { evmConfig, logsInWindows, type EvmCase, type EvmJuror } from "./evm";

export type LedgerKind =
  | "jury fee paid" // client → AssayEvaluator at registerCase
  | "appeal fee paid" // losing party → AssayEvaluator at appeal
  | "fee earned" // AssayEvaluator owes a juror (withdrawable)
  | "fee withdrawn" // AssayEvaluator → juror payout (mUSDC, or ETH through the Uniswap v3 swapper)
  | "bond slashed" // juror bond → treasury, for not revealing
  | "escrow funded" // client → kernel
  | "escrow paid" // kernel → provider (Completed)
  | "escrow refunded"; // kernel → client (Rejected or expired)

export interface LedgerEntry {
  block: number;
  logIndex: number;
  tx: Hex;
  kind: LedgerKind;
  caseId: number | null;
  jobId: string | null;
  /** who the money moved for: the juror, the client, the provider or the appellant */
  party: Address | null;
  amount: string;
  note?: string;
}

/** A decoded event as viem returns it, narrowed to what the ledger reads. */
export interface RawLog {
  eventName: string;
  args: Record<string, unknown>;
  blockNumber: bigint | number;
  logIndex: number;
  transactionHash: Hex;
}

const num = (x: unknown) => (x === undefined || x === null ? null : Number(x as bigint));
const str = (x: unknown) => (x === undefined || x === null ? "0" : String(x));

/**
 * assayLogs: AssayEvaluator events; kernelLogs: kernel events (only those of jobs that are Assay cases are kept).
 * Order: by block, then log index.
 */
export function buildLedger(assayLogs: RawLog[], kernelLogs: RawLog[]): LedgerEntry[] {
  const caseOfJob = new Map<string, number>();
  const out: LedgerEntry[] = [];
  const at = (l: RawLog) => ({ block: Number(l.blockNumber), logIndex: l.logIndex, tx: l.transactionHash });
  for (const l of assayLogs) {
    const a = l.args;
    switch (l.eventName) {
      case "CaseRegistered":
        caseOfJob.set(str(a.jobId), Number(a.caseId));
        out.push({ ...at(l), kind: "jury fee paid", caseId: num(a.caseId), jobId: str(a.jobId), party: a.client as Address, amount: str(a.juryFee) });
        break;
      case "CaseAppealed":
        out.push({ ...at(l), kind: "appeal fee paid", caseId: num(a.caseId), jobId: null, party: a.appellant as Address, amount: str(a.fee), note: `appeal round ${a.round}` });
        break;
      case "FeeEarned":
        out.push({ ...at(l), kind: "fee earned", caseId: num(a.caseId), jobId: null, party: a.juror as Address, amount: str(a.amount) });
        break;
      case "FeeWithdrawn":
        out.push({ ...at(l), kind: "fee withdrawn", caseId: null, jobId: null, party: a.juror as Address, amount: str(a.amount), note: "as mUSDC" });
        break;
      case "FeeWithdrawnAsETH":
        out.push({ ...at(l), kind: "fee withdrawn", caseId: null, jobId: null, party: a.juror as Address, amount: str(a.amountIn), note: `as ${Number(a.ethOut as bigint) / 1e18} ETH via Uniswap v3` });
        break;
      case "JurorSlashed":
        out.push({ ...at(l), kind: "bond slashed", caseId: num(a.caseId), jobId: null, party: a.juror as Address, amount: str(a.amount), note: a.deactivated ? "juror deactivated" : undefined });
        break;
    }
  }
  for (const l of kernelLogs) {
    const job = str(l.args.jobId);
    const caseId = caseOfJob.get(job);
    if (caseId === undefined) continue; // a job on the shared kernel that did not name Assay
    const a = l.args;
    if (l.eventName === "JobFunded") out.push({ ...at(l), kind: "escrow funded", caseId, jobId: job, party: a.client as Address, amount: str(a.amount) });
    if (l.eventName === "PaymentReleased") out.push({ ...at(l), kind: "escrow paid", caseId, jobId: job, party: a.provider as Address, amount: str(a.amount) });
    if (l.eventName === "Refunded") out.push({ ...at(l), kind: "escrow refunded", caseId, jobId: job, party: a.client as Address, amount: str(a.amount) });
  }
  return out.sort((x, y) => x.block - y.block || x.logIndex - y.logIndex);
}

/** mUSDC a case still holds inside AssayEvaluator: the fee of the jury that has not been paid yet. */
export function heldByCase(ec: Pick<EvmCase, "status" | "juryFee" | "round" | "appeal">): bigint {
  if (ec.status === "Registered") return BigInt(ec.juryFee);
  if (ec.status !== "Committing") return 0n; // Decided: the first jury was paid at the decision; final: all paid out or returned
  const appealing = !!ec.appeal && ec.appeal.appealRound !== 0 && ec.round === ec.appeal.appealRound;
  return appealing ? BigInt(ec.appeal!.fee) : BigInt(ec.juryFee);
}

export interface Reconciliation {
  bonds: string;
  feesOwed: string;
  heldByOpenCases: string;
  expected: string;
  balance: string;
  ok: boolean;
}

export function reconcile(entries: LedgerEntry[], cases: Pick<EvmCase, "status" | "juryFee" | "round" | "appeal">[], jurors: Pick<EvmJuror, "bond">[], balance: bigint): Reconciliation {
  const sum = (k: LedgerKind) => entries.filter((e) => e.kind === k).reduce((s, e) => s + BigInt(e.amount), 0n);
  const bonds = jurors.reduce((s, j) => s + BigInt(j.bond), 0n);
  const feesOwed = sum("fee earned") - sum("fee withdrawn");
  const held = cases.reduce((s, c) => s + heldByCase(c), 0n);
  const expected = bonds + feesOwed + held;
  return { bonds: String(bonds), feesOwed: String(feesOwed), heldByOpenCases: String(held), expected: String(expected), balance: String(balance), ok: expected === balance };
}

/** Totals per kind, for the summary row. */
export function totals(entries: LedgerEntry[]): Record<LedgerKind, string> {
  const t = {} as Record<LedgerKind, bigint>;
  for (const e of entries) t[e.kind] = (t[e.kind] ?? 0n) + BigInt(e.amount);
  return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, String(v)])) as Record<LedgerKind, string>;
}

const ASSAY_EVENTS = ["CaseRegistered", "CaseAppealed", "FeeEarned", "FeeWithdrawn", "FeeWithdrawnAsETH", "JurorSlashed"];
const KERNEL_EVENTS = ["JobFunded", "PaymentReleased", "Refunded"];

export async function readLedger(c: PublicClient): Promise<{ entries: LedgerEntry[]; balance: bigint }> {
  const get = (address: Address, abi: readonly unknown[], eventName: string) =>
    logsInWindows((fromBlock, toBlock) => c.getContractEvents({ address, abi, eventName, fromBlock, toBlock } as never) as unknown as Promise<RawLog[]>, c);
  const [assay, kernel, balance] = await Promise.all([
    Promise.all(ASSAY_EVENTS.map((e) => get(evmConfig.assay, assayEvaluatorAbi, e))).then((x) => x.flat()),
    Promise.all(KERNEL_EVENTS.map((e) => get(evmConfig.kernel, agenticCommerceAbi, e))).then((x) => x.flat()),
    c.readContract({ address: evmConfig.feeToken, abi: mockUsdcAbi, functionName: "balanceOf", args: [evmConfig.assay] }) as Promise<bigint>,
  ]);
  return { entries: buildLedger(assay, kernel), balance };
}
