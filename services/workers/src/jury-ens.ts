import "./load-env.js";
import { assayEvaluatorAbi } from "@juri/shared";
import { DEFAULT_VERIFIER_MODELS } from "@juri/jury";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  erc20Abi,
  http,
  keccak256,
  namehash,
  parseAbi,
  toBytes,
  toHex,
  type Address,
  type Hex,
  type PrivateKeyAccount,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { packetToBytes } from "viem/ens";
import { chainFor, evmModelsEnv, jurorKeys, loadDeployment } from "./chain-evm.js";
import { REPO_ROOT } from "./db/index.js";

/**
 * pnpm jury:ens <parent | spawn <label> | endpoints | agreement <label> | prune <label> | status>
 *
 * The jury as a fleet of agents under one ENSv2 name (Sepolia): `assayjury.eth` owns a UserRegistry, and each juror is
 * `<label>.assayjury.eth` with its own PermissionedResolver. Records per juror:
 *   addr (coin 60) = juror EOA · agent-context (ENSIP-26) · agent-endpoint[web] · agent-registration[<ERC-7930
 *   IdentityRegistry>][<agentId>] = "1" (ENSIP-25) · assay.model · assay.agreement · assay.status
 * Enhanced Access Control: the operator holds the resolver's roles; the juror key is granted ROLE_SET_TEXT on the
 * resource keccak256("assay.agreement") only. A resolver per juror means that grant covers its own name and nothing else.
 * The script checks it: a juror attempt to change its addr record must revert.
 *
 * Env: EVM_DEPLOYER_KEY (operator), EVM_VERIFIER_KEYS_JSON, ENS_PARENT_LABEL (assayjury), ASSAY_WEB_URL,
 * SEPOLIA_RPC_URL / EVM_RPC_URL. State: contracts/evm/deployments/<chainId>.ens.json.
 */

// ENSv2 on Sepolia (docs.ens.domains/learn/deployments#sepolia-ensv2). Same addresses on a Sepolia fork.
const ENS = {
  ethRegistrar: "0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3",
  ethRegistry: "0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4",
  factory: "0xda70306c98e97ece36f997a21368e53298572991",
  resolverImpl: "0x115eb53f0c60696633855f90b138178fb40b2b2c",
  userRegistryImpl: "0x9bd8a88719068d09ecee662f36c0e3856708366a",
  reverse: "0x36f97328e843e37520cbf530e9402791c2754066",
  mockUsdc: "0x240b0316df57887dbbe58b586508b19e633a14aa",
  universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe",
} as const satisfies Record<string, Address>;
const IDENTITY_REGISTRY: Address = "0x8004A818BFB912233c491871b3d84c89A494BD9e";

const registrarAbi = parseAbi([
  "function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) pure returns (bytes32)",
  "function commit(bytes32 commitment)",
  "function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer) returns (uint256)",
  "function isAvailable(string label) view returns (bool)",
  "function getRegisterPrice(string label, uint64 duration, address paymentToken) view returns (uint256 base, uint256 premium)",
  "function MIN_COMMITMENT_AGE() view returns (uint64)",
]);
const factoryAbi = parseAbi(["function deployProxy(address implementation, uint256 salt, bytes data) returns (address)"]);
const grantInitAbi = parseAbi(["function initialize((address account, uint256 roleBitmap)[] grants)"]);
const resolverInitAbi = parseAbi(["function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)"]);
const resolverAbi = parseAbi([
  "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
  "function setText(bytes name, string key, string value)",
  "function multicall(bytes[] data) returns (bytes[])",
  "function grantSetterRoles(bytes setter, address account) returns (bool)",
  "error EACUnauthorizedAccountRoles(uint256 resource, uint256 roleBitmap, address account)",
]);
const registryAbi = parseAbi([
  "function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)",
  "function setParent(address parent, string label)",
]);
const reverseAbi = parseAbi(["function setName(address account, string name)"]);
const identityAbi = parseAbi(["function register(string agentURI) returns (uint256)", "event Registered(uint256 indexed agentId, string agentURI, address indexed owner)"]);
const mintAbi = parseAbi(["function mint(address to, uint256 amount)"]);

