import "./load-env.js";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createPublicClient, formatEther, http, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { REPO_ROOT } from "./db/index.js";

/**
 * pnpm evm:wallets — create (once) and show the Sepolia demo wallets:
 *   EVM_DEPLOYER_KEY, EVM_CLIENT_KEY, EVM_PROVIDER_KEY and EVM_VERIFIER_KEYS_JSON {v1…v6}.
 * Missing keys are generated locally and appended to .env (git-ignored). Only addresses and balances are printed.
 * With SEPOLIA_RPC_URL (or EVM_RPC_URL) set, it also shows each balance so you know which ones still need the faucet.
 */
const ENV = resolve(REPO_ROOT, ".env");
const text = existsSync(ENV) ? readFileSync(ENV, "utf8") : "";
const has = (k: string) => new RegExp(`^${k}=.+`, "m").test(text) || !!process.env[k];

const add: string[] = [];
for (const k of ["EVM_DEPLOYER_KEY", "EVM_CLIENT_KEY", "EVM_PROVIDER_KEY"]) {
  if (!has(k)) {
    const pk = generatePrivateKey();
    add.push(`${k}=${pk}`);
    process.env[k] = pk;
  }
}
// v1–v3 judge first; v4–v6 were added for appeals (PRD-v2), so an appeal has three other jurors to draw from.
const labels = (process.env.EVM_JUROR_LABELS || "v1,v2,v3,v4,v5,v6").split(",").map((s) => s.trim()).filter(Boolean);
if (!has("EVM_VERIFIER_KEYS_JSON")) {
  const v = JSON.stringify(Object.fromEntries(labels.map((l) => [l, generatePrivateKey()])));
  add.push(`EVM_VERIFIER_KEYS_JSON=${v}`);
  process.env.EVM_VERIFIER_KEYS_JSON = v;
} else {
  // keep every existing key; add only the labels that are missing, rewriting that one line of .env
  const line = /^EVM_VERIFIER_KEYS_JSON=(.*)$/m.exec(text);
  const cur = JSON.parse(line?.[1] || process.env.EVM_VERIFIER_KEYS_JSON || "{}") as Record<string, string>;
  const missing = labels.filter((l) => !cur[l]);
  if (missing.length && line) {
    for (const l of missing) cur[l] = generatePrivateKey();
    const v = JSON.stringify(cur);
    writeFileSync(ENV, text.replace(line[0], `EVM_VERIFIER_KEYS_JSON=${v}`));
    process.env.EVM_VERIFIER_KEYS_JSON = v;
    console.log(`added juror key(s) ${missing.join(", ")} to EVM_VERIFIER_KEYS_JSON in .env`);
  }
}
if (add.length) {
  const text = readFileSync(ENV, "utf8");
  appendFileSync(ENV, `${text.endsWith("\n") || !text ? "" : "\n"}\n# Sepolia demo wallets (pnpm evm:wallets). Never commit.\n${add.join("\n")}\n`);
  console.log(`added ${add.length} key(s) to .env`);
}

const wallets: [string, Hex][] = [
  ["deployer", process.env.EVM_DEPLOYER_KEY as Hex],
  ["client  ", process.env.EVM_CLIENT_KEY as Hex],
  ["provider", process.env.EVM_PROVIDER_KEY as Hex],
  ...Object.entries(JSON.parse(process.env.EVM_VERIFIER_KEYS_JSON!) as Record<string, Hex>).map(([k, v]) => [`juror ${k}`, v] as [string, Hex]),
];
const rpc = process.env.EVM_RPC_URL || process.env.SEPOLIA_RPC_URL;
const pub = rpc ? createPublicClient({ transport: http(rpc) }) : null;
for (const [name, pk] of wallets) {
  const a = privateKeyToAccount(pk).address;
  const bal = pub ? ` ${formatEther(await pub.getBalance({ address: a }))} ETH` : "";
  console.log(`${name}  ${a}${bal}`);
}
if (!pub) console.log("(set SEPOLIA_RPC_URL in .env to see balances)");
