/**
 * MCP server for agents (PRD-v2 F1): JSON-RPC 2.0 over HTTP POST at /api/mcp (MCP "Streamable HTTP", stateless, no
 * sessions, JSON responses). It reads public chain state and prepares UNSIGNED transactions: it holds no key, signs
 * nothing and moves no money. The agent signs with its own wallet.
 *
 * Tools: assay_info, list_jurors, get_case, verify_case, prepare_protected_job, prepare_appeal.
 * handleMcp() is transport-free and takes its chain reads as deps, so mcp.test.ts runs it offline.
 */
import { agenticCommerceAbi, assayEvaluatorAbi, mockUsdcAbi } from "@juri/shared/evm";
import { encodeFunctionData, isAddress, type Address, type Hex } from "viem";
import type { CaseTimeline, EvmCase, EvmJuror } from "./evm";

export const MCP_PROTOCOL_VERSION = "2025-06-18";
const SUPPORTED_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

export interface McpDeps {
  config: { chainId: number; assay: Address; kernel: Address; feeToken: Address; hook: Address | null; explorer: string; web: string };
  params: () => Promise<{ juryFee: bigint }>;
  appealTerms: () => Promise<{ fee: bigint; window: number }>;
  jurors: () => Promise<EvmJuror[]>;
  loadCase: (id: number) => Promise<{ ec: EvmCase; t: CaseTimeline } | null>;
  verify: (ec: EvmCase, t: CaseTimeline) => { round: number; result: number[]; expected: "Completed" | "Rejected"; reasonHash: Hex };
  now: () => number;
}

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
interface Req {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}
interface Tool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const caseIdProp = { caseId: { type: "integer", minimum: 1, description: "Assay case id (not the kernel job id)" } };

export const TOOLS: Tool[] = [
  {
    name: "assay_info",
    description:
      "What Assay is and where it lives: an ERC-8183 evaluator in which three AI jurors judge a job against criteria hash-locked before work starts. Returns chain id, contract addresses, the jury fee, appeal terms and the job flow.",
    inputSchema: obj({}),
  },
  {
    name: "list_jurors",
    description: "Jurors registered on AssayEvaluator: model, operator, ENS name and whether it verifies, votes, agreement with the majority, missed votes, bond.",
    inputSchema: obj({
      activeOnly: { type: "boolean", default: true },
      minAgreementPct: { type: "number", minimum: 0, maximum: 100, description: "keep jurors whose votes matched the majority at least this often (jurors with no votes are kept)" },
    }),
  },
  {
    name: "get_case",
    description: "One case: status (Registered, Committing, Decided, Completed, Rejected, Voided), each jury round with per-criterion votes, the appeal if any, and the kernel settlement.",
    inputSchema: obj(caseIdProp, ["caseId"]),
  },
  {
    name: "verify_case",
    description:
      "Recompute the majority and the reasonHash from the public reveal events, and compare them with what the ERC-8183 kernel recorded (or, inside the appeal window, with the decision the contract recorded). Do the same from the events yourself to avoid trusting this server.",
    inputSchema: obj(caseIdProp, ["caseId"]),
  },
  {
    name: "prepare_protected_job",
    description:
      "Unsigned transactions for a client agent to hire a provider through the ERC-8183 kernel with Assay as evaluator: approve the jury fee, createJob, then registerCase with the jobId from the JobCreated event. Criteria must be hashed (sha256 of the criteria JSON) and stored where jurors can read them before you call this.",
    inputSchema: obj(
      {
        client: { type: "string", description: "the address that will sign (pays the jury fee and the escrow)" },
        provider: { type: "string", description: "the provider agent's address" },
        criteriaHash: { type: "string", description: "0x + 64 hex: sha256 of the criteria document" },
        criteriaURI: { type: "string", description: "where the criteria document can be fetched" },
        kinds: { type: "array", items: { type: "integer", enum: [0, 1] }, description: "one per criterion: 0 = MUST, 1 = SHOULD; C0 (no instructions to evaluators) should be MUST" },
        expiresInSeconds: { type: "integer", minimum: 3600, default: 86400 },
        description: { type: "string", maxLength: 200 },
      },
      ["client", "provider", "criteriaHash", "criteriaURI", "kinds"],
    ),
  },
  {
    name: "prepare_appeal",
    description:
      "Unsigned transactions for the losing party to appeal a Decided case once, inside the window: approve the appeal fee, then appeal(caseId). Three jurors who did not sit on the case judge it again; their verdict is final. Explains why not when an appeal is not possible.",
    inputSchema: obj({ ...caseIdProp, from: { type: "string", description: "the address that will sign the appeal" } }, ["caseId", "from"]),
  },
];

