import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import deployment from "./evm-deployment.json";
import { buildLedger, heldByCase, reconcile, totals, type RawLog } from "./ledger";

const A = (n: number) => `0x${String(n).padStart(40, "0")}` as `0x${string}`;
const client = A(1);
const provider = A(2);
const [j1, j2, j3, j4, j5, j6] = [11, 12, 13, 14, 15, 16].map(A);
let li = 0;
const log = (eventName: string, block: number, args: Record<string, unknown>): RawLog => ({
  eventName,
  args,
  blockNumber: BigInt(block),
  logIndex: li++,
  transactionHash: `0x${String(block).padStart(64, "0")}`,
});

// case 1: registered, decided, appealed by the provider, appeal jury upheld; case 2 still waiting for judging
const assayLogs = [
  log("CaseRegistered", 10, { caseId: 1n, jobId: 7n, client, juryFee: 1_000_000n }),
  log("FeeEarned", 20, { caseId: 1n, juror: j1, amount: 333_333n }),
  log("FeeEarned", 20, { caseId: 1n, juror: j2, amount: 333_333n }),
  log("FeeEarned", 20, { caseId: 1n, juror: j3, amount: 333_333n }),
  log("CaseAppealed", 21, { caseId: 1n, appellant: provider, round: 1, fee: 1_000_000n }),
  log("FeeEarned", 30, { caseId: 1n, juror: j4, amount: 333_333n }),
  log("FeeEarned", 30, { caseId: 1n, juror: j5, amount: 333_333n }),
  log("FeeEarned", 30, { caseId: 1n, juror: j6, amount: 333_333n }),
  log("FeeWithdrawn", 31, { juror: j1, payout: j1, amount: 333_333n }),
  log("CaseRegistered", 40, { caseId: 2n, jobId: 8n, client, juryFee: 1_000_000n }),
  log("ParamsUpdated", 41, {}),
];
const kernelLogs = [
  log("JobFunded", 11, { jobId: 7n, client, amount: 5_000_000n }),
  log("JobFunded", 12, { jobId: 99n, client, amount: 1n }), // another evaluator's job on the same kernel
  log("Refunded", 30, { jobId: 7n, client, amount: 5_000_000n }),
];

describe("ledger", () => {
  const entries = buildLedger(assayLogs, kernelLogs);

  it("keeps only Assay jobs and money events, in chain order", () => {
    expect(entries.map((e) => e.kind)).toEqual([
      "jury fee paid",
      "escrow funded",
      "fee earned",
      "fee earned",
      "fee earned",
      "appeal fee paid",
      "fee earned",
      "fee earned",
      "fee earned",
      "escrow refunded",
      "fee withdrawn",
      "jury fee paid",
    ]);
    expect(entries.find((e) => e.kind === "escrow refunded")?.caseId).toBe(1);
    expect(entries.some((e) => e.jobId === "99")).toBe(false);
  });

  it("sums per kind", () => {
    const t = totals(entries);
    expect(t["jury fee paid"]).toBe("2000000");
    expect(t["fee earned"]).toBe("1999998");
    expect(t["appeal fee paid"]).toBe("1000000");
  });

  it("holds the fee of the jury not yet paid: registered, judging, or an appeal in progress", () => {
    expect(heldByCase({ status: "Registered", juryFee: "1000000", round: 0, appeal: null })).toBe(1_000_000n);
    expect(heldByCase({ status: "Decided", juryFee: "1000000", round: 0, appeal: null })).toBe(0n);
    const appeal = { fee: "2000000", window: 600, decidedAt: 1, decidedPass: false, decidedRound: 0, appealRound: 1, overturned: false, appellant: provider, deadline: 601 };
    expect(heldByCase({ status: "Committing", juryFee: "1000000", round: 1, appeal })).toBe(2_000_000n);
    expect(heldByCase({ status: "Committing", juryFee: "1000000", round: 1, appeal: { ...appeal, appealRound: 0 } })).toBe(1_000_000n);
    expect(heldByCase({ status: "Completed", juryFee: "1000000", round: 1, appeal })).toBe(0n);
  });

  it("balances: bonds + fees owed + fees held = the contract's balance, and flags a gap", () => {
    const cases = [
      { status: "Rejected" as const, juryFee: "1000000", round: 1, appeal: null },
      { status: "Registered" as const, juryFee: "1000000", round: 0, appeal: null },
    ];
    const jurors = Array.from({ length: 6 }, () => ({ bond: "10000000" }));
    // 60 mUSDC bonds + (1_999_998 − 333_333) owed + 1_000_000 held
    const right = 60_000_000n + 1_666_665n + 1_000_000n;
    const r = reconcile(entries, cases, jurors, right);
    expect(r.ok).toBe(true);
    expect(r.feesOwed).toBe("1666665");
    expect(reconcile(entries, cases, jurors, right - 1n).ok).toBe(false);
  });
});

describe("deployment", () => {
  it("lib/evm-deployment.json is the same as contracts/evm/deployments/11155111.json", () => {
    const src = JSON.parse(readFileSync(resolve(__dirname, "../../../contracts/evm/deployments/11155111.json"), "utf8"));
    expect(deployment).toEqual(src);
  });
});
