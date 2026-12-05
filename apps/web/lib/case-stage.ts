/**
 * Where a case stands and what happens next (PRD-UI U4a/U4b), from the case, its timeline and the clock alone.
 * Pure: the case page and the landing stage call it; case-stage.test.ts covers every state.
 */
import type { CaseTimeline, EvmCase } from "./evm";

export type StepState = "done" | "active" | "todo";
export interface Step {
  key: string;
  label: string;
  sub: string;
  state: StepState;
}
export interface Stage {
  steps: Step[];
  /** one plain sentence: what happens next, or how it ended */
  next: string;
  final: boolean;
  /** who may appeal right now (losing party, inside the window), else null */
  mayAppeal: "client" | "provider" | null;
  /** a call anyone may make right now */
  anyoneCan: "startJudging" | "finalize" | "settle" | null;
}

type T = Pick<CaseTimeline, "decided" | "appealed" | "appealResolved" | "settled" | "juries">;
type C = Pick<EvmCase, "status" | "round" | "jury" | "commitDeadline" | "revealDeadline" | "appeal" | "provider">;

export const fmtUtc = (s: number) => (s ? `${new Date(s * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC` : "–");

const FINAL = new Set(["Completed", "Rejected", "Voided"]);

/** Finished with no majority twice: Rejected with an empty result. */
export const isNoQuorum = (ec: Pick<EvmCase, "status">, t: Pick<CaseTimeline, "settled">) => ec.status === "Rejected" && !!t.settled && t.settled.result.length === 0;

export function caseStage(ec: C, t: T, now: number): Stage {
  const final = FINAL.has(ec.status);
  const appealsOn = !!ec.appeal && ec.appeal.window > 0;
  const appealed = !!t.appealed;
  const decidedAt = ec.appeal?.decidedAt || 0;
  const decided = !!t.decided || decidedAt > 0 || (final && appealsOn && ec.status !== "Voided");
  const drawn = ec.jury.length > 0 || t.juries.length > 0;
  // the vote windows on the case belong to the round in progress (the appeal round once appealed)
  const inFirstVote = ec.status === "Committing" && !appealed;
  const inAppealVote = ec.status === "Committing" && appealed;

  const st = (done: boolean, active: boolean): StepState => (done ? "done" : active ? "active" : "todo");
  const steps: Step[] = [];
  steps.push({ key: "registered", label: "Criteria locked", sub: "hash on-chain, jury fee paid", state: "done" });
  steps.push({ key: "jury", label: "Jury drawn", sub: drawn ? "3 jurors" : "after the provider submits", state: st(drawn, ec.status === "Registered") });

  const firstVoteDone = decided || final || appealed;
  const commitOpen = inFirstVote && now <= ec.commitDeadline;
  steps.push({
    key: "commit",
    label: "Commit",
    sub: inFirstVote ? `until ${fmtUtc(ec.commitDeadline)}` : "hashes only",
    state: st(firstVoteDone || (inFirstVote && !commitOpen), commitOpen),
  });
  const revealOpen = inFirstVote && now > ec.commitDeadline && now <= ec.revealDeadline;
  const finalizeDue = inFirstVote && now > ec.revealDeadline;
  steps.push({
    key: "reveal",
    label: "Reveal",
    sub: inFirstVote ? (finalizeDue ? "closed: finalize due" : `until ${fmtUtc(ec.revealDeadline)}`) : "votes made public",
    state: st(firstVoteDone || finalizeDue, revealOpen),
  });

  if (appealsOn) {
    const pass = ec.appeal!.decidedPass;
    steps.push({ key: "decided", label: "Decided", sub: decidedAt ? (pass ? "PASS" : "FAIL") : "2 of 3 per criterion", state: st(decided, finalizeDue) });
    const windowOpen = ec.status === "Decided" && !appealed && now <= ec.appeal!.deadline;
    if (appealed) {
      steps.push({ key: "appealed", label: "Appealed", sub: `by the ${t.appealed!.appellant.toLowerCase() === ec.provider.toLowerCase() ? "provider" : "client"}`, state: "done" });
      const appealDone = !!t.appealResolved || final;
      steps.push({
        key: "appeal-jury",
        label: "Appeal jury",
        sub: inAppealVote ? (now <= ec.commitDeadline ? `commit until ${fmtUtc(ec.commitDeadline)}` : now <= ec.revealDeadline ? `reveal until ${fmtUtc(ec.revealDeadline)}` : "closed: finalize due") : "3 new jurors",
        state: st(appealDone, inAppealVote),
      });
    } else {
      steps.push({
        key: "window",
        label: "Appeal window",
        sub: ec.appeal!.deadline ? `until ${fmtUtc(ec.appeal!.deadline)}` : `${Math.round(ec.appeal!.window / 60)} min after the decision`,
        state: st(final || (ec.status === "Decided" && !windowOpen), windowOpen),
      });
    }
  }
  const settleDue = ec.status === "Decided" && !appealed && !!ec.appeal && now > ec.appeal.deadline;
  steps.push({
    key: "settled",
    label: appealed ? "Final" : "Settled",
    sub: final ? ec.status : "complete or reject on the kernel",
    state: st(final, settleDue),
  });

  let next: string;
  let mayAppeal: Stage["mayAppeal"] = null;
  let anyoneCan: Stage["anyoneCan"] = null;
  if (final) {
    if (ec.status === "Completed") next = "Final: Completed. The provider was paid the escrow.";
    else if (ec.status === "Voided") next = "Voided: the job ended on the kernel first. The client keeps the escrow and gets the unearned jury fee back.";
    else if (isNoQuorum(ec, t)) next = "Final: no majority, twice. The client got the escrow and the jury fee back; the provider is not paid.";
    else next = "Final: Rejected. The client was refunded the escrow.";
    if (appealed && t.appealResolved) next += t.appealResolved.noQuorum ? " The appeal jury formed no majority, so the first decision stood." : ec.appeal?.overturned ? " The appeal overturned the first decision." : " The appeal upheld the first decision.";
  } else if (ec.status === "Registered") {
    next = "Waiting for the provider to submit on the kernel. Then anyone can call startJudging.";
    anyoneCan = "startJudging";
  } else if (ec.status === "Committing") {
    const who = appealed ? "Appeal jurors" : "Jurors";
    if (now <= ec.commitDeadline) next = `${who} are committing their votes until ${fmtUtc(ec.commitDeadline)}.`;
    else if (now <= ec.revealDeadline) next = `${who} reveal their votes until ${fmtUtc(ec.revealDeadline)}.`;
    else {
      next = "Voting has closed. Anyone can call finalize now.";
      anyoneCan = "finalize";
    }
  } else if (ec.status === "Decided" && ec.appeal) {
    const pass = ec.appeal.decidedPass;
    const loser = pass ? "client" : "provider";
    if (now <= ec.appeal.deadline) {
      next = `Decided ${pass ? "PASS" : "FAIL"}. The ${loser} may appeal until ${fmtUtc(ec.appeal.deadline)} (fee ${Number(ec.appeal.fee) / 1e6} mUSDC). After that, anyone can settle.`;
      mayAppeal = loser;
    } else {
      next = `Decided ${pass ? "PASS" : "FAIL"} and the appeal window has passed. Anyone can call settle now.`;
      anyoneCan = "settle";
    }
  } else next = `Status: ${ec.status}.`;

  return { steps, next, final, mayAppeal, anyoneCan };
}
