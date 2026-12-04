/**
 * Server-side reads for the /evm pages with a fallback (PLAN §10 K8): read the chain live; if the public RPC fails or is
 * too slow, show the committed snapshot (lib/evm-snapshot.json, written by scripts/evm-snapshot.ts) and say so on the
 * page. The snapshot is used only when it belongs to the configured deployment. "Verify against chain" always reads live.
 */
import snapshotJson from "./evm-snapshot.json";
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

export async function loadOverview(): Promise<{ cases: EvmCase[]; jurors: EvmJuror[]; source: Source }> {
  try {
    const c = evmClient();
    const [cases, jurors] = await live(() => Promise.all([listCases(c), readJurors(c)]));
    return { cases, jurors, source: { kind: "live" } };
  } catch (e) {
    if (!snapshotUsable()) throw e;
    return { cases: snapshot.cases, jurors: snapshot.jurors, source: snapSource() };
  }
}

/** null: no such case (live), or not in the snapshot when live failed. */
export async function loadCase(id: number): Promise<{ ec: EvmCase; t: CaseTimeline; jurors: EvmJuror[]; source: Source } | null> {
  try {
    const c = evmClient();
    return await live(async () => {
      const ec = await readCase(c, id);
      if (!ec) return null;
      const [t, jurors] = await Promise.all([readTimeline(c, ec), Promise.all(ec.jury.map((a) => readJuror(c, a)))]);
      return { ec, t, jurors, source: { kind: "live" } as Source };
    });
  } catch (e) {
    const ec = snapshotUsable() ? snapshot.cases.find((x) => x.id === id) : undefined;
    const t = snapshot.timelines[String(id)];
    if (!ec || !t) throw e;
    const jurors = ec.jury
      .map((a) => snapshot.jurors.find((j) => j.address.toLowerCase() === a.toLowerCase()))
      .filter((j): j is EvmJuror => !!j);
    return { ec, t, jurors, source: snapSource() };
  }
}
