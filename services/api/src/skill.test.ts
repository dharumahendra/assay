import { describe, expect, it } from "vitest";
import { skillMd } from "./skill.js";

describe("skill.md", () => {
  const base = { publicUrl: "https://api.test", network: "testnet", contractId: "juri.testnet" };

  it("has no Ethereum section without a deployment", () => {
    expect(skillMd(base)).not.toContain("ERC-8183");
  });

  it("documents the ERC-8183 evaluator flow with the deployed addresses", () => {
    const md = skillMd({
      ...base,
      evm: { chainId: 11155111, assay: "0xaaaa", kernel: "0xbbbb", feeToken: "0xcccc", hook: "0xdddd", explorer: "https://sepolia.etherscan.io" },
    });
    expect(md).toContain("use Assay as your ERC-8183 evaluator");
    expect(md).toContain("evaluator = 0xaaaa");
    expect(md).toContain("registerCase(kernel, jobId");
    expect(md).toContain("https://api.test/api/blobs");
    expect(md).not.toContain("/api/evm/jurors");
    expect(md).toContain("appeal(caseId)");
    expect(md).toContain("settle(caseId)");
  });

  it("points agents at the web app's JSON when the web URL is known", () => {
    const md = skillMd({
      ...base,
      evm: { chainId: 11155111, assay: "0xaaaa", kernel: "0xbbbb", feeToken: "0xcccc", explorer: "https://x", web: "https://web.test/" },
    });
    expect(md).toContain("GET https://web.test/api/evm/jurors?minAgreement=80");
    expect(md).toContain("GET https://web.test/api/evm/cases/<caseId>");
    expect(md).toContain("POST https://web.test/api/mcp");
    expect(md).toContain("prepare_appeal");
    expect(md).toContain("GET https://web.test/api/evm/status");
  });
});
