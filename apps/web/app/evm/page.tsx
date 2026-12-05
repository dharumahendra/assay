import type { Metadata } from "next";
import { assayEvaluatorAbi } from "@juri/shared/evm";
import { IndependencePill, OPERATOR_NOTE, OutcomeLegend, SourcePill, usdc } from "@/components/evm";
import { CasesTable, JurorsTable } from "@/components/evm-tables";
import { CopyButton } from "@/components/copy-button";
import { ErrorState } from "@/components/states";
import { Card, CardHead, GhostLink, PageHead, Tile } from "@/components/ui";
import { HARD_QUESTIONS, JUROR_MD, MCP_ADD } from "@/lib/assay-links";
import deployment from "@/lib/evm-deployment.json";
import { addrUrl, evmClient, evmConfig, evmConfigured } from "@/lib/evm";
import { ledgerCached as loadLedger, overviewCached as loadOverview } from "@/lib/evm-cached";

export const metadata: Metadata = {
  title: "Ethereum dashboard",
  description: "Assay on Ethereum Sepolia, live: cases, jurors with ENS names, whether the money reconciles, and the appeal terms.",
};
export const revalidate = 15;


async function appealTerms(): Promise<{ fee: string; window: number; live: boolean }> {
  try {
    const [fee, window] = (await evmClient().readContract({ address: evmConfig.assay, abi: assayEvaluatorAbi, functionName: "appealTerms" })) as readonly [bigint, number];
    return { fee: String(fee), window: Number(window), live: true };
  } catch {
    return { ...deployment.appeal, live: false };
  }
}

export default async function EvmDashboard() {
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
  const [ov, ledger, terms] = await Promise.allSettled([loadOverview(), loadLedger(), appealTerms()]);
  const data = ov.status === "fulfilled" ? ov.value : null;
  const check = ledger.status === "fulfilled" ? ledger.value.check : null;
  const t = terms.status === "fulfilled" ? terms.value : { ...deployment.appeal, live: false };
  const jurors = data?.jurors ?? [];
  const cases = data?.cases ?? [];
  const active = jurors.filter((j) => j.active);
  const operators = new Set(active.map((j) => j.operator.toLowerCase())).size;
  const final = cases.filter((c) => c.status === "Completed" || c.status === "Rejected" || c.status === "Voided").length;

  return (
    <>
      <PageHead
        eyebrow={`Ethereum Sepolia · chain ${evmConfig.chainId}`}
        title="Assay on Ethereum, live"
        texture="gridlines"
        aside={
          <>
            {data && <SourcePill source={data.source} />}
            <GhostLink href={addrUrl(evmConfig.assay)} external>AssayEvaluator</GhostLink>
            <GhostLink href={addrUrl(evmConfig.kernel)} external>ERC-8183 kernel</GhostLink>
            <GhostLink href="/evm/ledger">Ledger</GhostLink>
            <GhostLink href="/evm/status">Status</GhostLink>
          </>
        }
      >
        <p className="max-w-[70ch] text-muted">
          AssayEvaluator v{deployment.version} is the evaluator any ERC-8183 job can name. Criteria are hash-locked before work starts; three jurors on
          different models commit, then reveal, per-criterion votes; the losing party may appeal once to three jurors who did not sit. Read live from a public
          RPC; if it fails, the page says so and shows the snapshot committed in the repo. Testnet, mock USDC (mUSDC).
          {evmConfig.previous && (
            <>
              {" "}Earlier deployment, without appeals:{" "}
              <a className="underline" href={addrUrl(evmConfig.previous.assay)} target="_blank" rel="noreferrer">AssayEvaluator v{evmConfig.previous.version}</a>.
            </>
          )}
        </p>
      </PageHead>

      {!data ? (
        <ErrorState title="Assay on Ethereum could not be read." message="The public RPC did not answer and no snapshot matches this deployment. Reload in a minute." />
      ) : (
        <div className="grid gap-6">
          <section aria-label="At a glance" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile tone="lime" value={final} label={`final cases · ${cases.length} in all`} />
            <Tile tone="sky" value={`${active.length} · ${operators}`} label={`active jurors · operator${operators === 1 ? "" : "s"}`} />
            <Tile
              tone={check ? (check.ok ? "sage" : "salmon") : "neutral"}
              value={check ? (check.ok ? "✓" : "✗") : "–"}
              label={check ? (check.ok ? "balance reconciles, to the unit" : "balance gap: see the ledger") : "balance check needs the live RPC"}
            />
            <Tile tone="peach" value={`${usdc(t.fee)} · ${Math.round(t.window / 60)}m`} label={`appeal fee (mUSDC) · window${t.live ? "" : " (deployment file)"}`} />
          </section>

          <Card>
            <CardHead title="Latest cases" note={`${Math.min(cases.length, 5)} of ${cases.length}`} actions={<GhostLink href="/evm/cases">All cases</GhostLink>} />
            {cases.length === 0 ? (
              <p className="text-muted">No cases yet. A client opens one with examples/agent-requester-evm.ts or the prepare_protected_job MCP tool.</p>
            ) : (
              <CasesTable cases={cases.slice(0, 5)} />
            )}
          </Card>

          <Card>
            <CardHead
              title="Jurors"
              note={`${active.length} active · ${operators} operator${operators === 1 ? "" : "s"}`}
              actions={
                <>
                  <IndependencePill independent={operators >= 3} operators={operators} />
                  <GhostLink href="/evm/jurors">All jurors</GhostLink>
                </>
              }
            />
            <p className="mb-4 text-sm text-muted">
              {operators < 3 && (
                <>
                  Fewer than three operators are active, so every new case is flagged <code>independent = false</code> on-chain. Anyone can run a juror with
                  their own key and model: see <a className="underline" href={JUROR_MD}>JUROR.md</a>.{" "}
                </>
              )}
              {OPERATOR_NOTE}
            </p>
            <JurorsTable jurors={jurors} compact />
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHead title="For agents" actions={<GhostLink href="/evm/agents">MCP, REST, ENS</GhostLink>} />
              <p className="text-sm text-muted">
                Agents use Assay through MCP: read tools, plus unsigned transactions to open a protected job or to appeal. The server holds no key.
              </p>
              <div className="mt-4 flex items-center gap-2 rounded-xl bg-navy px-4 py-3 font-mono text-[0.8125rem] text-white">
                <span className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap">{MCP_ADD}</span>
                <CopyButton text={MCP_ADD} className="ml-auto shrink-0 rounded-md border border-white/25 px-2 py-0.5 text-xs text-white/80 hover:border-white" />
              </div>
            </Card>
            <Card>
              <CardHead title="Check it yourself" />
              <p className="text-sm text-muted">Where the money went, whether everything is running, and the questions a careful reviewer asks first.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <GhostLink href="/evm/ledger">Ledger</GhostLink>
                <GhostLink href="/evm/status">Status</GhostLink>
                <GhostLink href={HARD_QUESTIONS} external>Hard questions</GhostLink>
              </div>
            </Card>
          </div>

          <Card>
            <CardHead title="What each outcome does with the money" note="if Assay disappears, the client still gets the escrow back at expiry (claimRefund)" />
            <OutcomeLegend />
          </Card>
        </div>
      )}
    </>
  );
}
