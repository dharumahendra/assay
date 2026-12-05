/**
 * Server-side reads for the /evm pages with a fallback (PLAN §10 K8): read the chain live; if the public RPC fails or is
 * too slow, show the committed snapshot (lib/evm-snapshot.json, written by scripts/evm-snapshot.ts) and say so on the
 * page. The snapshot is used only when it belongs to the configured deployment. "Verify against chain" always reads live.
 */
import type { Address } from "viem";
import snapshotJson from "./evm-snapshot.json";
import { readLedger, reconcile } from "./ledger";
import { evmClient, evmConfig, listCases, readCase, readJuror, readJurors, readTimeline, type CaseTimeline, type EvmCase, type EvmJuror } from "./evm";

export type Source = { kind: "live" } | { kind: "snapshot"; block: number; takenAt: string };

interface Snapshot {
  chainId: number;
  assay: string;
  block: number;
  takenAt: string;
  cases: EvmCase[];
  jurors: EvmJuror[];
  timelines: Record<string, CaseTimeline>;
}
const snapshot = snapshotJson as unknown as Snapshot;
const snapshotUsable = () =>
  snapshot.chainId === evmConfig.chainId && snapshot.assay.toLowerCase() === evmConfig.assay.toLowerCase();
const snapSource = (): Source => ({ kind: "snapshot", block: snapshot.block, takenAt: snapshot.takenAt });

const LIVE_TIMEOUT_MS = 20_000;
async function live<T>(f: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([f(), new Promise<never>((_, rej) => (timer = setTimeout(() => rej(new Error("RPC timeout")), LIVE_TIMEOUT_MS)))]);
  } finally {
    clearTimeout(timer);
  }
}

type Overview = { cases: EvmCase[]; jurors: EvmJuror[]; source: Source };
type CaseView = { ec: EvmCase; t: CaseTimeline; jurors: EvmJuror[]; source: Source };

/**
 * Live reads only; they throw when the RPC fails. The cached loaders (evm-cached.ts) cache these and fall back outside
 * the cache, so one failed read shows the snapshot for that request only instead of for the whole cache period.
 */
export async function liveOverview(): Promise<Overview> {
  const c = evmClient();
  const [cases, jurors] = await live(() => Promise.all([listCases(c), readJurors(c)]));
  return { cases, jurors, source: { kind: "live" } };
}

/** null: no such case. */
export async function liveCase(id: number): Promise<CaseView | null> {
  const c = evmClient();
  return live(async () => {
    const ec = await readCase(c, id);
    if (!ec) return null;
    const t = await readTimeline(c, ec);
    // every juror who sat in any round (first jury, restart, appeal)
    const seated = [...new Set([...t.juries.flatMap((j) => j.jurors), ...ec.jury].map((a) => a.toLowerCase()))] as Address[];
    const jurors = await Promise.all(seated.map((a) => readJuror(c, a)));
    return { ec, t, jurors, source: { kind: "live" } as Source };
  });
}

/** The snapshot's view, or rethrows the live error when the snapshot cannot stand in. */
export function snapshotOverview(e: unknown): Overview {
  if (!snapshotUsable()) throw e;
  return { cases: snapshot.cases, jurors: snapshot.jurors, source: snapSource() };
}

export function snapshotCase(id: number, e: unknown): CaseView {
  const ec = snapshotUsable() ? snapshot.cases.find((x) => x.id === id) : undefined;
  const t = snapshot.timelines[String(id)];
  if (!ec || !t) throw e;
  const jurors = [...new Set([...t.juries.flatMap((j) => j.jurors), ...ec.jury].map((a) => a.toLowerCase()))]
    .map((a) => snapshot.jurors.find((j) => j.address.toLowerCase() === a.toLowerCase()))
    .filter((j): j is EvmJuror => !!j);
  return { ec, t, jurors, source: snapSource() };
}

export async function loadOverview(): Promise<Overview> {
  try {
    return await liveOverview();
  } catch (e) {
    return snapshotOverview(e);
  }
}

/** null: no such case (live), or not in the snapshot when live failed. */
export async function loadCase(id: number): Promise<CaseView | null> {
  try {
    return await liveCase(id);
  } catch (e) {
    return snapshotCase(id, e);
  }
}

/**
 * Ledger and reconciliation (PRD-v2 F3). Live only: a balance check against a stale snapshot would prove nothing.
 * Every value is JSON-safe (balance as a decimal string): unstable_cache serializes the result, and a bigint makes it
 * throw and take the server process down with it.
 */
export async function loadLedger() {
  const c = evmClient();
  return live(async () => {
    const [{ entries, balance }, cases, jurors] = await Promise.all([readLedger(c), listCases(c, 1000), readJurors(c)]);
    return { entries, balance: String(balance), cases, jurors, check: reconcile(entries, cases, jurors, balance) };
  });
}
