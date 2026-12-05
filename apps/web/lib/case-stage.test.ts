import { describe, expect, it } from "vitest";
import { caseStage } from "./case-stage";
import type { CaseTimeline, EvmCase } from "./evm";

const NOW = 1_800_000_000;
const PROVIDER = "0x00000000000000000000000000000000000000b0" as const;
const CLIENT = "0x00000000000000000000000000000000000000c0" as const;
const J = ["0x01", "0x02", "0x03"] as unknown as EvmCase["jury"];

const appeal = (o: Partial<NonNullable<EvmCase["appeal"]>> = {}): NonNullable<EvmCase["appeal"]> => ({
  fee: "1000000", window: 600, decidedAt: 0, decidedPass: false, decidedRound: 0, appealRound: 0, overturned: false, appellant: null, deadline: 0, ...o,
});
const base = (o: Partial<EvmCase> = {}) => ({
  status: "Committing" as EvmCase["status"], round: 0, jury: J, commitDeadline: NOW + 100, revealDeadline: NOW + 1000, provider: PROVIDER, appeal: appeal(), ...o,
});
const tl = (o: Partial<CaseTimeline> = {}) => ({ decided: null, appealed: null, appealResolved: null, settled: null, juries: [], ...o }) as CaseTimeline;
const decided = (pass: boolean, deadline: number) => ({ round: 0, pass, result: [pass ? 1 : 0], reasonHash: "0x" as `0x${string}`, appealDeadline: deadline, tx: "0x" as `0x${string}` });
const active = (s: ReturnType<typeof caseStage>) => s.steps.filter((x) => x.state === "active").map((x) => x.key);

describe("caseStage", () => {
  it("Registered: waiting for submit, startJudging is open to anyone", () => {
    const s = caseStage(base({ status: "Registered", jury: [] }), tl(), NOW);
    expect(active(s)).toEqual(["jury"]);
    expect(s.anyoneCan).toBe("startJudging");
    expect(s.final).toBe(false);
  });

  it("Committing: commit window, then reveal window, then finalize is due", () => {
    expect(active(caseStage(base(), tl(), NOW))).toEqual(["commit"]);
    expect(caseStage(base(), tl(), NOW).next).toMatch(/committing their votes until/);
    const reveal = caseStage(base({ commitDeadline: NOW - 1 }), tl(), NOW);
    expect(active(reveal)).toEqual(["reveal"]);
    expect(reveal.next).toMatch(/reveal their votes until/);
    const due = caseStage(base({ commitDeadline: NOW - 100, revealDeadline: NOW - 1 }), tl(), NOW);
    expect(due.anyoneCan).toBe("finalize");
    expect(active(due)).toEqual(["decided"]);
  });

  it("Decided FAIL inside the window: the provider may appeal; after it anyone settles", () => {
    const ap = appeal({ decidedAt: NOW - 60, deadline: NOW + 540 });
    const inside = caseStage(base({ status: "Decided", appeal: ap }), tl({ decided: decided(false, NOW + 540) }), NOW);
    expect(inside.mayAppeal).toBe("provider");
    expect(inside.next).toMatch(/provider may appeal until .* \(fee 1 mUSDC\)/);
    expect(active(inside)).toEqual(["window"]);
    const after = caseStage(base({ status: "Decided", appeal: { ...ap, deadline: NOW - 1 } }), tl({ decided: decided(false, NOW - 1) }), NOW);
    expect(after.mayAppeal).toBeNull();
    expect(after.anyoneCan).toBe("settle");
    expect(active(after)).toEqual(["settled"]);
  });

  it("Decided PASS: the client is the losing party", () => {
    const ap = appeal({ decidedAt: NOW - 60, decidedPass: true, deadline: NOW + 540 });
    expect(caseStage(base({ status: "Decided", appeal: ap }), tl({ decided: decided(true, NOW + 540) }), NOW).mayAppeal).toBe("client");
  });

  it("Appealed: the appeal jury votes, then the case is final with the appeal result", () => {
    const ap = appeal({ decidedAt: NOW - 900, deadline: NOW - 300, appealRound: 1, appellant: PROVIDER });
    const appealed = { appellant: PROVIDER, round: 1, fee: "1000000", tx: "0x" as `0x${string}` };
    const voting = caseStage(base({ round: 1, appeal: ap }), tl({ decided: decided(false, NOW - 300), appealed }), NOW);
    expect(active(voting)).toEqual(["appeal-jury"]);
    expect(voting.next).toMatch(/^Appeal jurors are committing/);
    expect(voting.steps.find((x) => x.key === "appealed")?.sub).toBe("by the provider");
    const done = caseStage(
      base({ status: "Rejected", round: 1, appeal: ap }),
      tl({ decided: decided(false, NOW - 300), appealed, appealResolved: { overturned: false, noQuorum: false, tx: "0x" }, settled: { status: 4, result: [0], reasonHash: "0x", tx: "0x" } }),
      NOW,
    );
    expect(done.final).toBe(true);
    expect(done.steps.every((x) => x.state === "done")).toBe(true);
    expect(done.next).toBe("Final: Rejected. The client was refunded the escrow. The appeal upheld the first decision.");
  });

  it("Completed without an appeal, Voided, and Rejected with no quorum", () => {
    const ap = appeal({ decidedAt: NOW - 900, decidedPass: true, deadline: NOW - 300 });
    const completed = caseStage(base({ status: "Completed", appeal: ap }), tl({ decided: decided(true, NOW - 300), settled: { status: 3, result: [1], reasonHash: "0x", tx: "0x" } }), NOW);
    expect(completed.next).toBe("Final: Completed. The provider was paid the escrow.");
    expect(completed.steps.map((x) => x.key)).toEqual(["registered", "jury", "commit", "reveal", "decided", "window", "settled"]);
    expect(completed.steps.every((x) => x.state === "done")).toBe(true);
    expect(caseStage(base({ status: "Voided" }), tl(), NOW).next).toMatch(/^Voided/);
    const nq = caseStage(base({ status: "Rejected", appeal: null }), tl({ settled: { status: 4, result: [], reasonHash: "0x", tx: "0x" } }), NOW);
    expect(nq.next).toMatch(/no majority, twice/);
  });

  it("v1 case (appeals off): no Decided or window step", () => {
    const s = caseStage(base({ status: "Completed", appeal: null }), tl({ settled: { status: 3, result: [1], reasonHash: "0x", tx: "0x" } }), NOW);
    expect(s.steps.map((x) => x.key)).toEqual(["registered", "jury", "commit", "reveal", "settled"]);
    void CLIENT;
  });
});
