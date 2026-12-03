// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {AssayEvaluator} from "../src/AssayEvaluator.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";
import {UniswapV3FeeSwapper, ISwapRouter02} from "../src/swap/UniswapV3FeeSwapper.sol";

interface INonfungiblePositionManager {
    struct MintParams {
        address token0;
        address token1;
        uint24 fee;
        int24 tickLower;
        int24 tickUpper;
        uint256 amount0Desired;
        uint256 amount1Desired;
        uint256 amount0Min;
        uint256 amount1Min;
        address recipient;
        uint256 deadline;
    }

    function createAndInitializePoolIfNecessary(address token0, address token1, uint24 fee, uint160 sqrtPriceX96)
        external
        payable
        returns (address pool);
    function mint(MintParams calldata params)
        external
        payable
        returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1);
}

interface IWETH {
    function deposit() external payable;
    function approve(address, uint256) external returns (bool);
}

/// Sepolia: create a MockUSDC/WETH 0.3% Uniswap v3 pool (if missing), add full-range liquidity, deploy the
/// UniswapV3FeeSwapper and plug it into AssayEvaluator. Addresses from docs.uniswap.org (Ethereum Sepolia).
///
///   forge script script/UniswapSetup.s.sol --rpc-url sepolia --broadcast --private-key $EVM_DEPLOYER_KEY
///
/// Env (optional): LP_ETH (wei, default 0.01 ether). Price: 1 mUSDC = 0.0004 ETH (ETH = 2,500 USDC).
contract UniswapSetup is Script {
    address constant NPM = 0x1238536071E1c677A632429e3655c799b22cDA52;
    address constant ROUTER = 0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E;
    address constant WETH = 0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14;
    uint24 constant FEE = 3000;
    int24 constant MAX_TICK = 887220; // full range for tick spacing 60

    function run() external {
        string memory path = string.concat("deployments/", vm.toString(block.chainid), ".json");
        string memory json = vm.readFile(path);
        address usdc = vm.parseJsonAddress(json, ".feeToken");
        AssayEvaluator assay = AssayEvaluator(vm.parseJsonAddress(json, ".assay"));
        uint256 ethIn = vm.envOr("LP_ETH", uint256(0.01 ether));
        uint256 usdcIn = ethIn / 4e8; // 0.0004 ETH per 1e6 units

        (address t0, address t1) = usdc < WETH ? (usdc, WETH) : (WETH, usdc);
        // sqrt(token1/token0 in raw units) * 2^96; WETH per USDC raw = 4e8, sqrt = 2e4
        uint160 sqrtPriceX96 = usdc < WETH ? uint160(20_000 << 96) : uint160((uint256(1) << 96) / 20_000);

        vm.startBroadcast();
        address pool = INonfungiblePositionManager(NPM).createAndInitializePoolIfNecessary(t0, t1, FEE, sqrtPriceX96);
        MockUSDC(usdc).mint(msg.sender, usdcIn);
        IWETH(WETH).deposit{value: ethIn}();
        IERC20(usdc).approve(NPM, usdcIn);
        IWETH(WETH).approve(NPM, ethIn);
        (uint256 a0, uint256 a1) = usdc < WETH ? (usdcIn, ethIn) : (ethIn, usdcIn);
        (, uint128 liquidity,,) = INonfungiblePositionManager(NPM).mint(
            INonfungiblePositionManager.MintParams({
                token0: t0,
                token1: t1,
                fee: FEE,
                tickLower: -MAX_TICK,
                tickUpper: MAX_TICK,
                amount0Desired: a0,
                amount1Desired: a1,
                amount0Min: 0,
                amount1Min: 0,
                recipient: msg.sender,
                deadline: block.timestamp + 1 hours
            })
        );
        UniswapV3FeeSwapper swapper = new UniswapV3FeeSwapper(ISwapRouter02(ROUTER), WETH, FEE);
        assay.setFeeSwapper(swapper);
        vm.stopBroadcast();

        vm.writeJson(vm.toString(address(swapper)), path, ".feeSwapper");
        vm.writeJson(vm.toString(pool), path, ".uniswapPool");
        console2.log("pool     ", pool);
        console2.log("liquidity", liquidity);
        console2.log("swapper  ", address(swapper));
    }
}
