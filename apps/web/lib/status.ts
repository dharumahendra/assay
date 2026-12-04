/**
 * /evm/status and /api/evm/status (PRD-v2 F4): is Assay on Ethereum working right now? Each check says what it read and
 * whether that is fine. assess() is pure (status.test.ts); readStatus() does the reads.
 */
import { assayEvaluatorAbi } from "@juri/shared/evm";
import type { PublicClient } from "viem";
import { evmConfig, listCases, readJurors, type EvmCase } from "./evm";
import deployment from "./evm-deployment.json";
import { readLedger, reconcile } from "./ledger";
import snapshot from "./evm-snapshot.json";

export type Level = "ok" | "warn" | "fail";
export interface Check {
  id: string;
  label: string;
  level: Level;
  detail: string;
}

/** A keeper (the hosted runner, or anyone) should finalize or settle within this many seconds of it becoming possible. */
export const KEEPER_GRACE_S = 15 * 60;

/** Cases someone could move forward now, with how long they have been waiting. */
export function overdue(cases: Pick<EvmCase, "id" | "status" | "revealDeadline" | "appeal">[], now: number) {
  const out: { id: number; action: "finalize" | "settle"; since: number }[] = [];
  for (const c of cases) {
    if (c.status === "Committing" && c.revealDeadline && now > c.revealDeadline) out.push({ id: c.id, action: "finalize", since: now - c.revealDeadline });
    if (c.status === "Decided" && c.appeal?.deadline && now > c.appeal.deadline) out.push({ id: c.id, action: "settle", since: now - c.appeal.deadline });
  }
  return out;
}

export interface StatusInput {
  now: number;
  block: { number: number; timestamp: number } | null;
  codeAt: { assay: boolean; kernel: boolean };
  appealTerms: { fee: string; window: number } | null;
  jurors: { active: boolean; operator: string; ensVerified: boolean }[];
  cases: Pick<EvmCase, "id" | "status" | "revealDeadline" | "appeal">[];
  ensEvaluator: string | null;
  ensMcp: string | null;
  ledgerOk: boolean | null;
  /** ETH each active juror holds for gas (wei, as a string) */
  jurorGas: { address: string; wei: string }[];
  /** the Assay API (criteria compile, blobs, skill.md): null when not configured */
  api: { ok: boolean; detail: string } | null;
  /** seconds since the committed fallback snapshot was taken, and whether it belongs to this deployment */
  snapshot: { ageS: number; usable: boolean };
}

/** Below this a juror may not afford its next commit + reveal on Sepolia (~0.6M gas at a few gwei, with margin). */
export const MIN_JUROR_GAS_WEI = 2_000_000_000_000_000n; // 0.002 ETH

export function assess(s: StatusInput): { level: Level; checks: Check[] } {
  const checks: Check[] = [];
  const add = (id: string, label: string, level: Level, detail: string) => checks.push({ id, label, level, detail });

  if (!s.block) add("rpc", "Public RPC", "fail", "no answer from the RPC");
  else {
    const age = s.now - s.block.timestamp;
    add("rpc", "Public RPC", age < 120 ? "ok" : "warn", `block ${s.block.number}, ${age}s old`);
  }
  add("contracts", "Contracts deployed", s.codeAt.assay && s.codeAt.kernel ? "ok" : "fail", `AssayEvaluator ${s.codeAt.assay ? "has code" : "NO CODE"} · kernel ${s.codeAt.kernel ? "has code" : "NO CODE"}`);

  const expected = deployment.chainId === evmConfig.chainId ? deployment.appeal : null;
  if (!s.appealTerms) add("appeal", "Appeal terms", "warn", "could not read appealTerms()");
  else {
    const same = !expected || (expected.fee === s.appealTerms.fee && expected.window === s.appealTerms.window);
    const on = s.appealTerms.window > 0;
    add("appeal", "Appeal terms", on && same ? "ok" : "warn", `${on ? `fee ${Number(s.appealTerms.fee) / 1e6} mUSDC, window ${s.appealTerms.window / 60} min` : "appeals off"}${same ? "" : " (differs from the deployment file)"}`);
  }

  const active = s.jurors.filter((j) => j.active);
  const operators = new Set(active.map((j) => j.operator.toLowerCase())).size;
  // three for a jury, three more who did not sit so an appeal can be heard
  add("jurors", "Active jurors", active.length >= 6 ? "ok" : active.length >= 3 ? "warn" : "fail", `${active.length} active (3 judge, 3 more needed for an appeal) · ${operators} operator${operators === 1 ? "" : "s"}`);
  const named = active.filter((j) => j.ensVerified).length;
  add("ens-jurors", "Juror ENS names verified", named === active.length ? "ok" : "warn", `${named} of ${active.length}: reverse + forward + ENSIP-25`);

  const ensOk = !!s.ensEvaluator && s.ensEvaluator.toLowerCase() === `eip155:${evmConfig.chainId}:${evmConfig.assay}`.toLowerCase();
  add("ens-evaluator", "assayjury.eth points here", ensOk ? "ok" : "warn", s.ensEvaluator ? `assay.evaluator = ${s.ensEvaluator}` : "assay.evaluator not set");
  add("ens-mcp", "MCP endpoint on ENS", s.ensMcp ? "ok" : "warn", s.ensMcp ? `agent-endpoint[mcp] = ${s.ensMcp}` : "agent-endpoint[mcp] not set");

  const late = overdue(s.cases, s.now);
  const stuck = late.filter((x) => x.since > KEEPER_GRACE_S);
  add(
    "keeper",
    "Keeper",
    stuck.length ? "warn" : "ok",
    late.length
      ? late.map((x) => `case #${x.id} can ${x.action} (${Math.round(x.since / 60)} min)`).join(" · ") + (stuck.length ? ": anyone may call it" : "")
      : "nothing waiting to be finalized or settled",
  );
  const low = s.jurorGas.filter((g) => BigInt(g.wei) < MIN_JUROR_GAS_WEI);
  add(
    "juror-gas",
    "Juror gas",
    low.length ? "warn" : "ok",
    low.length ? `${low.length} juror${low.length === 1 ? "" : "s"} below 0.002 ETH: ${low.map((g) => `${g.address.slice(0, 6)}… ${(Number(g.wei) / 1e18).toFixed(4)}`).join(", ")}` : `${s.jurorGas.length} active jurors hold at least 0.002 ETH`,
  );
  if (s.api) add("api", "Assay API", s.api.ok ? "ok" : "warn", s.api.detail);
  add(
    "snapshot",
    "Fallback snapshot",
    s.snapshot.usable ? (s.snapshot.ageS < 7 * 86400 ? "ok" : "warn") : "warn",
    `${s.snapshot.usable ? "matches this deployment" : "belongs to another deployment (pages show an error instead of stale data)"}, taken ${Math.round(s.snapshot.ageS / 3600)} h ago`,
  );
  if (s.ledgerOk !== null) add("ledger", "Balance reconciles", s.ledgerOk ? "ok" : "fail", s.ledgerOk ? "bonds + fees owed + fees held = balance" : "balance differs from what is owed: see /evm/ledger");

  const level: Level = checks.some((c) => c.level === "fail") ? "fail" : checks.some((c) => c.level === "warn") ? "warn" : "ok";
  return { level, checks };
}

