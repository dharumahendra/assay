import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { IndependencePill, JurorName, OUTCOMES, SourcePill, StatusPill, usdc } from "@/components/evm";
import { VerifyAgainstChain } from "@/components/evm-verify";
import { Card, CardHead, GhostLink, KV, PageHead, Pill, th } from "@/components/ui";
import { addrUrl, evmConfig, evmConfigured, short, txUrl } from "@/lib/evm";
import { loadCase } from "@/lib/evm-data";

export const revalidate = 10;
const V = ["FAIL", "PASS", "UNSURE"];

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return {
    title: `Assay case #${id} · Ethereum`,
    description: `ERC-8183 job judged by three AI jurors on Assay: per-criterion votes, the settlement on the kernel, and a check you can run against the chain.`,
  };
}

export default async function EvmCasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,9}$/.test(id) || !evmConfigured()) notFound();
  const data = await loadCase(Number(id));
  if (!data) notFound();
  const { ec, t, jurors, source } = data;
  const reveals = t.reveals.filter((r) => r.round === ec.round);
  const commits = t.commits.filter((r) => r.round === ec.round);
  const operators = new Set(jurors.map((j) => j.operator.toLowerCase())).size;
  // a no-quorum reject settles with an empty result (no majority to report)
  const outcomeName =
    ec.status === "Rejected" && t.settled && t.settled.result.length === 0 ? "No quorum" : ec.status;
  const outcome = OUTCOMES.find((o) => o.status === outcomeName);
  const fmtTime =(s: number) => (s ? new Date(s * 1000).toISOString().replace("T", " ").slice(0, 19) + " UTC" : "–");

  return (
    <>
      <PageHead
        eyebrow={`ERC-8183 job #${ec.jobId} · chain ${evmConfig.chainId}`}
        title={`Case #${ec.id}`}
        texture="gridlines"
        aside={
          <>
            <SourcePill source={source} />
            <StatusPill status={ec.status} />
            {ec.jury.length > 0 && <IndependencePill independent={ec.independent} operators={operators} />}
          </>
        }
      />
      {/* minmax(0,1fr) + min-w-0: without them the wide vote table sets the grid's min width and the page overflows */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 grid-cols-1 gap-6">
          <Card>
            <CardHead title="Jury" note={ec.round > 0 ? `round ${ec.round + 1} (restarted once)` : undefined} />
            {ec.jury.length === 0 ? (
              <p className="text-muted">Not selected yet: anyone may call startJudging once the provider submits on the kernel.</p>
            ) : (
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
                    {jurors.map((j) => {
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
            )}
            {t.settled && (
              <p className="mt-4 text-sm">
                Majority result per criterion: <span className="font-mono">[{t.settled.result.join(", ")}]</span> ·{" "}
                <a className="underline" href={txUrl(t.settled.tx)} target="_blank" rel="noreferrer">finalize tx</a>
              </p>
            )}
          </Card>

          <Card>
            <CardHead title="Verify against chain" note="runs in your browser against a public RPC" />
            <p className="mb-4 text-sm text-muted">
              Recomputes the majority and the reasonHash (keccak256 of case id, result, evidence and attestation hashes) from the public reveal events,
              then checks them against the outcome and reason the ERC-8183 kernel recorded. No Assay server is involved.
            </p>
            <VerifyAgainstChain caseId={ec.id} />
          </Card>
        </div>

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
            {outcome && <p className="mt-2 rounded-2xl border border-rule p-3 text-muted"><span className="font-semibold text-ink">{outcome.status}:</span> {outcome.money}</p>}
            {t.registeredTx && <KV k="Registered" v={<a className="underline" href={txUrl(t.registeredTx)} target="_blank" rel="noreferrer">tx</a>} />}
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            {ec.criteriaURI.startsWith("http") && <GhostLink href={ec.criteriaURI} external>Criteria blob</GhostLink>}
            <GhostLink href="/evm">All cases</GhostLink>
          </div>
        </Card>
      </div>
    </>
  );
}
