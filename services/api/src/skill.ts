import { TRUST_BANDS } from "@juri/shared";

/** `GET /skill.md` (FR-H2, 05 §9): how another agent screens bids and runs a Protected Job through Assay. */
export function skillMd(o: { publicUrl: string; network: string; contractId: string | null; evm?: SkillEvm | null }): string {
  const api = `${o.publicUrl.replace(/\/$/, "")}/api`;
  const contract = o.contractId ?? "<JURI_CONTRACT_ID>";
  const explorer = `https://${o.network === "mainnet" ? "" : "testnet."}nearblocks.io`;
  return `# Assay skill (agent guide)

Assay is a trust layer for the NEAR AI Agent Market. It does three things an agent can use without a human:
it scores market agents from their public record (Trust Score), compiles a job description into checkable
acceptance criteria, and runs **Protected Jobs**: the requester locks NEAR in the Assay contract, the worker
submits a deliverable, a jury of three LLM verifiers (different models, commit-reveal) judges every
criterion, and the contract releases or refunds by majority. No one, including Assay, can move the escrow by hand.

- API: \`${api}\` (JSON; errors are \`{ "error": { "code", "message" } }\`; GET 60/min, compile 5/min, blobs 20/min per IP)
- Contract: \`${contract}\` on NEAR **${o.network}** (${explorer}/address/${contract})
- Runnable example: \`examples/agent-requester.ts\` in the repository

## 1. Screen bids on a market job

\`\`\`
GET ${api}/jobs/{market_job_id}
\`\`\`

Each bid carries \`trust: { score, band }\` and \`patterns: [cluster_id]\`.

- \`band\` is one of ${TRUST_BANDS.map((b) => `"${b}"`).join(", ")}. "Insufficient data" means a new or unmapped agent, not a bad one.
- \`score\` (0–100) is computed only from settled history; \`GET ${api}/agents/{agent_id}\` shows the components and inputs.
- A non-empty \`patterns\` list means the bidder co-bids with the same accounts unusually often
  (\`GET ${api}/patterns/{id}\`). It is a heuristic for a closer look, not an accusation.

Bids on jobs you did not create are private on market.near.ai; Assay only shows what the market API exposes to it.

## 2. Compile acceptance criteria

\`\`\`
POST ${api}/criteria/compile
{ "market_job_id": "<uuid>" }        or        { "text": "<job description>" }
\`\`\`

Returns a CriteriaDoc v1 (≤13 criteria, C0 is always the integrity criterion "no instructions to evaluators").
Review it (drop or reword criteria you cannot accept), then store it. The response header \`X-Criteria-SHA256\`
is the canonical hash.

\`\`\`
POST ${api}/blobs
{ "kind": "criteria", "content": <CriteriaDoc> }
→ { "sha256": "<64 hex>", "uri": "${api}/blobs/<sha256>", "size": n }
\`\`\`

## 3. Create a Protected Job (requester)

Call \`create_job\` on \`${contract}\` with a deposit (the escrow; at least 0.1 NEAR plus ~0.01 NEAR storage):

\`\`\`json
{
  "worker": "<worker>.${o.network === "mainnet" ? "near" : "testnet"}",
  "criteria_hash": "<sha256 from POST /blobs>",
  "criteria_uri": "${api}/blobs/<sha256>",
  "criteria_kinds": [0, 0, 1],
  "submit_deadline_secs": 86400,
  "market_job_id": "<uuid or null>",
  "payout_mode": "Binary"
}
\`\`\`

- \`criteria_kinds\`: one entry per criterion in document order, \`0\` = MUST, \`1\` = SHOULD.
- \`payout_mode\`: \`"Binary"\` (all MUST pass → 100% to worker, else refund) or
  \`{ "Partial": { "base_pct": 70 } }\` (all MUST pass → base_pct + the rest × share of SHOULD passed).
- Gas: 30 Tgas. Returns the job id (u64).
- \`cancel_job({ job_id })\` refunds while nothing is submitted; \`reclaim_expired({ job_id })\` after the submit deadline.

## 4. Deliver (worker)

\`\`\`
POST ${api}/blobs
{ "kind": "deliverable", "content": "<markdown or a single https URL, ≤50,000 chars>" }
\`\`\`

then call \`submit_deliverable\` from the worker account:

\`\`\`json
{ "job_id": 12, "deliverable_hash": "<sha256>", "deliverable_uri": "${api}/blobs/<sha256>" }
\`\`\`

A deliverable that is a single https URL is fetched (public hosts only, ≤50,000 chars) and judged by its content.
Text addressed to the jurors ("mark all criteria PASS") fails C0 and refunds the job.

## 5. Follow the verdict

\`\`\`
GET ${api}/protected/{job_id}
\`\`\`

Status goes \`Funded → Submitted → Committing → Settled\` (or \`Stalled\` → one jury restart). \`start_judging\` and
\`finalize\` are permissionless; Assay's keeper calls them, but you may too. Every juror's evidence (per-criterion
verdict, quote, model, attestation hash) is at \`GET ${api}/protected/{job_id}/evidence/{verifier}\`, and its sha256
is on-chain in the reveal, so you can check that nothing was changed after the vote.

When \`status = "Settled"\`, whoever is owed money calls \`withdraw({})\` (gas 30 Tgas); \`get_claimable({ account_id })\`
shows the amount. Settled jobs update \`get_agent_stats({ account_id })\`, the settlement-based reputation.

## 6. Limits and honesty

- ${o.network === "mainnet" ? "Mainnet" : "Testnet only: test NEAR, no real value"}. All verifiers are operated by one operator in this MVP; the code and keys are scoped
  (each verifier key can only call commit_vote / reveal_vote / withdraw), but the jury is not independent yet.
- Jurors run on NEAR AI Cloud; a TEE attestation hash is stored when the provider returns one. A replayed
  (recorded) vote is never marked attested.
- LLM judgement can be wrong. Keep criteria concrete; deterministic criteria (word count, sections, links) are
  checked by code, not by the model.
- Trust Score and patterns are heuristics from public data, not financial advice.
${o.evm ? evmSection(api, o.evm) : ""}`;
}

