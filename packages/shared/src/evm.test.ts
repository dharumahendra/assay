import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildCommitmentEvm, type EvmCommitmentInput } from "./evm.js";

/** Same file is read by the Foundry test contracts/evm/test/Vectors.t.sol. */
const { vectors } = JSON.parse(
  readFileSync(new URL("../../../contracts/evm/test/vectors.json", import.meta.url), "utf8"),
) as { vectors: (EvmCommitmentInput & { commitment: string })[] };

describe("EVM commitment vectors (TS ↔ Solidity)", () => {
  it.each(vectors)("case $caseId round $round on chain $chainId", (v) => {
    expect(buildCommitmentEvm(v)).toBe(v.commitment);
  });

  it("binds the round, so a revealed commitment cannot be replayed in a restarted jury", () => {
    const v = vectors[0]!;
    expect(buildCommitmentEvm({ ...v, round: 1 })).not.toBe(v.commitment);
  });

  it("rejects malformed input", () => {
    const v = vectors[0]!;
    expect(() => buildCommitmentEvm({ ...v, salt: "0x12" })).toThrow();
    expect(() => buildCommitmentEvm({ ...v, verdicts: [] })).toThrow();
  });
});
