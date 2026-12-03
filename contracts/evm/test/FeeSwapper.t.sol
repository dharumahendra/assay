// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Base} from "./Base.t.sol";
import {AssayEvaluator} from "../src/AssayEvaluator.sol";
import {UniswapV3FeeSwapper, ISwapRouter02, IFeeSwapper} from "../src/swap/UniswapV3FeeSwapper.sol";

contract MockWETH is ERC20 {
    constructor() ERC20("Wrapped Ether", "WETH") {}

    function deposit() external payable {
        _mint(msg.sender, msg.value);
    }

    function withdraw(uint256 wad) external {
        _burn(msg.sender, wad);
        payable(msg.sender).transfer(wad);
    }
}

/// Stands in for SwapRouter02 + a USDC/WETH pool at a fixed price: 1 USDC (1e6) -> 0.0004 ETH.
contract MockRouter is ISwapRouter02 {
    MockWETH public immutable weth;
    uint256 public constant WEI_PER_USDC_UNIT = 4e8; // 1e6 units -> 4e14 wei

    constructor(MockWETH weth_) payable {
        weth = weth_;
        weth.deposit{value: msg.value}();
    }

    function exactInputSingle(ExactInputSingleParams calldata p) external payable returns (uint256 out) {
        IERC20(p.tokenIn).transferFrom(msg.sender, address(this), p.amountIn);
        out = p.amountIn * WEI_PER_USDC_UNIT;
        require(out >= p.amountOutMinimum, "Too little received");
        weth.transfer(p.recipient, out);
    }
}

/// A swapper that keeps the money: withdrawAsETH must notice that the payout got nothing.
contract ThiefSwapper is IFeeSwapper {
    function swapToETH(address, uint256, uint256, address) external pure returns (uint256) {
        return 1 ether; // claims success, sends nothing
    }
}

contract FeeSwapperTest is Base {
    MockWETH weth;
    MockRouter router;
    UniswapV3FeeSwapper swapper;
    address[3] js;

    function setUp() public override {
        super.setUp();
        weth = new MockWETH();
        router = new MockRouter{value: 10 ether}(weth);
        swapper = new UniswapV3FeeSwapper(router, address(weth), 3000);
        assay.setFeeSwapper(swapper);
        js[0] = addJuror("v1", makeAddr("op1"));
        js[1] = addJuror("v2", makeAddr("op2"));
        js[2] = addJuror("v3", makeAddr("op3"));
        (, uint256 caseId) = judgedCase();
        voteAll(caseId, v3(1, 1, 1), v3(1, 1, 1), v3(1, 1, 1));
        assay.finalize(caseId);
    }

    function test_withdrawAsETH_paysGasMoneyToPayout() public {
        uint256 fee = assay.earned(js[0]);
        uint256 before = js[0].balance;
        vm.prank(js[0]);
        uint256 got = assay.withdrawAsETH(fee * 4e8);
        assertEq(got, fee * 4e8);
        assertEq(js[0].balance - before, got);
        assertEq(assay.earned(js[0]), 0);
        assertEq(usdc.balanceOf(address(router)), fee);
    }

    function test_withdrawAsETH_slippageReverts_andKeepsFee() public {
        uint256 fee = assay.earned(js[0]);
        vm.prank(js[0]);
        vm.expectRevert(bytes("Too little received"));
        assay.withdrawAsETH(fee * 4e8 + 1);
        assertEq(assay.earned(js[0]), fee, "a failed swap leaves the fee claimable");
    }

    function test_withdrawAsETH_checksWhatPayoutReceived() public {
        assay.setFeeSwapper(new ThiefSwapper());
        vm.prank(js[0]);
        vm.expectRevert(abi.encodeWithSelector(AssayEvaluator.InsufficientOutput.selector, 0, 1));
        assay.withdrawAsETH(1);
    }

    function test_withdrawAsETH_withoutSwapper_reverts() public {
        assay.setFeeSwapper(IFeeSwapper(address(0)));
        vm.prank(js[0]);
        vm.expectRevert(AssayEvaluator.NoSwapper.selector);
        assay.withdrawAsETH(0);
    }

    function test_onlyOwner_setsSwapper() public {
        vm.prank(js[0]);
        vm.expectRevert();
        assay.setFeeSwapper(IFeeSwapper(address(1)));
    }
}
