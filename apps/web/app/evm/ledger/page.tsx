import type { Metadata } from "next";
import Link from "next/link";
import { usdc } from "@/components/evm";
import { Card, CardHead, GhostLink, KV, PageHead, Pill, th } from "@/components/ui";
import { addrUrl, evmConfig, evmConfigured, short, txUrl } from "@/lib/evm";
import { loadLedger } from "@/lib/evm-data";
import { totals, type LedgerKind } from "@/lib/ledger";

export const metadata: Metadata = {
  title: "Assay ledger · Ethereum",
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
const ORDER: LedgerKind[] = ["escrow funded", "escrow paid", "escrow refunded", "jury fee paid", "appeal fee paid", "fee earned", "fee withdrawn", "bond slashed"];

export default async function LedgerPage() {
  if (!evmConfigured()) return <PageHead eyebrow="Assay on Ethereum" title="Ledger" texture="gridlines" />;
  let data: Awaited<ReturnType<typeof loadLedger>> | null = null;
  let error = "";
  try {
    data = await loadLedger();
  } catch (e) {
    error = e instanceof Error ? e.message.split("\n")[0]! : String(e);
  }

  return (
    <>
      <PageHead
        eyebrow={`Assay on Ethereum · chain ${evmConfig.chainId}`}
        title="Where the money went"
        texture="gridlines"
        aside={
          <>
            {data && <Pill tone={data.check.ok ? "lime" : "salmon"}>{data.check.ok ? "balance reconciles" : "balance gap"}</Pill>}
            <GhostLink href="/evm">Cases</GhostLink>
            <GhostLink href="/evm/status">Status</GhostLink>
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
            <CardHead title="Does the evaluator hold exactly what it owes?" note="live" />
            <div className="grid gap-2 text-sm sm:max-w-xl">
              <KV k="Juror bonds" v={`${usdc(data.check.bonds)} mUSDC`} />
              <KV k="+ fees earned, not yet withdrawn" v={`${usdc(data.check.feesOwed)} mUSDC`} />
              <KV k="+ fees held by open cases" v={`${usdc(data.check.heldByOpenCases)} mUSDC`} />
              <KV k="= expected" v={<span className="font-mono">{data.check.expected}</span>} />
              <KV
                k={<a className="underline" href={addrUrl(evmConfig.assay)} target="_blank" rel="noreferrer">AssayEvaluator balance</a>}
                v={<span className="font-mono">{data.check.balance}</span>}
              />
            </div>
            <p className={`mt-4 text-sm font-semibold ${data.check.ok ? "text-act" : "text-salmon"}`}>
              {data.check.ok ? "✓ Equal to the unit (amounts in 6-decimal base units)." : "✗ Not equal: something is owed that is not held, or held that is not owed."}
            </p>
          </Card>

          <Card>
            <CardHead title="Totals" note={`${data.entries.length} movements since block ${evmConfig.deployBlock}`} />
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              {ORDER.map((k) => (
                <KV key={k} k={<Pill tone={TONE[k]}>{k}</Pill>} v={`${usdc(totals(data!.entries)[k] ?? "0")} mUSDC`} />
              ))}
            </div>
            <p className="mt-4 text-xs text-muted">
              Jurors are paid the same for PASS and FAIL; the remainder of a split (1 unit when 1 mUSDC is split three ways) goes to the treasury. A fee not
              paid out (no quorum, a voided case, an appeal jury with no majority) goes back to whoever paid it.
            </p>
          </Card>

          <Card>
            <CardHead title="Movements" note="oldest first" />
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
                  {data.entries.map((e) => (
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
          </Card>
        </div>
      )}
    </>
  );
}
