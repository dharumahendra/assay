/**
 * The criteria text of a case (PRD-UI U4d), shown only when its sha256 equals the hash locked on-chain. Server only.
 *
 * Tried in order: the case's criteriaURI (https only), the public Assay API's content-addressed blob store, then a
 * document committed in this repo whose hash is known. The showcase cases were registered with a localhost URI (the
 * requester ran its own API), so their text comes from the repo file eval/cases/j1-economics-V1/criteria.json, whose
 * bytes hash to the on-chain criteriaHash; the page says where the text came from.
 */
import { createHash } from "node:crypto";

export interface CriterionText {
  id: string;
  kind: string;
  method: string;
  text: string;
}
export interface CriteriaDocView {
  criteria: CriterionText[];
  /** where the bytes came from, shown on the page */
  from: string;
  /** a page a person can open to read the same document */
  url: string;
}

const RAW = "https://raw.githubusercontent.com/dharumahendra/assay/main";
const BLOB = "https://github.com/dharumahendra/assay/blob/main";
/** sha256 (no 0x) → repo path, for criteria documents of on-chain cases that are committed here */
const KNOWN: Record<string, string> = {
  "1079b902440685f4f42d08a053b2591f7803c09660bd79bb497c9cf949d47308": "eval/cases/j1-economics-V1/criteria.json",
};
const MAX = 64_000;

async function fetchVerified(url: string, sha: string): Promise<CriterionText[] | null> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000), next: { revalidate: 3600 } });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX || createHash("sha256").update(buf).digest("hex") !== sha) return null;
    const doc = JSON.parse(buf.toString("utf8")) as { criteria?: Partial<CriterionText>[] };
    if (!Array.isArray(doc.criteria)) return null;
    return doc.criteria.map((c, i) => ({ id: String(c.id ?? `C${i}`), kind: String(c.kind ?? ""), method: String(c.method ?? ""), text: String(c.text ?? "") }));
  } catch {
    return null;
  }
}

export async function loadCriteriaDoc(uri: string, criteriaHash: string): Promise<CriteriaDocView | null> {
  const sha = criteriaHash.replace(/^0x/, "").toLowerCase();
  const tries: [string, string, string][] = [];
  if (uri.startsWith("https://")) tries.push([uri, "the case's criteria URI", uri]);
  const api = process.env.API_URL;
  if (api?.startsWith("https://")) {
    const u = `${api.replace(/\/$/, "")}/api/blobs/${sha}`;
    tries.push([u, "the Assay API blob store", u]);
  }
  if (KNOWN[sha]) tries.push([`${RAW}/${KNOWN[sha]}`, KNOWN[sha], `${BLOB}/${KNOWN[sha]}`]);
  for (const [fetchUrl, from, url] of tries) {
    const criteria = await fetchVerified(fetchUrl, sha);
    if (criteria) return { criteria, from, url };
  }
  return null;
}
