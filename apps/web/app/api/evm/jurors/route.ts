/**
 * GET /api/evm/jurors?minAgreement=80&activeOnly=1 — jurors on AssayEvaluator as JSON, for agents choosing whether to
 * trust the jury (PLAN §10 A7). minAgreement is a percentage of past votes that matched the majority; jurors with no
 * votes yet are kept unless minVotes is set. Same data as /evm, same live-then-snapshot fallback.
 */
import { NextResponse } from "next/server";
import { evmConfig, evmConfigured } from "@/lib/evm";
import { loadOverview } from "@/lib/evm-data";

export const revalidate = 15;

export async function GET(req: Request) {
  if (!evmConfigured()) return NextResponse.json({ error: "no EVM deployment configured" }, { status: 503 });
  const q = new URL(req.url).searchParams;
  const minAgreement = Number(q.get("minAgreement") ?? 0);
  const minVotes = Number(q.get("minVotes") ?? 0);
  const activeOnly = q.get("activeOnly") === "1" || q.get("activeOnly") === "true";
  const { jurors, source } = await loadOverview();
  const rows = jurors
    .map((j) => ({ ...j, agreementPct: j.votes ? Math.round((1000 * j.agreements) / j.votes) / 10 : null }))
    .filter((j) => (!activeOnly || j.active) && j.votes >= minVotes && (j.agreementPct === null || j.agreementPct >= minAgreement));
  const operators = new Set(jurors.filter((j) => j.active).map((j) => j.operator.toLowerCase())).size;
  return NextResponse.json({
    chainId: evmConfig.chainId,
    assay: evmConfig.assay,
    source,
    activeOperators: operators,
    note: "operator = the address that registered the juror; self-declared, not Sybil-resistant",
    jurors: rows,
  });
}
