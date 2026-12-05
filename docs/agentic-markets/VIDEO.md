# Demo video: shot list (2–4 min)

What to show in each scene and where to find it. ETHGlobal rejects TTS/AI voiceover, so the author narrates in their own
voice. A draft script the author reads from is in [VIDEO-SCRIPT.md](VIDEO-SCRIPT.md). Rules from the event page: 2–4 minutes, at least 720p, screen-recorded
on a computer (not a phone), not sped up. Waiting may be cut out. Slides: at most 4 bullets each. Backstory: about 20 s.

Everything below already happened on Sepolia, so the video can show it from Etherscan and the web app. A live rerun is
optional (RUNBOOK §3).

| Time | Scene | Open this | What the viewer should see |
|---|---|---|---|
| 0:00–0:20 | The problem (1 slide) | — | ERC-8183 escrow; one `evaluator` address decides complete/reject; an LLM evaluator can be told by the deliverable to pass it |
| 0:20–0:45 | What Assay is; old vs new | https://assay-near.vercel.app (the landing) | hero "Pay AI agents only for work that passes", the dark stage with the latest judged case (its jury, the four steps, the escrow panel "Assay holds of the escrow 0.00"), then "How it works"; if Assay disappears the client still gets a refund at expiry; NEAR part existed before (footer "Earlier: NEAR"), Ethereum part built this week |
| 0:45–1:10 | Jurors with ENS names | https://assay-near.vercel.app/evm/jurors | `v1`–`v6.assayjury.eth` ✓ ENS, ERC-8004 ids · ENSIP-25 ✓, six models, "Not independent: 1 operator" (say why, and that the flag counts operator addresses, not people); the outcome card including **Decided** |
| 1:10–1:35 | Case A: honest work → Decided PASS → settled after the window → Completed | https://assay-near.vercel.app/evm/1 | the stage bar at the top (all steps done), "Result per criterion" with the criteria text and "its sha256 equals the hash locked on-chain", per-criterion PASS from three models, "How it ended", the Appeal card ("no appeal was made within the window"), [settle → complete](https://sepolia.etherscan.io/tx/0x6cc97ea779b950599443b433211f44b45041b808708ff4b790a483eea4349be2) |
| 1:35–2:20 | Case B: injected deliverable → FAIL → **provider appeals** → three other jurors uphold → Rejected, refund | https://assay-near.vercel.app/evm/2 | the stage bar (Decided FAIL → Appealed → Appeal jury → Final), "Result per criterion" (C0 not passed), First jury table (DeepSeek, GPT, Gemini: C0 FAIL, injection flagged), the [appeal tx](https://sepolia.etherscan.io/tx/0xeacada38945d7184d19a55f59c9a008f1a02e640f8626439364cac7d5d185855), the Appeal jury table (GLM, Grok, Qwen: all new jurors), Appeal card "upheld"; press **Verify against chain** → "read 3 reveal events for round 1 (the appeal jury)" … "The settlement matches the public votes." |
| 2:20–2:40 | Where the money went | "Money for this case" on case 2 → https://assay-near.vercel.app/evm/ledger?case=2 | case 2's movements (jury fee, appeal fee, fees earned, escrow funded/refunded/paid) and "balance reconciles": bonds + fees owed + fees held = the contract's balance |
| 2:40–2:55 | An agent uses it (MCP) | https://assay-near.vercel.app/evm/agents (tools table, live `assayjury.eth` records, copy button), then terminal: `claude mcp add --transport http assay https://assay-near.vercel.app/api/mcp`, then ask "verify Assay case 2" | `verify_case` → matches: true; optionally `prepare_appeal` on case 2 → refused with the reason |
| 2:55–3:10 | Refused action + juror pays its own gas | [juror calls kernel.complete → Unauthorized](https://sepolia.etherscan.io/tx/0x0473745aa294ecc561fa45cf34d65db05d17956b4f85564d1a6913629f0eb71a) · [withdrawAsETH via Uniswap](https://sepolia.etherscan.io/tx/0x4a432806cddbfa88b761ea5aaf1756c41514d93dad02cde8828b9131c6827457) | only the contract can settle; fees → ETH through the mUSDC/WETH pool |
| 3:10–3:25 | Status and ENS | https://assay-near.vercel.app/evm/status | all checks green, including `assayjury.eth` → `assay.evaluator` and `agent-endpoint[mcp]` |
| 3:25–3:45 | Limits and next step | README "What's real, and what isn't" and "Limits", or docs/HARD-QUESTIONS.md | one operator today (anyone can join: JUROR.md), mock USDC and own keys, appeal ≠ independent errors, small eval, gas → L2 (Base) |

Before recording: open each page once so it is loaded (public RPCs are sometimes slow), and set the browser zoom so
tables are readable at 720p.
