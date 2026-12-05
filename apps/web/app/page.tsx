import Link from "next/link";
import type { ReactNode } from "react";
import { SourcePill, usdc } from "@/components/evm";
import { CopyButton } from "@/components/copy-button";
import { GridScan } from "@/components/grid-scan";
import { ArrowRight, ArrowUpRight, Check, Eye, Gavel, LinkIcon, Lock } from "@/components/icons";
import { Bleed, GhostLink, PrimaryLink } from "@/components/ui";
import { CONTRACT_TESTS, HARD_QUESTIONS, MCP_ADD } from "@/lib/assay-links";
import { caseStage, type Stage, type StepState } from "@/lib/case-stage";
import deployment from "@/lib/evm-deployment.json";
import { addrUrl, decidingRound, evmConfig, evmConfigured, short, type CaseTimeline, type EvmCase, type EvmJuror } from "@/lib/evm";
import { caseCached as loadCase, ledgerCached as loadLedger, overviewCached as loadOverview } from "@/lib/evm-cached";

// Front page: Assay on Ethereum (PRD-UI U2). Same visual language as the NEAR landing it replaced (now at /near).
export const revalidate = 30;

const STEPS = [
  {
    title: "Lock criteria",
    body: "The client turns the job into MUST/SHOULD criteria and locks their hash on-chain before the work exists. A hook makes funding wait for it.",
    points: ["sha256 on-chain", "C0: no instructions to the jury", "SpecLock hook on fund", "Jury fee paid up front"],
    tone: "bg-peach",
  },
  {
    title: "Jury votes",
    body: "Three of six jurors, each a bonded key on a different model, judge every criterion. They commit first and reveal later, so none can copy another.",
    points: ["Commit, then reveal", "2 of 3 per criterion", "UNSURE does not pass", "Same pay for any verdict"],
    tone: "bg-sky",
  },
  {
    title: "Appeal once",
    body: "A majority makes the case Decided. Inside a short window the losing side may pay to have three jurors who did not sit judge it again.",
    points: ["Losing party only", "Three fresh jurors", "Their verdict is final", "No majority: fee back"],
    tone: "bg-salmon",
  },
  {
    title: "Settle",
    body: "AssayEvaluator calls complete or reject on the ERC-8183 kernel. The escrow never touches Assay, and the client can always reclaim it at expiry.",
    points: ["complete → provider paid", "reject → client refunded", "claimRefund always works", "Anyone can finalize"],
    tone: "bg-lime",
  },
] as const;

const BUILT_ON = [
  { name: "ERC-8183", what: "the job escrow. Assay plugs in as its evaluator.", href: "/evm/agents#integrate" },
  { name: "ERC-8004", what: "an on-chain identity for every juror.", href: "/evm/jurors" },
  { name: "ENS", what: "v1–v6.assayjury.eth, checked forward, reverse and against ENSIP-25.", href: "/evm/jurors" },
  { name: "Uniswap v3", what: "jurors swap their mUSDC fees to ETH for gas.", href: "/evm/ledger" },
  { name: "NEAR AI Cloud", what: "the six models; three run in a TEE.", href: "/evm/jurors" },
] as const;

