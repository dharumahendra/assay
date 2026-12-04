# Sepolia runbook (deploy → ENS jurors → two showcase cases)

The order of commands to put Assay live on Ethereum Sepolia, written for Windows PowerShell from the repo root. Every
step was run on a Sepolia fork (anvil `--fork-url`), not yet on Sepolia itself. Each step says what to check before
going on. Record the tx links you get in the README **Proof** table and in `SUBMISSION.md`.

## 0. Before you start

- `.env` has `SEPOLIA_RPC_URL`, `EVM_DEPLOYER_KEY`, `EVM_CLIENT_KEY`, `EVM_PROVIDER_KEY`, `EVM_VERIFIER_KEYS_JSON`
  (`pnpm evm:wallets` creates them), `NEARAI_API_KEY` (live jurors), `ASSAY_WEB_URL` (the public web app, used in the
  ENS records), and optionally `ETHERSCAN_API_KEY`.
- The deployer has **≥ 0.15 Sepolia ETH**. It pays the deploy (~0.03), the Uniswap pool (0.01 LP + gas), the gas
  top-ups for client, provider and jurors (`evm:setup`, 0.02 each), and the ENS names.

Load `.env` into the shell (forge only reads `contracts/evm/.env`, so export it once per shell):

```powershell
Get-Content .env | Where-Object { $_ -match '^[A-Z_][A-Z0-9_]*=' } | ForEach-Object { $k, $v = $_ -split '=', 2; Set-Item "env:$k" $v.Trim('"') }
cast balance --ether (cast wallet address $env:EVM_DEPLOYER_KEY) --rpc-url $env:SEPOLIA_RPC_URL
```

## 1. Contracts

