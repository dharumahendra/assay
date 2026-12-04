# PLAN v2: eksekusi PRD-v2

Spesifikasi: [PRD-v2.md](PRD-v2.md). Rencana induk dan riwayat: [PLAN.md](PLAN.md).

**Urutan kerja** dipilih supaya jalur kritis (kontrak v2 → redeploy Sepolia) jalan duluan. Fitur yang tidak butuh
redeploy (F1, F3, F4, F5) tetap berguna kalau v2 tidak sempat live.

**Batas potong: Minggu 6 Des 18:00 WIB.** Lewat dari itu tanpa case C di Sepolia:
- v1 tetap jadi demo;
- kode v2 tetap di repo dengan label "tested on anvil";
- README jujur soal statusnya.

Status: ☐ belum · ◐ jalan · ☑ selesai (dengan bukti).

## Tahap 0: dokumen

| # | Langkah | Bukti selesai |
|---|---|---|
| 0.1 | PRD-v2.md dan PLAN-v2.md | file ini |

## Tahap 1: kontrak banding (F2), lokal

| # | Langkah | File | Bukti selesai |
|---|---|---|---|
| 1.1 | Struct `AppealTerms` (fee, window) + `setAppealTerms` (owner), disalin ke case saat `registerCase` | `src/AssayEvaluator.sol` | build |
| 1.2 | `CaseStatus.Decided` (ditambah di akhir enum, supaya nilai v1 tidak bergeser); `finalize` → Decided kalau window > 0 | sama | tes |
| 1.3 | `appeal(caseId)`: pihak yang kalah, dalam jendela, job masih Submitted, fee ditarik, semua juri ronde sebelumnya dikecualikan, 3 juri baru | sama | tes |
| 1.4 | `settle(caseId)` setelah jendela lewat; Voided kalau job sudah di-refund | sama | tes |
| 1.5 | `finalize` ronde banding: mayoritas → final (`overturned`); tanpa kuorum → keputusan awal berlaku + fee kembali | sama | tes |
| 1.6 | View `getJuryAt(caseId, round)`, `getAppeal(caseId)`, `getDecision(caseId)` | sama | tes |
| 1.7 | Ukuran runtime < 24 576 byte (EIP-170) | `forge build --sizes` | angka di catatan |
| 1.8 | Tes banding (`test/Appeal.t.sol`): membalik, menguatkan, tanpa kuorum, terlambat, pihak salah, juri lama dikecualikan, fee netral, settle terlalu cepat, settle setelah claimRefund, tidak cukup juri | `test/` | `forge test` hijau |
| 1.9 | Handler invariant: aksi `appeal`, `settle`; neraca memasukkan appeal fee | `test/Invariant.t.sol` | 300×100 hijau |
| 1.10 | Vektor commitment tetap sama | `test/Vectors.t.sol` | hijau |

## Tahap 2: runner juri dan e2e (F2), lokal

| # | Langkah | File | Bukti selesai |
|---|---|---|---|
| 2.1 | ABI v2 di adapter chain: Decided, ronde > 1, `settle`, `appeal`, `getJuryAt` | `services/workers/src/chain-evm.ts` | tsc |
| 2.2 | Juri menilai di ronde berapa pun dia terpilih (banding = ronde baru) | `juror-node.ts`, runner | e2e |
| 2.3 | Keeper: `settle` setelah jendela banding lewat | runner / `juror-node.ts` | e2e |
| 2.4 | e2e case C: Decided → provider banding → 3 juri lain → final; plus Decided → settle tanpa banding | `e2e-evm.ts` | `pnpm e2e:evm` hijau |
| 2.5 | Setup lokal: 6 juri, `setAppealTerms` | `evm-setup.ts`, `Deploy.s.sol` | e2e |

## Tahap 3: web dan agen (F1, F3, F4) — jalan dengan v1 maupun v2