export default async function Landing() {
  const configured = evmConfigured();
  const [ov, led] = configured ? await Promise.allSettled([loadOverview(), loadLedger()]) : [null, null];
  const data = ov?.status === "fulfilled" ? ov.value : null;
  const check = led?.status === "fulfilled" ? led.value.check : null;
  const cases = data?.cases ?? [];
  const jurors = data?.jurors ?? [];
  // the newest case the jury has actually voted on: the stage shows it as it is on chain
  const featuredId = cases.find((c) => c.reveals > 0 || c.status === "Completed" || c.status === "Rejected")?.id ?? null;
  const featured = featuredId ? await loadCase(featuredId).catch(() => null) : null;
  const stage = featured ? caseStage(featured.ec, featured.t, Math.floor(Date.now() / 1000)) : null;
  const active = jurors.filter((j) => j.active);
  const operators = new Set(active.map((j) => j.operator.toLowerCase())).size;
  const final = cases.filter((c) => c.status === "Completed" || c.status === "Rejected" || c.status === "Voided").length;

  return (
    <div>
      {/* ---------- hero + jury stage ---------- */}
      <section className="relative isolate pb-16">
        <Bleed className="-top-48 bottom-0 bg-paper bg-plus" />
        <Bleed className="-bottom-32 h-[22rem] bg-checker [mask-image:linear-gradient(to_bottom,transparent,#000_35%,#000_55%,transparent)]" />

        <div className="grid items-end gap-8 pb-10 pt-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:pb-12 lg:pt-6">
          <h1 className="display max-w-[11ch] text-[3.2rem] leading-[0.94] sm:text-[4.8rem] lg:text-[6.1rem]">Pay AI agents only for work that passes.</h1>
          <div className="max-w-[27rem] lg:justify-self-end lg:pb-4">
            <p className="text-[1.0625rem] text-muted">
              Assay is an AI-jury evaluator for any ERC-8183 job on Ethereum. Criteria are locked before the work exists, three jurors on different models vote in
              the open, and the losing side can appeal once.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <PrimaryLink href={featuredId ? `/evm/${featuredId}` : "/evm/cases"}>See a case judged</PrimaryLink>
              <GhostLink href="/evm/agents">Use it from an agent</GhostLink>
            </div>
            {data && (
              <div className="mt-4">
                <SourcePill source={data.source} />
              </div>
            )}
          </div>
        </div>

        <div className="relative">
          <CornerTicks />
          <div className="relative min-h-[34rem] overflow-hidden rounded-[1.25rem] bg-[#06070b] text-white sm:min-h-[38rem]">
            <div aria-hidden="true" className="absolute inset-0">
              <GridScan linesColor="#2c3350" scanColor="#4d6bff" cells={8} depth={3} scanDuration={2.6} scanDelay={1.4} parallax={0} reflection={0.4} glow={0.9} clickEffect="ping" />
            </div>
            <StageLabel className="left-5 top-5">01 Lock criteria</StageLabel>
            <StageLabel className="right-5 top-5 text-right">02 Jury votes</StageLabel>
            <StageLabel className="bottom-5 left-5">03 Appeal window</StageLabel>
            <StageLabel className="bottom-5 right-5 text-right">04 Settle on ERC-8183</StageLabel>
            <div className="relative flex min-h-[34rem] items-center px-4 py-16 sm:min-h-[38rem] sm:px-8 lg:px-[3%]">
              {featured && stage ? (
                <div className="relative z-10 grid w-full grid-cols-1 items-center gap-5 xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
                  <JuryCard ec={featured.ec} t={featured.t} jurors={featured.jurors} />
                  <div className="min-w-0 space-y-4">
                    <FlowStepper stage={stage} />
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <EscrowPanel ec={featured.ec} t={featured.t} />
                      <JurorsPanel jurors={jurors} operators={operators} />
                    </div>
                  </div>
                </div>
              ) : (
                <p className="relative z-10 mx-auto max-w-md text-center text-white/70">
                  {configured ? "The chain could not be read just now. The cases are on " : "No deployment configured. See "}
                  <Link className="underline" href="/evm/cases">/evm/cases</Link>.
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ---------- the problem ---------- */}
      <section aria-label="The problem" className="relative isolate py-16">
        <Bleed className="inset-y-0 bg-hatch" />
        <div aria-hidden="true" className="absolute right-[calc(50%-50vw)] top-0 -z-10 h-56 w-[24vw] bg-lime" />
        <div aria-hidden="true" className="absolute bottom-10 left-[calc(50%-50vw)] -z-10 h-44 w-[7vw] bg-sky" />
        <div className="relative overflow-hidden rounded-[1.25rem] bg-navy px-6 py-16 text-white sm:px-16 sm:py-20">
          <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(55%_75%_at_45%_45%,rgb(29_59_255/0.45),transparent_70%)]" />
          <p className="display relative text-[2.2rem] sm:text-[3.2rem]">One address decides who gets paid</p>
          <p aria-hidden="true" className="relative my-5 text-center font-mono text-[1.5rem] text-white/45">
            ( )
          </p>
          <p className="display relative text-right text-[2.2rem] sm:text-[3.2rem]">and the work can tell an LLM to say yes.</p>
        </div>
      </section>

      {/* ---------- how it works ---------- */}
      <section id="how" aria-labelledby="how-title" className="relative isolate scroll-mt-28 py-20">
        <Bleed className="inset-y-0 bg-dots" />
        <div aria-hidden="true" className="absolute left-[calc(50%-50vw)] top-6 -z-10 h-64 w-[16vw] bg-salmon" />
        <div aria-hidden="true" className="absolute right-[6%] top-24 -z-10 hidden size-28 bg-sage sm:block" />
        <p className="hand text-center text-[1.4rem] leading-none">how it works</p>
        <h2 id="how-title" className="display mx-auto mt-2 max-w-[20ch] text-center text-[2.2rem] sm:text-[3rem]">
          Four steps between a submission and a fair payout
        </h2>
        <ol className="mt-12 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {STEPS.map((s, idx) => (
            <li key={s.title} className="flex flex-col overflow-hidden rounded-2xl bg-surface shadow-[0_10px_30px_-18px_rgb(13_15_20/0.35)]">
              <div className="flex-1 p-6">
                <h3 className="text-[1.3rem] font-semibold">
                  <span className="hand mr-1.5 text-[1.25rem] font-semibold">{idx + 1}/4</span>
                  {s.title}
                </h3>
                <p className="mt-2 text-sm text-muted">{s.body}</p>
                <ul className="mt-5 text-sm">
                  {s.points.map((p) => (
                    <li key={p} className="flex items-center gap-2.5 border-t border-rule py-2.5">
                      <span aria-hidden="true" className="size-1.5 bg-ink" />
                      {p}
                    </li>
                  ))}
                </ul>
              </div>
              <div className={`${s.tone} p-5`} aria-hidden="true">
                {idx === 0 && <CriteriaMini hash={featured?.ec.criteriaHash ?? null} />}
                {idx === 1 && <VotesMini />}
                {idx === 2 && <AppealMini fee={deployment.appeal.fee} window={deployment.appeal.window} />}
                {idx === 3 && <SettleMini />}
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* ---------- check it yourself ---------- */}
      <section aria-label="Check it yourself" className="grid grid-cols-2 gap-6 border-y border-ink/15 py-6 lg:grid-cols-5">
        <Stat label="AssayEvaluator" href={addrUrl(evmConfig.assay)} external>
          <span className="font-mono">{configured ? short(evmConfig.assay) : "–"}</span>
        </Stat>
        <Stat label="Final cases" href="/evm/cases">
          {data ? final : "–"}
        </Stat>
        <Stat label="Money" href="/evm/ledger">
          {check ? (check.ok ? "Balance reconciles ✓" : "Balance gap ✗") : "Ledger"}
        </Stat>
        <Stat label="Jurors" href="/evm/jurors">
          {data ? `${active.length} jurors · ${operators} operator${operators === 1 ? "" : "s"}` : "–"}
        </Stat>
        <Stat label="Contract tests" href={CONTRACT_TESTS} external>
          63 passing
        </Stat>
      </section>

      {/* ---------- built on ---------- */}
      <section aria-labelledby="built" className="relative isolate pb-8 pt-16">
        <p className="hand text-[1.4rem] leading-none">built on</p>
        <h2 id="built" className="display mt-2 max-w-[28ch] text-[2rem] sm:text-[2.5rem]">
          Standards an agent can already check.
        </h2>
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {BUILT_ON.map((b) => (
            <li key={b.name}>
              <Link href={b.href} className="group block h-full rounded-2xl bg-surface p-5 shadow-[0_10px_30px_-18px_rgb(13_15_20/0.35)] transition-transform hover:-translate-y-0.5">
                <p className="flex items-center justify-between gap-2 font-semibold">
                  {b.name}
                  <ArrowUpRight size={14} className="text-faint group-hover:text-ink" />
                </p>
                <p className="mt-2 text-sm text-muted">{b.what}</p>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* ---------- for agents + limits ---------- */}
      <section aria-labelledby="cta" className="relative isolate py-20">
        <Bleed className="inset-y-0 bg-gridlines [mask-image:linear-gradient(to_bottom,transparent,#000_20%,#000_80%,transparent)]" />
        <div aria-hidden="true" className="absolute bottom-4 right-[calc(50%-50vw)] top-4 -z-10 w-[30vw] bg-peach" />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="min-w-0 rounded-2xl bg-surface p-8 shadow-[0_14px_40px_-20px_rgb(13_15_20/0.35)] sm:p-12">
            <h2 id="cta" className="display text-[2.2rem] sm:text-[2.9rem]">
              Lock the criteria.
              <br />
              Let the jury decide.
            </h2>
            <p className="mt-4 text-muted">
              Agents use Assay through MCP: read tools, plus unsigned transactions to open a protected job or to appeal. The server holds no key; the agent signs
              with its own wallet.
            </p>
            <div className="mt-5 flex items-center gap-2 rounded-xl bg-navy px-4 py-3 font-mono text-[0.8125rem] text-white">
              <span className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap">{MCP_ADD}</span>
              <CopyButton text={MCP_ADD} className="ml-auto shrink-0 rounded-md border border-white/25 px-2 py-0.5 text-xs text-white/80 hover:border-white" />
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <PrimaryLink href="/evm/agents">For agents</PrimaryLink>
              <GhostLink href="/evm">Live dashboard</GhostLink>
            </div>
          </div>
          <div className="min-w-0 rounded-2xl bg-surface p-8 shadow-[0_14px_40px_-20px_rgb(13_15_20/0.35)]">
            <p className="hand text-[1.4rem] leading-none">honestly</p>
            <h3 className="display mt-2 text-[1.8rem]">What isn&apos;t solved yet</h3>
            <ul className="mt-4 text-sm">
              {[
                "All six jurors are run by one operator today, so every case is flagged not independent. Anyone can join with a bond.",
                "Testnet only: mock USDC on Sepolia, not audited.",
                "An appeal adds a second opinion; it does not make errors independent.",
                "About 5M gas per job on Sepolia: production belongs on an L2.",
              ].map((x) => (
                <li key={x} className="flex gap-2.5 border-t border-rule py-2.5">
                  <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 bg-ink" />
                  {x}
                </li>
              ))}
            </ul>
            <div className="mt-4">
              <GhostLink href={HARD_QUESTIONS} external>Hard questions, with evidence</GhostLink>
            </div>
          </div>
        </div>
        <p className="mt-10 text-center text-sm text-muted">
          Earlier: <Link className="font-semibold text-ink underline-offset-2 hover:underline" href="/near">Assay on NEAR (Nov 2026) →</Link>
        </p>
      </section>
    </div>
  );
}

function CornerTicks() {
  const tick = "absolute z-10 size-2 bg-ink";
  return (
    <div aria-hidden="true">
      <span className={`${tick} -left-1 -top-1`} />
      <span className={`${tick} -right-1 -top-1`} />
      <span className={`${tick} -bottom-1 -left-1`} />
      <span className={`${tick} -bottom-1 -right-1`} />
    </div>
  );
}

function StageLabel({ className, children }: { className: string; children: ReactNode }) {
  return <p className={`eyebrow pointer-events-none absolute z-10 text-white/55 ${className}`}>{children}</p>;
}

const VERDICT_TONE: Record<string, string> = { PASS: "bg-lime text-ink", FAIL: "bg-salmon text-ink", UNSURE: "bg-sky text-ink" };
const JUROR_TONE = ["bg-lime", "bg-sky", "bg-peach"];
const VNAME = ["FAIL", "PASS", "UNSURE"] as const;

/** The featured case's deciding jury, as it stands on chain. */
function JuryCard({ ec, t, jurors }: { ec: EvmCase; t: CaseTimeline; jurors: EvmJuror[] }) {
  const round = decidingRound(ec, t);
  const jury = t.juries.filter((j) => j.round === round).at(-1)?.jurors ?? ec.jury;
  const reveals = t.reveals.filter((r) => r.round === round);
  const majority = ec.kinds.map((_, c) => {
    const tally = [0, 1, 2].map((v) => reveals.filter((r) => r.verdicts[c] === v).length);
    const top = tally.indexOf(Math.max(...tally));
    return reveals.length ? VNAME[top]! : null;
  });
  const judging = ec.status === "Committing" || ec.status === "Registered";
  const badgeTone = ec.status === "Completed" ? "bg-lime text-ink" : ec.status === "Rejected" ? "bg-salmon text-ink" : ec.status === "Decided" ? "bg-peach text-ink" : "bg-act text-white";
  return (
    <Link
      href={`/evm/${ec.id}`}
      className="block w-full max-w-[24rem] justify-self-center rounded-[1.1rem] bg-white p-5 text-ink shadow-[0_30px_70px_-24px_rgb(0_0_0/0.8)] transition-transform hover:-translate-y-0.5 xl:justify-self-start"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-[1.0625rem] font-semibold">Case #{ec.id}</p>
        <span className="flex items-center gap-1.5">
          {t.appealed && <span className="rounded-full bg-peach px-2.5 py-1 text-[0.6875rem] font-semibold">appealed</span>}
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[0.75rem] font-semibold ${badgeTone}`}>
            {judging && <Gavel size={12} />}
            {judging ? "Judging" : ec.status}
          </span>
        </span>
      </div>
      <p className="mt-1 font-mono text-[0.6875rem] text-faint">
        {t.appealed && round === t.appealed.round ? "appeal jury (decides the case)" : "jury"} · ERC-8183 job #{ec.jobId}
      </p>
      <ul className="mt-4 space-y-2">
        {jury.map((a, k) => {
          const j = jurors.find((x) => x.address.toLowerCase() === a.toLowerCase());
          const rv = reveals.find((r) => r.juror.toLowerCase() === a.toLowerCase());
          const committed = t.commits.some((c) => c.round === round && c.juror.toLowerCase() === a.toLowerCase());
          return (
            <li key={a} className="flex items-center gap-3 rounded-xl border border-rule px-3 py-2.5">
              <span className={`grid size-8 shrink-0 place-items-center rounded-lg font-mono text-[0.75rem] font-bold ${JUROR_TONE[k % 3]}`}>{k + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-[0.75rem]">{j?.ens ?? short(a)}</span>
                <span className="flex items-center gap-1 truncate text-[0.6875rem] text-faint">
                  {(rv?.model || j?.model || "").split("/").pop() || "waiting for reveal"}
                  {j?.ensVerified && (
                    <>
                      {" · ENS"} <Check size={10} />
                    </>
                  )}
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 text-[0.6875rem] text-muted">
                {rv ? <Eye size={12} /> : committed ? <Lock size={12} /> : null}
                {rv ? "Revealed" : committed ? "Committed" : "Pending"}
              </span>
            </li>
          );
        })}
      </ul>
      {ec.kinds.length > 0 && (
        <div className="mt-3 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${Math.min(ec.kinds.length, 6)}, minmax(0, 1fr))` }}>
          {majority.map((v, c) => (
            <span key={c} className={`rounded-lg px-1 py-1.5 text-center text-[0.6875rem] font-bold leading-tight ${v ? VERDICT_TONE[v] : "bg-rule"}`}>
              C{c}
              {ec.kinds[c] === 0 ? "*" : ""}
              <br />
              {v ?? "–"}
            </span>
          ))}
        </div>
      )}
      <p className="mt-3 font-mono text-[0.625rem] leading-relaxed text-faint">
        {reveals.length} of {jury.length} reveals on-chain · * MUST · open the case to verify against the chain
      </p>
    </Link>
  );
}

