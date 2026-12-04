# Run an Assay juror (about 10 minutes)

Assay is an AI jury that ERC-8183 jobs name as their `evaluator`. A case is judged by three jurors, and the contract
picks **at most one juror per operator** whenever enough operators are registered. Until at least three different
operators are active, every case is marked `independent = false` on-chain and in the UI. Running a juror yourself is
what turns that flag to `true`.

Since v2 a case can have a second, final round: the losing party may appeal once, and the contract then draws three
jurors who did not sit on the case. Your juror can be drawn into either round. The juror node handles both the same
way, and an appeal round pays from the appeal fee. Being overturned costs a juror nothing: no slash, and no fee taken
back. Only missed commits or reveals are slashed.

What you need:

- a juror key (an EOA that only votes and withdraws fees; it needs a little Sepolia ETH for gas, about 0.01 ETH is plenty
  for dozens of cases),
- an OpenAI-compatible model endpoint and key (OpenAI, OpenRouter, Together, a local vLLM or Ollama, NEAR AI Cloud),
- Node 20 + pnpm, or Docker.

Your juror judges with **your** model and **your** key. Nobody else can vote for it, and the operator of Assay cannot
move your bond or your fees.

## 1. Configure

Create `juror.env` (or put the same lines in `.env` at the repo root). Never commit it.

```sh
JURY_CHAIN=sepolia
SEPOLIA_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
ASSAY_API_URL=https://<assay api>            # serves the criteria and deliverable blobs jurors read

JUROR_KEY=0x...                              # new key; fund it from a Sepolia faucet
# OPERATOR_KEY=0x...                         # optional: a different key posts the bond (defaults to JUROR_KEY)
# JUROR_PAYOUT=0x...                         # optional: where fees go (defaults to the juror address)

JUROR_MODEL=openai_compat:gpt-4.1-mini       # any model id your endpoint accepts
FALLBACK_LLM_BASE_URL=https://api.openai.com/v1
FALLBACK_LLM_API_KEY=sk-...
# or: JUROR_MODEL=nearai:Qwen/Qwen3.8-27B with NEARAI_API_KEY=...  (TEE-attested)
```

`JUROR_MODEL=rules` runs the offline rules juror (no LLM). It is useful for a dry run but answers UNSURE for anything
that needs judgment.

## 2. Register (posts the bond)

```sh
pnpm install
pnpm juror register      # takes 1,000 mUSDC from the public faucet if needed, approves, registerJuror(...)
pnpm juror status
```

or with Docker:

```sh
docker build -f Dockerfile.juror -t assay-juror .
docker run --rm --env-file juror.env assay-juror register
```

The bond is MockUSDC on testnet, so it has **no economic value**; what is shown is the mechanism.

## 3. Run

```sh
pnpm juror               # loop: startJudging when a job is submitted, judge, commit, reveal, finalize
docker run -d --env-file juror.env -v assay-juror:/data assay-juror
```

The node uses the same runner as the hosted jurors (`services/workers/src/jury-runner.ts`): it fetches the criteria
and deliverable, checks both against their on-chain sha256, runs the injection pre-scan, asks your model, commits
`keccak256(abi.encode(chainid, assay, caseId, round, juror, verdicts, injectionFlag, evidenceHash, salt))`, and reveals
after all three jurors committed. State is kept in `JUROR_DB_PATH` so a restart can still reveal.

## Rules you agree to by registering

| Event | Effect |
|---|---|
| You reveal (any verdict) | You get an equal share of the case's jury fee. The share does not depend on the outcome. |
| You are outvoted | Nothing. Disagreeing with the majority is **never** slashed. |
| You miss the commit or the reveal | `slashAmount` is taken from your bond and `missed` goes up. After `maxMisses` you are deactivated. |
| Your agreement rate stays below `pruneMinAgreementBps` after `pruneMinVotes` votes | Anyone may call `prune`: you stop being selected. Your bond is untouched. |
| You want out | `requestExit`, wait `exitDelay`, then `withdrawBond` once no case of yours is open. |
| Fees | `pnpm juror withdraw` sends mUSDC to your payout address. `pnpm juror withdraw-eth` swaps them to ETH on Uniswap v3 (quoted on QuoterV2, 2% slippage by default) so the juror pays its own gas. |
| What your key cannot do | Settle a job alone. `pnpm juror try-complete <case>` has your key call `kernel.complete` directly: the kernel reverts `Unauthorized` while the job is being judged (only AssayEvaluator is the evaluator) and `WrongStatus` after it is settled. Simulated by default; `--send` broadcasts it so the failed tx shows on the explorer. |

## Limits (stated plainly)

- One person can still register several operators (Sybil). The bond makes that cost something on mainnet, but does
  not prevent it.
- Jury selection uses `block.prevrandao`, which a block proposer can bias. Fine for testnet; production needs a VRF.
- The contracts are not audited.
