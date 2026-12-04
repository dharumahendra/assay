/**
 * Writes apps/web/lib/evm-snapshot.json: every case, its timeline and the juror list, read from the chain once. The /evm
 * pages show it, labelled "snapshot @ block N", only when the live RPC read fails (rate limit, outage during judging).
 * Read-only, no keys. Run after new cases settle:
 *
 *   $env:NEXT_PUBLIC_ASSAY_ADDRESS=...; $env:NEXT_PUBLIC_KERNEL_ADDRESS=...; $env:NEXT_PUBLIC_EVM_DEPLOY_BLOCK=...
 *   services/workers/node_modules/.bin/tsx apps/web/scripts/evm-snapshot.ts
 *
 * Without those env vars it reads contracts/evm/deployments/<chainId>.json.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const chainId = Number(process.env.NEXT_PUBLIC_EVM_CHAIN_ID || 11155111);
if (!process.env.NEXT_PUBLIC_ASSAY_ADDRESS) {
  const d = JSON.parse(readFileSync(resolve(here, "../../../contracts/evm/deployments", `${chainId}.json`), "utf8"));
  process.env.NEXT_PUBLIC_ASSAY_ADDRESS = d.assay;
  process.env.NEXT_PUBLIC_KERNEL_ADDRESS = d.kernel;
  process.env.NEXT_PUBLIC_EVM_DEPLOY_BLOCK = String(d.deployBlock);
}
// imported after the env is set: lib/evm.ts reads it at module load
const { evmClient, evmConfig, listCases, readJurors, readTimeline } = await import("../lib/evm");

const c = evmClient();
const block = Number(await c.getBlockNumber());
const [cases, jurors] = await Promise.all([listCases(c), readJurors(c)]);
const timelines: Record<string, Awaited<ReturnType<typeof readTimeline>>> = {};
for (const ec of cases) timelines[ec.id] = await readTimeline(c, ec);

const out = { chainId: evmConfig.chainId, assay: evmConfig.assay, block, takenAt: new Date().toISOString(), cases, jurors, timelines };
writeFileSync(resolve(here, "../lib/evm-snapshot.json"), `${JSON.stringify(out, null, 2)}\n`);
console.log(`snapshot @ block ${block}: ${cases.length} cases, ${jurors.length} jurors`);