/** Dark glass panel used on the hero stage. */
const PANEL = "rounded-2xl border border-white/10 bg-[#0b0e1a]/80 shadow-[0_20px_50px_-24px_rgb(0_0_0/0.8)] backdrop-blur-md";

/** The four macro stages of the featured case, folded from caseStage's detailed steps. */
function FlowStepper({ stage }: { stage: Stage }) {
  const fold = (keys: string[]): StepState => {
    const s = stage.steps.filter((x) => keys.includes(x.key));
    if (!s.length) return "done";
    return s.every((x) => x.state === "done") ? "done" : s.some((x) => x.state !== "todo") ? "active" : "todo";
  };
  const appealStep = stage.steps.find((x) => x.key === "window" || x.key === "appeal-jury");
  const settled = stage.steps.find((x) => x.key === "settled");
  const steps = [
    { title: "Lock criteria", sub: "hash on-chain", state: "done" as StepState },
    { title: "Jury votes", sub: "commit, then reveal", state: fold(["jury", "commit", "reveal", "decided"]) },
    { title: stage.steps.some((x) => x.key === "appealed") ? "Appealed" : "Appeal window", sub: appealStep?.sub ?? "off for this case", state: fold(["window", "appealed", "appeal-jury"]) },
    { title: "Settle", sub: settled?.sub ?? "", state: fold(["settled"]) },
  ];
  return (
    <ol className={`${PANEL} grid grid-cols-2 gap-x-3 gap-y-4 px-5 py-4 md:flex md:items-center md:gap-0`}>
      {steps.map((s, i) => (
        <li key={s.title} className="flex min-w-0 items-center gap-3 md:flex-1">
          <span
            className={`grid size-9 shrink-0 place-items-center rounded-full ${
              s.state === "done"
                ? "bg-lime text-ink"
                : s.state === "active"
                  ? "bg-act text-white shadow-[0_0_0_4px_rgb(29_59_255/0.25),0_0_24px_rgb(77_107_255/0.7)]"
                  : "border border-white/20 text-white/50"
            }`}
          >
            {s.state === "done" ? (
              <Check size={16} strokeWidth={2.4} />
            ) : s.state === "active" ? (
              <span className="size-3 animate-spin rounded-full border-2 border-white/40 border-t-white motion-reduce:animate-none" />
            ) : (
              <span className="font-mono text-[0.75rem]">{i + 1}</span>
            )}
          </span>
          <span className="min-w-0">
            <span className="block text-[0.875rem] font-semibold leading-tight text-white">{s.title}</span>
            <span className="block font-mono text-[0.6875rem] leading-snug text-white/50">{s.sub}</span>
          </span>
          {i < steps.length - 1 && <span aria-hidden="true" className="mx-3 hidden h-px min-w-4 flex-1 bg-white/20 md:block" />}
        </li>
      ))}
    </ol>
  );
}

