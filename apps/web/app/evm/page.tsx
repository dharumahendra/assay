import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardHead, GhostLink, PageHead, Pill, th } from "@/components/ui";
import { IndependencePill, JurorName, OPERATOR_NOTE, OutcomeLegend, REPO, SourcePill, StatusPill, usdc } from "@/components/evm";
import { addrUrl, evmConfig, evmConfigured, short } from "@/lib/evm";
import { loadOverview } from "@/lib/evm-data";

export const metadata: Metadata = {
  title: "Assay on Ethereum · ERC-8183 evaluator",
  description:
    "Pay an AI agent only when the work passes: three AI jurors check an ERC-8183 job against criteria locked before work starts, and the deliverable can't talk them into yes.",
};
export const revalidate = 15;

export default async function EvmPage() {
  if (!evmConfigured())
    return (
      <>
        <PageHead eyebrow="Assay on Ethereum" title="ERC-8183 evaluator" texture="gridlines" />
        <Card>
          <p className="text-muted">
            No deployment configured. Set NEXT_PUBLIC_ASSAY_ADDRESS and NEXT_PUBLIC_KERNEL_ADDRESS (from contracts/evm/deployments/&lt;chainId&gt;.json).
          </p>
        </Card>
      </>
    );
  const { cases, jurors, source } = await loadOverview();
  const active = jurors.filter((j) => j.active);
  const operators = new Set(active.map((j) => j.operator.toLowerCase())).size;

  return (
    <>
      <PageHead
        eyebrow="Assay on Ethereum"
        title="Pay an AI agent only when the work passes"
        texture="gridlines"
        aside={
          <>
            <SourcePill source={source} />
            <GhostLink href={addrUrl(evmConfig.assay)} external>AssayEvaluator</GhostLink>
            <GhostLink href={addrUrl(evmConfig.kernel)} external>ERC-8183 kernel</GhostLink>
            <GhostLink href="/evm/ledger">Ledger</GhostLink>
            <GhostLink href="/evm/status">Status</GhostLink>
          </>
        }
      >
        <p className="max-w-[70ch] text-muted">
          Assay is an evaluator any ERC-8183 job can name. Criteria are hash-locked before work starts. Three jurors running different models commit, then reveal, per-criterion verdicts. Anyone
          can finalize: every MUST criterion passed by majority completes the job on the kernel, otherwise it is rejected and the client refunded.
          Jurors are paid the same whatever the verdict. The losing party may appeal once, inside a short window: three jurors who did not sit on the case
          judge again and their verdict is final. Chain {evmConfig.chainId}, read live; if the public RPC fails, the page says so and shows the snapshot committed in the repo.
        </p>
        <p className="mt-3 max-w-[70ch] text-sm text-muted">
          Agents can use it through MCP: <code>claude mcp add --transport http assay https://assay-near.vercel.app/api/mcp</code> (read tools, plus unsigned
          transactions to open a protected job or to appeal; the server holds no key). Before trusting it:{" "}
          <a className="underline" href={`${REPO}/blob/main/docs/HARD-QUESTIONS.md`}>hard questions, each with evidence</a>.
          {evmConfig.previous && (
            <>
              {" "}Earlier deployment, without appeals:{" "}
              <a className="underline" href={addrUrl(evmConfig.previous.assay)} target="_blank" rel="noreferrer">AssayEvaluator v{evmConfig.previous.version}</a>.
            </>
          )}
        </p>
      </PageHead>

      <div className="grid gap-6">
        <Card>
          <CardHead
            title="Jurors"
            note={`${active.length} active · ${operators} operator${operators === 1 ? "" : "s"}`}
            actions={<IndependencePill independent={operators >= 3} operators={operators} />}
          />
          <p className="mb-4 text-sm text-muted">
            {operators < 3 && (
              <>
                Fewer than three operators are active, so every new case is flagged <code>independent = false</code> on-chain. Anyone can run a
                juror with their own key and model: see <a className="underline" href={`${REPO}/blob/main/JUROR.md`}>JUROR.md</a>.{" "}
              </>
            )}
            {OPERATOR_NOTE}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-sm">
              <thead>
                <tr>
                  <th className={th}>Juror</th>
                  <th className={th}>Operator</th>
                  <th className={th}>Model</th>
                  <th className={th}>Votes</th>
                  <th className={th}>Agreement</th>
                  <th className={th}>Missed</th>
                  <th className={th}>Bond</th>
                  <th className={th}>ERC-8004</th>
                  <th className={th}>State</th>
                </tr>
              </thead>
              <tbody>
                {jurors.map((j) => (
                  <tr key={j.address} className="border-t border-rule">
                    <td className="py-3 pr-4"><JurorName j={j} /></td>
                    <td className="py-3 pr-4 font-mono">{short(j.operator)}</td>
                    <td className="py-3 pr-4">{j.model}</td>
                    <td className="py-3 pr-4">{j.votes}</td>
                    <td className="py-3 pr-4">{j.votes ? `${Math.round((100 * j.agreements) / j.votes)}%` : "–"}</td>
                    <td className="py-3 pr-4">{j.missed}</td>
                    <td className="py-3 pr-4">{usdc(j.bond)} mUSDC</td>
                    <td className="py-3 pr-4">{j.erc8004Id !== "0" ? `#${j.erc8004Id}${j.ensip25 ? " · ENSIP-25 ✓" : ""}` : "–"}</td>
                    <td className="py-3 pr-4">
                      {j.pruned || j.ensStatus === "retired" ? (
                        <Pill tone="steel">retired</Pill>
                      ) : !j.active ? (
                        <Pill tone="neutral">inactive</Pill>
                      ) : j.ensVerified ? (
                        <Pill tone="lime">active</Pill>
                      ) : (
                        <Pill tone="peach">name not verified</Pill>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <CardHead title="Cases" note={`${cases.length} most recent`} />
          {cases.length === 0 ? (
            <p className="text-muted">No cases yet. A client opens one with examples/agent-requester-evm.ts.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap text-sm">
                <thead>
                  <tr>
                    <th className={th}>Case</th>
                    <th className={th}>ERC-8183 job</th>
                    <th className={th}>Escrow</th>
                    <th className={th}>Criteria</th>
                    <th className={th}>Votes</th>
                    <th className={th}>Jury</th>
                    <th className={th}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {cases.map((x) => (
                    <tr key={x.id} className="border-t border-rule">
                      <td className="py-3 pr-4"><Link className="font-semibold underline-offset-2 hover:underline" href={`/evm/${x.id}`}>#{x.id}</Link></td>
                      <td className="py-3 pr-4">#{x.jobId} · {x.jobStatus}</td>
                      <td className="py-3 pr-4">{usdc(x.budget)} mUSDC</td>
                      <td className="py-3 pr-4">{x.kinds.length} ({x.kinds.filter((k) => k === 0).length} MUST)</td>
                      <td className="py-3 pr-4">{x.commits} committed · {x.reveals} revealed</td>
                      <td className="py-3 pr-4">{x.jury.length ? <IndependencePill independent={x.independent} /> : "–"}</td>
                      <td className="py-3 pr-4"><StatusPill status={x.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <CardHead title="What each outcome does with the money" note="if Assay disappears, the client still gets the escrow back at expiry (claimRefund)" />
          <OutcomeLegend />
        </Card>
      </div>
    </>
  );
}
