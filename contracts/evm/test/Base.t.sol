// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {AgenticCommerce} from "../src/vendor/erc8183/AgenticCommerce.sol";
import {AssayEvaluator} from "../src/AssayEvaluator.sol";
import {AssaySpecLockHook, IAssayCases} from "../src/AssaySpecLockHook.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";

/// Shared fixture: an ERC-8183 kernel (reference impl behind a UUPS proxy), MockUSDC, AssayEvaluator and jurors.
abstract contract Base is Test {
    MockUSDC usdc;
    AgenticCommerce kernel;
    AssayEvaluator assay;
    AssaySpecLockHook hook;

    address treasury = makeAddr("treasury");
    address client = makeAddr("client");
    address provider = makeAddr("provider");

    uint96 constant FEE = 3e6; // 3 mUSDC jury fee
    uint96 constant BOND = 50e6;
    uint96 constant SLASH = 5e6;
    uint256 constant BUDGET = 100e6;

    uint8[] kinds; // [MUST, MUST, SHOULD]
    bytes32 constant CRIT = keccak256("criteria"); // stands in for sha256(CriteriaDoc); sha256 is a precompile call and would eat vm.prank
    bytes32 constant DELIV = keccak256("deliverable");

    function setUp() public virtual {
        usdc = new MockUSDC();
        AgenticCommerce impl = new AgenticCommerce();
        kernel = AgenticCommerce(
            address(new ERC1967Proxy(address(impl), abi.encodeCall(AgenticCommerce.initialize, (address(usdc), treasury))))
        );
        assay = new AssayEvaluator(usdc, treasury, defaultParams());
        hook = new AssaySpecLockHook(IAssayCases(address(assay)));
        kernel.setHookWhitelist(address(hook), true);

        kinds.push(0);
        kinds.push(0);
        kinds.push(1);
        usdc.mint(client, 1_000e6);
        vm.prank(client);
        usdc.approve(address(kernel), type(uint256).max);
        vm.prank(client);
        usdc.approve(address(assay), type(uint256).max);
    }

    function defaultParams() internal pure returns (AssayEvaluator.Params memory) {
        return AssayEvaluator.Params({
            juryFee: FEE,
            jurorBond: BOND,
            slashAmount: SLASH,
            commitWindow: 10 minutes,
            revealWindow: 10 minutes,
            exitDelay: 1 days,
            maxMisses: 3,
            pruneMinVotes: 3,
            pruneMinAgreementBps: 5_000
        });
    }

    // ───── jurors ─────

    function addJuror(string memory name, address operator) internal returns (address juror) {
        juror = makeAddr(name);
        usdc.mint(operator, BOND);
        vm.startPrank(operator);
        usdc.approve(address(assay), BOND);
        assay.registerJuror(juror, juror, bytes32(0), 0, "model");
        vm.stopPrank();
    }

    /// Three jurors, each with its own operator.
    function addIndependentJurors() internal returns (address[3] memory js) {
        js[0] = addJuror("v1", makeAddr("op1"));
        js[1] = addJuror("v2", makeAddr("op2"));
        js[2] = addJuror("v3", makeAddr("op3"));
    }

    // ───── jobs ─────

    function newJob(address hook_) internal returns (uint256 jobId, uint256 caseId) {
        vm.prank(client);
        jobId = kernel.createJob(provider, address(assay), block.timestamp + 1 days, "write a report", hook_);
        vm.prank(client);
        caseId = assay.registerCase(address(kernel), jobId, CRIT, kinds, "https://assay.example/c");
        vm.prank(provider);
        kernel.setBudget(jobId, BUDGET, "");
        vm.prank(client);
        kernel.fund(jobId, "");
        vm.prank(provider);
        kernel.submit(jobId, DELIV, "");
    }

    function judgedCase() internal returns (uint256 jobId, uint256 caseId) {
        (jobId, caseId) = newJob(address(0));
        assay.startJudging(caseId);
    }

    // ───── votes ─────

    function v3(uint8 a, uint8 b, uint8 c) internal pure returns (uint8[] memory v) {
        v = new uint8[](3);
        (v[0], v[1], v[2]) = (a, b, c);
    }

    function evidence(address juror) internal pure returns (bytes32) {
        return keccak256(abi.encode("evidence", juror));
    }

    function salt(address juror) internal pure returns (bytes32) {
        return keccak256(abi.encode("salt", juror));
    }

    function commit(uint256 caseId, address juror, uint8[] memory verdicts) internal {
        uint8 round = assay.getCase(caseId).round;
        bytes32 c = assay.commitmentOf(caseId, round, juror, verdicts, false, evidence(juror), salt(juror));
        vm.prank(juror);
        assay.commitVote(caseId, c);
    }

    function reveal(uint256 caseId, address juror, uint8[] memory verdicts) internal {
        vm.prank(juror);
        assay.revealVote(
            caseId, verdicts, false, evidence(juror), salt(juror), keccak256("tee"), "model"
        );
    }

    function voteAll(uint256 caseId, uint8[] memory a, uint8[] memory b, uint8[] memory c) internal {
        address[3] memory j = assay.getJury(caseId);
        commit(caseId, j[0], a);
        commit(caseId, j[1], b);
        commit(caseId, j[2], c);
        reveal(caseId, j[0], a);
        reveal(caseId, j[1], b);
        reveal(caseId, j[2], c);
    }
}
