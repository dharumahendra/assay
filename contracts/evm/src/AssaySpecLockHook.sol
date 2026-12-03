// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import {IACPHook} from "./vendor/erc8183/IACPHook.sol";
import {AgenticCommerce} from "./vendor/erc8183/AgenticCommerce.sol";

interface IAssayCases {
    function caseOf(address kernel, uint256 jobId) external view returns (uint256);
}

/// @title AssaySpecLockHook
/// @notice Optional ERC-8183 hook: `fund()` reverts until the job's criteria are registered (hash-locked) with Assay.
/// Without it a client could fund first and lock criteria later, after seeing the work. The kernel calls the hook,
/// so `msg.sender` is the kernel.
contract AssaySpecLockHook is IACPHook {
    IAssayCases public immutable assay;

    error CriteriaNotLocked(uint256 jobId);

    constructor(IAssayCases assay_) {
        assay = assay_;
    }

    function beforeAction(uint256 jobId, bytes4 selector, bytes calldata) external view {
        if (selector == AgenticCommerce.fund.selector && assay.caseOf(msg.sender, jobId) == 0) {
            revert CriteriaNotLocked(jobId);
        }
    }

    function afterAction(uint256, bytes4, bytes calldata) external {}

    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return interfaceId == type(IACPHook).interfaceId || interfaceId == type(IERC165).interfaceId;
    }
}
