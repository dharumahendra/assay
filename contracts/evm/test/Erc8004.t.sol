// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Base} from "./Base.t.sol";
import {AssayEvaluator} from "../src/AssayEvaluator.sol";

contract MockIdentity {
    mapping(uint256 => address) public ownerOf;

    function set(uint256 id, address owner) external {
        ownerOf[id] = owner;
    }
}

contract MockReputation {
    uint256 public lastAgent;
    int128 public lastValue;
    string public lastTag2;
    bytes32 public lastHash;
    bool public broken;

    function breakIt() external {
        broken = true;
    }

    function giveFeedback(
        uint256 agentId,
        int128 value,
        uint8,
        string calldata,
        string calldata tag2,
        string calldata,
        string calldata,
        bytes32 feedbackHash
    ) external {
        require(!broken, "registry down");
        (lastAgent, lastValue, lastTag2, lastHash) = (agentId, value, tag2, feedbackHash);
    }
}

contract Erc8004Test is Base {
    MockIdentity identity;
    MockReputation reputation;

    function setUp() public override {
        super.setUp();
        identity = new MockIdentity();
        reputation = new MockReputation();
        assay.setErc8004(address(identity), address(reputation));
        addJuror("v1", makeAddr("op1"));
        addJuror("v2", makeAddr("op2"));
        addJuror("v3", makeAddr("op3"));
        identity.set(42, provider);
    }

    function test_linkedProvider_getsFeedbackFromSettledEscrow() public {
        (, uint256 caseId) = judgedCase();
        vm.prank(provider);
        assay.linkProviderAgent(caseId, 42);
        voteAll(caseId, v3(1, 1, 0), v3(1, 1, 0), v3(1, 1, 1)); // SHOULD fails → 2 of 3 criteria pass
        vm.expectEmit(true, true, false, false, address(assay));
        emit AssayEvaluator.ValidationResponse(address(assay), 42, bytes32(0), 0, "", bytes32(0), "");
        assay.finalize(caseId);
        assertEq(reputation.lastAgent(), 42);
        assertEq(reputation.lastValue(), 66);
        assertEq(reputation.lastTag2(), "assay:completed");
    }

    function test_rejected_scoresZero() public {
        (, uint256 caseId) = judgedCase();
        vm.prank(provider);
        assay.linkProviderAgent(caseId, 42);
        voteAll(caseId, v3(0, 1, 1), v3(0, 1, 1), v3(0, 1, 1));
        assay.finalize(caseId);
        assertEq(reputation.lastValue(), 0);
        assertEq(reputation.lastTag2(), "assay:rejected");
    }

    function test_cannotLinkSomeoneElsesAgent() public {
        (, uint256 caseId) = judgedCase();
        identity.set(7, makeAddr("other"));
        vm.prank(provider);
        vm.expectRevert(AssayEvaluator.NotAgentOwner.selector);
        assay.linkProviderAgent(caseId, 7);
        vm.prank(client);
        vm.expectRevert(AssayEvaluator.NotProvider.selector);
        assay.linkProviderAgent(caseId, 42);
    }

    function test_brokenRegistry_neverBlocksSettlement() public {
        (uint256 jobId, uint256 caseId) = judgedCase();
        vm.prank(provider);
        assay.linkProviderAgent(caseId, 42);
        reputation.breakIt();
        voteAll(caseId, v3(1, 1, 1), v3(1, 1, 1), v3(1, 1, 1));
        assay.finalize(caseId);
        assertEq(uint8(kernel.getJob(jobId).status), 3); // Completed
    }
}
