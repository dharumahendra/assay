import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { IndependencePill, JurorName, OUTCOMES, SourcePill, StatusPill, usdc } from "@/components/evm";
import { CaseStepper, CriteriaResults, NextBox } from "@/components/evm-case";
import { VerifyAgainstChain } from "@/components/evm-verify";
import { Card, CardHead, GhostLink, KV, PageHead, Pill, th } from "@/components/ui";
import { addrUrl, decidingRound, evmConfig, evmConfigured, short, txUrl, type CaseTimeline, type EvmCase } from "@/lib/evm";
import type { EvmJuror } from "@/lib/evm";
import { caseCached as loadCase } from "@/lib/evm-cached";
import { caseStage } from "@/lib/case-stage";
import { loadCriteriaDoc } from "@/lib/criteria-doc";

export const revalidate = 10;
const V = ["FAIL", "PASS", "UNSURE"];

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return {
    title: `Case #${id} · Ethereum`,
    description: `ERC-8183 job judged by three AI jurors on Assay: per-criterion votes, the appeal if any, the settlement on the kernel, and a check you can run against the chain.`,
  };
}

const fmtTime = (s: number) => (s ? new Date(s * 1000).toISOString().replace("T", " ").slice(0, 19) + " UTC" : "–");

/** What a jury round was: the first draw, the redraw after no quorum, or the appeal. */
function roundName(round: number, t: CaseTimeline) {
  if (t.appealed && round === t.appealed.round) return "Appeal jury";
  if (round === 0) return "First jury";
  return "Second jury (restart after no quorum)";
}

