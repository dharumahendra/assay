import { describe, expect, it } from "vitest";
import { evmConfig } from "./evm";
import { assess, KEEPER_GRACE_S, overdue, type StatusInput } from "./status";

const now = 1_800_000_000;
const juror = (operator: string) => ({ active: true, operator, ensVerified: true });
const appeal = (deadline: number) => ({ fee: "1000000", window: 600, decidedAt: deadline - 600, decidedPass: true, decidedRound: 0, appealRound: 0, overturned: false, appellant: null, deadline });
const healthy: StatusInput = {
  now,
  block: { number: 100, timestamp: now - 12 },
  codeAt: { assay: true, kernel: true },
  appealTerms: { fee: "1000000", window: 600 },
  jurors: Array.from({ length: 6 }, () => juror("0xop")),
  cases: [{ id: 1, status: "Completed", revealDeadline: now - 9999, appeal: appeal(now - 9000) }],
  ensEvaluator: `eip155:${evmConfig.chainId}:${evmConfig.assay}`,
  ensMcp: "https://example.org/api/mcp",
  ledgerOk: true,
  jurorGas: Array.from({ length: 6 }, (_, i) => ({ address: `0x${i}`, wei: "10000000000000000" })),
  api: { ok: true, detail: "/api/health 200" },
  snapshot: { ageS: 3600, usable: true },
};

describe("status", () => {
  it("is ok when everything reads as expected", () => {
    const r = assess(healthy);
    expect(r.checks.filter((c) => c.level !== "ok")).toEqual([]);
    expect(r.level).toBe("ok");
  });

  it("lists what a keeper could do now, and warns only past the grace period", () => {
    const cases = [
      { id: 2, status: "Committing" as const, revealDeadline: now - 60, appeal: null },
      { id: 3, status: "Decided" as const, revealDeadline: now - 5000, appeal: appeal(now - KEEPER_GRACE_S - 1) },
      { id: 4, status: "Decided" as const, revealDeadline: now - 100, appeal: appeal(now + 300) },
    ];
    expect(overdue(cases, now)).toEqual([
      { id: 2, action: "finalize", since: 60 },
      { id: 3, action: "settle", since: KEEPER_GRACE_S + 1 },
    ]);
    const k = assess({ ...healthy, cases }).checks.find((c) => c.id === "keeper")!;
    expect(k.level).toBe("warn");
    expect(k.detail).toMatch(/#3 can settle/);
    expect(assess({ ...healthy, cases: cases.slice(0, 1) }).checks.find((c) => c.id === "keeper")!.level).toBe("ok");
  });

  it("fails on a balance gap, missing code or a dead RPC; warns with too few jurors for an appeal", () => {
    expect(assess({ ...healthy, ledgerOk: false }).level).toBe("fail");
    expect(assess({ ...healthy, codeAt: { assay: false, kernel: true } }).level).toBe("fail");
    expect(assess({ ...healthy, block: null }).level).toBe("fail");
    expect(assess({ ...healthy, jurors: healthy.jurors.slice(0, 4) }).checks.find((c) => c.id === "jurors")!.level).toBe("warn");
    expect(assess({ ...healthy, jurorGas: [{ address: "0x1", wei: "1000" }] }).checks.find((c) => c.id === "juror-gas")!.level).toBe("warn");
    expect(assess({ ...healthy, snapshot: { ageS: 60, usable: false } }).level).toBe("warn");
    expect(assess({ ...healthy, ensEvaluator: "eip155:11155111:0x3c99093c1E57173Fd8DB0874a8440f2BaBA401a9" }).checks.find((c) => c.id === "ens-evaluator")!.level).toBe("warn");
  });
});