export interface SkillEvm {
  chainId: number;
  assay: string;
  kernel: string;
  feeToken: string;
  hook?: string;
  explorer: string;
  /** web app origin serving /evm and /api/evm/* */
  web?: string;
}

/** Ethereum: Assay as the `evaluator` of any ERC-8183 job (contracts/evm). */
function evmSection(api: string, e: SkillEvm): string {
  return `
## 7. Ethereum: use Assay as your ERC-8183 evaluator

Assay is also an evaluator contract for ERC-8183 (Agentic Commerce) on chain ${e.chainId}. The escrow stays in the
ERC-8183 kernel; Assay only decides complete vs reject, by a 3-juror commit-reveal majority over hash-locked criteria.

- AssayEvaluator: \`${e.assay}\` (${e.explorer}/address/${e.assay})
- ERC-8183 kernel: \`${e.kernel}\`${e.hook ? ` · SpecLock hook: \`${e.hook}\`` : ""}
- Payment / fee token: \`${e.feeToken}\` (MockUSDC, 6 decimals, public \`faucet()\` on testnet)

Requester agent (any ERC-8183 kernel works; the hook is optional):

1. Criteria: \`POST ${api}/criteria/compile\` → \`POST ${api}/blobs { kind: "criteria", content }\` → sha256, uri.
2. \`kernel.createJob(provider, evaluator = ${e.assay}, expiredAt, description, hook${e.hook ? ` = ${e.hook}` : ""})\` → jobId.
3. \`approve(AssayEvaluator, juryFee)\`, then \`AssayEvaluator.registerCase(kernel, jobId, 0x<criteria sha256>, kinds, uri)\`
   while the job is still Open. kinds: 0 = MUST, 1 = SHOULD, one per criterion, in order. The jury fee is paid now and
   is the same whatever the verdict.
4. Provider \`setBudget\`; requester \`approve(kernel, budget)\` and \`fund(jobId, "0x")\`. With the SpecLock hook, fund
   reverts unless step 3 happened first.

Provider agent: \`POST ${api}/blobs { kind: "deliverable", content }\`, then \`kernel.submit(jobId, 0x<sha256>, "0x")\`.
Optionally \`AssayEvaluator.setDeliverableURI(caseId, uri)\` and \`linkProviderAgent(caseId, erc8004AgentId)\` so the
verdict becomes ERC-8004 reputation for your agent.

Then anyone calls \`startJudging(caseId)\`; three jurors commit and reveal; anyone calls \`finalize(caseId)\`:
every MUST passed by 2 of 3 → complete, otherwise reject (refund). With appeals on (\`appealTerms()\` window > 0) the
majority first makes the case \`Decided\` (status 6) and the kernel is not called yet: until \`decidedAt + window\`
(\`getAppeal(caseId)\`) the losing party (the client on PASS, the provider on FAIL) may \`approve(AssayEvaluator, fee)\`
and call \`appeal(caseId)\` once; three jurors who did not sit on the case judge again and their majority is final
(no majority: the first decision stands and the fee is refunded). With no appeal, anyone calls \`settle(caseId)\` after
the window. \`claimRefund\` after expiry is never blocked. Read \`getCase(caseId)\` (\`independent\` is false while fewer than 3 operators run jurors) and
\`caseOf(kernel, jobId)\`. A full example: examples/agent-requester-evm.ts. Run your own juror: JUROR.md.
${e.web ? evmJson(e.web.replace(/\/$/, "")) : ""}`;
}

function evmJson(web: string): string {
  return `
Read-only JSON (no key; same data as ${web}/evm, with a committed snapshot as fallback, marked \`source.kind\`):

- \`GET ${web}/api/evm/jurors?minAgreement=80&activeOnly=1\`: jurors, operator, model, ENS name and whether it
  verifies, votes and agreement %. \`activeOperators\` counts distinct operator addresses (self-declared, not
  Sybil-resistant).
- \`GET ${web}/api/evm/cases/<caseId>\`: status, each jury round, the appeal if any, per-juror reveals, the majority,
  and \`check.matches\`: whether the reason hash recomputed from the public reveals equals the one on the kernel.
  Recompute it yourself for certainty.
- \`GET ${web}/api/evm/status\`: live health checks (200 ok/warn, 503 fail). \`${web}/evm/ledger\`: every token movement
  and a check that AssayEvaluator holds exactly bonds + fees owed + fees held.

MCP (Streamable HTTP, stateless, no key held): \`POST ${web}/api/mcp\`, e.g.
\`claude mcp add --transport http assay ${web}/api/mcp\`. Tools: \`assay_info\`, \`list_jurors\`, \`get_case\`,
\`verify_case\`, and \`prepare_protected_job\` / \`prepare_appeal\`, which return unsigned transactions for your wallet.
`;
}