class ToolError extends Error {}
const need = (cond: unknown, msg: string): void => {
  if (!cond) throw new ToolError(msg);
};
const caseIdOf = (a: Record<string, unknown>) => {
  const id = Number(a.caseId);
  need(Number.isInteger(id) && id >= 1, "caseId must be a positive integer");
  return id;
};
const addr = (a: Record<string, unknown>, k: string) => {
  const v = String(a[k] ?? "");
  need(isAddress(v), `${k} must be a 0x address`);
  return v as Address;
};
const tx = (to: Address, data: Hex, label: string) => ({ label, to, data, value: "0" });
const big = (x: unknown): Json => (typeof x === "bigint" ? x.toString() : (x as Json));
const toJson = (x: unknown): Json => JSON.parse(JSON.stringify(x, (_k, v) => big(v)));

async function callTool(name: string, args: Record<string, unknown>, d: McpDeps): Promise<Json> {
  const c = d.config;
  switch (name) {
    case "assay_info": {
      const [p, ap] = await Promise.all([d.params(), d.appealTerms()]);
      return {
        what: "Assay: an ERC-8183 evaluator. Three AI jurors on different models judge a job against criteria hash-locked before work starts; the deliverable cannot talk them into yes.",
        chainId: c.chainId,
        contracts: { assayEvaluator: c.assay, kernel: c.kernel, feeToken: c.feeToken, specLockHook: c.hook },
        juryFee: { amount: p.juryFee.toString(), decimals: 6, note: "paid by the client at registerCase; the same for any verdict" },
        appeal: ap.window > 0 ? { fee: ap.fee.toString(), windowSeconds: ap.window, who: "the losing party only, once", jury: "three jurors who did not sit on the case" } : null,
        flow: [
          "client: kernel.createJob(provider, evaluator = AssayEvaluator, expiredAt, description, hook = SpecLock)",
          "client: AssayEvaluator.registerCase(kernel, jobId, criteriaHash, kinds, criteriaURI)",
          "provider: kernel.setBudget; client: kernel.fund (the hook reverts if criteria were not locked first)",
          "provider: kernel.submit(jobId, sha256(deliverable))",
          "jurors commit then reveal; anyone: finalize",
          "with appeals on: Decided, then settle after the window, or appeal by the loser",
          "always: the client can claimRefund on the kernel after expiry",
        ],
        web: { cases: `${c.web}/evm`, ledger: `${c.web}/evm/ledger`, status: `${c.web}/evm/status` },
      };
    }
    case "list_jurors": {
      const activeOnly = args.activeOnly !== false;
      const min = Number(args.minAgreementPct ?? 0);
      const rows = (await d.jurors())
        .map((j) => ({ ...j, agreementPct: j.votes ? Math.round((1000 * j.agreements) / j.votes) / 10 : null }))
        .filter((j) => (!activeOnly || j.active) && (j.agreementPct === null || j.agreementPct >= min));
      const operators = new Set(rows.filter((j) => j.active).map((j) => j.operator.toLowerCase())).size;
      return toJson({ operators, note: "operator = the address that registered the juror; self-declared, not Sybil-resistant", jurors: rows });
    }
    case "get_case": {
      const data = await d.loadCase(caseIdOf(args));
      need(data, "no such case");
      const { ec, t } = data!;
      return toJson({ case: ec, juries: t.juries, reveals: t.reveals, decided: t.decided, appealed: t.appealed, appealResolved: t.appealResolved, settled: t.settled, kernel: t.kernelReason, page: `${c.web}/evm/${ec.id}` });
    }
    case "verify_case": {
      const data = await d.loadCase(caseIdOf(args));
      need(data, "no such case");
      const { ec, t } = data!;
      const v = d.verify(ec, t);
      if (t.kernelReason) {
        const ok = t.kernelReason.kind === v.expected && t.kernelReason.reason.toLowerCase() === v.reasonHash.toLowerCase();
        return { decidingRound: v.round, majority: v.result, expected: v.expected, recomputedReasonHash: v.reasonHash, kernel: toJson(t.kernelReason), matches: ok };
      }
      if (ec.status === "Decided" && t.decided) {
        const ok = t.decided.pass === (v.expected === "Completed") && t.decided.reasonHash.toLowerCase() === v.reasonHash.toLowerCase();
        return { decidingRound: v.round, majority: v.result, expected: v.expected, recomputedReasonHash: v.reasonHash, decided: toJson(t.decided), matches: ok, note: "inside the appeal window: compared with the recorded decision; the kernel settles later" };
      }
      return { status: ec.status, matches: null, note: "not decided yet" };
    }
    case "prepare_protected_job": {
      const client = addr(args, "client");
      const provider = addr(args, "provider");
      const criteriaHash = String(args.criteriaHash ?? "");
      need(/^0x[0-9a-fA-F]{64}$/.test(criteriaHash), "criteriaHash must be 0x + 64 hex characters");
      const uri = String(args.criteriaURI ?? "");
      need(uri.length > 0 && uri.length <= 512, "criteriaURI is required (at most 512 characters)");
      const kinds = Array.isArray(args.kinds) ? args.kinds.map(Number) : [];
      need(kinds.length >= 1 && kinds.length <= 13 && kinds.every((k) => k === 0 || k === 1), "kinds: 1 to 13 entries, each 0 (MUST) or 1 (SHOULD)");
      need(kinds.includes(0), "at least one criterion must be MUST");
      const expires = Number(args.expiresInSeconds ?? 86_400);
      need(Number.isInteger(expires) && expires >= 3600, "expiresInSeconds must be at least 3600");
      const description = String(args.description ?? "see criteria").slice(0, 200);
      const p = await d.params();
      const expiredAt = BigInt(d.now() + expires);
      const hook = c.hook ?? "0x0000000000000000000000000000000000000000";
      return {
        signer: client,
        chainId: c.chainId,
        steps: [
          tx(c.feeToken, encodeFunctionData({ abi: mockUsdcAbi, functionName: "approve", args: [c.assay, p.juryFee] }), `approve the jury fee (${p.juryFee} base units) to AssayEvaluator`),
          tx(c.kernel, encodeFunctionData({ abi: agenticCommerceAbi, functionName: "createJob", args: [provider, c.assay, expiredAt, description, hook] }), "createJob on the ERC-8183 kernel, evaluator = AssayEvaluator"),
        ],
        then: {
          label: "registerCase: lock the criteria hash. Read jobId from the JobCreated event of the createJob receipt, then call",
          to: c.assay,
          function: "registerCase(address kernel, uint256 jobId, bytes32 criteriaHash, uint8[] kinds, string uri)",
          args: { kernel: c.kernel, jobId: "<from JobCreated>", criteriaHash, kinds, uri },
          after: "the provider calls setBudget; the client approves the budget to the kernel and calls fund(jobId, 0x); the provider submits",
        },
        warning: "Unsigned. Check every field before signing: this server holds no key and cannot sign for you.",
      } as Json;
    }
    case "prepare_appeal": {
      const id = caseIdOf(args);
      const from = addr(args, "from");
      const data = await d.loadCase(id);
      need(data, "no such case");
      const { ec } = data!;
      const ap = ec.appeal;
      need(ap, "this case was registered with appeals off");
      need(ec.status === "Decided", `cannot appeal: the case is ${ec.status} (only a Decided case, inside its window, can be appealed)`);
      need(d.now() <= ap!.deadline, `cannot appeal: the window closed at ${new Date(ap!.deadline * 1000).toISOString()}; anyone may call settle(${id})`);
      const loser = ap!.decidedPass ? ec.client : ec.provider;
      need(from.toLowerCase() === loser.toLowerCase(), `cannot appeal: only the losing party (${ap!.decidedPass ? "the client" : "the provider"} ${loser}) may appeal`);
      return {
        signer: from,
        chainId: c.chainId,
        decided: ap!.decidedPass ? "PASS" : "FAIL",
        windowEnds: new Date(ap!.deadline * 1000).toISOString(),
        steps: [
          tx(c.feeToken, encodeFunctionData({ abi: mockUsdcAbi, functionName: "approve", args: [c.assay, BigInt(ap!.fee)] }), `approve the appeal fee (${ap!.fee} base units) to AssayEvaluator`),
          tx(c.assay, encodeFunctionData({ abi: assayEvaluatorAbi, functionName: "appeal", args: [BigInt(id)] }), `appeal(${id})`),
        ],
        rules: "One appeal. Three jurors who did not sit on the case judge again; their majority is final. The appeal fee pays them whatever they decide; it comes back only if they form no majority (then the first decision stands). The tx reverts, taking nothing, if fewer than three such jurors are active.",
        warning: "Unsigned. This server holds no key.",
      } as Json;
    }
  }
  throw new ToolError(`unknown tool ${name}`);
}

