import type { Metadata } from "next";
import Link from "next/link";
import { usdc } from "@/components/evm";
import { Card, CardHead, GhostLink, KV, PageHead, Pill, th } from "@/components/ui";
import { addrUrl, evmConfig, evmConfigured, short, txUrl } from "@/lib/evm";
import { ledgerCached as loadLedger } from "@/lib/evm-cached";
import { totals, type LedgerKind } from "@/lib/ledger";

export const metadata: Metadata = {
  title: "Ledger · Ethereum",
  description: "Every token movement for Assay cases on Ethereum, rebuilt from public events, and a live check that the evaluator holds exactly what it owes.",
};
export const revalidate = 30;

const TONE: Record<LedgerKind, "lime" | "salmon" | "sky" | "peach" | "steel" | "neutral"> = {
  "jury fee paid": "sky",
  "appeal fee paid": "peach",
  "fee earned": "lime",
  "fee withdrawn": "neutral",
  "bond slashed": "salmon",
  "escrow funded": "sky",
  "escrow paid": "lime",
  "escrow refunded": "steel",
};
/** 6-decimal base units → "62.999997", exact (no rounding, no float). */
const exact = (raw: string) => {
  const s = BigInt(raw).toString().padStart(7, "0");
  return `${Number(s.slice(0, -6)).toLocaleString("en-US")}.${s.slice(-6)}`;
};
const ORDER: LedgerKind[] =["escrow funded", "escrow paid", "escrow refunded", "jury fee paid", "appeal fee paid", "fee earned", "fee withdrawn", "bond slashed"];

export default async function LedgerPage({ searchParams }: { searchParams: Promise<{ case?: string }> }) {
  if (!evmConfigured()) return <PageHead eyebrow="Assay on Ethereum" title="Ledger" texture="gridlines" />;
  const { case: caseParam } = await searchParams;
  const caseId = caseParam && /^\d{1,9}$/.test(caseParam) ? Number(caseParam) : null;
  let data: Awaited<ReturnType<typeof loadLedger>> | null = null;
  let error = "";
  try {
    data = await loadLedger();
  } catch (e) {
    error = e instanceof Error ? e.message.split("\n")[0]! : String(e);
  }
  const entries = data ? (caseId ? data.entries.filter((e) => e.caseId === caseId) : data.entries) : [];

  return (
    <>
      <PageHead
        eyebrow={`Ethereum Sepolia · mUSDC${caseId ? ` · case #${caseId}` : ""}`}
        title={caseId ? `Where case #${caseId}'s money went` : "Where the money went"}
        texture="gridlines"
        aside={
          <>
            {data && <Pill tone={data.check.ok ? "lime" : "salmon"}>{data.check.ok ? "balance reconciles" : "balance gap"}</Pill>}
            {caseId ? <GhostLink href={`/evm/${caseId}`}>Case #{caseId}</GhostLink> : <GhostLink href="/evm/cases">Cases</GhostLink>}
            {caseId ? <GhostLink href="/evm/ledger">Whole ledger</GhostLink> : <GhostLink href="/evm/status">Status</GhostLink>}
          </>
        }
      >
        <p className="max-w-[70ch] text-muted">
          Every token movement for an Assay case, rebuilt from the public events of AssayEvaluator and the ERC-8183 kernel, read live. The escrow sits on the
          kernel; AssayEvaluator holds only jury fees, appeal fees and juror bonds. Its mUSDC balance must equal what it owes, to the unit. That is also a
          Foundry invariant; this page checks it against the chain.
        </p>
      </PageHead>

      {!data ? (
        <Card>
          <p className="text-salmon">Could not read the chain: {error}. Public RPCs fail now and then; reload the page.</p>
        </Card>
      ) : (
        <div className="grid gap-6">
          <Card>
            <CardHead title="Does the evaluator hold exactly what it owes?" note={caseId ? "live · for the whole contract, all cases" : "live"} />
            <div className="grid gap-2 text-sm sm:max-w-xl">
              {/* all six decimals, so the lines visibly add up (a 1 mUSDC fee split three ways leaves 0.000001 behind) */}
              <KV k="Juror bonds" v={<span className="font-mono">{exact(data.check.bonds)} mUSDC</span>} />
              <KV k="+ fees earned, not yet withdrawn" v={<span className="font-mono">{exact(data.check.feesOwed)} mUSDC</span>} />
              <KV k="+ fees held by open cases" v={<span className="font-mono">{exact(data.check.heldByOpenCases)} mUSDC</span>} />
              <KV k="= expected" v={<span className="font-mono">{exact(data.check.expected)} mUSDC</span>} />
              <KV
                k={<a className="underline" href={addrUrl(evmConfig.assay)} target="_blank" rel="noreferrer">AssayEvaluator balance</a>}
                v={<span className="font-mono">{exact(data.check.balance)} mUSDC</span>}
              />
            </div>
            <p className={`mt-4 text-sm font-semibold ${data.check.ok ? "text-act" : "text-salmon"}`}>
              {data.check.ok ? "✓ Equal to the unit (all six decimals)." : "✗ Not equal: something is owed that is not held, or held that is not owed."}
            </p>
          </Card>

          <Card>
            <CardHead
              title={caseId ? `Totals for case #${caseId}` : "Totals"}
              note={caseId ? `${entries.length} movements` : `${entries.length} movements since block ${evmConfig.deployBlock}`}
            />
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              {ORDER.map((k) => (
                <KV key={k} k={<Pill tone={TONE[k]}>{k}</Pill>} v={`${usdc(totals(entries)[k] ?? "0")} mUSDC`} />
              ))}
            </div>
            <p className="mt-4 text-xs text-muted">
              Jurors are paid the same for PASS and FAIL; the remainder of a split (1 unit when 1 mUSDC is split three ways) goes to the treasury. A fee not
              paid out (no quorum, a voided case, an appeal jury with no majority) goes back to whoever paid it.
              {caseId ? " Fee withdrawals are not tied to a case, so they appear only in the whole ledger." : ""}
            </p>
          </Card>

          <Card>
            <CardHead title="Movements" note="oldest first" />
            {entries.length === 0 ? (
              <p className="text-muted">{caseId ? `No movements recorded for case #${caseId}.` : "No movements yet."}</p>
            ) : (
              <div className="-mx-1 overflow-x-auto px-1">
                <table className="w-full whitespace-nowrap text-sm">
                  <thead>
                    <tr>
                      <th className={th}>Block</th>
                      <th className={th}>What</th>
                      <th className={th}>Case</th>
                      <th className={th}>Party</th>
                      <th className={th}>Amount</th>
                      <th className={th}>Note</th>
                      <th className={th}>Tx</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((e) => (
                      <tr key={`${e.tx}-${e.logIndex}`} className="border-t border-rule">
                        <td className="py-2 pr-4 font-mono">{e.block}</td>
                        <td className="py-2 pr-4"><Pill tone={TONE[e.kind]}>{e.kind}</Pill></td>
                        <td className="py-2 pr-4">{e.caseId ? <Link className="underline" href={`/evm/${e.caseId}`}>#{e.caseId}</Link> : "–"}</td>
                        <td className="py-2 pr-4 font-mono">{e.party ? short(e.party) : "–"}</td>
                        <td className="py-2 pr-4">{usdc(e.amount)} mUSDC</td>
                        <td className="py-2 pr-4 text-muted">{e.note ?? ""}</td>
                        <td className="py-2 pr-4"><a className="underline" href={txUrl(e.tx)} target="_blank" rel="noreferrer">tx</a></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
