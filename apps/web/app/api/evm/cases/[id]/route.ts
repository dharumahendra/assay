/**
 * GET /api/evm/cases/:id — one case as JSON for agents (PLAN §10 A7): status, per-juror reveals, the majority, and the
 * reasonHash recomputed from the public reveals next to the one the kernel recorded, so a caller can check the
 * settlement without trusting this server (recompute it from the same events to be sure).
 */
import { NextResponse } from "next/server";
import { evmConfig, evmConfigured, recomputeVerdict } from "@/lib/evm";
import { loadCase } from "@/lib/evm-data";

export const revalidate = 10;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!evmConfigured()) return NextResponse.json({ error: "no EVM deployment configured" }, { status: 503 });
  if (!/^\d{1,9}$/.test(id)) return NextResponse.json({ error: "bad case id" }, { status: 400 });
  const data = await loadCase(Number(id));
  if (!data) return NextResponse.json({ error: "case not found" }, { status: 404 });
  const { ec, t, jurors, source } = data;
  const v = recomputeVerdict(ec, t);
  return NextResponse.json({
    chainId: evmConfig.chainId,
    assay: evmConfig.assay,
    source,
    case: ec,
    jurors: jurors.map((j) => ({ address: j.address, ens: j.ens, ensVerified: j.ensVerified, operator: j.operator, model: j.model })),
    timeline: t,
    check: {
      majority: v.result,
      expectedOutcome: v.expected,
      recomputedReasonHash: v.reasonHash,
      kernel: t.kernelReason,
      matches: t.kernelReason ? t.kernelReason.kind === v.expected && t.kernelReason.reason.toLowerCase() === v.reasonHash.toLowerCase() : null,
    },
  });
}