function JuryTable({ ec, t, round, jury, jurors }: { ec: EvmCase; t: CaseTimeline; round: number; jury: string[]; jurors: EvmJuror[] }) {
  const reveals = t.reveals.filter((r) => r.round === round);
  const commits = t.commits.filter((r) => r.round === round);
  const rows = jury.map((a) => jurors.find((j) => j.address.toLowerCase() === a.toLowerCase())).filter((j): j is EvmJuror => !!j);
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <table className="w-full whitespace-nowrap text-sm">
        <thead>
          <tr>
            <th className={th}>Juror</th>
            <th className={th}>Operator</th>
            <th className={th}>Model</th>
            <th className={th}>Commit</th>
            <th className={th}>Reveal</th>
            {ec.kinds.map((k, i) => (
              <th key={i} className={th}>C{i} {k === 0 ? "MUST" : "SHOULD"}</th>
            ))}
            <th className={th}>Injection</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((j) => {
            const cm = commits.find((x) => x.juror.toLowerCase() === j.address.toLowerCase());
            const rv = reveals.find((x) => x.juror.toLowerCase() === j.address.toLowerCase());
            return (
              <tr key={j.address} className="border-t border-rule">
                <td className="py-3 pr-4"><JurorName j={j} /></td>
                <td className="py-3 pr-4 font-mono">{short(j.operator)}</td>
                <td className="py-3 pr-4">{rv?.model || j.model}</td>
                <td className="py-3 pr-4">{cm ? <a className="underline" href={txUrl(cm.tx)} target="_blank" rel="noreferrer">tx</a> : "–"}</td>
                <td className="py-3 pr-4">{rv ? <a className="underline" href={txUrl(rv.tx)} target="_blank" rel="noreferrer">tx</a> : "–"}</td>
                {ec.kinds.map((_, i) => (
                  <td key={i} className="py-3 pr-4">
                    {rv ? <Pill tone={rv.verdicts[i] === 1 ? "lime" : rv.verdicts[i] === 0 ? "salmon" : "neutral"}>{V[rv.verdicts[i]!]}</Pill> : "–"}
                  </td>
                ))}
                <td className="py-3 pr-4">{rv ? (rv.injectionFlag ? <Pill tone="salmon">flagged</Pill> : "no") : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function AppealCard({ ec, t }: { ec: EvmCase; t: CaseTimeline }) {
  const ap = ec.appeal;
  if (!ap) return null;
  const loser = ap.decidedPass ? "the client" : "the provider";
  const now = Math.floor(Date.now() / 1000);
  let state: string;
  if (!ap.decidedAt) state = "No decision yet. Once three jurors reach a majority, the losing party gets the appeal window.";
  else if (t.appealed) {
    state = t.appealResolved
      ? t.appealResolved.noQuorum
        ? "The appeal jury formed no majority: the first decision stood and the appeal fee went back to the appellant."
        : ap.overturned
          ? "The appeal jury reached the opposite outcome: the decision was overturned, and its verdict is final."
          : "The appeal jury reached the same outcome: the decision was upheld, and it is final."
      : "Three jurors who did not sit on the case are judging the appeal.";
  } else if (ec.status === "Decided") {
    state = now <= ap.deadline ? `The first decision is ${ap.decidedPass ? "PASS" : "FAIL"}. Until ${fmtTime(ap.deadline)}, ${loser} may appeal.` : "The window has passed with no appeal: anyone may call settle() to apply the decision.";
  } else state = "No appeal was made within the window; the first decision was applied.";
  return (
    <Card>
      <CardHead title="Appeal" note={`one appeal, by the losing party, within ${Math.round(ap.window / 60)} min`} />
      <p className="text-sm">{state}</p>
      <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
        <KV k="Appeal fee" v={`${usdc(ap.fee)} mUSDC, paid to the appeal jury whatever it decides`} />
        <KV k="First decision" v={ap.decidedAt ? `${ap.decidedPass ? "PASS" : "FAIL"} (round ${ap.decidedRound})` : "–"} />
        {t.decided && <KV k="Decided" v={<a className="underline" href={txUrl(t.decided.tx)} target="_blank" rel="noreferrer">{fmtTime(ap.decidedAt)}</a>} />}
        {t.appealed && <KV k="Appealed by" v={<a className="underline" href={txUrl(t.appealed.tx)} target="_blank" rel="noreferrer">{t.appealed.appellant.toLowerCase() === ec.provider.toLowerCase() ? "provider" : "client"} {short(t.appealed.appellant)}</a>} />}
        {t.appealResolved && <KV k="Appeal result" v={<a className="underline" href={txUrl(t.appealResolved.tx)} target="_blank" rel="noreferrer">{t.appealResolved.noQuorum ? "no quorum" : ap.overturned ? "overturned" : "upheld"}</a>} />}
      </div>
      <p className="mt-4 text-xs text-muted">
        The first jury keeps its fee and its bond if it is overturned: jurors are slashed only for not showing up, never for disagreeing.
      </p>
    </Card>
  );
}

export default async function EvmCasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,9}$/.test(id) || !evmConfigured()) notFound();
  const data = await loadCase(Number(id));
  if (!data) notFound();
  const { ec, t, jurors, source } = data;
  const current = jurors.filter((j) => ec.jury.some((a) => a.toLowerCase() === j.address.toLowerCase()));
  const operators = new Set(current.map((j) => j.operator.toLowerCase())).size;
  // a no-quorum reject settles with an empty result (no majority to report)
  const outcomeName = ec.status === "Rejected" && t.settled && t.settled.result.length === 0 ? "No quorum" : ec.status;
  const outcome = OUTCOMES.find((o) => o.status === outcomeName);
  const rounds = t.juries.length ? t.juries : ec.jury.length ? [{ round: ec.round, jurors: ec.jury, independent: ec.independent, tx: null }] : [];
  const deciding = decidingRound(ec, t);
  const stage = caseStage(ec, t, Math.floor(Date.now() / 1000));
  const doc = await loadCriteriaDoc(ec.criteriaURI, ec.criteriaHash);

  return (
    <>
      <PageHead
        eyebrow={`ERC-8183 job #${ec.jobId} · Sepolia · mUSDC`}
        title={`Case #${ec.id}`}
        texture="gridlines"
        aside={
          <>
            <SourcePill source={source} />
            <StatusPill status={ec.status} />
            {t.appealed && <Pill tone="peach">appealed</Pill>}
            {ec.jury.length > 0 && <IndependencePill independent={ec.independent} operators={operators} />}
          </>
        }
      />
      <div className="mb-6">
        <CaseStepper stage={stage} />
      </div>
      {/* minmax(0,1fr) + min-w-0: without them the wide vote table sets the grid's min width and the page overflows */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 grid-cols-1 gap-6">
          <Card>
            <CardHead
              title="Result per criterion"
              note={rounds.length ? `votes of the ${roundName(deciding, t).toLowerCase()}${(t.decided || t.settled) ? ", which decides the case" : ""}` : undefined}
            />
            <CriteriaResults ec={ec} t={t} round={deciding} doc={doc} />
            {(t.decided || t.settled) && (
              <p className="mt-3 text-sm">
                {t.decided && (
                  <a className="underline" href={txUrl(t.decided.tx)} target="_blank" rel="noreferrer">decision tx</a>
                )}
                {t.decided && t.settled && " · "}
                {t.settled && (
                  <a className="underline" href={txUrl(t.settled.tx)} target="_blank" rel="noreferrer">settlement tx</a>
                )}
              </p>
            )}
          </Card>

          {rounds.length === 0 ? (
            <Card>
              <CardHead title="Jury" />
              <p className="text-muted">Not selected yet: anyone may call startJudging once the provider submits on the kernel.</p>
            </Card>
          ) : (
            rounds.map((r) => (
              <Card key={`${r.round}-${r.tx}`}>
                <CardHead
                  title={roundName(r.round, t)}
                  note={`round ${r.round}${r.round === deciding && (t.decided || t.settled) ? " · decides the case" : ""}`}
                />
                <JuryTable ec={ec} t={t} round={r.round} jury={r.jurors} jurors={jurors} />
              </Card>
            ))
          )}

          <AppealCard ec={ec} t={t} />

          <Card>
            <CardHead title="Verify against chain" note="runs in your browser against a public RPC" />
            <p className="mb-4 text-sm text-muted">
              Recomputes the majority and the reasonHash (keccak256 of case id, result, evidence and attestation hashes) from the public reveal events of the
              round that decides the case, then checks them against the outcome and reason the ERC-8183 kernel recorded (or, inside the appeal window, the
              decision the contract recorded). No Assay server is involved.
            </p>
            <VerifyAgainstChain caseId={ec.id} />
          </Card>
        </div>

        <div className="grid h-fit gap-6">
        <NextBox stage={stage} />
        <Card className="h-fit">
          <CardHead title="Case" />
          <div className="grid gap-2 text-sm">
            <KV k="Kernel job" v={<a className="underline" href={addrUrl(ec.kernel)} target="_blank" rel="noreferrer">#{ec.jobId} · {ec.jobStatus}</a>} />
            <KV k="Client" v={short(ec.client)} mono />
            <KV k="Provider" v={short(ec.provider)} mono />
            <KV k="Escrow" v={`${usdc(ec.budget)} mUSDC`} />
            <KV k="Jury fee" v={`${usdc(ec.juryFee)} mUSDC (verdict-neutral)`} />
            <KV k="Criteria" v={`${ec.kinds.length} (${ec.kinds.filter((k) => k === 0).length} MUST)`} />
            <KV k="Criteria hash" v={`${ec.criteriaHash.slice(0, 14)}…`} mono />
            <KV k="Commit deadline" v={fmtTime(ec.commitDeadline)} />
            <KV k="Reveal deadline" v={fmtTime(ec.revealDeadline)} />
            {ec.appeal?.deadline ? <KV k="Appeal window ends" v={fmtTime(ec.appeal.deadline)} /> : null}
            {outcome && <p className="mt-2 rounded-2xl border border-rule p-3 text-muted"><span className="font-semibold text-ink">{outcome.status}:</span> {outcome.money}</p>}
            {t.registeredTx && <KV k="Registered" v={<a className="underline" href={txUrl(t.registeredTx)} target="_blank" rel="noreferrer">tx</a>} />}
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            {ec.criteriaURI.startsWith("http") && <GhostLink href={ec.criteriaURI} external>Criteria blob</GhostLink>}
            <GhostLink href={`/evm/ledger?case=${ec.id}`}>Money for this case</GhostLink>
            <GhostLink href="/evm/cases">All cases</GhostLink>
          </div>
        </Card>
        </div>
      </div>
    </>
  );
}
