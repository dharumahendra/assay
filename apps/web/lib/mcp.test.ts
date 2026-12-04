import { agenticCommerceAbi, assayEvaluatorAbi, mockUsdcAbi } from "@juri/shared/evm";
import { decodeFunctionData, type Address } from "viem";
import { describe, expect, it } from "vitest";
import type { CaseTimeline, EvmCase } from "./evm";
import { handleMcp, TOOLS, type McpDeps } from "./mcp";

const A = (n: number) => `0x${String(n).padStart(40, "0")}` as Address;
const [assay, kernel, token, hook, client, provider] = [A(1), A(2), A(3), A(4), A(5), A(6)] as const;
const now = 1_800_000_000;

const decided: EvmCase = {
  id: 2, kernel, jobId: "4", client, provider, criteriaHash: `0x${"ab".repeat(32)}`, criteriaURI: "https://x/c", kinds: [0, 0, 1],
  status: "Decided", jobStatus: "Submitted", budget: "5000000", juryFee: "1000000", round: 0, independent: false, commits: 3, reveals: 3,
  commitDeadline: now - 900, revealDeadline: now - 600, jury: [A(11), A(12), A(13)],
  appeal: { fee: "1000000", window: 600, decidedAt: now - 100, decidedPass: false, decidedRound: 0, appealRound: 0, overturned: false, appellant: null, deadline: now + 500 },
};
const timeline = { reveals: [], commits: [], settled: null, kernelReason: null, registeredTx: null, juries: [], decided: { round: 0, pass: false, result: [0, 1, 1], reasonHash: `0x${"cd".repeat(32)}`, appealDeadline: now + 500, tx: "0x01" }, appealed: null, appealResolved: null, feesEarned: [], slashes: [] } as unknown as CaseTimeline;

const d: McpDeps = {
  config: { chainId: 11155111, assay, kernel, feeToken: token, hook, explorer: "https://e", web: "https://w" },
  params: async () => ({ juryFee: 1_000_000n }),
  appealTerms: async () => ({ fee: 1_000_000n, window: 600 }),
  jurors: async () => [],
  loadCase: async (id) => (id === 2 ? { ec: decided, t: timeline } : null),
  verify: () => ({ round: 0, result: [0, 1, 1], expected: "Rejected", reasonHash: `0x${"cd".repeat(32)}` }),
  now: () => now,
};
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = (await handleMcp({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, d)) as { result: { isError: boolean; structuredContent?: Record<string, unknown>; content: { text: string }[] } };
  return r.result;
};

describe("mcp protocol", () => {
  it("initializes, lists tools, answers ping, ignores notifications", async () => {
    const init = (await handleMcp({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2025-03-26" } }, d)) as { result: { protocolVersion: string; capabilities: object } };
    expect(init.result.protocolVersion).toBe("2025-03-26");
    expect(init.result.capabilities).toHaveProperty("tools");
    const list = (await handleMcp({ jsonrpc: "2.0", id: 1, method: "tools/list" }, d)) as { result: { tools: { name: string }[] } };
    expect(list.result.tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
    expect(await handleMcp({ jsonrpc: "2.0", id: 2, method: "ping" }, d)).toEqual({ jsonrpc: "2.0", id: 2, result: {} });
    expect(await handleMcp({ jsonrpc: "2.0", method: "notifications/initialized" }, d)).toBeNull();
    expect(await handleMcp({ jsonrpc: "2.0", id: 3, method: "nope" }, d)).toMatchObject({ error: { code: -32601 } });
    expect(await handleMcp({ id: 4, method: "ping" }, d)).toMatchObject({ error: { code: -32600 } });
  });
});

describe("mcp tools", () => {
  it("assay_info names the contracts and the appeal terms", async () => {
    const r = await call("assay_info");
    expect(r.isError).toBe(false);
    expect(r.structuredContent).toMatchObject({ chainId: 11155111, contracts: { assayEvaluator: assay }, appeal: { windowSeconds: 600 } });
  });

  it("verify_case compares with the recorded decision inside the appeal window", async () => {
    const r = await call("verify_case", { caseId: 2 });
    expect(r.structuredContent).toMatchObject({ matches: true, expected: "Rejected" });
    expect((await call("verify_case", { caseId: 9 })).isError).toBe(true);
  });

  it("prepare_protected_job returns decodable unsigned calls", async () => {
    const r = await call("prepare_protected_job", { client, provider, criteriaHash: `0x${"ab".repeat(32)}`, criteriaURI: "https://x/c", kinds: [0, 1] });
    const steps = (r.structuredContent as { steps: { to: Address; data: `0x${string}` }[] }).steps;
    expect(steps[0]!.to).toBe(token);
    expect(decodeFunctionData({ abi: mockUsdcAbi, data: steps[0]!.data }).args).toEqual([assay, 1_000_000n]);
    const job = decodeFunctionData({ abi: agenticCommerceAbi, data: steps[1]!.data });
    expect(job.functionName).toBe("createJob");
    expect(job.args).toEqual([provider, assay, BigInt(now + 86_400), "see criteria", hook]);
    expect((await call("prepare_protected_job", { client, provider, criteriaHash: "0x12", criteriaURI: "u", kinds: [0] })).content[0]!.text).toMatch(/criteriaHash/);
    expect((await call("prepare_protected_job", { client, provider, criteriaHash: `0x${"ab".repeat(32)}`, criteriaURI: "u", kinds: [1] })).content[0]!.text).toMatch(/MUST/);
  });

  it("prepare_appeal only for the losing party, inside the window", async () => {
    const r = await call("prepare_appeal", { caseId: 2, from: provider });
    expect(r.isError).toBe(false);
    const steps = (r.structuredContent as { steps: { to: Address; data: `0x${string}` }[] }).steps;
    expect(decodeFunctionData({ abi: assayEvaluatorAbi, data: steps[1]!.data })).toMatchObject({ functionName: "appeal", args: [2n] });
    expect((await call("prepare_appeal", { caseId: 2, from: client })).content[0]!.text).toMatch(/only the losing party/);
    decided.appeal!.deadline = now - 1;
    expect((await call("prepare_appeal", { caseId: 2, from: provider })).content[0]!.text).toMatch(/window closed/);
  });
});