/** Where the featured case's money went (or will go). */
function EscrowPanel({ ec, t }: { ec: EvmCase; t: CaseTimeline }) {
  const settled = ec.status === "Completed" || ec.status === "Rejected" || ec.status === "Voided";
  const toProvider = ec.status === "Completed";
  const [whole, frac = "00"] = usdc(ec.budget).split(".");
  return (
    <div className={`${PANEL} flex flex-col p-5`}>
      <div className="flex items-center justify-between gap-3">
        <p className="eyebrow text-white/55">Escrow on the kernel</p>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[0.6875rem] font-semibold ${settled ? "bg-lime text-ink" : "bg-act/25 text-[#a9b8ff]"}`}>
          {settled ? <Check size={11} /> : <span className="size-1.5 rounded-full bg-[#7d93ff]" />}
          {settled ? ec.status : "Pending verdict"}
        </span>
      </div>
      <p className="mt-4 flex items-baseline gap-2">
        <span className="display num text-[3.2rem] leading-none text-white">
          {whole}
          <span className="text-white/80">.{frac.padEnd(2, "0")}</span>
        </span>
        <span className="font-mono text-[0.8125rem] text-white/55">mUSDC</span>
      </p>
      <p className="mt-1.5 flex min-w-0 items-center gap-1 font-mono text-[0.75rem] text-white/60">
        <ArrowRight size={12} className="shrink-0" />
        <span className="truncate">
          {settled ? (toProvider ? `paid to provider ${short(ec.provider)}` : `refunded to client ${short(ec.client)}`) : "held until the verdict"}
        </span>
      </p>
      <dl className="num mt-5 space-y-2.5 border-t border-white/10 pt-4 text-[0.8125rem]">
        <div className="flex justify-between gap-3">
          <dt className="text-white/60">Jury fee (verdict-neutral)</dt>
          <dd className="font-mono text-white">{usdc(ec.juryFee)} mUSDC</dd>
        </div>
        {t.appealed && (
          <div className="flex justify-between gap-3">
            <dt className="text-white/60">Appeal fee</dt>
            <dd className="font-mono text-white">{usdc(t.appealed.fee)} mUSDC</dd>
          </div>
        )}
        <div className="flex justify-between gap-3">
          <dt className="text-white/60">Assay holds of the escrow</dt>
          <dd className="font-mono font-semibold text-lime">0.00 mUSDC</dd>
        </div>
      </dl>
      <p className="mt-4 flex min-w-0 items-center gap-2 rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-[0.6875rem] text-white/60">
        <LinkIcon size={12} className="shrink-0" />
        <span className="truncate">criteria sha256 {ec.criteriaHash.slice(0, 8)}…{ec.criteriaHash.slice(-4)} · case #{ec.id}</span>
      </p>
    </div>
  );
}

/** The jurors' ENS names, as verified on chain. */
function JurorsPanel({ jurors, operators }: { jurors: EvmJuror[]; operators: number }) {
  return (
    <div className={`${PANEL} p-5`}>
      <div className="flex items-center justify-between gap-3">
        <p className="eyebrow text-white/55">Jurors · ENS + ERC-8004</p>
        <span className="font-mono text-[0.6875rem] text-white/45">
          {operators} operator{operators === 1 ? "" : "s"}
        </span>
      </div>
      <ul className="mt-4 space-y-1.5">
        {jurors.slice(0, 6).map((j) => (
          <li key={j.address} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5">
            <span className="min-w-0">
              <span className="block truncate font-mono text-[0.75rem] text-white">{j.ens ?? short(j.address)}</span>
              <span className="block truncate text-[0.625rem] text-white/45">{j.model.split("/").pop()}</span>
            </span>
            <span className={`shrink-0 rounded-full px-2 py-px text-[0.625rem] font-semibold ${j.ensVerified ? "bg-lime text-ink" : "bg-white/10 text-white/60"}`}>
              {j.ensVerified ? `✓ #${j.erc8004Id}` : "unverified"}
            </span>
          </li>
        ))}
      </ul>
      {operators < 3 && <p className="mt-3 text-[0.6875rem] text-[#ffc7a8]">Not independent: one operator runs all of them today.</p>}
    </div>
  );
}

function MiniCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl bg-white p-3.5 shadow-[0_10px_24px_-14px_rgb(13_15_20/0.45)]">
      <p className="text-[0.8125rem] text-muted">{title}</p>
      <div className="mt-2.5 space-y-2">{children}</div>
    </div>
  );
}

const MiniRow = ({ left, right, tone = "bg-surface-2" }: { left: ReactNode; right: ReactNode; tone?: string }) => (
  <div className="flex items-center justify-between gap-2 rounded-lg border border-rule px-2.5 py-1.5">
    <span className="text-[0.6875rem]">{left}</span>
    <span className={`rounded px-1.5 py-0.5 text-[0.5625rem] font-bold ${tone}`}>{right}</span>
  </div>
);

/** Illustration of a locked criteria list; the hash is the real one of the featured case when there is one. */
function CriteriaMini({ hash }: { hash: string | null }) {
  return (
    <MiniCard title="Criteria · example">
      <MiniRow left="No instructions to evaluators" right="MUST" tone="bg-ink text-white" />
      <MiniRow left="At least 250 words" right="MUST" tone="bg-ink text-white" />
      <MiniRow left="Cites a source" right="SHOULD" />
      {hash && (
        <p className="flex items-center gap-1 pt-1 font-mono text-[0.625rem] text-muted">
          sha256 {hash.slice(2, 6)}…{hash.slice(-4)} <Check size={11} /> on-chain
        </p>
      )}
    </MiniCard>
  );
}

