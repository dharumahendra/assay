import type { Metadata } from "next";
import Link from "next/link";
import { SourcePill } from "@/components/evm";
import { CasesTable } from "@/components/evm-tables";
import { ErrorState } from "@/components/states";
import { Card, CardHead, GhostLink, PageHead } from "@/components/ui";
import { evmConfig, evmConfigured, type EvmCase } from "@/lib/evm";
import { overviewCached as loadOverview } from "@/lib/evm-cached";

export const metadata: Metadata = {
  title: "Cases · Ethereum",
  description: "Every ERC-8183 job judged by Assay's AI jury on Ethereum Sepolia: votes, appeals and how each one settled.",
};
export const revalidate = 15;

const FILTERS: { key: string; label: string; match: (c: EvmCase) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "judging", label: "Judging", match: (c) => c.status === "Registered" || c.status === "Committing" },
  { key: "decided", label: "Decided", match: (c) => c.status === "Decided" },
  { key: "appealed", label: "Appealed", match: (c) => (c.appeal?.appealRound ?? 0) > 0 },
  { key: "completed", label: "Completed", match: (c) => c.status === "Completed" },
  { key: "rejected", label: "Rejected", match: (c) => c.status === "Rejected" },
  { key: "voided", label: "Voided", match: (c) => c.status === "Voided" },
];

export default async function CasesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  if (!evmConfigured()) return <PageHead eyebrow="Assay on Ethereum" title="Cases" texture="gridlines" />;
  const { status } = await searchParams;
  const active = FILTERS.find((f) => f.key === (status ?? "all").toLowerCase()) ?? FILTERS[0]!;
  let data: Awaited<ReturnType<typeof loadOverview>> | null = null;
  try {
    data = await loadOverview();
  } catch {
    data = null;
  }
  const shown = data ? data.cases.filter(active.match) : [];

  return (
    <>
      <PageHead
        eyebrow={`Ethereum Sepolia · chain ${evmConfig.chainId}`}
        title="Cases"
        texture="gridlines"
        aside={
          <>
            {data && <SourcePill source={data.source} />}
            <GhostLink href="/evm/ledger">Ledger</GhostLink>
          </>
        }
      >
        <p className="max-w-[70ch] text-muted">
          Each case is one ERC-8183 job that names AssayEvaluator as its evaluator. Open a case to see every juror&apos;s vote per criterion, the appeal if
          there was one, how the kernel settled, and a check you can run against the chain yourself. Escrow in mock USDC (mUSDC) on Sepolia.
        </p>
      </PageHead>

      <Card>
        <CardHead title={active.key === "all" ? "All cases" : `${active.label} cases`} note={data ? `${shown.length} of ${data.cases.length}` : undefined} />
        <nav aria-label="Filter by status" className="mb-5 flex flex-wrap gap-2">
          {FILTERS.filter((f) => f.key !== "voided" || (data?.cases.some(f.match) ?? false)).map((f) => (
            <Link
              key={f.key}
              href={f.key === "all" ? "/evm/cases" : `/evm/cases?status=${f.key}`}
              aria-current={f.key === active.key ? "page" : undefined}
              className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${f.key === active.key ? "border-ink bg-ink text-white" : "border-ink/25 hover:border-ink"}`}
            >
              {f.label}
              {data && <span className={`ml-1.5 ${f.key === active.key ? "text-white/60" : "text-faint"}`}>{data.cases.filter(f.match).length}</span>}
            </Link>
          ))}
        </nav>
        {!data ? (
          <ErrorState title="Cases could not be loaded." message="The public RPC did not answer and no snapshot matches this deployment. Reload in a minute." />
        ) : shown.length === 0 ? (
          <p className="text-muted">
            {data.cases.length === 0
              ? "No cases yet. A client opens one with examples/agent-requester-evm.ts or the prepare_protected_job MCP tool."
              : "No case matches this filter."}
          </p>
        ) : (
          <CasesTable cases={shown} />
        )}
      </Card>
    </>
  );
}
