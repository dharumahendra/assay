/**
 * POST /api/mcp — the Assay MCP server (lib/mcp.ts) over Streamable HTTP, stateless: one JSON-RPC message (or a batch)
 * per POST, a JSON response. GET returns 405 (no server-initiated stream). Holds no key; reads public chain state.
 *
 * Claude Code:  claude mcp add --transport http assay https://<site>/api/mcp
 */
import { NextResponse } from "next/server";
import { assayEvaluatorAbi } from "@juri/shared/evm";
import deployment from "@/lib/evm-deployment.json";
import { evmClient, evmConfig, evmConfigured, readJurors, recomputeVerdict } from "@/lib/evm";
import { loadCase } from "@/lib/evm-data";
import { handleMcp, type McpDeps } from "@/lib/mcp";

export const dynamic = "force-dynamic";

function deps(origin: string): McpDeps {
  const c = evmClient();
  return {
    config: {
      chainId: evmConfig.chainId,
      assay: evmConfig.assay,
      kernel: evmConfig.kernel,
      feeToken: evmConfig.feeToken,
      hook: deployment.chainId === evmConfig.chainId ? (deployment.hook as `0x${string}`) : null,
      explorer: evmConfig.explorer,
      web: origin,
    },
    params: async () => {
      const p = (await c.readContract({ address: evmConfig.assay, abi: assayEvaluatorAbi, functionName: "params" })) as readonly bigint[];
      return { juryFee: p[0]! };
    },
    appealTerms: async () => {
      const t = (await c.readContract({ address: evmConfig.assay, abi: assayEvaluatorAbi, functionName: "appealTerms" })) as readonly [bigint, number];
      return { fee: t[0], window: Number(t[1]) };
    },
    jurors: () => readJurors(c),
    loadCase,
    verify: recomputeVerdict,
    now: () => Math.floor(Date.now() / 1000),
  };
}

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, mcp-protocol-version, mcp-session-id", "access-control-allow-methods": "POST, OPTIONS" };

export async function POST(req: Request) {
  if (!evmConfigured()) return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "no EVM deployment configured" } }, { status: 503, headers: CORS });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }, { status: 400, headers: CORS });
  }
  const d = deps(new URL(req.url).origin);
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.slice(0, 20).map((m) => handleMcp(m, d)))).filter(Boolean);
    return out.length ? NextResponse.json(out, { headers: CORS }) : new Response(null, { status: 202, headers: CORS });
  }
  const out = await handleMcp(body, d);
  return out ? NextResponse.json(out, { headers: CORS }) : new Response(null, { status: 202, headers: CORS });
}

export function GET() {
  return NextResponse.json({ error: "POST JSON-RPC to this URL (MCP Streamable HTTP, stateless). No SSE stream is offered." }, { status: 405, headers: { ...CORS, allow: "POST, OPTIONS" } });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
