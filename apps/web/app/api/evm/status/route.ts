/**
 * GET /api/evm/status — is Assay on Ethereum working right now (PRD-v2 F4)? { level: ok|warn|fail, checks[] }.
 * HTTP 200 for ok and warn, 503 for fail, so an uptime monitor can watch this URL as it is.
 */
import { NextResponse } from "next/server";
import { evmClient, evmConfigured } from "@/lib/evm";
import { readStatus } from "@/lib/status";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!evmConfigured()) return NextResponse.json({ level: "fail", error: "no EVM deployment configured" }, { status: 503 });
  const s = await readStatus(evmClient());
  return NextResponse.json(s, { status: s.level === "fail" ? 503 : 200 });
}