export async function readStatus(c: PublicClient) {
  const now = Math.floor(Date.now() / 1000);
  const safe = <T,>(p: Promise<T>) => p.catch(() => null);
  const [block, codeA, codeK, terms, jurors, cases, ensEvaluator, ensMcp, ledger] = await Promise.all([
    safe(c.getBlock()),
    safe(c.getCode({ address: evmConfig.assay })),
    safe(c.getCode({ address: evmConfig.kernel })),
    safe(c.readContract({ address: evmConfig.assay, abi: assayEvaluatorAbi, functionName: "appealTerms" }) as Promise<readonly [bigint, number]>),
    safe(readJurors(c)),
    safe(listCases(c, 1000)),
    safe(c.getEnsText({ name: "assayjury.eth", key: "assay.evaluator" })),
    safe(c.getEnsText({ name: "assayjury.eth", key: "agent-endpoint[mcp]" })),
    safe(readLedger(c)),
  ]);
  const active = (jurors ?? []).filter((j) => j.active);
  const gas = await Promise.all(active.map(async (j) => ({ address: j.address, wei: String((await safe(c.getBalance({ address: j.address }))) ?? 0n) })));
  const apiUrl = process.env.API_URL;
  const api = apiUrl ? await readApi(apiUrl) : null;
  const input: StatusInput = {
    now,
    block: block ? { number: Number(block.number), timestamp: Number(block.timestamp) } : null,
    codeAt: { assay: !!codeA && codeA !== "0x", kernel: !!codeK && codeK !== "0x" },
    appealTerms: terms ? { fee: String(terms[0]), window: Number(terms[1]) } : null,
    jurors: jurors ?? [],
    cases: cases ?? [],
    ensEvaluator: ensEvaluator ?? null,
    ensMcp: ensMcp ?? null,
    ledgerOk: ledger && jurors && cases ? reconcile(ledger.entries, cases, jurors, ledger.balance).ok : null,
    jurorGas: gas,
    api,
    snapshot: {
      ageS: now - Math.floor(Date.parse(snapshot.takenAt) / 1000),
      usable: snapshot.chainId === evmConfig.chainId && snapshot.assay.toLowerCase() === evmConfig.assay.toLowerCase(),
    },
  };
  return { at: new Date(now * 1000).toISOString(), chainId: evmConfig.chainId, assay: evmConfig.assay, ...assess(input) };
}

async function readApi(base: string): Promise<{ ok: boolean; detail: string }> {
  const t0 = Date.now();
  try {
    const r = await fetch(`${base.replace(/\/$/, "")}/api/health`, { signal: AbortSignal.timeout(8000), cache: "no-store" });
    const body = (await r.json().catch(() => ({}))) as { status?: string };
    return { ok: r.ok, detail: `/api/health ${r.status}${body.status ? ` (${body.status})` : ""}, ${Date.now() - t0} ms` };
  } catch (e) {
    return { ok: false, detail: `/api/health unreachable: ${(e as Error).message}` };
  }
}