| # | Langkah | File | Bukti selesai |
|---|---|---|---|
| 3.1 | `lib/evm.ts`: baca appeal + juri per ronde + status Decided; Verify memakai ronde yang menentukan hasil | `apps/web/lib/evm.ts` | tes lib |
| 3.2 | Halaman case: blok "Appeal" (jendela, siapa boleh banding, hasil, overturned) | `app/evm/[id]/page.tsx` | browser |
| 3.3 | Ledger: fungsi neraca murni + halaman `/evm/ledger` | `lib/ledger.ts`, `app/evm/ledger/page.tsx` | tes + browser |
| 3.4 | Status: `lib/status.ts` + `/evm/status` + `/api/evm/status` | `app/evm/status`, `app/api/evm/status` | browser + JSON |
| 3.5 | MCP: `/api/mcp` (JSON-RPC, 6 tools) | `app/api/mcp/route.ts`, `lib/mcp.ts` | tes + `claude mcp add` |
| 3.6 | Navigasi `/evm` ke ledger, status, MCP | `app/evm/page.tsx` | browser |
| 3.7 | skill.md menyebut MCP dan banding | `services/api/src/skill.ts` | tes API |

## Tahap 4: Sepolia

| # | Langkah | Bukti selesai |
|---|---|---|
| 4.1 | Cek saldo dan gas; mint mUSDC untuk bond 6 juri dan fee | output `cast` |
| 4.2 | Deploy AssayEvaluator v2 (kernel, hook, token, dan swapper dipakai ulang), `setFeeSwapper`, `setErc8004`, `setAppealTerms` | tx + `deployments/11155111.json` (v1 disimpan di `previous`) |
| 4.3 | Hook: cek apakah SpecLock mengikat alamat evaluator; kalau ya, deploy hook baru | tx |
| 4.4 | Juri v1–v3 daftar ulang di v2; wallet v4–v6 baru (model OpenAI, Google, Moonshot) | tx |
| 4.5 | ENS `v4/v5/v6.assayjury.eth` + ERC-8004 + ENSIP-25; record `assay.*` menunjuk ke evaluator v2; `agent-endpoint[mcp]` di `assayjury.eth` | `pnpm jury:ens status` |
| 4.6 | Case A (Completed) dan B (Rejected, injection) di v2, settle setelah jendela banding | tx |
| 4.7 | Case C: provider banding atas penolakan → juri v4–v6 → final | tx `appeal` + `finalize` |
| 4.8 | Sourcify verifikasi v2 (dan hook kalau baru) | link Sourcify |
| 4.9 | Snapshot web di-refresh | `lib/evm-snapshot.json` |

## Tahap 5: dokumen dan rilis

| # | Langkah | Bukti selesai |
|---|---|---|
| 5.1 | `docs/HARD-QUESTIONS.md` (F5) | file |
| 5.2 | README: banding, MCP, ledger, status, Related work (emer-eth/assay, ThoughtProof), jumlah tes, tx baru; v1 tetap disebut | diff |
| 5.3 | SUBMISSION.md, VIDEO.md (scene banding + MCP), RUNBOOK.md, JUROR.md, AI_USAGE.md | diff |
| 5.4 | `pnpm test`, `forge test`, `pnpm e2e:evm`, typecheck, lint, build web | output |
| 5.5 | Commit ke main (tanpa trailer AI). **Push hanya dengan izin pemilik.** | hash commit |
| 5.6 | Cek live Vercel dan Railway setelah push | browser |

## Catatan keputusan selama eksekusi

### Status per 5 Des 2026 (sekitar 02:30 WIB)

| Tahap | Status | Bukti |
|---|---|---|
| 0 | ☑ | PRD-v2.md, PLAN-v2.md |
| 1 | ☑ | `forge test`: 63 lulus (15 di `Appeal.t.sol`); invariant 300×100 lulus; vektor tidak berubah |
| 2 | ☑ | `pnpm e2e:evm` PASSED 6,9 s: case 1 settle setelah jendela, case 2 dibanding provider dan dikuatkan juri yang semuanya baru, fee 9 × 333333 |
| 3 | ☑ | web 26 tes (mcp, ledger, status); build lulus; dicek di browser: `/evm/2` (dua tabel juri, blok Appeal, Verify ✓ ronde 1), `/evm/ledger` (balance reconciles); MCP diuji lewat HTTP (initialize, tools/list, 6 tool, notifikasi → 202) |
| 4 | ☑ | lihat alamat dan tx di bawah; `/api/evm/status` semua ok di Sepolia live |
| 5 | ◐ | 5.1–5.4 ☑ (`pnpm test` 156, typecheck, build, `scan:bundle` bersih); 5.5 commit lokal; 5.6 menunggu izin push dari pemilik |

### Catatan