// Role bitmaps (contracts-v2 RegistryRolesLib / PermissionedResolverLib): each role nybble plus its admin (<<128).
const withAdmin = (r: bigint) => r | (r << 128n);
const REG = { registrar: 1n, setParent: 1n << 8n, renew: 1n << 16n, setSubregistry: 1n << 20n, setResolver: 1n << 24n, unregister: 1n << 12n };
const REGISTRY_OPERATOR = Object.values(REG).reduce((a, r) => a | withAdmin(r), 0n);
const RES = { setAddress: 1n, setText: 1n << 4n, setContenthash: 1n << 8n, setAbi: 1n << 12n, setInterface: 1n << 16n, setName: 1n << 20n, setData: 1n << 24n };
const RESOLVER_OPERATOR = Object.values(RES).reduce((a, r) => a | withAdmin(r), 0n);
const JUROR_KEY = "assay.agreement";

const env = process.env;
const name = (env.JURY_CHAIN && env.JURY_CHAIN !== "near" ? env.JURY_CHAIN : "sepolia").toLowerCase();
const rpc = env.EVM_RPC_URL || env[`${name.toUpperCase()}_RPC_URL`];
if (!rpc) throw new Error(`set ${name.toUpperCase()}_RPC_URL`);
const pub = createPublicClient({ transport: http(rpc) });
const chainId = await pub.getChainId();
const chain = chainFor(name, chainId, rpc);
const operator = privateKeyToAccount(env.EVM_DEPLOYER_KEY as Hex);
const parentLabel = env.ENS_PARENT_LABEL || "assayjury";
const parentName = `${parentLabel}.eth`;
const web = (env.ASSAY_WEB_URL || "https://assay.example").replace(/\/$/, "");
const stateFile = resolve(REPO_ROOT, "contracts/evm/deployments", `${chainId}.ens.json`);
type JurorEns = { name: string; address: Address; resolver?: Address; erc8004Id: string; subname?: boolean };
type State = { parent: string; userRegistry: Address; resolver: Address; expiry: number; jurors: Record<string, JurorEns> };
const load = (): State | null => (existsSync(stateFile) ? (JSON.parse(readFileSync(stateFile, "utf8")) as State) : null);
const save = (s: State) => writeFileSync(stateFile, `${JSON.stringify(s, null, 2)}\n`);
const dns = (n: string) => toHex(packetToBytes(n));
const isFork = chainId !== 11155111;

async function send(account: PrivateKeyAccount, address: Address, abi: readonly unknown[], functionName: string, args: unknown[]) {
  const wallet = createWalletClient({ account, chain, transport: http(rpc) });
  const { request, result } = await pub.simulateContract({ account, address, abi, functionName, args } as never);
  const hash = await wallet.writeContract(request as never);
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`${functionName} reverted: ${hash}`);
  return { hash, result: result as unknown, receipt };
}

async function deployProxy(impl: Address, data: Hex): Promise<Address> {
  const salt = BigInt(keccak256(toBytes(`${Date.now()}-${Math.random()}`)));
  const { result, hash } = await send(operator, ENS.factory, factoryAbi, "deployProxy", [impl, salt, data]);
  console.log(`  proxy of ${impl.slice(0, 10)}… at ${result} · ${hash}`);
  // Load-balanced public RPCs can answer the next eth_call from a node that has not seen this block yet ("returned no
  // data"), which happened on Sepolia. Wait until the proxy's code is visible before using it.
  for (let i = 0; i < 30 && !(await pub.getCode({ address: result as Address })); i++) await new Promise((r) => setTimeout(r, 2000));
  return result as Address;
}

/** ERC-7930 interoperable address for an EVM contract: version 1, chain type eip155, chain reference, address. */
export function erc7930(chain: number, address: Address): Hex {
  let ref = chain.toString(16);
  if (ref.length % 2) ref = `0${ref}`;
  const refLen = (ref.length / 2).toString(16).padStart(2, "0");
  return `0x00010000${refLen}${ref}14${address.slice(2).toLowerCase()}` as Hex;
}

