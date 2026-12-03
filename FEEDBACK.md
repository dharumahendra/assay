# Uniswap developer feedback

From building Assay's "self-funding juror" at ETHGlobal Agentic Markets (Dec 2026): an AI juror earns its fee in a
stablecoin and needs ETH for gas, so `AssayEvaluator.withdrawAsETH(minOut)` swaps the fee to ETH through Uniswap v3 on
Sepolia.

Integration points:

- [`contracts/evm/src/swap/UniswapV3FeeSwapper.sol`](contracts/evm/src/swap/UniswapV3FeeSwapper.sol): SwapRouter02
  `exactInputSingle` → WETH `withdraw` → ETH to the juror's payout address
- [`contracts/evm/src/AssayEvaluator.sol`](contracts/evm/src/AssayEvaluator.sol) `withdrawAsETH`: checks the payout's ETH
  balance delta against `minOut` (it does not trust the swapper's return value)
- [`contracts/evm/script/UniswapSetup.s.sol`](contracts/evm/script/UniswapSetup.s.sol): creates the mUSDC/WETH 0.3% pool
  with NonfungiblePositionManager and adds full-range liquidity
- [`services/workers/src/juror-node.ts`](services/workers/src/juror-node.ts) `withdraw-eth`: quotes QuoterV2, applies
  slippage, then calls `withdrawAsETH`

## What worked well

- The Sepolia deployments (SwapRouter02, NonfungiblePositionManager, Factory, QuoterV2, WETH) were enough to build the
  whole flow against a fresh token: create a pool, add liquidity, swap. Nothing had to be mocked on a Sepolia fork.
- `createAndInitializePoolIfNecessary` makes the setup script idempotent.
- Running the setup script and a `withdrawAsETH` on `anvil --fork-url <sepolia>` exercised the real contracts before
  spending testnet ETH (0.333 mUSDC → 0.000128 ETH through the new pool).

## Friction we noticed

1. **SwapRouter vs SwapRouter02 parameter structs.** Most examples and tutorials still show `ISwapRouter.ExactInputSingleParams`
   with a `deadline` field; SwapRouter02 (the router deployed on Sepolia) has no `deadline`, so the struct (and the
   function selector) differs. A short "which router is deployed on which chain, and which
   struct it takes" table next to the deployment addresses would help.
2. **`sqrtPriceX96` and token ordering.** Initialising a pool requires `sqrt(token1/token0)` in raw units, and which
   token is `token0` depends on address order, which differs between a fork, a local chain and Sepolia for the same
   script. We branch on `usdc < WETH`. A helper or worked example for "price P of token A in token B, with decimals" →
   `sqrtPriceX96` would help.
3. **QuoterV2 is not `view`.** `quoteExactInputSingle` is declared non-view and works by reverting internally, so a
   generated ABI makes clients send a transaction. It has to be called with `eth_call`/`simulateContract`. This is
   documented, but easy to miss when the ABI is the only thing you read.
4. **Sepolia liquidity.** Our test stablecoin had no pool, so we had to create one and provide liquidity ourselves.
   A faucet-funded "test stable / WETH" pool on Sepolia with known addresses would let projects demo swaps without
   provisioning liquidity.

## Requests

- A deployment table per chain that states the router version and its exact function signatures.
- A Solidity/TypeScript helper to compute `sqrtPriceX96` from a human price and token decimals.
- Mark QuoterV2 functions in the published ABI (or docs) as "call only".
