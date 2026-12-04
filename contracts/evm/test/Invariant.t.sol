// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {StdInvariant} from "forge-std/StdInvariant.sol";
import {Test, console} from "forge-std/Test.sol";
import {Base} from "./Base.t.sol";
import {AgenticCommerce} from "../src/vendor/erc8183/AgenticCommerce.sol";
import {AssayEvaluator} from "../src/AssayEvaluator.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";

/// Calls the protocol in a random order (PLAN §10 A9): open cases, commit, reveal or stay silent, let time pass,
/// finalize, claimRefund after expiry, reclaim fees, withdraw, exit, and owner actions. Every call may revert; the
/// invariants below must hold after any sequence.
contract Handler is Test {
    AgenticCommerce kernel;
    AssayEvaluator assay;
    MockUSDC usdc;
    address client;
    address provider;
    address owner;
    address[] public jurors;
    uint8[] kinds;

    uint256[] public caseIds;
    mapping(uint256 => uint8) public firstFinal; // case → first terminal CaseStatus seen (0 = none yet)
    mapping(uint256 => uint8) public firstKernelFinal; // job → first terminal JobStatus seen
    bool public terminalChanged;

    uint256 constant BUDGET = 100e6;

    constructor(AgenticCommerce k, AssayEvaluator a, MockUSDC u, address c, address p, address o, address[] memory js, uint8[] memory ks) {
        (kernel, assay, usdc, client, provider, owner, jurors, kinds) = (k, a, u, c, p, o, js, ks);
    }

    /// Any case for odd seeds, one of the three newest for even seeds (where votes are happening).
    function _case(uint256 seed) internal view returns (uint256) {
        if (seed % 2 == 0) return caseIds[caseIds.length - 1 - ((seed / 2) % (caseIds.length < 3 ? caseIds.length : 3))];
        return caseIds[seed % caseIds.length];
    }

    function _verdicts(uint256 seed) internal view returns (uint8[] memory v) {
        v = new uint8[](kinds.length);
        for (uint256 i; i < v.length; ++i) v[i] = uint8((seed >> (i * 2)) % 3); // FAIL, PASS or UNSURE
    }

    function _salt(address j, uint256 caseId) internal pure returns (bytes32) {
        return keccak256(abi.encode("salt", j, caseId));
    }

    // ───── actions ─────

    function openCase(uint256 seed) external {
        uint256 expiry = block.timestamp + 1 hours + (seed % 3 days);
        vm.prank(client);
        uint256 jobId = kernel.createJob(provider, address(assay), expiry, "job", address(0));
        vm.prank(client);
        uint256 caseId = assay.registerCase(address(kernel), jobId, keccak256(abi.encode(seed)), kinds, "");
        caseIds.push(caseId);
        if (seed % 5 == 0) return; // stays Open: lets reclaimFee and client reject paths happen
        vm.prank(provider);
        kernel.setBudget(jobId, BUDGET, "");
        vm.prank(client);
        kernel.fund(jobId, "");
        if (seed % 7 == 0) return; // funded, never submitted: only claimRefund can end it
        vm.prank(provider);
        kernel.submit(jobId, keccak256("deliverable"), "");
    }

    function startJudging(uint256 seed) external {
        if (caseIds.length == 0) return;
        try assay.startJudging(_case(seed)) {} catch {}
    }

    function commit(uint256 seed, uint256 who, uint256 vseed) external {
        if (caseIds.length == 0) return;
        uint256 caseId = _case(seed);
        address[3] memory j = assay.getJury(caseId);
        address juror = j[who % 3];
        if (juror == address(0)) return;
        uint8 round = assay.getCase(caseId).round;
        bytes32 c = assay.commitmentOf(caseId, round, juror, _verdicts(vseed), false, keccak256("ev"), _salt(juror, caseId));
        vm.prank(juror);
        try assay.commitVote(caseId, c) {} catch {}
        lastVerdicts[caseId][round][juror] = vseed;
    }

    mapping(uint256 => mapping(uint8 => mapping(address => uint256))) lastVerdicts;

    function reveal(uint256 seed, uint256 who) external {
        if (caseIds.length == 0) return;
        uint256 caseId = _case(seed);
        address juror = assay.getJury(caseId)[who % 3];
        if (juror == address(0)) return;
        uint8 round = assay.getCase(caseId).round;
        vm.prank(juror);
        try assay.revealVote(caseId, _verdicts(lastVerdicts[caseId][round][juror]), false, keccak256("ev"), _salt(juror, caseId), bytes32(0), "m") {} catch {}
    }

    /// The whole jury of one case votes in one go; bits of `absent` make jurors skip their commit or their reveal, so
    /// full, two-of-three and no-quorum rounds all happen. Verdicts lean towards PASS so Completed is reached too.
    function juryVotes(uint256 seed, uint8 absent, uint256 vseed) external {
        if (caseIds.length == 0) return;
        uint256 caseId = _case(seed * 2);
        AssayEvaluator.Case memory c = assay.getCase(caseId);
        if (c.status == AssayEvaluator.CaseStatus.Registered) {
            try assay.startJudging(caseId) {} catch {}
            c = assay.getCase(caseId);
        }
        if (c.status != AssayEvaluator.CaseStatus.Committing) return;
        address[3] memory j = assay.getJury(caseId);
        uint8[] memory v = vseed % 3 == 0 ? _verdicts(vseed) : _allPass();
        for (uint256 w; w < 3; ++w) {
            if (absent & uint8(1 << w) != 0) continue;
            bytes32 cm = assay.commitmentOf(caseId, c.round, j[w], v, false, keccak256("ev"), _salt(j[w], caseId));
            vm.prank(j[w]);
            try assay.commitVote(caseId, cm) {} catch {}
        }
        for (uint256 w; w < 3; ++w) {
            if (absent & uint8(1 << (w + 3)) != 0) continue;
            vm.prank(j[w]);
            try assay.revealVote(caseId, v, false, keccak256("ev"), _salt(j[w], caseId), bytes32(0), "m") {} catch {}
        }
    }

    function _allPass() internal view returns (uint8[] memory v) {
        v = new uint8[](kinds.length);
        for (uint256 i; i < v.length; ++i) v[i] = 1;
    }

    /// Mostly minutes (inside commit and reveal windows), one jump in ten up to two days (deadlines and expiry).
    function warp(uint256 secs) external {
        vm.warp(block.timestamp + (secs % 10 == 0 ? bound(secs, 1 hours, 2 days) : bound(secs, 1, 25 minutes)));
    }

    // how often each path was reached, so a passing run is known to have exercised it
    uint256 public nCompleted;
    uint256 public nRejected;
    uint256 public nVoided;
    uint256 public nRestarted;
    uint256 public nRefundClaimed;
    uint256 public nFeeReclaimed;

    function finalize(uint256 seed) external {
        if (caseIds.length == 0) return;
        uint256 caseId = _case(seed);
        uint8 roundBefore = assay.getCase(caseId).round;
        try assay.finalize(caseId) {
            AssayEvaluator.Case memory c = assay.getCase(caseId);
            if (c.status == AssayEvaluator.CaseStatus.Completed) nCompleted++;
            else if (c.status == AssayEvaluator.CaseStatus.Rejected) nRejected++;
            else if (c.status == AssayEvaluator.CaseStatus.Voided) nVoided++;
            else if (c.round > roundBefore) nRestarted++;
        } catch {}
    }

    function claimRefund(uint256 seed) external {
        if (caseIds.length == 0) return;
        try kernel.claimRefund(assay.getCase(_case(seed)).jobId) {
            nRefundClaimed++;
        } catch {}
    }

    function clientRejectsOpenJob(uint256 seed) external {
        if (caseIds.length == 0) return;
        vm.prank(client);
        try kernel.reject(assay.getCase(_case(seed)).jobId, bytes32(0), "") {} catch {}
    }

    function reclaimFee(uint256 seed) external {
        if (caseIds.length == 0) return;
        try assay.reclaimFee(_case(seed)) {
            nFeeReclaimed++;
        } catch {}
    }

    function jurorWithdraws(uint256 who) external {
        vm.prank(jurors[who % jurors.length]);
        try assay.withdraw() {} catch {}
    }

    function operatorExits(uint256 who) external {
        address j = jurors[who % jurors.length];
        vm.prank(assay.getJuror(j).operator);
        try assay.requestExit(j) {} catch {}
    }

    function operatorWithdrawsBond(uint256 who) external {
        address j = jurors[who % jurors.length];
        vm.prank(assay.getJuror(j).operator);
        try assay.withdrawBond(j) {} catch {}
    }

    /// The owner does everything it is allowed to; none of it may move escrow or settle a case.
    function ownerActs(uint256 seed) external {
        vm.startPrank(owner);
        address t = address(uint160(uint256(keccak256(abi.encode("treasury", seed)))));
        try assay.setTreasury(t) {
            treasuries.push(t);
        } catch {}
        if (caseIds.length > 0) {
            uint256 jobId = assay.getCase(_case(seed)).jobId;
            try kernel.complete(jobId, bytes32(0), "") {} catch {}
            try kernel.reject(jobId, bytes32(0), "") {} catch {}
        }
        vm.stopPrank();
    }

    /// Record the first terminal status of every case and job; flag it if either changes later.
    function recordTerminal() public {
        for (uint256 i; i < caseIds.length; ++i) {
            AssayEvaluator.Case memory c = assay.getCase(caseIds[i]);
            uint8 s = uint8(c.status);
            if (s >= uint8(AssayEvaluator.CaseStatus.Completed)) {
                if (firstFinal[caseIds[i]] == 0) firstFinal[caseIds[i]] = s;
                else if (firstFinal[caseIds[i]] != s) terminalChanged = true;
            }
            uint8 k = uint8(kernel.getJob(c.jobId).status);
            if (k >= uint8(AgenticCommerce.JobStatus.Completed)) {
                if (firstKernelFinal[c.jobId] == 0) firstKernelFinal[c.jobId] = k;
                else if (firstKernelFinal[c.jobId] != k) terminalChanged = true;
            }
        }
    }

    address[] public treasuries; // every treasury the owner switched to

    function treasuryCount() external view returns (uint256) {
        return treasuries.length;
    }

    function caseCount() external view returns (uint256) {
        return caseIds.length;
    }

    function jurorCount() external view returns (uint256) {
        return jurors.length;
    }
}