async function parent() {
  const existing = load();
  if (existing) return console.log(`${existing.parent} already set up (${stateFile})`);
  const duration = 365n * 24n * 3600n;
  if (!(await pub.readContract({ address: ENS.ethRegistrar, abi: registrarAbi, functionName: "isAvailable", args: [parentLabel] })))
    throw new Error(`${parentName} is not available; set ENS_PARENT_LABEL`);
  console.log(`registering ${parentName} for ${operator.address}`);
  const userRegistry = await deployProxy(ENS.userRegistryImpl, encodeFunctionData({ abi: grantInitAbi, functionName: "initialize", args: [[{ account: operator.address, roleBitmap: REGISTRY_OPERATOR }]] }));
  const resolver = await deployProxy(ENS.resolverImpl, encodeFunctionData({ abi: resolverInitAbi, functionName: "initialize", args: [[{ account: operator.address, roleBitmap: RESOLVER_OPERATOR }], []] }));
  const [base, premium] = (await pub.readContract({ address: ENS.ethRegistrar, abi: registrarAbi, functionName: "getRegisterPrice", args: [parentLabel, duration, ENS.mockUsdc] })) as readonly [bigint, bigint];
  await send(operator, ENS.mockUsdc, mintAbi, "mint", [operator.address, base + premium]);
  await send(operator, ENS.mockUsdc, erc20Abi, "approve", [ENS.ethRegistrar, base + premium]);
  const secret = keccak256(toBytes(`${operator.address}-${Date.now()}-${Math.random()}`));
  const commitArgs = [parentLabel, operator.address, secret, userRegistry, resolver, duration, `0x${"0".repeat(64)}`] as const;
  const commitment = await pub.readContract({ address: ENS.ethRegistrar, abi: registrarAbi, functionName: "makeCommitment", args: commitArgs });
  await send(operator, ENS.ethRegistrar, registrarAbi, "commit", [commitment]);
  const wait = Number(await pub.readContract({ address: ENS.ethRegistrar, abi: registrarAbi, functionName: "MIN_COMMITMENT_AGE" })) + 5;
  if (isFork) {
    await pub.request({ method: "evm_increaseTime" as never, params: [wait] as never });
    await pub.request({ method: "evm_mine" as never, params: [] as never });
  } else {
    console.log(`  waiting ${wait}s (commit-reveal)`);
    await new Promise((r) => setTimeout(r, wait * 1000));
  }
  const reg = await send(operator, ENS.ethRegistrar, registrarAbi, "register", [parentLabel, operator.address, secret, userRegistry, resolver, duration, ENS.mockUsdc, `0x${"0".repeat(64)}`]);
  console.log(`  registered ${parentName} · ${reg.hash}`);
  try {
    await send(operator, userRegistry, registryAbi, "setParent", [ENS.ethRegistry, parentLabel]);
  } catch (e) {
    console.log(`  setParent skipped: ${(e as Error).message.split("\n")[0]}`);
  }
  const n = dns(parentName);
  await send(operator, resolver, resolverAbi, "multicall", [
    [
      encodeFunctionData({ abi: resolverAbi, functionName: "setAddress", args: [n, 60n, operator.address] }),
      encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [n, "description", "Assay: an AI jury that any ERC-8183 job can name as its evaluator. Jurors are subnames."] }),
      encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [n, "url", `${web}/evm`] }),
    ],
  ]);
  const block = await pub.getBlock();
  save({ parent: parentName, userRegistry, resolver, expiry: Number(block.timestamp + duration), jurors: {} });
  console.log(`saved ${stateFile}`);
}