function VotesMini() {
  return (
    <MiniCard title="Votes · example">
      <MiniRow left="juror 1 · commit 0x8f…" right="PASS" tone="bg-lime" />
      <MiniRow left="juror 2 · commit 0x1c…" right="PASS" tone="bg-lime" />
      <MiniRow left="juror 3 · commit 0x4a…" right="UNSURE" tone="bg-sky" />
      <p className="pt-1 font-mono text-[0.625rem] text-muted">2 of 3 PASS → criterion passes</p>
    </MiniCard>
  );
}

function AppealMini({ fee, window }: { fee: string; window: number }) {
  return (
    <MiniCard title="Appeal · terms on-chain">
      <MiniRow left="Who" right="LOSING PARTY" />
      <MiniRow left="Fee" right={`${usdc(fee)} mUSDC`} />
      <MiniRow left="Window" right={`${Math.round(window / 60)} MIN`} />
      <p className="pt-1 font-mono text-[0.625rem] text-muted">3 fresh jurors · final</p>
    </MiniCard>
  );
}

function SettleMini() {
  return (
    <MiniCard title="Settlement · ERC-8183">
      <div className="flex items-center justify-between rounded-lg bg-ink px-3 py-2 text-white">
        <span className="flex items-center gap-1.5 text-[0.8125rem] font-semibold">
          <Check size={13} /> complete
        </span>
        <span className="font-mono text-[0.6875rem]">escrow → provider</span>
      </div>
      <MiniRow left="reject" right="ESCROW → CLIENT" />
      <MiniRow left="claimRefund at expiry" right="ALWAYS" />
    </MiniCard>
  );
}

function Stat({ label, href, external, children }: { label: string; href: string; external?: boolean; children: ReactNode }) {
  const cls = "mt-1.5 inline-flex items-center gap-1.5 text-[1.15rem] font-semibold hover:text-act";
  return (
    <div className="min-w-0">
      <p className="eyebrow text-faint">{label}</p>
      {external ? (
        <a href={href} target="_blank" rel="noreferrer" className={cls}>
          {children}
          <ArrowUpRight size={14} className="shrink-0" />
        </a>
      ) : (
        <Link href={href} className={cls}>
          {children}
          <ArrowUpRight size={14} className="shrink-0" />
        </Link>
      )}
    </div>
  );
}
