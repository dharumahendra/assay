import type { Metadata } from "next";
import { Card, CardHead, GhostLink, PageHead, Pill } from "@/components/ui";
import { addrUrl, evmClient, evmConfig, evmConfigured } from "@/lib/evm";
import { readStatus, type Level } from "@/lib/status";

export const metadata: Metadata = {
  title: "Assay status · Ethereum",
  description: "Is Assay on Ethereum working right now: contracts, jurors, ENS records, the keeper and the money, each read live.",
};
export const revalidate = 30;

const TONE: Record<Level, "lime" | "peach" | "salmon"> = { ok: "lime", warn: "peach", fail: "salmon" };
const WORD: Record<Level, string> = { ok: "all checks pass", warn: "working, with warnings", fail: "something is broken" };

export default async function StatusPage() {
  if (!evmConfigured()) return <PageHead eyebrow="Assay on Ethereum" title="Status" texture="gridlines" />;
  const s = await readStatus(evmClient());
  return (
    <>
      <PageHead
        eyebrow={`Assay on Ethereum · chain ${evmConfig.chainId}`}
        title="Status"
        texture="gridlines"
        aside={
          <>
            <Pill tone={TONE[s.level]}>{WORD[s.level]}</Pill>
            <GhostLink href="/api/evm/status" external>JSON</GhostLink>
            <GhostLink href="/evm/ledger">Ledger</GhostLink>
          </>
        }
      >
        <p className="max-w-[70ch] text-muted">
          Read live at {s.at.replace("T", " ").slice(0, 19)} UTC from a public RPC, refreshed every 30 seconds. Nothing here depends on the Assay server:
          if the hosted keeper stops, any address can call <code>finalize</code> or <code>settle</code>, and a client can always take the escrow back at
          expiry with <code>claimRefund</code> on the kernel.
        </p>
      </PageHead>
      <Card>
        <CardHead title="Checks" note={<a className="underline" href={addrUrl(evmConfig.assay)} target="_blank" rel="noreferrer">AssayEvaluator</a>} />
        <ul className="grid gap-3 text-sm">
          {s.checks.map((c) => (
            <li key={c.id} className="flex flex-wrap items-baseline gap-3 border-t border-rule pt-3 first:border-t-0 first:pt-0">
              <Pill tone={TONE[c.level]}>{c.level}</Pill>
              <span className="font-semibold">{c.label}</span>
              <span className="break-all text-muted">{c.detail}</span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