async function spawn(label: string) {
  const s = load();
  if (!s) throw new Error("run `pnpm jury:ens parent` first");
  const j = jurorKeys().find((x) => x.label === label);
  if (!j) throw new Error(`no juror key ${label} in EVM_VERIFIER_KEYS_JSON`);
  const d = loadDeployment(chainId);
  const juror = j.account;
  const full = `${label}.${s.parent}`;
  const model = String(JSON.parse(evmModelsEnv(env).VERIFIER_MODELS_JSON!)[label] ?? DEFAULT_VERIFIER_MODELS[label] ?? "rules");
  console.log(`spawning ${full} → ${juror.address} (model ${model})`);

  // 1. ERC-8004 identity, owned by the juror key itself.
  let agentId = env[`JUROR_ERC8004_${label}`] || s.jurors[label]?.erc8004Id || "";
  if (!agentId && (await pub.getCode({ address: IDENTITY_REGISTRY }))) {
    const r = await send(juror, IDENTITY_REGISTRY, identityAbi, "register", [`${web}/evm#juror-${juror.address.toLowerCase()}`]);
    agentId = String(r.result);
    console.log(`  ERC-8004 agent #${agentId} · ${r.hash}`);
  }
  // Progress is saved after each on-chain step, so a failed spawn resumes instead of registering twice.
  const je: JurorEns = (s.jurors[label] ??= { name: full, address: juror.address, erc8004Id: agentId });
  je.erc8004Id = agentId;
  save(s);

  // 2. A resolver for this juror only; the juror may set assay.agreement and nothing else (EAC).
  if (!je.resolver) {
    je.resolver = await deployProxy(ENS.resolverImpl, encodeFunctionData({ abi: resolverInitAbi, functionName: "initialize", args: [[{ account: operator.address, roleBitmap: RESOLVER_OPERATOR }], []] }));
    save(s);
  }
  const resolverAddr = je.resolver;
  // grantRoles is disabled on PermissionedResolver: the grant is expressed as the setter call it authorizes.
  const setter = encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: ["0x", JUROR_KEY, ""] });
  await send(operator, resolverAddr, resolverAbi, "grantSetterRoles", [setter, juror.address]);

  // 3. The subname, owned by the juror key, with no registry roles (the operator keeps control of resolver and expiry).
  if (!je.subname) {
    const r = await send(operator, s.userRegistry, registryAbi, "register", [label, juror.address, "0x0000000000000000000000000000000000000000", resolverAddr, 0n, BigInt(s.expiry)]);
    console.log(`  subname ${full} · ${r.hash}`);
    je.subname = true;
    save(s);
  }

  // 4. Records.
  const n = dns(full);
  const stats = (await pub.readContract({ address: d.assay, abi: assayEvaluatorAbi, functionName: "getJuror", args: [juror.address] })) as { votes: number; agreements: number; operator: Address; payout: Address };
  const agreement = stats.votes ? `${Math.round((100 * stats.agreements) / stats.votes)}%` : "n/a";
  const texts: [string, string][] = [
    ["agent-context", `Assay juror ${label}. Role: one of three jurors judging ERC-8183 deliverables against hash-locked criteria by commit-reveal majority. Model: ${model}. Verify: votes are VoteRevealed events on AssayEvaluator ${d.assay} (chain ${chainId}); the case page recomputes the verdict in the browser.`],
    ["agent-endpoint[web]", `${web}/evm`],
    ["assay.model", model],
    ["assay.agreement", agreement],
    ["assay.status", "active"],
    ["description", `Assay juror ${label} (${model})`],
  ];
  if (agentId) texts.push([`agent-registration[${erc7930(11155111, IDENTITY_REGISTRY)}][${agentId}]`, "1"]);
  const calls = [
    encodeFunctionData({ abi: resolverAbi, functionName: "setAddress", args: [n, 60n, juror.address] }),
    ...texts.map(([k, v]) => encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [n, k, v] })),
  ];
  const rec = await send(operator, resolverAddr, resolverAbi, "multicall", [calls]);
  console.log(`  ${texts.length + 1} records · ${rec.hash}`);

  // 5. Primary name (reverse record), set by the juror key.
  try {
    const r = await send(juror, ENS.reverse, reverseAbi, "setName", [juror.address, full]);
    console.log(`  primary name ${full} · ${r.hash}`);
  } catch (e) {
    console.log(`  primary name not set: ${(e as Error).message.split("\n")[0]}`);
  }

  // 6. EAC check: the juror may update assay.agreement, and may not touch addr.
  await send(juror, resolverAddr, resolverAbi, "setText", [n, JUROR_KEY, agreement]);
  let denied = false;
  try {
    await pub.simulateContract({ account: juror, address: resolverAddr, abi: resolverAbi, functionName: "setAddress", args: [n, 60n, juror.address] });
  } catch {
    denied = true;
  }
  if (!denied) throw new Error("EAC check failed: juror could change its addr record");
  console.log(`  EAC: juror can set ${JUROR_KEY}, setAddress reverts (EACUnauthorizedAccountRoles)`);

  // 7. Link name and identity on AssayEvaluator (the UI's verified badge compares namehash with the reverse record).
  if (stats.operator.toLowerCase() === operator.address.toLowerCase()) {
    const r = await send(operator, d.assay, assayEvaluatorAbi, "updateJuror", [juror.address, stats.payout, namehash(full), BigInt(agentId || 0), model]);
    console.log(`  AssayEvaluator.updateJuror(ensNode, erc8004Id) · ${r.hash}`);
  } else console.log("  juror not registered on AssayEvaluator under this operator yet: run pnpm evm:setup, then spawn again");

  save(s);
}

/**
 * The jury as a whole on the parent name (ENSIP-26): how an agent reaches it. `agent-endpoint[mcp]` is the MCP server
 * (Streamable HTTP, read-only tools + unsigned transactions), `agent-endpoint[web]` the case pages, and
 * `assay.evaluator` the AssayEvaluator address on this chain, so an agent can go from the name to the contract.
 */
