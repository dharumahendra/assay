/** Public endpoints and repo links shown on the Ethereum pages (one place, so the landing, /evm and /evm/agents agree). */
export const SITE = "https://assay-near.vercel.app";
export const MCP_URL = `${SITE}/api/mcp`;
export const MCP_ADD = `claude mcp add --transport http assay ${MCP_URL}`;
export const REPO_BLOB = "https://github.com/dharumahendra/assay/blob/main";
export const HARD_QUESTIONS = `${REPO_BLOB}/docs/HARD-QUESTIONS.md`;
export const JUROR_MD = `${REPO_BLOB}/JUROR.md`;
export const AGENTS_MD = `${REPO_BLOB}/AGENTS.md`;
export const CONTRACT_TESTS = "https://github.com/dharumahendra/assay/tree/main/contracts/evm/test";
export const EXAMPLE_REQUESTER = `${REPO_BLOB}/examples/agent-requester-evm.ts`;
export const sourcifyUrl = (chainId: number, address: string) => `https://repo.sourcify.dev/${chainId}/${address}`;
