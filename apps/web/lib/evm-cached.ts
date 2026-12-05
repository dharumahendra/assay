/**
 * Cached reads for the Ethereum pages. The root layout is force-dynamic, so without this every visit would read the
 * chain again through a public RPC (4-14 s for the landing). Only live results are kept, for a few seconds, in Next's
 * data cache. When a live read fails, that request shows the committed snapshot, which is not cached, so the next
 * request tries the chain again. "Verify against chain" never goes through here.
 * Kept apart from evm-data.ts so scripts outside Next can still import that file.
 */
import { unstable_cache } from "next/cache";
import { liveCase, liveOverview, loadLedger, snapshotCase, snapshotOverview } from "./evm-data";

// v4: earlier keys could hold a snapshot fallback
const overviewLive = unstable_cache(liveOverview, ["evm-overview-v4"], { revalidate: 30 });
const caseLive = unstable_cache(liveCase, ["evm-case-v4"], { revalidate: 15 });

const why = (e: unknown) => (e instanceof Error ? (e.message.split("\n")[0] ?? "").slice(0, 200) : String(e));

export async function overviewCached() {
  try {
    return await overviewLive();
  } catch (e) {
    console.warn(`evm overview: live read failed, showing the snapshot (${why(e)})`);
    return snapshotOverview(e);
  }
}

export async function caseCached(id: number) {
  try {
    return await caseLive(id);
  } catch (e) {
    console.warn(`evm case ${id}: live read failed, showing the snapshot (${why(e)})`);
    return snapshotCase(id, e);
  }
}

export const ledgerCached = unstable_cache(loadLedger, ["evm-ledger-v4"], { revalidate: 30 });