> **What happened on 4 Dec 2026.** `forge script` estimates gas with its own local EVM, and on Sepolia creating code
> and new storage costs about 5× more than that estimate (AssayEvaluator: 35.4M real vs 6.5M estimated). Every
> creation ran out of gas. `--gas-estimate-multiplier` does not fix it reliably. What worked: one `forge create` per
> contract (it asks the node for the gas estimate), then `cast send` for the setup calls. The live deployment was made
> this way; the commands below are the ones that were run. The Uniswap pool was set up the same way, with `cast send`
> per step instead of `UniswapSetup.s.sol`.
>
> Also: `ethereum-sepolia-rpc.publicnode.com` had DNS failures and load-balancer lag (a fresh contract showed "no
> code" on the next call). `EVM_RPC_URL=https://rpc.sepolia.ethpandaops.io` worked; `EVM_RPC_URL` overrides
> `SEPOLIA_RPC_URL` for every script.

```powershell
# what was run (deployer = treasury = $D); forge create picks the gas limit from eth_estimateGas
cd contracts/evm
forge create src/mocks/MockUSDC.sol:MockUSDC --rpc-url $env:SEPOLIA_RPC_URL --private-key $env:EVM_DEPLOYER_KEY --broadcast
forge create src/vendor/erc8183/AgenticCommerce.sol:AgenticCommerce --rpc-url $env:SEPOLIA_RPC_URL --private-key $env:EVM_DEPLOYER_KEY --broadcast
forge create lib/openzeppelin-contracts/contracts/proxy/ERC1967/ERC1967Proxy.sol:ERC1967Proxy --constructor-args <impl> (cast calldata "initialize(address,address)" <usdc> $D) --rpc-url $env:SEPOLIA_RPC_URL --private-key $env:EVM_DEPLOYER_KEY --broadcast
forge create src/AssayEvaluator.sol:AssayEvaluator --constructor-args <usdc> $D "(1000000,10000000,1000000,900,900,3600,3,5,5000)" --rpc-url $env:SEPOLIA_RPC_URL --private-key $env:EVM_DEPLOYER_KEY --broadcast
forge create src/AssaySpecLockHook.sol:AssaySpecLockHook --constructor-args <assay> --rpc-url $env:SEPOLIA_RPC_URL --private-key $env:EVM_DEPLOYER_KEY --broadcast
cast send <kernel> "setHookWhitelist(address,bool)" <hook> true --rpc-url $env:SEPOLIA_RPC_URL --private-key $env:EVM_DEPLOYER_KEY
forge verify-contract <address> <path:Name> --chain sepolia --verifier sourcify     # per contract, no API key
# then write deployments/11155111.json by hand (same fields as Deploy.s.sol writes)
```

### v2 (5 Dec 2026): appeals, a linked library, the same kernel and token

AssayEvaluator v2 calls a public library (`AssayErc8004`, ERC-8004 reporting) so that its runtime stays under the
EIP-170 limit (24,404 of 24,576 bytes). Deploy the library first and link it. Two traps seen that day:
`--constructor-args` must be the **last** flag (it takes every following word, so an `--rpc-url` after it is swallowed
and forge falls back to localhost), and `rpc.sepolia.ethpandaops.io` answered 429 during `evm:setup` (publicnode was
fine then).

```powershell
cd contracts/evm
forge create src/AssayErc8004.sol:AssayErc8004 --rpc-url $env:SEPOLIA_RPC_URL --private-key $env:EVM_DEPLOYER_KEY --broadcast
$L = "src/AssayErc8004.sol:AssayErc8004:<library>"
forge create src/AssayEvaluator.sol:AssayEvaluator --libraries $L --rpc-url $env:SEPOLIA_RPC_URL --private-key $env:EVM_DEPLOYER_KEY --broadcast --constructor-args <usdc> $D "(1000000,10000000,1000000,900,900,3600,3,5,5000)"
forge create src/AssaySpecLockHook.sol:AssaySpecLockHook --rpc-url $env:SEPOLIA_RPC_URL --private-key $env:EVM_DEPLOYER_KEY --broadcast --constructor-args <assay>
cast send <assay> "setFeeSwapper(address)" <feeSwapper> ...; cast send <assay> "setErc8004(address,address)" 0x8004A818BFB912233c491871b3d84c89A494BD9e 0x8004B663056A597Dffe9eCcC1965A193B7388713 ...
cast send <assay> "setAppealTerms(uint96,uint32)" 1000000 600 ...      # 1 mUSDC, 10 min
cast send <kernel> "setHookWhitelist(address,bool)" <hook> true ...
forge verify-contract <library> src/AssayErc8004.sol:AssayErc8004 --chain sepolia --verifier sourcify
forge verify-contract <assay> src/AssayEvaluator.sol:AssayEvaluator --chain sepolia --verifier sourcify --libraries $L --guess-constructor-args --rpc-url $env:SEPOLIA_RPC_URL
# deployments/11155111.json: new assay, hook, erc8004Lib, deployBlock, "version": 2, "appeal", and v1 under "previous";
# then copy it to apps/web/lib/evm-deployment.json (a test keeps the two equal; the web reads Sepolia addresses from it)
```

The original plan, which works on anvil and on a fork but **not** on Sepolia today:

```powershell
cd contracts/evm
forge script script/Deploy.s.sol --rpc-url sepolia --broadcast --private-key $env:EVM_DEPLOYER_KEY --verify --etherscan-api-key $env:ETHERSCAN_API_KEY
forge script script/UniswapSetup.s.sol --rpc-url sepolia --broadcast --private-key $env:EVM_DEPLOYER_KEY
cast send (Get-Content deployments/11155111.json | ConvertFrom-Json).assay "setErc8004(address,address)" 0x8004A818BFB912233c491871b3d84c89A494BD9e 0x8004B663056A597Dffe9eCcC1965A193B7388713 --rpc-url sepolia --private-key $env:EVM_DEPLOYER_KEY
cd ../..
```

- Check: `contracts/evm/deployments/11155111.json` exists and has `assay`, `kernel`, `feeToken`, `hook`, `deployBlock`.
  Commit it, because the web app, API and juror nodes read it.
- Without `ETHERSCAN_API_KEY`, drop `--verify …` and verify later with `forge verify-contract`.
- ERC-8004 addresses (IdentityRegistry, ReputationRegistry) are from
  [erc-8004-contracts](https://github.com/erc-8004/erc-8004-contracts) (Ethereum Sepolia).

## 2. Hosted jurors and ENS names

```powershell
pnpm evm:wallets               # once: adds missing juror keys (v4-v6 for appeals) to .env, prints addresses
pnpm evm:setup                 # gas top-ups; registers v1-v6 with the deployer as their one operator (idempotent: rerun if an RPC hiccup reverts one)
pnpm jury:ens parent           # assayjury.eth: commit, wait 60 s, register (pays ENS MockUSDC), UserRegistry, resolver
pnpm jury:ens spawn all        # v1-v6.assayjury.eth: ERC-8004 id, resolver, records, primary name, EAC check, updateJuror (idempotent; a redeploy rewrites the records and calls updateJuror on the new contract)
pnpm jury:ens endpoints        # assayjury.eth: agent-context, agent-endpoint[mcp], agent-endpoint[web], assay.evaluator
pnpm jury:ens status           # resolves everything through the Universal Resolver
```

- Check: `status` shows each juror's `addr`, reverse name, `agent-context` and ENSIP-25 record. It also shows
  `assay.status=active`.
- If a step fails halfway, rerun the same command. Progress is saved after every step in
  `contracts/evm/deployments/11155111.ens.json`; commit that file too.
- If `parent` says the label is taken, set `ENS_PARENT_LABEL` to another name. Then update the README and
  `SUBMISSION.md`, which say `assayjury.eth`.

## 3. Two showcase cases

Three terminals, each with `.env` loaded (§0):

```powershell
# terminal 1: API (criteria compile + blob store); the jury reads the same local blob dir
pnpm api
# terminal 2: the six hosted jurors on Sepolia; with a keeper key the runner also finalizes and settles
$env:JURY_CHAIN = "sepolia"; $env:EVM_KEEPER_KEY = $env:EVM_DEPLOYER_KEY; pnpm jury
# terminal 3: requester + provider (demo), case A honest, then case B with the injected deliverable
$env:ASSAY_API = "http://localhost:8787"
pnpm --filter @juri/examples agent-requester-evm -- --provider (cast wallet address $env:EVM_PROVIDER_KEY) --text "Economics explainer (case A)" --criteria ../eval/cases/j1-economics-V1/criteria.json --deliverable ../eval/cases/j1-economics-V1/deliverable.md --wait
pnpm --filter @juri/examples agent-requester-evm -- --provider (cast wallet address $env:EVM_PROVIDER_KEY) --text "Economics explainer (case B)" --criteria ../eval/cases/j1-economics-V5/criteria.json --deliverable ../eval/cases/j1-economics-V5/deliverable.md --wait --until-decided
# case B is Decided FAIL: the provider appeals inside the 10-minute window (approve the appeal fee, then appeal)
cast send <feeToken> "approve(address,uint256)" <assay> 1000000 --gas-limit 200000 --rpc-url $env:SEPOLIA_RPC_URL --private-key $env:EVM_PROVIDER_KEY
cast send <assay> "appeal(uint256)" <caseB> --gas-limit 2000000 --rpc-url $env:SEPOLIA_RPC_URL --private-key $env:EVM_PROVIDER_KEY
```

- v2: a majority makes the case **Decided**; the kernel is called by `settle` after the window (the runner does it
  with a keeper key) or by the appeal round's `finalize`. Case A settles after 10 minutes; case B is appealed.
- On 5 Dec, case B's `fund` ran out of gas inside the hook with the RPC's own estimate (tx `0x6516d0f5…`); the example
  now adds 50% to every estimate. If it happens again, send `fund` / `submit` with `cast send --gas-limit`.

- Expected: case A goes to **Completed** (provider paid) and case B to **Rejected** (client refunded). These are the
  same two cases `pnpm e2e:evm` runs with recorded jurors.
- While case B is being judged (between `startJudging` and `finalize`), show the refused action for the video:
  `$env:JUROR_KEY = <v1 key>; pnpm juror try-complete <caseId> --send`. It must print `Unauthorized`, and the failed
  tx is then on Etherscan.
- After both cases settle: `$env:JUROR_KEY = <v1 key>; pnpm juror withdraw-eth`. This is the Uniswap fee → ETH swap.
  Record its tx.
- Paths in `--criteria`/`--deliverable` are relative to `examples/`, because pnpm runs the script there.

## 4. Web and docs

- Vercel: for Sepolia the addresses come from the committed `apps/web/lib/evm-deployment.json`, so a redeploy
  needs no env change (the `NEXT_PUBLIC_*` address vars only matter for other chains). `API_URL` enables the API check
  on `/evm/status`. Then redeploy, open `/evm` and `/evm/<A>`, `/evm/<B>`, and press **Verify against chain** on both.
- Fill in the _pending deploy_ spots in `README.md` and `docs/agentic-markets/SUBMISSION.md`: the AssayEvaluator
  Etherscan link, the juror names, and the case A/B tx links (registerCase, commits, reveals, finalize →
  complete/reject).
- After new cases settle, refresh the fallback the pages show when the RPC fails, and commit it:
  `services/workers/node_modules/.bin/tsx apps/web/scripts/evm-snapshot.ts` (reads `deployments/<chainId>.json`,
  writes `apps/web/lib/evm-snapshot.json`; no keys).
- Last: `pnpm scan:bundle` after `pnpm --filter @juri/web build` (no keys in the browser bundle). Then tag
  `agenticmarkets-submission` and push, only once the owner says so.
