// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {AssayEvaluator} from "../src/AssayEvaluator.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";

/// The juror runner builds commitments in TypeScript (packages/shared/src/evm.ts). Both sides must agree byte for
/// byte; this test and packages/shared/src/evm.test.ts read the same test/vectors.json.
contract VectorsTest is Test {
    function test_commitmentVectors_matchTypeScript() public {
        string memory json = vm.readFile("test/vectors.json");
        address token = address(new MockUSDC());
        AssayEvaluator.Params memory p = AssayEvaluator.Params({
            juryFee: 1,
            jurorBond: 1,
            slashAmount: 1,
            commitWindow: 60,
            revealWindow: 60,
            exitDelay: 0,
            maxMisses: 1,
            pruneMinVotes: 1,
            pruneMinAgreementBps: 0
        });
        uint256 n;
        while (vm.keyExistsJson(json, string.concat(".vectors[", vm.toString(n), "]"))) n++;
        assertGt(n, 0);
        for (uint256 i; i < n; ++i) {
            string memory k = string.concat(".vectors[", vm.toString(i), "]");
            address assay = vm.parseJsonAddress(json, string.concat(k, ".assay"));
            vm.chainId(vm.parseJsonUint(json, string.concat(k, ".chainId")));
            deployCodeTo("AssayEvaluator.sol:AssayEvaluator", abi.encode(IERC20(token), address(1), p), assay);
            uint256[] memory raw = vm.parseJsonUintArray(json, string.concat(k, ".verdicts"));
            uint8[] memory verdicts = new uint8[](raw.length);
            for (uint256 x; x < raw.length; ++x) {
                verdicts[x] = uint8(raw[x]);
            }
            bytes32 got = AssayEvaluator(assay).commitmentOf(
                vm.parseJsonUint(json, string.concat(k, ".caseId")),
                uint8(vm.parseJsonUint(json, string.concat(k, ".round"))),
                vm.parseJsonAddress(json, string.concat(k, ".juror")),
                verdicts,
                vm.parseJsonBool(json, string.concat(k, ".injectionFlag")),
                vm.parseJsonBytes32(json, string.concat(k, ".evidenceHash")),
                vm.parseJsonBytes32(json, string.concat(k, ".salt"))
            );
            assertEq(got, vm.parseJsonBytes32(json, string.concat(k, ".commitment")));
        }
    }
}
