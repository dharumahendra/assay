// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @notice What AssayEvaluator needs to turn a juror's fee into native gas money. Small on purpose, so a Uniswap v4 /
/// Universal Router adapter can replace this one without touching the evaluator.
interface IFeeSwapper {
    /// Swap `amountIn` of `tokenIn` (already transferred to the swapper) to native ETH sent to `to`.
    function swapToETH(address tokenIn, uint256 amountIn, uint256 minOut, address to) external returns (uint256 amountOut);
}

/// @dev Uniswap SwapRouter02 (IV3SwapRouter) single-hop exact input. No deadline field in SwapRouter02.
interface ISwapRouter02 {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function exactInputSingle(ExactInputSingleParams calldata params) external payable returns (uint256 amountOut);
}

interface IWETH9 {
    function withdraw(uint256) external;
}

/// @title UniswapV3FeeSwapper
/// @notice "Self-funding juror": jurors earn fees in USDC but pay commit/reveal gas in ETH. This adapter swaps the fee
/// USDC -> WETH on a Uniswap v3 pool through SwapRouter02, unwraps it and sends ETH to the juror's payout address.
contract UniswapV3FeeSwapper is IFeeSwapper {
    using SafeERC20 for IERC20;

    ISwapRouter02 public immutable router;
    address public immutable weth;
    uint24 public immutable poolFee;

    error EthTransferFailed();

    constructor(ISwapRouter02 router_, address weth_, uint24 poolFee_) {
        router = router_;
        weth = weth_;
        poolFee = poolFee_;
    }

    function swapToETH(address tokenIn, uint256 amountIn, uint256 minOut, address to)
        external
        returns (uint256 amountOut)
    {
        IERC20(tokenIn).forceApprove(address(router), amountIn);
        amountOut = router.exactInputSingle(
            ISwapRouter02.ExactInputSingleParams({
                tokenIn: tokenIn,
                tokenOut: weth,
                fee: poolFee,
                recipient: address(this),
                amountIn: amountIn,
                amountOutMinimum: minOut,
                sqrtPriceLimitX96: 0
            })
        );
        IWETH9(weth).withdraw(amountOut);
        (bool ok,) = to.call{value: amountOut}("");
        if (!ok) revert EthTransferFailed();
    }

    /// @dev WETH9.withdraw sends ETH here.
    receive() external payable {}
}
