import "./load-env.js";
import { assayEvaluatorAbi, mockUsdcAbi } from "@juri/shared";
import { liveProviderKind, makeProvider } from "@juri/jury";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { createPublicClient, createWalletClient, formatUnits, http, namehash, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { chainFor, evmChain, loadDeployment } from "./chain-evm.js";
import { openDb, REPO_ROOT } from "./db/index.js";
import { jsonLog, tick } from "./jury-runner.js";

/**
 * pnpm juror [register|status|withdraw|run] — run ONE independent Assay juror on an EVM chain (JUROR.md).
 *
 * You bring: a juror key (votes + withdraws; holds a little ETH for gas), optionally a separate operator key
 * (posts the bond; defaults to the juror key), and any OpenAI-compatible model endpoint.
 *   JUROR_KEY=0x…            OPERATOR_KEY=0x… (optional)      JUROR_PAYOUT=0x… (optional, default juror address)
 *   JUROR_MODEL=openai_compat:gpt-4.1-mini   FALLBACK_LLM_BASE_URL=https://…/v1   FALLBACK_LLM_API_KEY=…
 *     (or JUROR_MODEL=nearai:Qwen/Qwen3.8-27B with NEARAI_API_KEY; "rules" runs the offline rules juror)
 *   JURY_CHAIN=sepolia  SEPOLIA_RPC_URL=https://…    ASSAY_API_URL=https://… (criteria/deliverable blobs)
 *   JUROR_ENS=v4.assayjury.eth (optional, stored as namehash)  JUROR_ERC8004_ID=… (optional)
 */

const cmd = process.argv[2] ?? "run";
const env = process.env;
const need = (k: string) => env[k] || (() => { throw new Error(`set ${k} (see JUROR.md)`); })();

async function main() {
  const name = (env.JURY_CHAIN || "sepolia").toLowerCase();
  const rpc = env.EVM_RPC_URL || env[`${name.toUpperCase()}_RPC_URL`] || need("EVM_RPC_URL");
  const pub = createPublicClient({ transport: http(rpc) });
  const chainId = await pub.getChainId();
  const d = loadDeployment(chainId);
  const chain = chainFor(name, chainId, rpc);
  const juror = privateKeyToAccount(need("JUROR_KEY") as Hex);
  const operator = env.OPERATOR_KEY ? privateKeyToAccount(env.OPERATOR_KEY as Hex) : juror;
  const spec = env.JUROR_MODEL || (liveProviderKind() ? "openai_compat:" + (env.FALLBACK_LLM_MODEL || "gpt-4.1-mini") : "rules");
  const provider = makeProvider(spec);
  const read = <T>(functionName: string, args: unknown[] = [], address: Address = d.assay, abi: readonly unknown[] = assayEvaluatorAbi) =>
    pub.readContract({ address, abi, functionName, args } as never) as Promise<T>;
  const send = async (who: typeof juror, address: Address, abi: readonly unknown[], functionName: string, args: unknown[]) => {
    const { request } = await pub.simulateContract({ account: who, address, abi, functionName, args } as never);
    const hash = await createWalletClient({ account: who, chain, transport: http(rpc) }).writeContract(request as never);
    const r = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error(`${functionName} reverted: ${hash}`);
    console.log(`  ${functionName} ${hash}`);
    return hash;
  };

  console.log(`Assay juror node · ${name} (chain ${chainId}) · AssayEvaluator ${d.assay}`);
  console.log(`  juror ${juror.address} · operator ${operator.address} · model ${provider.model} (${provider.id}${provider.attested ? ", attested" : ""})`);

  type J = { operator: Address; active: boolean; bond: bigint; votes: number; agreements: number; missed: number; model: string };
  const info = async () => read<J>("getJuror", [juror.address]);

  if (cmd === "status" || cmd === "register") {
    const j = await info();
    const params = await read<readonly bigint[]>("params");
    if (j.operator !== "0x0000000000000000000000000000000000000000") {
      console.log(`  registered: active=${j.active} bond=${formatUnits(j.bond, 6)} votes=${j.votes} agreements=${j.agreements} missed=${j.missed} model="${j.model}"`);
      console.log(`  earned (withdrawable): ${formatUnits(await read<bigint>("earned", [juror.address]), 6)}`);
      return;
    }
    if (cmd === "status") return console.log("  not registered yet: pnpm juror register");
    const bond = params[1]!;
    const bal = await read<bigint>("balanceOf", [operator.address], d.feeToken, mockUsdcAbi);
    if (bal < bond) {
      console.log(`  operator has ${formatUnits(bal, 6)} mUSDC, bond is ${formatUnits(bond, 6)}: taking the faucet`);
      await send(operator, d.feeToken, mockUsdcAbi, "faucet", []);
    }
    await send(operator, d.feeToken, mockUsdcAbi, "approve", [d.assay, bond]);
    const ens = env.JUROR_ENS ? namehash(env.JUROR_ENS) : (`0x${"0".repeat(64)}` as Hex);
    await send(operator, d.assay, assayEvaluatorAbi, "registerJuror", [
      juror.address,
      (env.JUROR_PAYOUT || juror.address) as Address,
      ens,
      BigInt(env.JUROR_ERC8004_ID || 0),
      provider.model,
    ]);
    console.log("  registered. Now run: pnpm juror");
    return;
  }

  if (cmd === "withdraw") {
    await send(juror, d.assay, assayEvaluatorAbi, "withdraw", []);
    return;
  }

  if (cmd !== "run") throw new Error(`unknown command ${cmd}: register | status | withdraw | run`);
  const j = await info();
  if (!j.active) throw new Error("juror is not registered or not active: pnpm juror register");

  const blobDir = resolve(REPO_ROOT, env.JUROR_BLOB_DIR || "data/juror-blobs");
  mkdirSync(blobDir, { recursive: true });
  const db = openDb(resolve(REPO_ROOT, env.JUROR_DB_PATH || "data/juror.db"));
  const api = env.ASSAY_API_URL || env.PUBLIC_API_URL;
  const allowlist = [...(env.DELIVERABLE_URI_ALLOWLIST ?? "").split(","), api ? new URL(api).hostname : ""].map((s) => s.trim()).filter(Boolean);
  const c = await evmChain({ name, rpcUrl: rpc, deployment: d, jurors: [{ label: "self", account: juror }], keeper: juror, blobBaseUrl: api, fromCase: Number(env.EVM_FROM_CASE || 1) });
  const deps = { db, blobDir, chain: c, providerFor: () => provider, autoStart: env.AUTO_START !== "false", allowlist, log: env.LOG_FORMAT === "json" ? jsonLog : (m: string) => console.log(`${new Date().toISOString()} ${m}`) };
  const interval = Number(env.JURY_INTERVAL_MS || 10_000);
  console.log(`  watching cases every ${interval / 1000}s (blobs from ${api ?? "local store only"}) …`);
  const cache = new Map();
  for (;;) {
    try {
      await tick(deps, cache);
    } catch (e) {
      console.error(`tick failed: ${e instanceof Error ? e.message : e}`);
    }
    if (process.argv.includes("--once")) break;
    await new Promise((r) => setTimeout(r, interval));
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
