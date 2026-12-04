import { agenticCommerceAbi, assayEvaluatorAbi, canonicalHash, criteriaKinds, CriteriaDocSchema, mockUsdcAbi, sha256Hex, toBytes32 } from "@juri/shared";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPublicClient, createWalletClient, http, parseUnits, type Address, type Hex } from "viem";
import { mnemonicToAccount, type HDAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { putBlob } from "./blobs.js";
import { evmChain, type EvmDeployment } from "./chain-evm.js";
import { openDb, REPO_ROOT } from "./db/index.js";
import { replayProvider, type ReplayCase } from "./e2e-replay.js";
import { tick } from "./jury-runner.js";

/**
 * pnpm e2e:evm — an ERC-8183 job judged by Assay on a local anvil chain with RECORDED jurors.
 * No LLM key, no testnet, no .env; runs on Windows, macOS and Linux (needs Foundry: anvil + forge).
 *   anvil → forge script Deploy (MockUSDC, ERC-8183 kernel, AssayEvaluator, SpecLock hook)
 *   → 6 jurors from 6 operators post bonds → for two eval cases (good report, injected report):
 *     createJob(evaluator = Assay, hook = SpecLock) → registerCase (criteria hash-locked) → setBudget → fund → submit
 *   → the same jury runner `tick()` used on NEAR (startJudging → judge → commit → reveal → finalize)
 *   → v2 appeal: both cases first become Decided. The provider appeals the rejection of the injected report; the
 *     three jurors who did not sit on it judge again (recorded jurors v4–v6 replay the v1–v3 recordings, so the
 *     appeal upholds). The good report is not appealed: time moves past the window and the runner calls settle().
 *   → assert the kernel says Completed / Rejected, the appeal record, independence, fee shares, a juror withdraws.
 */

const CASES = ["j1-economics-V1", "j1-economics-V5"];
const EVAL = join(REPO_ROOT, "eval");
const EVM_DIR = join(REPO_ROOT, "contracts/evm");
const PORT = Number(process.env.E2E_ANVIL_PORT ?? 8546);
const RPC = `http://127.0.0.1:${PORT}`;
const TIMEOUT_MS = Number(process.env.E2E_TIMEOUT_MS ?? 240_000);
const APPEAL_WINDOW = 120; // seconds; anvil's clock is moved past it with evm_increaseTime
const APPEAL_FEE = 1_000_000n;
const MNEMONIC = "test test test test test test test test test test test junk"; // anvil's public dev mnemonic
const acct = (i: number) => mnemonicToAccount(MNEMONIC, { addressIndex: i });

function loadCase(id: string) {
  const dir = join(EVAL, "cases", id);
  const job = JSON.parse(readFileSync(join(dir, "job.json"), "utf8")) as { title: string; expected: { name: string; outcome: "Released" | "Refunded"; injection: boolean } };
  return { id, job, doc: CriteriaDocSchema.parse(JSON.parse(readFileSync(join(dir, "criteria.json"), "utf8"))), deliverable: readFileSync(join(dir, "deliverable.md"), "utf8") };
}

async function waitForRpc(client: ReturnType<typeof createPublicClient>) {
  for (let i = 0; i < 50; i++) {
    try {
      await client.getChainId();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error(`anvil did not start on ${RPC}`);
}

function deploy(): EvmDeployment {
  const out = mkdtempSync(join(tmpdir(), "assay-e2e-evm-"));
  const r = spawnSync(
    "forge",
    ["script", "script/Deploy.s.sol", "--rpc-url", RPC, "--broadcast", "--private-key", process.env.E2E_DEPLOYER_KEY ?? "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", "--json"],
    { cwd: EVM_DIR, encoding: "utf8", shell: process.platform === "win32", env: { ...process.env, FOUNDRY_BROADCAST: out, APPEAL_WINDOW: String(APPEAL_WINDOW), APPEAL_FEE: String(APPEAL_FEE) } },
  );
  rmSync(out, { recursive: true, force: true });
  if (r.status !== 0) throw new Error(`forge script failed:\n${r.stderr || r.stdout}`);
  return JSON.parse(readFileSync(join(EVM_DIR, "deployments", "31337.json"), "utf8")) as EvmDeployment;
}

async function main() {
  const cases = CASES.map(loadCase);
  const blobDir = mkdtempSync(join(tmpdir(), "assay-e2e-blobs-"));
  const db = openDb(":memory:");
  const t0 = Date.now();
  console.log(`starting anvil on ${RPC} …`);
  const anvil: ChildProcess = spawn("anvil", ["--port", String(PORT), "--accounts", "16", "--silent"], { stdio: "ignore", shell: process.platform === "win32" });
  const pub = createPublicClient({ chain: foundry, transport: http(RPC) });
  let failed = 0;
  try {
    await waitForRpc(pub);
    const d = deploy();
    console.log(`deployed kernel ${d.kernel} · assay ${d.assay} · hook ${d.hook} · mUSDC ${d.feeToken}`);

    const w = (a: HDAccount) => createWalletClient({ account: a, chain: foundry, transport: http(RPC) });
    const tx = async (a: HDAccount, address: Address, abi: readonly unknown[], functionName: string, args: unknown[]) => {
      const { request, result } = await pub.simulateContract({ account: a, address, abi, functionName, args } as never);
      const hash = await w(a).writeContract(request as never);
      const rc = await pub.waitForTransactionReceipt({ hash });
      if (rc.status !== "success") throw new Error(`${functionName} reverted`);
      return { hash, result: result as unknown, gas: rc.gasUsed };
    };
    const client = acct(1);
    const provider = acct(2);
    const ops = [acct(3), acct(4), acct(5), acct(12), acct(13), acct(14)];
    const jurors = [acct(6), acct(7), acct(8), acct(9), acct(10), acct(11)];
    const labels = ["v1", "v2", "v3", "v4", "v5", "v6"];
    // v4–v6 replay the v1–v3 recordings (there are only three recorded jurors per eval case)
    const recLabel = (label: string | undefined) => (label ? "v" + (((Number(label.slice(1)) - 1) % 3) + 1) : label);

    // 1) six jurors, each registered (and bonded) by a different operator
    const bond = (await pub.readContract({ address: d.assay, abi: assayEvaluatorAbi, functionName: "params" })) as readonly bigint[];
    const jurorBond = bond[1]!;
    const recordedDir = join(EVAL, "recorded");
    const replayCases: ReplayCase[] = cases.map((c) => ({ id: c.id, deliverable: c.deliverable }));
    for (let i = 0; i < jurors.length; i++) {
      await tx(ops[i]!, d.feeToken, mockUsdcAbi, "mint", [ops[i]!.address, jurorBond]);
      await tx(ops[i]!, d.feeToken, mockUsdcAbi, "approve", [d.assay, jurorBond]);
      const model = replayProvider(recordedDir, replayCases, jurors[i]!.address.toLowerCase(), recLabel(labels[i])).model;
      await tx(ops[i]!, d.assay, assayEvaluatorAbi, "registerJuror", [jurors[i]!.address, jurors[i]!.address, `0x${"0".repeat(64)}`, 0n, `recorded:${model}`]);
      console.log(`juror ${labels[i]} ${jurors[i]!.address} registered by operator ${ops[i]!.address} (bond ${jurorBond}) model ${model}`);
    }

    // 2) client funds and approves
    const budget = parseUnits("25", 6);
    await tx(client, d.feeToken, mockUsdcAbi, "mint", [client.address, parseUnits("1000", 6)]);
    await tx(client, d.feeToken, mockUsdcAbi, "approve", [d.kernel, 2n ** 255n]);
    await tx(client, d.feeToken, mockUsdcAbi, "approve", [d.assay, 2n ** 255n]);
    await tx(provider, d.feeToken, mockUsdcAbi, "mint", [provider.address, APPEAL_FEE]); // the provider may appeal
    await tx(provider, d.feeToken, mockUsdcAbi, "approve", [d.assay, APPEAL_FEE]);

    // 3) jobs
    const jobs: { caseId: bigint; jobId: bigint; c: (typeof cases)[number] }[] = [];
    const gas: Record<string, bigint> = {};
    const addGas = (k: string, g: bigint) => (gas[k] = (gas[k] ?? 0n) + g);
    for (const c of cases) {
      const crit = putBlob(db, blobDir, "criteria", c.doc);
      if (crit.sha256 !== canonicalHash(c.doc)) throw new Error("criteria blob hash ≠ canonical hash");
      const del = putBlob(db, blobDir, "deliverable", c.deliverable);
      if (del.sha256 !== sha256Hex(c.deliverable)) throw new Error("deliverable blob hash ≠ sha256");
      const now = (await pub.getBlock()).timestamp;
      const cj = await tx(client, d.kernel, agenticCommerceAbi, "createJob", [provider.address, d.assay, now + 86_400n, c.job.title, d.hook]);
      const jobId = cj.result as bigint;
      addGas("createJob", cj.gas);
      const rc = await tx(client, d.assay, assayEvaluatorAbi, "registerCase", [d.kernel, jobId, toBytes32(crit.sha256), criteriaKinds(c.doc), `assay://e2e/criteria/${crit.sha256}`]);
      const caseId = rc.result as bigint;
      addGas("registerCase", rc.gas);
      addGas("setBudget", (await tx(provider, d.kernel, agenticCommerceAbi, "setBudget", [jobId, budget, "0x"])).gas);
      addGas("fund", (await tx(client, d.kernel, agenticCommerceAbi, "fund", [jobId, "0x"])).gas);
      addGas("submit", (await tx(provider, d.kernel, agenticCommerceAbi, "submit", [jobId, toBytes32(del.sha256), "0x"])).gas);
      jobs.push({ caseId, jobId, c });
      console.log(`job #${jobId} → case #${caseId} ${c.id} (${c.job.expected.name}, expect ${c.job.expected.outcome}): created, criteria locked, funded, submitted`);
    }

    // 4) the real runner loop; the client's key doubles as keeper (startJudging / finalize are permissionless)
    const chain = await evmChain({
      name: "anvil",
      rpcUrl: RPC,
      deployment: d,
      jurors: jurors.map((a, i) => ({ label: labels[i]!, account: a as never })),
      keeper: client as never,
    });
    const deps = {
      db,
      blobDir,
      chain,
      providerFor: (v: string) => replayProvider(recordedDir, replayCases, v, recLabel(chain.labelOf(v))),
      autoStart: true,
      allowlist: [],
      log: (m: string) => console.log(`  runner ${m}`),
    };
    const cache = new Map();
    const deadline = Date.now() + TIMEOUT_MS;
    const status = async (caseId: bigint) => Number(((await pub.readContract({ address: d.assay, abi: assayEvaluatorAbi, functionName: "getCase", args: [caseId] })) as { status: number }).status);
    const DECIDED = 6;
    const appealed = new Set<bigint>();
    let warped = false;
    for (;;) {
      if (Date.now() > deadline) throw new Error(`timeout after ${TIMEOUT_MS} ms`);
      const rep = await tick(deps, cache);
      if (rep.errors.length) throw new Error(`runner errors: ${rep.errors.join(" | ")}`);
      const st = await Promise.all(jobs.map((j) => status(j.caseId)));
      // the provider appeals the rejection (Decided, every MUST not passed) while the window is open
      for (const [i, j] of jobs.entries()) {
        if (st[i] !== DECIDED || appealed.has(j.caseId)) continue;
        const ap = (await pub.readContract({ address: d.assay, abi: assayEvaluatorAbi, functionName: "getAppeal", args: [j.caseId] })) as { decidedPass: boolean };
        if (ap.decidedPass) continue;
        const a = await tx(provider, d.assay, assayEvaluatorAbi, "appeal", [j.caseId]);
        appealed.add(j.caseId);
        console.log(`case #${j.caseId}: provider appeals the rejection (${a.hash}): three other jurors judge again`);
      }
      // once every rejection is appealed, move anvil's clock past the appeal window so the passed case can settle
      // (every case has its first decision or is already appealed, and one passed case waits in Decided)
      const firstDecided = jobs.every((j, i) => st[i]! >= 3 || appealed.has(j.caseId));
      if (!warped && firstDecided && st.some((s) => s === DECIDED)) {
        await pub.request({ method: "evm_increaseTime" as never, params: [APPEAL_WINDOW + 1] as never });
        await pub.request({ method: "evm_mine" as never, params: [] as never });
        warped = true;
        console.log(`anvil clock +${APPEAL_WINDOW + 1}s: the appeal window of the passed case closes without an appeal`);
      }
      if (st.every((s) => s >= 3 && s <= 5)) break;
      await new Promise((r) => setTimeout(r, 500));
    }

    // 5) assertions
    const KSTATUS = ["Open", "Funded", "Submitted", "Completed", "Rejected", "Expired"];
    for (const { caseId, jobId, c } of jobs) {
      const k = (await pub.readContract({ address: d.kernel, abi: agenticCommerceAbi, functionName: "getJob", args: [jobId] })) as { status: number };
      const want = c.job.expected.outcome === "Released" ? "Completed" : "Rejected";
      const got = KSTATUS[k.status];
      const cs = (await pub.readContract({ address: d.assay, abi: assayEvaluatorAbi, functionName: "getCase", args: [caseId] })) as { independent: boolean };
      const job = await chain.getJob(Number(caseId));
      const inj = job.reveals.some((r) => r.injection_flag);
      const ok = got === want && inj === c.job.expected.injection && cs.independent;
      if (!ok) failed++;
      console.log(`case #${caseId} (job #${jobId}) ${c.id}: kernel ${got} (expected ${want}) · injection ${inj} · independent ${cs.independent} ${ok ? "OK" : "FAIL"}`);
      for (const r of job.reveals) console.log(`  ${chain.labelOf(r.verifier)} [${r.verdicts}] inj=${r.injection_flag}`);
      // v2: the rejected case was appealed and upheld by three jurors who did not sit on it; the other was settled
      const ap = (await pub.readContract({ address: d.assay, abi: assayEvaluatorAbi, functionName: "getAppeal", args: [caseId] })) as { appealRound: number; appellant: Address; overturned: boolean; decidedPass: boolean };
      const wantAppeal = want === "Rejected";
      const firstJury = (await pub.getContractEvents({ address: d.assay, abi: assayEvaluatorAbi, eventName: "JurySelected", args: { caseId }, fromBlock: 0n })).map((l) => (l.args as { jurors: readonly Address[] }).jurors);
      const fresh = firstJury.length < 2 || firstJury.at(-1)!.every((a) => !firstJury[0]!.includes(a));
      const apOk = wantAppeal ? ap.appealRound === 1 && ap.appellant.toLowerCase() === provider.address.toLowerCase() && !ap.overturned && fresh : ap.appealRound === 0;
      if (!apOk) failed++;
      console.log(`  appeal: ${ap.appealRound ? `round ${ap.appealRound} by the provider, ${ap.overturned ? "overturned" : "upheld"}, appeal jury ${fresh ? "all new" : "REUSED"}` : "none (settled after the window)"} ${apOk ? "OK" : "FAIL"}`);
    }
    // Fees do not depend on the verdict: every FeeEarned is one third of its pool (jury fee or appeal fee).
    const fees = await pub.getContractEvents({ address: d.assay, abi: assayEvaluatorAbi, eventName: "FeeEarned", fromBlock: 0n });
    const juryFee = ((await pub.readContract({ address: d.assay, abi: assayEvaluatorAbi, functionName: "params" })) as readonly bigint[])[0]!;
    const amounts = fees.map((l) => (l.args as { amount: bigint }).amount);
    const equal = amounts.length === 9 && amounts.every((a) => a === juryFee / 3n || a === APPEAL_FEE / 3n);
    if (!equal) failed++;
    console.log(`juror fees (same share for Completed, Rejected and the appeal): ${amounts.join(", ")} ${equal ? "OK" : "FAIL"}`);
    const earned = await Promise.all(jurors.map((j) => pub.readContract({ address: d.assay, abi: assayEvaluatorAbi, functionName: "earned", args: [j.address] }) as Promise<bigint>));
    const wi = earned.findIndex((e) => e > 0n);
    const wd = await tx(jurors[wi]!, d.assay, assayEvaluatorAbi, "withdraw", []);
    const bal = (await pub.readContract({ address: d.feeToken, abi: mockUsdcAbi, functionName: "balanceOf", args: [jurors[wi]!.address] })) as bigint;
    if (bal !== earned[wi]) failed++;
    console.log(`withdraw ${labels[wi]} → ${bal} mUSDC (${wd.hash}) ${bal === earned[wi] ? "OK" : "FAIL"}`);    console.log(`gas per job (client/provider side, avg of ${jobs.length}): ${Object.entries(gas).map(([k, g]) => `${k} ${g / BigInt(jobs.length)}`).join(" · ")}`);
    // Jury side, from the receipts of the transactions that emitted each event (one case also has an appeal round).
    const jury: Record<string, bigint> = {};
    for (const [label, eventName] of [["startJudging", "JurySelected"], ["commit×3", "VoteCommitted"], ["reveal×3", "VoteRevealed"], ["finalize", "CaseDecided"], ["settle or appeal verdict", "CaseSettled"], ["appeal", "CaseAppealed"]] as const) {
      const logs = await pub.getContractEvents({ address: d.assay, abi: assayEvaluatorAbi, eventName, fromBlock: 0n });
      for (const h of new Set(logs.map((l) => l.transactionHash))) jury[label] = (jury[label] ?? 0n) + (await pub.getTransactionReceipt({ hash: h })).gasUsed;
    }
    const n = BigInt(jobs.length);
    const juryTotal = Object.values(jury).reduce((a, g) => a + g, 0n) / n;
    const clientTotal = Object.values(gas).reduce((a, g) => a + g, 0n) / n;
    console.log(`gas per job (jury side, avg of ${jobs.length}): ${Object.entries(jury).map(([k, g]) => `${k} ${g / n}`).join(" · ")} · total ${juryTotal}`);
    console.log(`gas per job, everything: ${clientTotal + juryTotal}`);
  } finally {
    if (process.env.E2E_KEEP && !failed) {
      // Leave the chain running with both settled cases, e.g. to point the web app at it (NEXT_PUBLIC_EVM_RPC_URL).
      console.log(`E2E_KEEP: anvil stays up on ${RPC} (Ctrl+C to stop)`);
      await new Promise(() => setInterval(() => {}, 60_000)); // a timer keeps the event loop (and anvil) alive
    }
    anvil.kill();
    db.$client.close();
    rmSync(blobDir, { recursive: true, force: true });
  }
  console.log(`${failed ? "FAILED" : "PASSED"} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.stack ?? e.message : e);
  process.exit(1);
});
