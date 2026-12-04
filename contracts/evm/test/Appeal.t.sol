// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Base} from "./Base.t.sol";
import {AgenticCommerce} from "../src/vendor/erc8183/AgenticCommerce.sol";
import {AssayEvaluator} from "../src/AssayEvaluator.sol";

/// v2: one appeal by the losing party, judged by three jurors who have not sat on the case (PRD-v2 F2).
contract AppealTest is Base {
    uint96 constant APPEAL_FEE = 6e6;
    uint32 constant WINDOW = 1 hours;

    address[] js;

    function setUp() public override {
        super.setUp();
        assay.setAppealTerms(APPEAL_FEE, WINDOW);
        for (uint256 i; i < 6; ++i) {
            js.push(addJuror(string(abi.encode("juror", i)), makeAddr(string(abi.encode("op", i)))));
        }
        usdc.mint(provider, 100e6);
        vm.prank(provider);
        usdc.approve(address(assay), type(uint256).max);
    }

    function passing() internal pure returns (uint8[] memory) {
        return v3(1, 1, 1);
    }

    function failing() internal pure returns (uint8[] memory) {
        return v3(0, 1, 1); // first MUST fails
    }

    /// A judged case whose first jury voted `first` unanimously and reached `Decided`.
    function decided(uint8[] memory first) internal returns (uint256 jobId, uint256 caseId) {
        (jobId, caseId) = judgedCase();
        voteAll(caseId, first, first, first);
        assay.finalize(caseId);
        assertEq(uint8(assay.getCase(caseId).status), uint8(AssayEvaluator.CaseStatus.Decided));
        assertEq(uint8(kernel.getJob(jobId).status), uint8(AgenticCommerce.JobStatus.Submitted));
    }

    function jobStatus(uint256 jobId) internal view returns (uint8) {
        return uint8(kernel.getJob(jobId).status);
    }

    function caseStatus(uint256 caseId) internal view returns (uint8) {
        return uint8(assay.getCase(caseId).status);
    }

    // ───── no appeal ─────

    function test_decided_settlesOnlyAfterWindow() public {
        (uint256 jobId, uint256 caseId) = decided(passing());
        AssayEvaluator.Appeal memory ap = assay.getAppeal(caseId);
        assertTrue(ap.decidedPass);
        assertEq(ap.decidedRound, 0);
        assertEq(ap.appealRound, 0);

        vm.expectRevert(AssayEvaluator.TooEarly.selector);
        assay.settle(caseId);

        vm.warp(block.timestamp + WINDOW + 1);
        assay.settle(caseId);
        assertEq(caseStatus(caseId), uint8(AssayEvaluator.CaseStatus.Completed));
        assertEq(jobStatus(jobId), uint8(AgenticCommerce.JobStatus.Completed));
    }

    function test_firstJury_isPaidAtDecision() public {
        (, uint256 caseId) = decided(passing());
        address[3] memory j = assay.getJury(caseId);
        for (uint256 i; i < 3; ++i) assertEq(assay.earned(j[i]), FEE / 3);
    }

    function test_settle_afterClaimRefund_voids() public {
        (uint256 jobId, uint256 caseId) = decided(passing());
        vm.warp(block.timestamp + 1 days + 1); // job expiry
        uint256 before = usdc.balanceOf(client);
        kernel.claimRefund(jobId);
        assertEq(usdc.balanceOf(client), before + BUDGET);
        assay.settle(caseId);
        assertEq(caseStatus(caseId), uint8(AssayEvaluator.CaseStatus.Voided));
    }

    function test_termsAreCopiedAtRegistration() public {
        (, uint256 caseId) = newJob(address(0)); // registered with a 1 hour window
        assay.setAppealTerms(0, 0); // appeals off for later cases only
        assay.startJudging(caseId);
        voteAll(caseId, passing(), passing(), passing());
        assay.finalize(caseId);
        assertEq(caseStatus(caseId), uint8(AssayEvaluator.CaseStatus.Decided));

        (uint256 jobId2, uint256 caseId2) = newJob(address(0));
        assay.startJudging(caseId2);
        voteAll(caseId2, passing(), passing(), passing());
        assay.finalize(caseId2);
        assertEq(caseStatus(caseId2), uint8(AssayEvaluator.CaseStatus.Completed)); // v1 behaviour
        assertEq(jobStatus(jobId2), uint8(AgenticCommerce.JobStatus.Completed));
    }

    // ───── appeal ─────

    function test_appeal_overturnsRejection() public {
        (uint256 jobId, uint256 caseId) = decided(failing());
        address[3] memory first = assay.getJury(caseId);
        uint256 before = usdc.balanceOf(provider);

        vm.prank(provider);
        assay.appeal(caseId);
        assertEq(usdc.balanceOf(provider), before - APPEAL_FEE);
        AssayEvaluator.Case memory c = assay.getCase(caseId);
        assertEq(uint8(c.status), uint8(AssayEvaluator.CaseStatus.Committing));
        assertEq(c.round, 1);

        address[3] memory second = assay.getJury(caseId);
        for (uint256 i; i < 3; ++i) {
            for (uint256 k; k < 3; ++k) assertTrue(second[i] != first[k], "appeal juror sat on the case");
        }

        voteAll(caseId, passing(), passing(), passing());
        assay.finalize(caseId);
        assertEq(caseStatus(caseId), uint8(AssayEvaluator.CaseStatus.Completed));
        assertEq(jobStatus(jobId), uint8(AgenticCommerce.JobStatus.Completed));
        assertTrue(assay.getAppeal(caseId).overturned);

        // the overturned first jury keeps its fee and its bond: disagreement is never slashed
        for (uint256 i; i < 3; ++i) {
            assertEq(assay.earned(first[i]), FEE / 3);
            assertEq(assay.getJuror(first[i]).bond, BOND);
            assertEq(assay.earned(second[i]), APPEAL_FEE / 3);
        }
    }

    function test_appeal_upholdsCompletion_appealJuryPaidAnyway() public {
        (uint256 jobId, uint256 caseId) = decided(passing());
        vm.prank(client);
        assay.appeal(caseId);
        address[3] memory second = assay.getJury(caseId);
        voteAll(caseId, passing(), passing(), failing());
        assay.finalize(caseId);
        assertEq(caseStatus(caseId), uint8(AssayEvaluator.CaseStatus.Completed));
        assertEq(jobStatus(jobId), uint8(AgenticCommerce.JobStatus.Completed));
        assertFalse(assay.getAppeal(caseId).overturned);
        for (uint256 i; i < 3; ++i) assertEq(assay.earned(second[i]), APPEAL_FEE / 3);
    }

    function test_appeal_noQuorum_firstDecisionStands_feeReturned() public {
        (uint256 jobId, uint256 caseId) = decided(failing());
        uint256 before = usdc.balanceOf(provider);
        vm.prank(provider);
        assay.appeal(caseId);
        address[3] memory second = assay.getJury(caseId);

        vm.warp(block.timestamp + 10 minutes + 1); // commit window over, nobody committed
        assay.finalize(caseId);
        assertEq(caseStatus(caseId), uint8(AssayEvaluator.CaseStatus.Rejected));
        assertEq(jobStatus(jobId), uint8(AgenticCommerce.JobStatus.Rejected));
        assertEq(usdc.balanceOf(provider), before); // appeal fee back in full
        for (uint256 i; i < 3; ++i) assertEq(assay.getJuror(second[i]).bond, BOND - SLASH); // no-shows slashed
    }

    function test_appeal_onlyLosingParty() public {
        (, uint256 caseId) = decided(passing());
        vm.prank(provider); // the provider won
        vm.expectRevert(AssayEvaluator.NotLosingParty.selector);
        assay.appeal(caseId);
        vm.expectRevert(AssayEvaluator.NotLosingParty.selector); // the owner
        assay.appeal(caseId);

        (, uint256 caseId2) = decided(failing());
        vm.prank(client); // the client won
        vm.expectRevert(AssayEvaluator.NotLosingParty.selector);
        assay.appeal(caseId2);
    }

    function test_appeal_closesWithWindow() public {
        (, uint256 caseId) = decided(failing());
        vm.warp(block.timestamp + WINDOW + 1);
        vm.prank(provider);
        vm.expectRevert(AssayEvaluator.AppealClosed.selector);
        assay.appeal(caseId);
    }

    function test_appeal_onlyOnce() public {
        (, uint256 caseId) = decided(failing());
        vm.prank(provider);
        assay.appeal(caseId);
        vm.prank(provider);
        vm.expectRevert(AssayEvaluator.WrongCaseStatus.selector);
        assay.appeal(caseId);
        voteAll(caseId, failing(), failing(), failing());
        assay.finalize(caseId);
        vm.prank(provider);
        vm.expectRevert(AssayEvaluator.WrongCaseStatus.selector);
        assay.appeal(caseId);
    }

    function test_appeal_withoutFreshJurors_revertsAndTakesNothing() public {
        (, uint256 caseId) = decided(failing());
        // one of the three jurors who did not sit on the case leaves: only two fresh jurors remain
        address[3] memory first = assay.getJury(caseId);
        for (uint256 i; i < js.length; ++i) {
            if (js[i] == first[0] || js[i] == first[1] || js[i] == first[2]) continue;
            vm.prank(assay.getJuror(js[i]).operator);
            assay.requestExit(js[i]);
            break;
        }
        uint256 before = usdc.balanceOf(provider);
        vm.prank(provider);
        vm.expectRevert(AssayEvaluator.NotEnoughJurors.selector);
        assay.appeal(caseId);
        assertEq(usdc.balanceOf(provider), before);
        assertEq(caseStatus(caseId), uint8(AssayEvaluator.CaseStatus.Decided));
    }

    function test_appealRound_jobExpired_voids_unpaidFeeBack() public {
        (uint256 jobId, uint256 caseId) = decided(failing());
        uint256 before = usdc.balanceOf(provider);
        vm.prank(provider);
        assay.appeal(caseId);
        address[3] memory second = assay.getJury(caseId);
        // one appeal juror commits and reveals alone, then the job expires and the client takes its refund
        commit(caseId, second[0], passing());
        vm.warp(block.timestamp + 10 minutes + 1);
        reveal(caseId, second[0], passing());
        vm.warp(block.timestamp + 1 days);
        kernel.claimRefund(jobId);
        assay.finalize(caseId);
        assertEq(caseStatus(caseId), uint8(AssayEvaluator.CaseStatus.Voided));
        assertEq(assay.earned(second[0]), APPEAL_FEE); // the only revealer gets the whole appeal fee
        assertEq(usdc.balanceOf(provider), before - APPEAL_FEE);
    }

    function test_settle_notDuringAppeal() public {
        (, uint256 caseId) = decided(failing());
        vm.prank(provider);
        assay.appeal(caseId);
        vm.warp(block.timestamp + WINDOW + 1);
        vm.expectRevert(AssayEvaluator.WrongCaseStatus.selector);
        assay.settle(caseId);
    }

    function test_setAppealTerms_onlyOwner_andSaneWindow() public {
        vm.prank(client);
        vm.expectRevert();
        assay.setAppealTerms(1, 1 hours);
        vm.expectRevert(AssayEvaluator.BadParams.selector);
        assay.setAppealTerms(1, 59);
        assay.setAppealTerms(0, 0);
        (uint96 fee, uint32 window) = assay.appealTerms();
        assertEq(fee, 0);
        assertEq(window, 0);
    }

    function test_accounting_afterOverturn() public {
        uint256 before = usdc.balanceOf(address(assay));
        (, uint256 caseId) = decided(failing());
        vm.prank(provider);
        assay.appeal(caseId);
        voteAll(caseId, passing(), passing(), passing());
        assay.finalize(caseId);
        // AssayEvaluator holds the bonds it held before plus every fee earned and not withdrawn
        assertEq(usdc.balanceOf(address(assay)), before + FEE + APPEAL_FEE);
    }
}
