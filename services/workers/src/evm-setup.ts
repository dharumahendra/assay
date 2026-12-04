import "./load-env.js";
import { assayEvaluatorAbi, mockUsdcAbi } from "@juri/shared";
import { DEFAULT_VERIFIER_MODELS } from "@juri/jury";
import { createPublicClient, createWalletClient, formatEther, http, namehash, parseEther, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { chainFor, evmModelsEnv, jurorKeys, loadDeployment } from "./chain-evm.js";

/**
 * pnpm evm:setup — after `forge script Deploy`, prepare the hosted demo on an EVM chain:
 *   1. top up gas: deployer sends ETH to client, provider and each juror below EVM_MIN_GAS_ETH (default 0.02)
 *   2. register the hosted jurors (EVM_VERIFIER_KEYS_JSON) with the DEPLOYER as their single operator.
 * One operator for all three is deliberate and honest: AssayEvaluator then marks every case `independent = false`
 * until other operators join (JUROR.md). Do not register the hosted jurors under extra wallets to look independent.
 *   JUROR_ENS_v1=v1.assayjury.eth … and JUROR_ERC8004_v1=<agentId> … are stored with the juror when set.
 */
const env = process.env;
const name = (env.JURY_CHAIN && env.JURY_CHAIN !== "near" ? env.JURY_CHAIN : "sepolia").toLowerCase();
const rpc = env.EVM_RPC_URL || env[`${name.toUpperCase()}_RPC_URL`];
if (!rpc) throw new Error(`set ${name.toUpperCase()}_RPC_URL`);
const pub = createPublicClient({ transport: http(rpc) });
const chainId = await pub.getChainId();
const d = loadDeployment(chainId);
const chain = chainFor(name, chainId, rpc);
const deployer = privateKeyToAccount(env.EVM_DEPLOYER_KEY as Hex);
const wallet = createWalletClient({ account: deployer, chain, transport: http(rpc) });
const minGas = parseEther(env.EVM_MIN_GAS_ETH || "0.02");
const jurors = jurorKeys();
console.log(`setup on ${name} (chain ${chainId}) · assay ${d.assay} · operator (deployer) ${deployer.address}`);

const others: [string, Address][] = [
  ...(env.EVM_CLIENT_KEY ? [["client", privateKeyToAccount(env.EVM_CLIENT_KEY as Hex).address] as [string, Address]] : []),
  ...(env.EVM_PROVIDER_KEY ? [["provider", privateKeyToAccount(env.EVM_PROVIDER_KEY as Hex).address] as [string, Address]] : []),
  ...jurors.map((j) => [`juror ${j.label}`, j.account.address] as [string, Address]),
];
for (const [who, a] of others) {
  const bal = await pub.getBalance({ address: a });
  if (bal >= minGas) {
    console.log(`  ${who.padEnd(9)} ${a} has ${formatEther(bal)} ETH`);
    continue;
  }
  const hash = await wallet.sendTransaction({ to: a, value: minGas - bal });
  await pub.waitForTransactionReceipt({ hash });
  console.log(`  ${who.padEnd(9)} ${a} topped up to ${formatEther(minGas)} ETH · ${hash}`);
}

const write = async (address: Address, abi: readonly unknown[], functionName: string, args: unknown[]) => {
  const { request } = await pub.simulateContract({ account: deployer, address, abi, functionName, args } as never);
  const hash = await wallet.writeContract(request as never);
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${functionName} reverted ${hash}`);
  return hash;
};
const params = (await pub.readContract({ address: d.assay, abi: assayEvaluatorAbi, functionName: "params" })) as readonly bigint[];
const bond = params[1]!;
for (const j of jurors) {
  const info = (await pub.readContract({ address: d.assay, abi: assayEvaluatorAbi, functionName: "getJuror", args: [j.account.address] })) as { operator: Address; active: boolean };
  if (info.operator !== "0x0000000000000000000000000000000000000000") {
    console.log(`  juror ${j.label} ${j.account.address} already registered (operator ${info.operator}, active ${info.active})`);
    continue;
  }
  await write(d.feeToken, mockUsdcAbi, "mint", [deployer.address, bond]);
  await write(d.feeToken, mockUsdcAbi, "approve", [d.assay, bond]);
  const ensName = env[`JUROR_ENS_${j.label}`];
  const model = JSON.parse(evmModelsEnv(env).VERIFIER_MODELS_JSON!)[j.label] ?? DEFAULT_VERIFIER_MODELS[j.label] ?? "rules";
  const hash = await write(d.assay, assayEvaluatorAbi, "registerJuror", [
    j.account.address,
    j.account.address,
    ensName ? namehash(ensName) : `0x${"0".repeat(64)}`,
    BigInt(env[`JUROR_ERC8004_${j.label}`] || 0),
    String(model),
  ]);
  console.log(`  juror ${j.label} ${j.account.address} registered (model ${model}${ensName ? `, ENS ${ensName}` : ""}) · ${hash}`);
}
console.log("done. Hosted jurors share one operator, so cases are flagged independent = false until others join (JUROR.md).");