contract AssayInvariantTest is StdInvariant, Base {
    Handler h;
    address[] js;
    address[] holders;

    function setUp() public override {
        super.setUp();
        // six jurors under six operators, so a restart can find a fresh jury of three
        for (uint256 i; i < 6; ++i) {
            address op = makeAddr(string(abi.encode("op", i)));
            js.push(addJuror(string(abi.encode("juror", i)), op));
            holders.push(op);
            holders.push(js[i]);
        }
        h = new Handler(kernel, assay, usdc, client, provider, address(this), js, kinds);
        targetContract(address(h));
        bytes4[] memory sel = new bytes4[](16);
        sel[14] = Handler.juryVotes.selector;
        sel[15] = Handler.juryVotes.selector; // twice: picked twice as often
        sel[0] = Handler.openCase.selector;
        sel[1] = Handler.startJudging.selector;
        sel[2] = Handler.commit.selector;
        sel[3] = Handler.reveal.selector;
        sel[4] = Handler.warp.selector;
        sel[5] = Handler.finalize.selector;
        sel[6] = Handler.claimRefund.selector;
        sel[7] = Handler.clientRejectsOpenJob.selector;
        sel[8] = Handler.reclaimFee.selector;
        sel[9] = Handler.jurorWithdraws.selector;
        sel[10] = Handler.operatorExits.selector;
        sel[11] = Handler.operatorWithdrawsBond.selector;
        sel[12] = Handler.ownerActs.selector;
        sel[13] = Handler.recordTerminal.selector;
        targetSelector(FuzzSelector({addr: address(h), selectors: sel}));
        holders.push(client);
        holders.push(provider);
        holders.push(treasury);
        holders.push(address(kernel));
        holders.push(address(assay));
    }

    /// The handler itself can drive a case to settlement (guards against invariants passing on a handler that never
    /// reaches the interesting states).
    function test_handler_reachesSettlement() public {
        h.openCase(1);
        h.startJudging(0);
        for (uint256 w; w < 3; ++w) h.commit(0, w, 21);
        for (uint256 w; w < 3; ++w) h.reveal(0, w);
        h.finalize(0);
        assertEq(h.nCompleted() + h.nRejected(), 1);
        // a second case nobody votes on: restart once, then reject with refund
        h.openCase(2);
        h.startJudging(1);
        h.warp(11 minutes);
        h.finalize(1);
        assertEq(h.nRestarted(), 1);
        h.warp(11 minutes);
        h.finalize(1);
        assertEq(h.nRejected() + h.nCompleted(), 2);
    }

    /// Coverage across all runs (summed in storage that survives between runs is not available, so this logs per run;
    /// `forge test --match-contract AssayInvariantTest -vv` prints it).
    function afterInvariant() public view {
        uint256[6] memory by;
        for (uint256 i; i < h.caseCount(); ++i) by[uint8(assay.getCase(h.caseIds(i)).status)]++;
        console.log("cases", h.caseCount());
        console.log("final status registered / committing", by[1], by[2]);
        console.log("final status completed / rejected / voided", by[3], by[4], by[5]);
        console.log("completed / rejected / voided", h.nCompleted(), h.nRejected(), h.nVoided());
        console.log("restarted / refundClaimed / feeReclaimed", h.nRestarted(), h.nRefundClaimed(), h.nFeeReclaimed());
    }

    /// The kernel holds exactly the budgets of jobs still in escrow (Funded or Submitted): nothing leaks, nothing is stuck.
    function invariant_kernelHoldsExactlyOpenEscrow() public view {
        uint256 sum;
        for (uint256 i; i < h.caseCount(); ++i) {
            AgenticCommerce.Job memory job = kernel.getJob(assay.getCase(h.caseIds(i)).jobId);
            if (job.status == AgenticCommerce.JobStatus.Funded || job.status == AgenticCommerce.JobStatus.Submitted) {
                sum += job.budget;
            }
        }
        assertEq(usdc.balanceOf(address(kernel)), sum);
    }

    /// AssayEvaluator holds exactly: bonds + fees earned but not withdrawn + jury fees of cases not settled yet.
    function invariant_assayHoldsExactlyWhatItOwes() public view {
        uint256 owed;
        for (uint256 i; i < h.jurorCount(); ++i) {
            address j = h.jurors(i);
            owed += assay.getJuror(j).bond + assay.earned(j);
        }
        for (uint256 i; i < h.caseCount(); ++i) {
            AssayEvaluator.Case memory c = assay.getCase(h.caseIds(i));
            if (c.status == AssayEvaluator.CaseStatus.Registered || c.status == AssayEvaluator.CaseStatus.Committing) {
                owed += c.juryFee;
            }
        }
        assertEq(usdc.balanceOf(address(assay)), owed);
    }

    /// No token is created or lost: the whole supply sits with client, provider, jurors, operators, the two contracts
    /// and the treasuries (slashes and rounding dust). Nothing reaches anyone else, the owner included.
    function invariant_noTokenLeaksToStrangers() public view {
        uint256 known;
        for (uint256 i; i < holders.length; ++i) known += usdc.balanceOf(holders[i]);
        for (uint256 i; i < h.treasuryCount(); ++i) {
            address t = h.treasuries(i);
            bool dup;
            for (uint256 k; k < i; ++k) if (h.treasuries(k) == t) dup = true;
            if (!dup && t != treasury) known += usdc.balanceOf(t);
        }
        assertEq(usdc.balanceOf(address(this)), 0); // the owner
        assertEq(known, usdc.totalSupply());
    }

    /// A settled case, or a finished job, never changes outcome (no double settlement, no flip).
    function invariant_settlementIsFinal() public {
        h.recordTerminal();
        assertFalse(h.terminalChanged());
    }

    /// The case outcome and the kernel outcome agree: Completed ⇒ job Completed, Rejected ⇒ job Rejected.
    function invariant_caseMatchesKernel() public view {
        for (uint256 i; i < h.caseCount(); ++i) {
            AssayEvaluator.Case memory c = assay.getCase(h.caseIds(i));
            AgenticCommerce.JobStatus k = kernel.getJob(c.jobId).status;
            if (c.status == AssayEvaluator.CaseStatus.Completed) assertEq(uint8(k), uint8(AgenticCommerce.JobStatus.Completed));
            if (c.status == AssayEvaluator.CaseStatus.Rejected) assertEq(uint8(k), uint8(AgenticCommerce.JobStatus.Rejected));
        }
    }

    /// Only AssayEvaluator ever settled a job: the owner's direct complete/reject attempts all failed, so every
    /// Completed job has a Completed case.
    function invariant_onlyTheContractSettles() public view {
        for (uint256 i; i < h.caseCount(); ++i) {
            AssayEvaluator.Case memory c = assay.getCase(h.caseIds(i));
            if (kernel.getJob(c.jobId).status == AgenticCommerce.JobStatus.Completed) {
                assertEq(uint8(c.status), uint8(AssayEvaluator.CaseStatus.Completed));
            }
        }
    }
}
