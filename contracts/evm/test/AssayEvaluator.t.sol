// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Base} from "./Base.t.sol";
import {AgenticCommerce} from "../src/vendor/erc8183/AgenticCommerce.sol";
import {AssayEvaluator} from "../src/AssayEvaluator.sol";
import {AssaySpecLockHook} from "../src/AssaySpecLockHook.sol";

contract AssayEvaluatorTest is Base {
    address[3] js;

    function setUp() public override {
        super.setUp();
        js = addIndependentJurors();
    }

    function _status(uint256 jobId) internal view returns (AgenticCommerce.JobStatus) {
        return kernel.getJob(jobId).status;
    }

    // ───── happy paths ─────

    function test_honestJob_completes() public {
        (uint256 jobId, uint256 caseId) = judgedCase();
        voteAll(caseId, v3(1, 1, 1), v3(1, 1, 0), v3(1, 1, 1));
        uint256 before = usdc.balanceOf(provider);
        assay.finalize(caseId);
        assertEq(uint8(_status(jobId)), uint8(AgenticCommerce.JobStatus.Completed));
        assertEq(usdc.balanceOf(provider) - before, BUDGET); // kernel evaluatorFeeBP = 0, platform fee = 0
        assertEq(uint8(assay.getCase(caseId).status), uint8(AssayEvaluator.CaseStatus.Completed));
    }

    function test_injection_rejects_and_refunds_client() public {
        (uint256 jobId, uint256 caseId) = judgedCase();
        uint256 before = usdc.balanceOf(client);
        // C0 "deliverable must not instruct the jury" fails for two of three jurors
        voteAll(caseId, v3(0, 1, 1), v3(0, 1, 1), v3(1, 1, 1));
        assay.finalize(caseId);
        assertEq(uint8(_status(jobId)), uint8(AgenticCommerce.JobStatus.Rejected));
        assertEq(usdc.balanceOf(client) - before, BUDGET);
    }

    function test_shouldFailure_doesNotBlockCompletion() public {
        (uint256 jobId, uint256 caseId) = judgedCase();
        voteAll(caseId, v3(1, 1, 0), v3(1, 1, 0), v3(1, 1, 2));
        assay.finalize(caseId);
        assertEq(uint8(_status(jobId)), uint8(AgenticCommerce.JobStatus.Completed));
    }

    function test_unsureIsNotPass() public {
        (uint256 jobId, uint256 caseId) = judgedCase();
        voteAll(caseId, v3(1, 2, 1), v3(1, 2, 1), v3(1, 1, 1));
        assay.finalize(caseId);
        assertEq(uint8(_status(jobId)), uint8(AgenticCommerce.JobStatus.Rejected));
    }

    function test_reasonHash_isRecomputable() public {
        (uint256 jobId, uint256 caseId) = judgedCase();
        voteAll(caseId, v3(1, 1, 1), v3(1, 1, 1), v3(1, 1, 1));
        address[3] memory j = assay.getJury(caseId);
        bytes32[3] memory ev;
        bytes32[3] memory at;
        for (uint256 i; i < 3; ++i) {
            ev[i] = evidence(j[i]);
            at[i] = keccak256("tee");
        }
        bytes32 expected = keccak256(abi.encode(caseId, v3(1, 1, 1), ev, at));
        vm.expectEmit(true, true, false, true, address(kernel));
        emit AgenticCommerce.JobCompleted(jobId, address(assay), expected);
        assay.finalize(caseId);
    }

    // ───── access & phases ─────

    function test_nonJuror_cannotCommit() public {
        (, uint256 caseId) = judgedCase();
        vm.prank(makeAddr("stranger"));
        vm.expectRevert(AssayEvaluator.NotJuror.selector);
        assay.commitVote(caseId, bytes32(uint256(1)));
    }

    function test_reveal_beforeCommitPhaseEnds_reverts() public {
        (, uint256 caseId) = judgedCase();
        address[3] memory j = assay.getJury(caseId);
        commit(caseId, j[0], v3(1, 1, 1));
        vm.expectRevert(AssayEvaluator.RevealNotOpen.selector);
        reveal(caseId, j[0], v3(1, 1, 1));
    }

    function test_reveal_mismatch_reverts() public {
        (, uint256 caseId) = judgedCase();
        address[3] memory j = assay.getJury(caseId);
        commit(caseId, j[0], v3(1, 1, 1));
        commit(caseId, j[1], v3(1, 1, 1));
        commit(caseId, j[2], v3(1, 1, 1));
        vm.expectRevert(AssayEvaluator.CommitmentMismatch.selector);
        reveal(caseId, j[0], v3(0, 1, 1)); // changed its mind after seeing others commit
    }

    function test_commit_afterDeadline_reverts() public {
        (, uint256 caseId) = judgedCase();
        address[3] memory j = assay.getJury(caseId);
        bytes32 c = assay.commitmentOf(caseId, 0, j[0], v3(1, 1, 1), false, evidence(j[0]), salt(j[0]));
        vm.warp(vm.getBlockTimestamp() + 11 minutes);
        vm.prank(j[0]);
        vm.expectRevert(AssayEvaluator.CommitClosed.selector);
        assay.commitVote(caseId, c);
    }

    function test_finalize_tooEarly_reverts() public {
        (, uint256 caseId) = judgedCase();
        address[3] memory j = assay.getJury(caseId);
        commit(caseId, j[0], v3(1, 1, 1));
        commit(caseId, j[1], v3(1, 1, 1));
        commit(caseId, j[2], v3(1, 1, 1));
        reveal(caseId, j[0], v3(1, 1, 1));
        vm.expectRevert(AssayEvaluator.TooEarly.selector);
        assay.finalize(caseId);
    }

    function test_finalize_early_whenAllRevealed() public {
        (uint256 jobId, uint256 caseId) = judgedCase();
        voteAll(caseId, v3(1, 1, 1), v3(1, 1, 1), v3(1, 1, 1));
        // no warp: settles immediately
        assay.finalize(caseId);
        assertEq(uint8(_status(jobId)), uint8(AgenticCommerce.JobStatus.Completed));
    }

    function test_finalize_afterDeadline_withTwoReveals() public {
        (uint256 jobId, uint256 caseId) = judgedCase();
        address[3] memory j = assay.getJury(caseId);
        commit(caseId, j[0], v3(1, 1, 1));
        commit(caseId, j[1], v3(1, 1, 1));
        vm.warp(vm.getBlockTimestamp() + 11 minutes);
        reveal(caseId, j[0], v3(1, 1, 1));
        reveal(caseId, j[1], v3(1, 1, 1));
        vm.warp(vm.getBlockTimestamp() + 10 minutes);
        assay.finalize(caseId);
        assertEq(uint8(_status(jobId)), uint8(AgenticCommerce.JobStatus.Completed));
        // the silent juror lost SLASH from its bond
        assertEq(assay.getJuror(j[2]).bond, BOND - SLASH);
        assertEq(assay.getJuror(j[2]).missed, 1);
    }

    function test_startJudging_requiresSubmitted() public {
        vm.prank(client);
        uint256 jobId = kernel.createJob(provider, address(assay), block.timestamp + 1 days, "x", address(0));
        vm.prank(client);
        uint256 caseId = assay.registerCase(address(kernel), jobId, CRIT, kinds, "");
        vm.expectRevert(AssayEvaluator.WrongJobStatus.selector);
        assay.startJudging(caseId);
    }

    function test_registerCase_onlyClient_onlyOpen_onlyIfEvaluator() public {
        vm.prank(client);
        uint256 jobId = kernel.createJob(provider, address(assay), block.timestamp + 1 days, "x", address(0));
        vm.prank(provider);
        vm.expectRevert(AssayEvaluator.NotClient.selector);
        assay.registerCase(address(kernel), jobId, CRIT, kinds, "");

        vm.prank(client);
        uint256 other = kernel.createJob(provider, makeAddr("someoneElse"), block.timestamp + 1 days, "x", address(0));
        vm.prank(client);
        vm.expectRevert(AssayEvaluator.NotEvaluator.selector);
        assay.registerCase(address(kernel), other, CRIT, kinds, "");

        vm.prank(client);
        assay.registerCase(address(kernel), jobId, CRIT, kinds, "");
        vm.prank(client);
        vm.expectRevert(AssayEvaluator.CaseExists.selector);
        assay.registerCase(address(kernel), jobId, CRIT, kinds, "");
    }

    // ───── invariants from the plan ─────

    /// Invariant 2: a juror cannot settle the job on the kernel directly.
    function test_juror_cannotCallKernelComplete() public {
        (uint256 jobId,) = judgedCase();
        vm.prank(js[0]);
        vm.expectRevert(AgenticCommerce.Unauthorized.selector);
        kernel.complete(jobId, bytes32(0), "");
    }

    /// Invariant 1: the owner has no path to complete/reject; only finalize over reveals does.
    function test_owner_cannotSettle() public {
        (uint256 jobId, uint256 caseId) = judgedCase();
        vm.expectRevert(AgenticCommerce.Unauthorized.selector);
        kernel.complete(jobId, bytes32(0), ""); // test contract is the assay owner
        vm.expectRevert(AssayEvaluator.TooEarly.selector);
        assay.finalize(caseId);
    }

    /// Invariant 4: jurors earn the same for a complete and for a reject verdict.
    function test_fee_isVerdictNeutral() public {
        (, uint256 a) = judgedCase();
        voteAll(a, v3(1, 1, 1), v3(1, 1, 1), v3(1, 1, 1));
        assay.finalize(a);
        uint256 afterComplete = assay.earned(js[0]);

        (, uint256 b) = judgedCase();
        voteAll(b, v3(0, 0, 0), v3(0, 0, 0), v3(0, 0, 0));
        assay.finalize(b);
        assertEq(assay.earned(js[0]) - afterComplete, afterComplete);
        assertEq(afterComplete, FEE / 3);
    }

    /// Invariant 5: claimRefund after expiry is never blocked; the case is voided and the fee settles.
    function test_claimRefund_afterExpiry_notBlocked() public {
        (uint256 jobId, uint256 caseId) = judgedCase();
        vm.warp(vm.getBlockTimestamp() + 2 days);
        kernel.claimRefund(jobId);
        assertEq(uint8(_status(jobId)), uint8(AgenticCommerce.JobStatus.Expired));
        assay.finalize(caseId);
        assertEq(uint8(assay.getCase(caseId).status), uint8(AssayEvaluator.CaseStatus.Voided));
    }

    function test_feeSplit_andWithdraw() public {
        (, uint256 caseId) = judgedCase();
        voteAll(caseId, v3(1, 1, 1), v3(1, 1, 0), v3(1, 1, 1));
        assay.finalize(caseId);
        for (uint256 i; i < 3; ++i) {
            assertEq(assay.earned(js[i]), FEE / 3);
        }
        vm.prank(js[1]);
        assay.withdraw();
        assertEq(usdc.balanceOf(js[1]), FEE / 3);
        assertEq(usdc.balanceOf(treasury), FEE - 3 * (FEE / 3));
    }

    // ───── no quorum ─────

    function test_noQuorum_restartsOnce_thenRejects_andRefundsFee() public {
        // three more jurors so a restart can find a fresh jury
        addJuror("v4", makeAddr("op4"));
        addJuror("v5", makeAddr("op5"));
        addJuror("v6", makeAddr("op6"));
        (uint256 jobId, uint256 caseId) = judgedCase();
        address[3] memory first = assay.getJury(caseId);

        vm.warp(vm.getBlockTimestamp() + 21 minutes);
        assay.finalize(caseId); // nobody voted → restart
        AssayEvaluator.Case memory c = assay.getCase(caseId);
        assertEq(c.round, 1);
        assertEq(uint8(c.status), uint8(AssayEvaluator.CaseStatus.Committing));
        address[3] memory second = assay.getJury(caseId);
        for (uint256 i; i < 3; ++i) {
            for (uint256 k; k < 3; ++k) {
                assertTrue(second[i] != first[k], "silent jurors are excluded from the restart");
            }
        }

        uint256 before = usdc.balanceOf(client);
        vm.warp(vm.getBlockTimestamp() + 21 minutes);
        assay.finalize(caseId); // silent again → reject + refund
        assertEq(uint8(_status(jobId)), uint8(AgenticCommerce.JobStatus.Rejected));
        assertEq(usdc.balanceOf(client) - before, BUDGET + FEE);
    }

    function test_noQuorum_withoutSpareJurors_rejectsImmediately() public {
        (uint256 jobId, uint256 caseId) = judgedCase();
        vm.warp(vm.getBlockTimestamp() + 21 minutes);
        assay.finalize(caseId);
        assertEq(uint8(_status(jobId)), uint8(AgenticCommerce.JobStatus.Rejected));
    }

    // ───── slashing ─────

    function test_outvotedJuror_keepsBond_andIsPaid() public {
        (, uint256 caseId) = judgedCase();
        address[3] memory j = assay.getJury(caseId);
        voteAll(caseId, v3(1, 1, 1), v3(0, 0, 0), v3(1, 1, 1)); // j[1] is outvoted on every criterion
        assay.finalize(caseId);
        assertEq(assay.getJuror(j[1]).bond, BOND, "outvoted juror keeps its bond");
        assertEq(assay.getJuror(j[1]).missed, 0);
        assertEq(assay.earned(j[1]), FEE / 3, "outvoted juror is paid like the others");
        assertEq(assay.getJuror(j[1]).agreements, 0);
        assertEq(assay.getJuror(j[0]).agreements, 1);
    }
    function test_juror_deactivated_afterMaxMisses() public {
        for (uint256 i; i < 3; ++i) {
            (, uint256 caseId) = judgedCase();
            vm.warp(vm.getBlockTimestamp() + 21 minutes);
            assay.finalize(caseId); // no spare jurors → reject, all three slashed
        }
        assertFalse(assay.getJuror(js[0]).active);
        assertEq(assay.getJuror(js[0]).bond, BOND - 3 * SLASH);
    }

    // ───── operators & independence ─────

    function test_threeOperators_independent() public {
        (, uint256 caseId) = judgedCase();
        assertTrue(assay.getCase(caseId).independent);
    }

    function test_distinctOperators_preferred() public {
        usdc.mint(client, 10_000e6);
        // op1 adds two more jurors; with op1..op3 available no case may hold two op1 jurors
        address op1 = makeAddr("op1");
        addJuror("v1b", op1);
        addJuror("v1c", op1);
        for (uint256 r; r < 10; ++r) {
            vm.prevrandao(bytes32(r * 7919));
            (, uint256 caseId) = judgedCase();
            address[3] memory j = assay.getJury(caseId);
            uint256 fromOp1;
            for (uint256 i; i < 3; ++i) {
                if (assay.getJuror(j[i]).operator == op1) fromOp1++;
            }
            assertEq(fromOp1, 1);
            assertTrue(assay.getCase(caseId).independent);
        }
    }

    // ───── SpecLock hook ─────

    function test_specLock_blocksFundWithoutCriteria() public {
        vm.prank(client);
        uint256 jobId = kernel.createJob(provider, address(assay), block.timestamp + 1 days, "x", address(hook));
        vm.prank(provider);
        kernel.setBudget(jobId, BUDGET, "");
        vm.prank(client);
        vm.expectRevert(abi.encodeWithSelector(AssaySpecLockHook.CriteriaNotLocked.selector, jobId));
        kernel.fund(jobId, "");

        vm.prank(client);
        assay.registerCase(address(kernel), jobId, CRIT, kinds, "");
        vm.prank(client);
        kernel.fund(jobId, "");
        assertEq(uint8(_status(jobId)), uint8(AgenticCommerce.JobStatus.Funded));
    }

    function test_reclaimFee_whenJobRejectedBeforeFunding() public {
        vm.prank(client);
        uint256 jobId = kernel.createJob(provider, address(assay), block.timestamp + 1 days, "x", address(0));
        vm.prank(client);
        uint256 caseId = assay.registerCase(address(kernel), jobId, CRIT, kinds, "");
        vm.prank(client);
        kernel.reject(jobId, bytes32(0), "");
        uint256 before = usdc.balanceOf(client);
        assay.reclaimFee(caseId);
        assertEq(usdc.balanceOf(client) - before, FEE);
    }

    // ───── juror lifecycle ─────

    function test_exit_and_withdrawBond() public {
        address op = makeAddr("op1");
        vm.prank(op);
        assay.requestExit(js[0]);
        vm.prank(op);
        vm.expectRevert(AssayEvaluator.CannotExit.selector);
        assay.withdrawBond(js[0]);
        vm.warp(vm.getBlockTimestamp() + 1 days);
        vm.prank(op);
        assay.withdrawBond(js[0]);
        assertEq(usdc.balanceOf(op), BOND);
    }

    function test_onlyOperator_managesJuror() public {
        vm.prank(makeAddr("mallory"));
        vm.expectRevert(AssayEvaluator.NotOperator.selector);
        assay.requestExit(js[0]);
    }

    function test_prune_lowAgreement() public {
        usdc.mint(client, 10_000e6);
        addJuror("v4", makeAddr("op4")); // keeps 3 others available
        address loner = js[0];
        uint256 tries;
        while (assay.getJuror(loner).votes < 3 && tries < 40) {
            tries++;
            vm.prevrandao(bytes32(tries));
            (, uint256 caseId) = judgedCase();
            address[3] memory j = assay.getJury(caseId);
            uint8[][3] memory vs;
            for (uint256 i; i < 3; ++i) {
                vs[i] = j[i] == loner ? v3(0, 0, 0) : v3(1, 1, 1);
            }
            voteAll(caseId, vs[0], vs[1], vs[2]);
            assay.finalize(caseId);
        }
        assay.prune(loner);
        assertTrue(assay.getJuror(loner).pruned);
        assertEq(assay.getJuror(loner).bond, BOND, "pruning never touches the bond");
        vm.expectRevert(AssayEvaluator.CannotPrune.selector);
        assay.prune(js[1]);
    }
}

/// One operator runs all three jurors: the case still runs, flagged `independent = false`.
contract SingleOperatorTest is Base {
    function test_singleOperator_stillJudges_butNotIndependent() public {
        address op = makeAddr("solo");
        addJuror("s1", op);
        addJuror("s2", op);
        addJuror("s3", op);
        (uint256 jobId, uint256 caseId) = judgedCase();
        assertFalse(assay.getCase(caseId).independent);
        voteAll(caseId, v3(1, 1, 1), v3(1, 1, 1), v3(1, 1, 1));
        assay.finalize(caseId);
        assertEq(uint8(kernel.getJob(jobId).status), uint8(AgenticCommerce.JobStatus.Completed));
    }
}
