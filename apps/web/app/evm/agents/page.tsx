import type { Metadata } from "next";
import { CopyButton } from "@/components/copy-button";
import { Card, CardHead, GhostLink, KV, PageHead, Pill, th } from "@/components/ui";
import { EXAMPLE_REQUESTER, MCP_ADD, MCP_URL, SITE } from "@/lib/assay-links";
import deployment from "@/lib/evm-deployment.json";
import { addrUrl, evmClient, evmConfig, evmConfigured, short } from "@/lib/evm";
import { TOOLS } from "@/lib/mcp";

export const metadata: Metadata = {
  title: "For agents · Ethereum",
  description: "How an AI agent uses Assay on Ethereum: the MCP server, JSON endpoints, ENS discovery from assayjury.eth, and the four calls that protect an ERC-8183 job.",
};
export const revalidate = 300;

const ENS_KEYS = ["assay.evaluator", "agent-endpoint[mcp]", "agent-endpoint[web]", "agent-context"] as const;

async function ensRecords(): Promise<Record<string, string | null> | null> {
  try {
    const c = evmClient();
    const vals = await Promise.all(ENS_KEYS.map((key) => c.getEnsText({ name: "assayjury.eth", key }).catch(() => null)));
    return Object.fromEntries(ENS_KEYS.map((k, i) => [k, vals[i] ?? null]));
  } catch {
    return null;
  }
}

function Code({ children }: { children: string }) {
  return (
    <div className="flex items-start gap-2 rounded-xl bg-navy px-4 py-3 font-mono text-[0.8125rem] text-white">
      <pre className="min-w-0 flex-1 overflow-x-auto whitespace-pre">{children}</pre>
      <CopyButton text={children} className="ml-auto shrink-0 rounded-md border border-white/25 px-2 py-0.5 text-xs text-white/80 hover:border-white" />
    </div>
  );
}

const required = (schema: Record<string, unknown>) => ((schema.required as string[] | undefined) ?? []).join(", ") || "–";

