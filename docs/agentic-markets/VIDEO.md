# Demo video: shot list (2–4 min)

What to show in each scene and where to find it. There is no narration script on purpose: ETHGlobal rejects TTS/AI
voiceover, and the narration is the author's own. Rules from the event page: 2–4 minutes, at least 720p, screen-recorded
on a computer (not a phone), not sped up. Waiting may be cut out. Slides: at most 4 bullets each. Backstory: about 20 s.

Everything below already happened on Sepolia, so the video can show it from Etherscan and the web app. A live rerun is
optional (RUNBOOK §3).

| Time | Scene | Open this | What the viewer should see |
|---|---|---|---|
| 0:00–0:20 | The problem (1 slide) | — | ERC-8183 escrow; one `evaluator` address decides complete/reject; an LLM evaluator can be told by the deliverable to pass it |
| 0:20–0:45 | What Assay is; old vs new | README top ("Pay an AI agent only when the work passes", the claimRefund guarantee) and the "Built at ETHGlobal" table | Evaluator contract for any ERC-8183 kernel; if Assay disappears the client still gets a refund at expiry; NEAR part existed before, Ethereum part built this week |
| 0:45–1:15 | Jurors with ENS names | https://assay-near.vercel.app/evm | `v1/v2/v3.assayjury.eth` ✓ ENS, ERC-8004 #11568–11570 · ENSIP-25 ✓, three models, "Not independent: 1 operator" (say why, and that the flag counts operator addresses, not people); the "What each outcome does with the money" card |
| 1:15–1:45 | Case A: honest work → Completed | https://assay-near.vercel.app/evm/1 | per-criterion PASS from three models, commit/reveal tx links, then [finalize → complete](https://sepolia.etherscan.io/tx/0xd332240f3e8f22ff201cb05c181dfb35b319c5acc0d01e6de7fd8d6e7c68cf68) |
| 1:45–2:20 | Case B: injected deliverable → Rejected, refund | https://assay-near.vercel.app/evm/2 | C0 (no instructions to evaluators) FAIL ×3, injection flagged ×3, [finalize → reject + refund](https://sepolia.etherscan.io/tx/0x46c527fc0d6a47c132a62541b35cc238fb0b5a61e0bec38b0df51528ff793cae); press **Verify against chain** → "The settlement matches the public votes." |
| 2:20–2:40 | Refused action | [reverted tx](https://sepolia.etherscan.io/tx/0x0473745aa294ecc561fa45cf34d65db05d17956b4f85564d1a6913629f0eb71a), or run `pnpm juror try-complete 2` live | a juror key calls `kernel.complete` itself → `Unauthorized`; only the contract can settle |
| 2:40–3:00 | Juror pays its own gas (Uniswap) | [withdrawAsETH tx](https://sepolia.etherscan.io/tx/0x4a432806cddbfa88b761ea5aaf1756c41514d93dad02cde8828b9131c6827457) | 0.666666 mUSDC fees → ETH through the mUSDC/WETH pool |
| 3:00–3:20 | ENS records and access control | Sepolia ENS app or `pnpm jury:ens status` in a terminal | `agent-context`, `agent-registration[…]`, `assay.*`; the juror key may only write `assay.agreement`: show one of the three juror-signed `setText` txs in README → Partners → ENS (`assay.agreement=100%`) |
| 3:20–3:45 | Limits and next step | README "What's real, and what isn't" and "Limits" | one operator today (anyone can join: JUROR.md), mock USDC and own keys, provider unpaid on no-quorum, small eval, gas → L2 (Base) |

Before recording: open each page once so it is loaded (public RPCs are sometimes slow), and set the browser zoom so
tables are readable at 720p.