async function endpoints() {
  const s = load();
  if (!s) throw new Error("run `pnpm jury:ens parent` first");
  const d = loadDeployment(chainId);
  const n = dns(s.parent);
  const texts: [string, string][] = [
    ["agent-context", `Assay: an AI jury any ERC-8183 job can name as its evaluator. Three jurors (different models) judge by commit-reveal majority; the losing party may appeal once to three other jurors. Contract: AssayEvaluator ${d.assay} on chain ${chainId}. Jurors are subnames of this name.`],
    ["agent-endpoint[mcp]", `${web}/api/mcp`],
    ["agent-endpoint[web]", `${web}/evm`],
    ["assay.evaluator", `eip155:${chainId}:${d.assay}`],
  ];
  const r = await send(operator, s.resolver, resolverAbi, "multicall", [texts.map(([k, v]) => encodeFunctionData({ abi: resolverAbi, functionName: "setText", args: [n, k, v] }))]);
  console.log(`${s.parent}: ${texts.map(([k, v]) => `${k}=${v.length > 60 ? `${v.slice(0, 57)}...` : v}`).join(" · ")} · ${r.hash}`);
}

/** The juror key refreshes its own assay.agreement from on-chain stats (the only record EAC lets it write). */
async function agreement(label: string) {
  const s = load();
  const je = s?.jurors[label];
  const j = jurorKeys().find((x) => x.label === label);
  if (!je || !j) throw new Error(`spawn ${label} first`);
  const d = loadDeployment(chainId);
  const st = (await pub.readContract({ address: d.assay, abi: assayEvaluatorAbi, functionName: "getJuror", args: [j.account.address] })) as { votes: number; agreements: number };
  const v = st.votes ? `${Math.round((100 * st.agreements) / st.votes)}%` : "n/a";
  const r = await send(j.account, je.resolver!, resolverAbi, "setText", [dns(je.name), JUROR_KEY, v]);
  console.log(`${je.name} ${JUROR_KEY}=${v} (${st.agreements}/${st.votes}) · ${r.hash}`);
}

/** Anyone may prune on AssayEvaluator once agreement is below the threshold; the operator then marks the name retired. */
async function prune(label: string) {
  const s = load();
  const je = s?.jurors[label];
  if (!je) throw new Error(`no ENS juror ${label}`);
  const d = loadDeployment(chainId);
  try {
    const r = await send(operator, d.assay, assayEvaluatorAbi, "prune", [je.address]);
    console.log(`pruned ${je.name} on AssayEvaluator · ${r.hash}`);
  } catch (e) {
    console.log(`not prunable: ${(e as Error).message.split("\n")[0]}`);
    return;
  }
  const r = await send(operator, je.resolver!, resolverAbi, "setText", [dns(je.name), "assay.status", "retired"]);
  console.log(`${je.name} assay.status=retired · ${r.hash}`);
}

async function status() {
  const s = load();
  if (!s) return console.log("no ENS state");
  const ens = { ...pub, chain: { ...chain, contracts: { ensUniversalResolver: { address: ENS.universalResolver } } } };
  const c = createPublicClient({ chain: ens.chain, transport: http(rpc) });
  const top = await Promise.all(["agent-endpoint[mcp]", "assay.evaluator"].map((key) => c.getEnsText({ name: s.parent, key }).catch(() => null)));
  console.log(`${s.parent} → ${await c.getEnsAddress({ name: s.parent }).catch(() => "?")} agent-endpoint[mcp]=${top[0]} assay.evaluator=${top[1]}`);
  for (const [label, je] of Object.entries(s.jurors)) {
    const fwd = await c.getEnsAddress({ name: je.name }).catch(() => null);
    const rev = await c.getEnsName({ address: je.address }).catch(() => null);
    const keys = ["assay.model", "assay.agreement", "assay.status", "agent-endpoint[web]"];
    const vals = await Promise.all(keys.map((key) => c.getEnsText({ name: je.name, key }).catch(() => null)));
    console.log(`${label} ${je.name} addr=${fwd} reverse=${rev} ${keys.map((k, i) => `${k}=${vals[i]}`).join(" ")} erc8004=#${je.erc8004Id || "-"}`);
  }
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === "parent") await parent();
else if (cmd === "spawn" && arg) for (const l of arg === "all" ? jurorKeys().map((x) => x.label) : [arg]) await spawn(l);
else if (cmd === "agreement" && arg) await agreement(arg);
else if (cmd === "prune" && arg) await prune(arg);
else if (cmd === "status") await status();
else if (cmd === "endpoints") await endpoints();
else console.log("usage: pnpm jury:ens parent | spawn <label|all> | endpoints | agreement <label> | prune <label> | status");