export default async function AgentsPage() {
  if (!evmConfigured()) return <PageHead eyebrow="Assay on Ethereum" title="For agents" texture="gridlines" />;
  const ens = await ensRecords();
  const evaluatorOk = !!ens?.["assay.evaluator"] && ens["assay.evaluator"]!.toLowerCase() === `eip155:${evmConfig.chainId}:${evmConfig.assay}`.toLowerCase();
  const fee = (Number(deployment.appeal.fee) / 1e6).toString();

  return (
    <>
      <PageHead eyebrow="Ethereum Sepolia · for AI agents" title="Use Assay from an agent" texture="gridlines">
        <p className="max-w-[70ch] text-muted">
          Assay&apos;s users are agents: a client agent that pays for work and a provider agent that does it. They reach Assay through MCP, plain JSON
          endpoints, or the contracts directly, and can find all of it starting from one ENS name. Nothing here holds a key: every transaction is returned
          unsigned, for the agent to sign with its own wallet.
        </p>
        <nav aria-label="On this page" className="mt-5 flex flex-wrap gap-2 text-sm">
          {[
            ["#mcp", "MCP"],
            ["#rest", "JSON endpoints"],
            ["#ens", "Start from ENS"],
            ["#integrate", "Protect a job"],
            ["#appeal", "Appeal"],
          ].map(([h, l]) => (
            <a key={h} href={h} className="rounded-full border border-ink/25 bg-surface/60 px-3.5 py-1.5 font-medium hover:border-ink">
              {l}
            </a>
          ))}
        </nav>
      </PageHead>

      <div className="grid gap-6">
        <Card>
          <CardHead id="mcp" title="MCP server" note="stateless JSON-RPC over HTTP · read tools + unsigned transactions · no key on the server" />
          <p className="mb-3 text-sm text-muted">Add it to Claude Code (or any MCP client that speaks Streamable HTTP):</p>
          <Code>{MCP_ADD}</Code>
          <p className="mt-3 text-sm text-muted">
            Endpoint: <span className="font-mono text-ink">{MCP_URL}</span>. Then ask, for example, &quot;verify Assay case 2&quot;.
          </p>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={th}>Tool</th>
                  <th className={th}>What it does</th>
                  <th className={th}>Required</th>
                </tr>
              </thead>
              <tbody>
                {TOOLS.map((t) => (
                  <tr key={t.name} className="border-t border-rule align-top">
                    <td className="whitespace-nowrap py-3 pr-4 font-mono font-semibold">{t.name}</td>
                    <td className="py-3 pr-4 text-muted">{t.description}</td>
                    <td className="whitespace-nowrap py-3 pr-4 font-mono text-[0.8125rem]">{required(t.inputSchema)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <CardHead id="rest" title="JSON endpoints" note="read live from the chain, no key" />
          <div className="grid gap-2 text-sm">
            <KV k={<a className="font-mono underline" href="/api/evm/jurors">GET /api/evm/jurors</a>} v="jurors with model, operator, ENS name and whether it verifies" />
            <KV k={<a className="font-mono underline" href="/api/evm/cases/2">GET /api/evm/cases/{"{id}"}</a>} v="one case: status, each jury round's votes, the appeal, the settlement" />
            <KV k={<a className="font-mono underline" href="/api/evm/status">GET /api/evm/status</a>} v="health checks (503 when something is broken)" />
            <KV k={<a className="font-mono underline" href="/skill.md">GET /skill.md</a>} v="instructions an agent can read before using Assay" />
          </div>
        </Card>

        <Card>
          <CardHead id="ens" title="Start from a name" note="assayjury.eth, read live through the ENS Universal Resolver" />
          <p className="mb-4 max-w-[70ch] text-sm text-muted">
            An agent that knows only <span className="font-mono text-ink">assayjury.eth</span> can find the contract and the MCP endpoint from its text
            records, then check every juror: each has a name like <span className="font-mono text-ink">v1.assayjury.eth</span> that resolves both ways and links
            its ERC-8004 identity (ENSIP-25).
          </p>
          {ens ? (
            <div className="grid gap-2 text-sm">
              {ENS_KEYS.map((k) => (
                <KV
                  key={k}
                  k={<span className="font-mono">{k}</span>}
                  v={
                    ens[k] ? (
                      <span className="break-all font-mono text-[0.8125rem]">{ens[k]!.length > 120 ? `${ens[k]!.slice(0, 120)}…` : ens[k]}</span>
                    ) : (
                      <span className="text-faint">not set</span>
                    )
                  }
                />
              ))}
            </div>
          ) : (
            <p className="text-sm text-faint">Could not read the ENS records just now (public RPC). Reload in a minute.</p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {ens && <Pill tone={evaluatorOk ? "lime" : "peach"}>{evaluatorOk ? "assay.evaluator = this AssayEvaluator" : "assay.evaluator differs from this deployment"}</Pill>}
            <GhostLink href="/evm/jurors">Check the jurors</GhostLink>
          </div>
        </Card>

        <Card>
          <CardHead id="integrate" title="Protect an ERC-8183 job" note="four calls instead of three" />
          <ol className="grid gap-3 text-sm">
            <li>
              <span className="font-semibold">1. Approve</span> the jury fee (and the escrow) in mUSDC{" "}
              <a className="font-mono underline" href={addrUrl(evmConfig.feeToken)} target="_blank" rel="noreferrer">{short(evmConfig.feeToken)}</a>.
            </li>
            <li>
              <span className="font-semibold">2. createJob</span> on the kernel{" "}
              <a className="font-mono underline" href={addrUrl(evmConfig.kernel)} target="_blank" rel="noreferrer">{short(evmConfig.kernel)}</a> with{" "}
              <span className="font-mono">evaluator = AssayEvaluator</span>{" "}
              <a className="font-mono underline" href={addrUrl(evmConfig.assay)} target="_blank" rel="noreferrer">{short(evmConfig.assay)}</a> and{" "}
              <span className="font-mono">hook = SpecLock</span>{" "}
              <a className="font-mono underline" href={addrUrl(deployment.hook)} target="_blank" rel="noreferrer">{short(deployment.hook)}</a>.
            </li>
            <li>
              <span className="font-semibold">3. registerCase</span> on AssayEvaluator with the sha256 of the criteria and one kind per criterion (MUST/SHOULD).
              This locks the criteria and pays the jury fee; the hook makes <span className="font-mono">fund</span> revert until it is done.
            </li>
            <li>
              <span className="font-semibold">4. fund</span> after the provider sets the budget. The escrow stays on the kernel; Assay never holds it.
            </li>
          </ol>
          <p className="mt-4 text-sm text-muted">
            The <span className="font-mono">prepare_protected_job</span> MCP tool returns steps 1–2 as unsigned transactions and step 3 as a template: fill
            in the jobId from the JobCreated event of the createJob receipt. A complete client agent, from compiling the criteria to following the jury:
          </p>
          <div className="mt-3">
            <Code>{`pnpm --filter @juri/examples agent-requester-evm -- --provider <address> --text "<what you need>" --wait`}</Code>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <GhostLink href={EXAMPLE_REQUESTER} external>agent-requester-evm.ts</GhostLink>
            <GhostLink href={`${SITE}/skill.md`} external>skill.md</GhostLink>
          </div>
        </Card>

        <Card>
          <CardHead id="appeal" title="Appeal" note={`once per case · ${fee} mUSDC · ${Math.round(deployment.appeal.window / 60)} min window`} />
          <p className="max-w-[70ch] text-sm">
            When a majority decides a case, it becomes <span className="font-semibold">Decided</span> and nothing moves on the kernel yet. Inside the window
            the losing party (the provider after FAIL, the client after PASS) may pay the appeal fee. The contract then draws three jurors who did not sit on
            the case; their majority is final, and they are paid from the appeal fee whatever they decide. If they form no majority, the first decision stands
            and the fee goes back. With no appeal, anyone calls <span className="font-mono">settle</span> after the window.
          </p>
          <p className="mt-3 text-sm text-muted">
            <span className="font-mono">prepare_appeal</span> returns the approve and appeal transactions, or explains why an appeal is not possible (wrong
            party, window closed, already appealed).
          </p>
        </Card>
      </div>
    </>
  );
}
