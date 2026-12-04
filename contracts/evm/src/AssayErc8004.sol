// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @dev ReputationRegistry.giveFeedback as deployed by erc-8004/erc-8004-contracts.
interface IERC8004Reputation {
    function giveFeedback(
        uint256 agentId,
        int128 value,
        uint8 valueDecimals,
        string calldata tag1,
        string calldata tag2,
        string calldata endpoint,
        string calldata feedbackURI,
        bytes32 feedbackHash
    ) external;
}

/// @title AssayErc8004
/// @notice ERC-8004 reporting for AssayEvaluator, as an external library so the evaluator stays under the EIP-170
/// size limit. It runs by DELEGATECALL, so its events are logged by the evaluator and the registry sees the evaluator
/// as the caller, exactly as when this code lived inside the evaluator (v1).
library AssayErc8004 {
    /// Same shape as ERC-8004 ValidationRegistry.ValidationResponse (no ValidationRegistry is deployed on Sepolia yet).
    event ValidationResponse(
        address indexed validatorAddress,
        uint256 indexed agentId,
        bytes32 indexed requestHash,
        uint8 response,
        string responseURI,
        bytes32 responseHash,
        string tag
    );
    event FeedbackFailed(uint256 indexed caseId, uint256 indexed agentId);

    /// @notice Publishes the verdict in the ValidationRegistry event shape (response 0..100 = share of criteria passed;
    /// responseHash = reasonHash), and, when a ReputationRegistry is set and the provider linked an agent id, gives
    /// feedback that comes from a settled escrow rather than a free rating. A failing registry never blocks settlement.
    function report(
        uint256 caseId,
        address kernel,
        uint256 jobId,
        uint256 agentId,
        address reputationRegistry,
        string memory criteriaURI,
        uint8[] memory result,
        bytes32 reasonHash,
        bool mustOk
    ) external {
        uint256 passed;
        for (uint256 i; i < result.length; ++i) {
            passed += result[i];
        }
        uint8 score = mustOk ? uint8((passed * 100) / result.length) : 0;
        bytes32 requestHash = keccak256(abi.encode(block.chainid, kernel, jobId));
        string memory tag = mustOk ? "assay:completed" : "assay:rejected";
        emit ValidationResponse(address(this), agentId, requestHash, score, criteriaURI, reasonHash, tag);
        if (reputationRegistry == address(0) || agentId == 0) return;
        try IERC8004Reputation(reputationRegistry).giveFeedback(
            agentId, int128(uint128(score)), 0, "assay", tag, "", criteriaURI, reasonHash
        ) {} catch {
            emit FeedbackFailed(caseId, agentId);
        }
    }
}