- **Ukuran kontrak.** Runtime AssayEvaluator v2 awalnya 25 414 B, di atas EIP-170, dan optimizer runs tidak cukup
  menurunkannya. Perubahannya:
  - `_decidedResult` dan reasonHash tersimpan dihapus; keduanya dihitung ulang dari suara.
  - `_jury` diganti `_juryAt`, dan `getJuryAt` serta `jurorCount` dihapus. Juri per ronde dibaca dari event
    `JurySelected`.
  - `excluded` dan `jurorList` dijadikan internal.
  - Pelaporan ERC-8004 dipindah ke library eksternal `AssayErc8004` (DELEGATECALL, jadi emitter event tidak berubah).

  Hasil akhirnya 24 404 B, dengan sisa 172 B. Deviasi dari PRD: tidak ada `getJuryAt`/`getDecision`; yang ada
  `getAppeal` dan event per ronde.
- **Hook.** SpecLock menerima alamat AssayEvaluator di constructor dan menanyakan `caseOf` ke alamat itu, jadi hook v1
  terikat ke evaluator v1. Hook baru dideploy dan di-whitelist di kernel.
- **Alamat Sepolia (v2).**
  - Library: `0x9611dA506594F867f9144Ef34d67FECDe5A6651c`
  - AssayEvaluator: `0xb0ae811e158BD5548597d56b151efe3f7A06601D` (blok 12271069)
  - Hook: `0x9269F6559Bca2dd0DbFbcFDF859c4Fd69da20236`
  - Kernel, token, swapper, dan pool Uniswap dipakai ulang dari v1.
  - Ketiga kontrak baru `exact_match` di Sourcify.
- **Juri.** v4–v6 memakai `openai/gpt-5.4-mini`, `google/gemini-3.8-flash`, dan `x-ai/grok-4.7`. Model pihak ketiga
  ini tidak punya kunci atestasi TEE, dan kegagalan atestasinya dicatat. `kimi-k3` tidak dipakai karena latensinya
  sekitar 70 s; pengganti dari daftar risiko PRD adalah grok-4.7. ERC-8004 #11629–#11631.
- **Showcase.** Case A dan B dari PRD dijalankan di v2, dan banding dilakukan pada case B, bukan pada case C terpisah.
  Penolakan atas deliverable yang meng-inject adalah keputusan yang wajar untuk dibanding provider, sehingga satu case
  sudah menunjukkan Decided → appeal → final.
  - Case A: job #3, case #1, Completed lewat `settle` `0x6cc97ea7…`.
  - Case B: job #4, case #2. `appeal` `0xeacada38…`, lalu final Rejected `0x542140fd…`. Banding dikuatkan
    (bukan dibalik), dan hasil itu tidak dipaksa.
- **Ledger** dibuat per pergerakan, bukan satu baris per case, ditambah satu cek global: `balanceOf(AssayEvaluator)` =
  bond + fee terutang + fee yang ditahan case terbuka. Ini persamaan yang sama dengan invariant Foundry. Uji unit
  mencakup Completed, banding, kasus yang masih Registered, dan selisih saldo.
- **Status.** Cek yang ada: RPC, kode kontrak, appeal terms, juri aktif, verifikasi ENS juri, `assay.evaluator`,
  `agent-endpoint[mcp]`, keeper (case yang bisa di-finalize/settle), gas juri, API `/api/health` (kalau `API_URL`
  di-set), umur snapshot, dan neraca.
- **Masalah RPC Sepolia yang ditemui, dan perbaikannya.**
  - `fund` case B kehabisan gas di dalam hook karena estimasi RPC terlalu rendah (`0x6516d0f5…`). Contoh requester
    sekarang menambah 50% pada estimasi.
  - Keeper sempat mencoba `settle` 12 s setelah keputusan karena dua node RPC menjawab pada tinggi blok berbeda,
    sehingga `decidedAt` terbaca 0. `dueSettlements` sekarang melewati `decidedAt = 0`. Tidak ada tx yang terkirim,
    karena simulasi revert.
  - Setelah banding, runner sempat menilai dengan juri ronde 0 karena `getJury` lama terbaca dari node yang tertinggal.
    Commit-nya ditolak `NotJuror` di simulasi, lalu pulih di tick berikutnya. Biayanya beberapa panggilan LLM yang
    terbuang, tanpa gas.
- **Dev overlay.** Peringatan hydration (`data-rv`) di halaman case berasal dari `scroll-reveal.tsx` yang sudah ada
  sebelumnya, bukan dari perubahan v2. Peringatan itu hanya muncul di mode dev.