const ok = (id: Req["id"], result: Json) => ({ jsonrpc: "2.0", id: id ?? null, result });
const err = (id: Req["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** One JSON-RPC message in, one response out (null for a notification). */
export async function handleMcp(msg: unknown, d: McpDeps): Promise<object | null> {
  const r = (msg ?? {}) as Req;
  if (typeof r !== "object" || r.jsonrpc !== "2.0" || typeof r.method !== "string") return err(r?.id, -32600, "invalid request");
  const notification = r.id === undefined;
  switch (r.method) {
    case "initialize": {
      const asked = String(r.params?.protocolVersion ?? MCP_PROTOCOL_VERSION);
      return ok(r.id, {
        protocolVersion: SUPPORTED_VERSIONS.includes(asked) ? asked : MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "assay", title: "Assay: AI jury for ERC-8183 jobs", version: "2.0.0" },
        instructions:
          "Read-only tools plus prepare_* tools that return UNSIGNED transactions for your own wallet. Start with assay_info. Amounts are 6-decimal base units of the fee token.",
      });
    }
    case "ping":
      return ok(r.id, {});
    case "tools/list":
      return ok(r.id, { tools: TOOLS as unknown as Json });
    case "tools/call": {
      const name = String(r.params?.name ?? "");
      if (!TOOLS.some((t) => t.name === name)) return err(r.id, -32602, `unknown tool ${name}`);
      try {
        const out = await callTool(name, (r.params?.arguments ?? {}) as Record<string, unknown>, d);
        return ok(r.id, { content: [{ type: "text", text: JSON.stringify(out, null, 2) }], structuredContent: out as Json, isError: false });
      } catch (e) {
        // tool errors go back as a result the model can read, not as protocol errors
        const message = e instanceof ToolError ? e.message : `chain read failed: ${(e as Error).message?.split("\n")[0] ?? e}`;
        return ok(r.id, { content: [{ type: "text", text: message }], isError: true });
      }
    }
    default:
      if (notification) return null; // notifications/initialized and friends need no answer
      return err(r.id, -32601, `method not found: ${r.method}`);
  }
}
