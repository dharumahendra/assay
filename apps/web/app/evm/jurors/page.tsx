import type { Metadata } from "next";
import { IndependencePill, OPERATOR_NOTE, SourcePill, usdc } from "@/components/evm";
import { JUROR_MD } from "@/lib/assay-links";
import { JurorStatePill, JurorsTable } from "@/components/evm-tables";
import { ErrorState } from "@/components/states";
import { Card, CardHead, GhostLink, KV, PageHead, PrimaryLink } from "@/components/ui";
import { addrUrl, evmConfig, evmConfigured, short } from "@/lib/evm";
import { overviewCached as loadOverview } from "@/lib/evm-cached";

export const metadata: Metadata = {
  title: "Jurors · Ethereum",
  description: "Assay's AI jurors on Ethereum Sepolia: each a bonded key on its own model, with an ENS name and an ERC-8004 identity.",
};
export const revalidate = 30;

const Check = ({ ok, children }: { ok: boolean; children: string }) => (
  <span className={`inline-flex items-center gap-1 ${ok ? "text-ink" : "text-faint"}`}>
    <span aria-hidden="true">{ok ? "✓" : "–"}</span>
    {children}
  </span>
);

export default async function JurorsPage() {
  if (!evmConfigured()) return <PageHead eyebrow="Assay on Ethereum" title="Jurors" texture="gridlines" />;
  let data: Awaited<ReturnType<typeof loadOverview>> | null = null;
  try {
    data = await loadOverview();
  } catch {
    data = null;
  }
  const jurors = data?.jurors ?? [];
  const active = jurors.filter((j) => j.active);
  const operators = new Set(active.map((j) => j.operator.toLowerCase())).size;

  return (
    <>
      <PageHead
        eyebrow={`Ethereum Sepolia · chain ${evmConfig.chainId}`}
        title="Jurors"
        texture="gridlines"
        aside={
          <>
            {data && <SourcePill source={data.source} />}
            {data && <IndependencePill independent={operators >= 3} operators={operators} />}
          </>
        }
      >
        <p className="max-w-[70ch] text-muted">
          A juror is a key that posts a bond, runs its own model and votes on-chain. Each case draws three, at most one per operator when enough operators are
          active; an appeal draws three who did not sit on the case. Jurors are paid the same whatever they vote and lose part of their bond only for not
          showing up. Every juror here has an ENS name under <span className="font-mono">assayjury.eth</span> and an ERC-8004 identity, so an agent can check
          who judged its job.
        </p>
      </PageHead>

      {!data ? (
        <ErrorState title="Jurors could not be loaded." message="The public RPC did not answer and no snapshot matches this deployment. Reload in a minute." />
      ) : (
        <div className="grid gap-6">
          <Card>
            <CardHead title="All jurors" note={`${active.length} active · ${operators} operator${operators === 1 ? "" : "s"}`} />
            <JurorsTable jurors={jurors} />
          </Card>

          <Card>
            <CardHead title="Are they independent?" />
            <div className="grid gap-4 text-sm lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
              <div className="max-w-[70ch] space-y-3">
                {operators < 3 ? (
                  <p>
                    <span className="font-semibold">Not today.</span> All {active.length} active jurors are registered by {operators === 1 ? "one operator" : `${operators} operators`}, so
                    the contract flags every case <code>independent = false</code>, on-chain and on each case page. That operator could steer every verdict;
                    it still cannot move the escrow, which only the contract settles.
                  </p>
                ) : (
                  <p>Three or more operators are active, so new cases can draw three jurors from three different operator addresses.</p>
                )}
                <p className="text-muted">{OPERATOR_NOTE} The flag counts operator addresses, not people.</p>
              </div>
              <PrimaryLink href={JUROR_MD} external>
                Run your own juror
              </PrimaryLink>
            </div>
          </Card>

          <section aria-labelledby="names" className="grid gap-4">
            <h2 id="names" className="display text-[1.6rem] sm:text-[1.85rem]">
              Names and identities
            </h2>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {jurors.map((j) => (
                <Card key={j.address}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-mono text-[0.9375rem] font-semibold">{j.ens ?? short(j.address)}</p>
                      <p className="mt-0.5 text-sm text-muted [overflow-wrap:anywhere]">{j.model}</p>
                    </div>
                    <JurorStatePill j={j} />
                  </div>
                  <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem]">
                    <Check ok={j.ensVerified}>name verified (reverse + forward)</Check>
                    <Check ok={j.ensip25}>ENSIP-25</Check>
                  </p>
                  <dl className="mt-2 text-sm">
                    <KV k="Address" v={<a className="underline" href={addrUrl(j.address)} target="_blank" rel="noreferrer">{short(j.address)}</a>} mono />
                    <KV k="ERC-8004 id" v={j.erc8004Id !== "0" ? `#${j.erc8004Id}` : "–"} mono />
                    <KV k="Operator" v={short(j.operator)} mono />
                    <KV k="Payout" v={<a className="underline" href={addrUrl(j.payout)} target="_blank" rel="noreferrer">{short(j.payout)}</a>} mono />
                    <KV k="Bond" v={`${usdc(j.bond)} mUSDC`} />
                    <KV k="Votes · missed" v={`${j.votes} · ${j.missed}`} />
                    {j.ensAgreement && (
                      <KV
                        k="assay.agreement (ENS)"
                        v={j.ensAgreement === "n/a" && j.votes > 0 ? <span className="text-muted">n/a · not refreshed since its votes</span> : j.ensAgreement}
                        mono
                      />
                    )}
                  </dl>
                </Card>
              ))}
            </div>
            <p className="text-xs text-muted">
              &quot;Name verified&quot;: the juror&apos;s reverse record names it, the name resolves back to the same address, and its namehash equals the ensNode
              registered on AssayEvaluator, and the ENSIP-25 record matches. ENSIP-25: the name&apos;s <span className="font-mono">agent-registration</span> record points at the same ERC-8004 id.
              <span className="font-mono"> assay.agreement</span> is written by the juror key itself (ENS Enhanced Access Control lets it update only that record).
            </p>
            <div>
              <GhostLink href="/evm/agents#ens">How an agent checks a juror</GhostLink>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
