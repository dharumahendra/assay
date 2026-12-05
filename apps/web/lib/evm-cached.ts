/**
 * Cached reads for the Ethereum pages. The root layout is force-dynamic, so without this every visit would read the
 * chain again through a public RPC (4–14 s for the landing). Results are kept for a few seconds in Next's data cache;
 * errors are not cached, so a failed read falls back as before. "Verify against chain" never goes through here.
 * Kept apart from evm-data.ts so scripts outside Next can still import that file.
 */
import { unstable_cache } from "next/cache";
import { loadCase, loadLedger, loadOverview } from "./evm-data";

// v3: new keys so entries filled while the ledger result still held a bigint are not served again
export const overviewCached = unstable_cache(loadOverview, ["evm-overview-v3"], { revalidate: 30 });
export const caseCached = unstable_cache(loadCase, ["evm-case-v3"], { revalidate: 15 });
export const ledgerCached = unstable_cache(loadLedger, ["evm-ledger-v3"], { revalidate: 30 });
