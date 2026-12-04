// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {AgenticCommerce} from "../src/vendor/erc8183/AgenticCommerce.sol";
import {AssayEvaluator} from "../src/AssayEvaluator.sol";
import {AssaySpecLockHook, IAssayCases} from "../src/AssaySpecLockHook.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";

/// Deploys MockUSDC (unless FEE_TOKEN is set), the ERC-8183 reference kernel behind a UUPS proxy, AssayEvaluator
/// and the SpecLock hook, then writes deployments/<chainid>.json.
///
///   forge script script/Deploy.s.sol --rpc-url sepolia --broadcast --private-key $DEPLOYER_KEY
///
/// Env (all optional): FEE_TOKEN, TREASURY, KERNEL (reuse an existing ERC-8183 kernel instead of deploying one),
/// APPEAL_FEE (default 1 mUSDC), APPEAL_WINDOW (seconds, default 600; 0 = no appeals).
contract Deploy is Script {
    function run() external {
        address deployer = msg.sender;
        address treasury = vm.envOr("TREASURY", deployer);

        vm.startBroadcast();
        address token = vm.envOr("FEE_TOKEN", address(0));
        if (token == address(0)) token = address(new MockUSDC());

        address kernel = vm.envOr("KERNEL", address(0));
        bool ownKernel = kernel == address(0);
        if (ownKernel) {
            AgenticCommerce impl = new AgenticCommerce();
            kernel = address(
                new ERC1967Proxy(address(impl), abi.encodeCall(AgenticCommerce.initialize, (token, treasury)))
            );
        }

        AssayEvaluator assay = new AssayEvaluator(
            IERC20(token),
            treasury,
            AssayEvaluator.Params({
                juryFee: 1e6, // 1 mUSDC per case, split among revealing jurors
                jurorBond: 10e6,
                slashAmount: 1e6,
                commitWindow: 15 minutes,
                revealWindow: 15 minutes,
                exitDelay: 1 hours,
                maxMisses: 3,
                pruneMinVotes: 5,
                pruneMinAgreementBps: 5_000
            })
        );
        // v2 appeal: the losing party may ask three other jurors once, within the window (0 turns appeals off)
        assay.setAppealTerms(uint96(vm.envOr("APPEAL_FEE", uint256(1e6))), uint32(vm.envOr("APPEAL_WINDOW", uint256(10 minutes))));
        AssaySpecLockHook hook = new AssaySpecLockHook(IAssayCases(address(assay)));
        if (ownKernel) AgenticCommerce(kernel).setHookWhitelist(address(hook), true);
        vm.stopBroadcast();

        string memory o = "deploy";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeUint(o, "deployBlock", block.number);
        vm.serializeAddress(o, "feeToken", token);
        vm.serializeAddress(o, "kernel", kernel);
        vm.serializeAddress(o, "hook", address(hook));
        vm.serializeAddress(o, "treasury", treasury);
        string memory json = vm.serializeAddress(o, "assay", address(assay));
        vm.writeJson(json, string.concat("deployments/", vm.toString(block.chainid), ".json"));

        console2.log("feeToken", token);
        console2.log("kernel  ", kernel);
        console2.log("assay   ", address(assay));
        console2.log("hook    ", address(hook));
    }
}
