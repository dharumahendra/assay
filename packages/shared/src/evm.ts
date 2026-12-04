import { encodeAbiParameters, keccak256, type Address, type Hex } from "viem";
import type { VerdictCode } from "./commitment.js";

export * from "./evm-abi.js";

/** Inputs of `AssayEvaluator.commitmentOf` (contracts/evm/src/AssayEvaluator.sol). */
export interface EvmCommitmentInput {
  chainId: number | bigint;
  assay: Address;
  caseId: number | bigint;
  round: number;
  juror: Address;
  verdicts: VerdictCode[];
  injectionFlag: boolean;
  /** 0x-prefixed 32-byte hex. In Assay this is the sha256 of the canonical evidence JSON. */
  evidenceHash: Hex;
  salt: Hex;
}

const HEX32 = /^0x[0-9a-f]{64}$/;

/**
 * keccak256(abi.encode(chainid, assay, caseId, round, juror, verdicts, injectionFlag, evidenceHash, salt)).
 * Must equal the Solidity view; both sides are checked against contracts/evm/test/vectors.json.
 */
export function buildCommitmentEvm(c: EvmCommitmentInput): Hex {
  if (!HEX32.test(c.evidenceHash)) throw new Error("evidenceHash must be 0x + 64 lowercase hex");
  if (!HEX32.test(c.salt)) throw new Error("salt must be 0x + 64 lowercase hex");
  if (c.verdicts.length === 0) throw new Error("verdicts must not be empty");
  for (const v of c.verdicts) if (v !== 0 && v !== 1 && v !== 2) throw new Error(`invalid verdict ${v}`);
  return keccak256(
    encodeAbiParameters(
      [
        { type: "uint256" },
        { type: "address" },
        { type: "uint256" },
        { type: "uint8" },
        { type: "address" },
        { type: "uint8[]" },
        { type: "bool" },
        { type: "bytes32" },
        { type: "bytes32" },
      ],
      [
        BigInt(c.chainId),
        c.assay,
        BigInt(c.caseId),
        c.round,
        c.juror,
        c.verdicts,
        c.injectionFlag,
        c.evidenceHash,
        c.salt,
      ],
    ),
  );
}

/** `reasonHash` that `finalize` passes to the kernel: keccak256(abi.encode(caseId, result, evidence[3], attestation[3])). */
export function buildReasonHash(caseId: number | bigint, result: number[], evidence: Hex[], attestation: Hex[]): Hex {
  if (evidence.length !== 3 || attestation.length !== 3) throw new Error("need exactly 3 evidence and attestation hashes");
  return keccak256(
    encodeAbiParameters(
      [{ type: "uint256" }, { type: "uint8[]" }, { type: "bytes32[3]" }, { type: "bytes32[3]" }],
      [BigInt(caseId), result, evidence as [Hex, Hex, Hex], attestation as [Hex, Hex, Hex]],
    ),
  );
}

/** "ab12…" (sha256 hex as used by the NEAR side and the blob store) ↔ "0xab12…" bytes32. */
export const toBytes32 = (hex64: string): Hex => (hex64.startsWith("0x") ? (hex64 as Hex) : (`0x${hex64}` as Hex));
export const fromBytes32 = (b: Hex): string => b.slice(2).toLowerCase();

/** Case status enum, same order as AssayEvaluator.CaseStatus. */
export const EVM_CASE_STATUS = ["None", "Registered", "Committing", "Completed", "Rejected", "Voided", "Decided"] as const;
/** ERC-8183 JobStatus, same order as the reference kernel. */
export const ERC8183_JOB_STATUS = ["Open", "Funded", "Submitted", "Completed", "Rejected", "Expired"] as const;
