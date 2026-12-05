/** Pieces of the Ethereum case page (PRD-UI U4): the stage stepper, "What happens next" and the result per criterion. */
import { Check } from "./icons";
import { Pill } from "./ui";
import type { Stage } from "@/lib/case-stage";
import type { CriteriaDocView } from "@/lib/criteria-doc";
import type { CaseTimeline, EvmCase } from "@/lib/evm";

export function CaseStepper({ stage }: { stage: Stage }) {
  return (
    // One row only from 2xl: up to eight steps with their notes do not fit in a row on a 1280 px screen.
    <ol aria-label="Case stages" className="grid grid-cols-2 gap-x-3 gap-y-4 rounded-[1.75rem] bg-surface px-5 py-5 shadow-[0_10px_30px_-20px_rgb(13_15_20/0.35)] sm:grid-cols-4 sm:px-8 2xl:flex 2xl:items-center 2xl:gap-0">
      {stage.steps.map((s, i) => (
        <li key={s.key} aria-current={s.state === "active" ? "step" : undefined} className="flex min-w-0 items-center gap-3 2xl:flex-1">
          <span
            className={`grid size-9 shrink-0 place-items-center rounded-full ${
              s.state === "done" ? "bg-lime text-ink" : s.state === "active" ? "bg-act text-white shadow-[0_0_0_4px_rgb(29_59_255/0.18)]" : "border border-ink/20 text-faint"
            }`}
          >
            {s.state === "done" ? <Check size={16} strokeWidth={2.4} /> : <span className="font-mono text-[0.75rem]">{i + 1}</span>}
          </span>
          <span className="min-w-0">
            <span className={`block text-[0.8125rem] font-semibold leading-tight ${s.state === "todo" ? "text-muted" : "text-ink"}`}>{s.label}</span>
            <span className="block font-mono text-[0.6875rem] leading-snug text-faint [overflow-wrap:anywhere]">{s.sub}</span>
          </span>
          {i < stage.steps.length - 1 && <span aria-hidden="true" className="mx-2 hidden h-px w-3 shrink-0 bg-ink/15 2xl:block" />}
        </li>
      ))}
    </ol>
  );
}

export function NextBox({ stage }: { stage: Stage }) {
  const tone = stage.final ? "bg-surface-2" : stage.mayAppeal ? "bg-peach" : stage.anyoneCan ? "bg-sky" : "bg-lime";
  return (
    <div className={`rounded-[1.5rem] p-5 ${tone}`}>
      <p className="eyebrow text-ink/60">{stage.final ? "How it ended" : "What happens next"}</p>
      <p className="mt-2 text-[1.0625rem] font-semibold leading-snug">{stage.next}</p>
      {stage.mayAppeal && <p className="mt-2 text-sm text-ink/70">An agent can get the two transactions from the prepare_appeal MCP tool.</p>}
      {stage.anyoneCan && <p className="mt-2 text-sm text-ink/70">Any address may call {stage.anyoneCan}(); the hosted keeper normally does it within a minute.</p>}
    </div>
  );
}

const V = ["FAIL", "PASS", "UNSURE"] as const;
const MAJORITY_TONE = { PASS: "lime", FAIL: "salmon", UNSURE: "sky", "no majority": "neutral" } as const;

/** Per criterion: the votes of the round that decides the case, and whether it passed (2 of 3 PASS; UNSURE does not pass). */
export function CriteriaResults({ ec, t, round, doc }: { ec: EvmCase; t: CaseTimeline; round: number; doc: CriteriaDocView | null }) {
  const reveals = t.reveals.filter((r) => r.round === round);
  const flagged = reveals.filter((r) => r.injectionFlag).length;
  return (
    <div>
      <ul className="grid gap-2">
        {ec.kinds.map((k, i) => {
          const counts = [0, 1, 2].map((v) => reveals.filter((r) => r.verdicts[i] === v).length);
          // majority verdict of this round: a verdict with at least 2 of the votes; agrees with the contract's result
          // (a criterion passes on-chain exactly when PASS has 2 or more)
          const top = counts.findIndex((n) => n >= 2);
          const majority = top >= 0 ? V[top]! : reveals.length >= 2 ? "no majority" : null;
          const text = doc?.criteria[i]?.text;
          return (
            <li key={i} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-2 rounded-2xl border border-rule p-4 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
              <span className="flex items-center gap-2">
                <span className="font-mono text-sm font-semibold">C{i}</span>
                <span className={`rounded px-1.5 py-0.5 text-[0.625rem] font-bold ${k === 0 ? "bg-ink text-white" : "bg-surface-2"}`}>{k === 0 ? "MUST" : "SHOULD"}</span>
              </span>
              <span className="min-w-0 text-sm">
                {text ?? <span className="text-faint">criterion {i}</span>}
                {reveals.length > 0 && (
                  <span className="mt-1 block font-mono text-[0.6875rem] text-muted">
                    {V.map((name, v) => `${counts[v]} ${name}`).join(" · ")}
                  </span>
                )}
              </span>
              <span className="col-span-2 sm:col-span-1">
                {majority === null ? (
                  <Pill tone="neutral">{reveals.length ? "waiting for reveals" : "no votes yet"}</Pill>
                ) : (
                  <Pill tone={MAJORITY_TONE[majority]}>{majority}</Pill>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs text-muted">
        A criterion passes with at least 2 of 3 PASS votes; UNSURE counts as not passing. The job completes only if every MUST criterion passes.
        {flagged > 0 && ` ${flagged} of ${reveals.length} jurors in this round flagged an instruction to the jury in the deliverable.`}
        {doc ? ` Criteria text from ${doc.from}; its sha256 equals the hash locked on-chain.` : ` Criteria text not available here; the hash locked on-chain is ${ec.criteriaHash.slice(0, 18)}….`}
      </p>
    </div>
  );
}
