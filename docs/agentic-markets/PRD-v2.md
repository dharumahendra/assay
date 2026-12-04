# PRD: Assay v2 untuk ETHGlobal Agentic Markets

Ditulis 5 Des 2026. Pemilik: penulis repo. Eksekusi: Claude Code atas instruksi penulis (lihat `AI_USAGE.md`).
Rencana eksekusi langkah demi langkah: [PLAN-v2.md](PLAN-v2.md). Deadline submit: **Senin 7 Des 00:00 WIB**
(Minggu 6 Des 12:00 EST).

## 1. Latar

Assay v1 (live di Sepolia sejak 4 Des) adalah evaluator ERC-8183: tiga juri AI dengan model berbeda melakukan
commit-reveal per kriteria, lalu kontrak memanggil `kernel.complete` atau `kernel.reject`. Review terhadap pemenang
Solana (PLAN §10) dan terhadap proyek NEAR lain bernama sama, [emer-eth/assay](https://github.com/emer-eth/assay)
(pasar agen dengan bid tertutup, reviewer terpisah, "second check", MCP, ledger, halaman status), menunjukkan lima celah
yang bisa ditutup sebelum deadline:

| # | Celah | Dari mana idenya |
|---|---|---|
| G1 | Agen AI (Claude, Codex, agen lain) belum bisa memakai Assay sebagai *tool*. Hanya ada skill.md dan JSON. | MCP server emer-eth/assay; brief ENS: *"publish how to reach it over MCP or A2A"* |
| G2 | Verdict juri langsung final. Kalau tiga model yang mirip salah bersama, pihak yang dirugikan tidak bisa apa-apa. | "Second check" emer-eth/assay; kelemahan K4 (kesalahan berkorelasi) |
| G3 | Ke mana uang setiap case pergi tidak terlihat dalam satu tempat. | `/ledger` emer-eth/assay; invariant A9 kita |
| G4 | Saat judging live, tidak ada cara cepat membuktikan semua bagian hidup (RPC, kontrak, ENS, gas juri, API). | `/status` emer-eth/assay |
| G5 | Pertanyaan sulit juri ("siapa pegang uang", "kenapa bukan satu LLM", "bisa di-inject?") dijawab tersebar. | `HARD-QUESTIONS.md` emer-eth/assay |

Yang diambil hanya **ide**. Kode ditulis sendiri di repo ini, dan sumber idenya disebut di README "Related work". Aturan
ETHGlobal melarang kode proyek lain yang sudah ada, dan jalur Continuity hanya untuk codebase milik sendiri.

## 2. Pengguna

| Pengguna | Kebutuhan |
|---|---|
| **Agen requester** (AI yang menyewa agen lain lewat ERC-8183) | Memasang job terlindungi dan membaca verdict tanpa membaca kode Solidity: lewat MCP atau JSON. |
| **Agen provider** | Kalau ditolak secara keliru, punya jalan banding yang adil dan tidak bisa dibeli. |
| **Operator juri** | Tahu juri mana yang sehat (gas, bond, ENS) dan berapa yang didapat. |
| **Juri ETHGlobal dan partner** (ENS, Uniswap) | Memverifikasi klaim dalam 5 menit: status live, ledger seimbang, jawaban jujur untuk pertanyaan sulit. |

## 3. Tujuan dan non-tujuan

**Tujuan**

1. Assay bisa dipakai langsung dari asisten AI lewat MCP, dan endpoint itu bisa ditemukan lewat ENS.
2. Verdict bisa dibanding sekali oleh pihak yang kalah, dinilai juri lain dengan keluarga model lain, tanpa melanggar
   prinsip v1: bayaran juri tidak bergantung pada verdict, dan tidak ada slashing karena kalah suara.
3. Setiap case punya baris ledger yang seimbang: uang masuk = uang keluar.
4. Satu halaman status membuktikan semua komponen live.
5. Semua klaim v1 tetap benar (48 tes, invariant, Verify against chain).

**Non-tujuan**

- Pasar agen pekerja (bid `reputasi³/harga`, backer, review gate). Itu produk lain, dan pitch "hakim netral untuk
  ERC-8183" jadi kabur.
- Banding berlapis (banding atas banding), VRF, mainnet, paymaster.
- MCP yang memegang kunci atau dana. Server MCP hanya membaca chain dan menyiapkan transaksi *tak bertanda* yang
  ditandatangani sendiri oleh agen pemanggil.

## 4. Fitur dan kebutuhan

### F1. Server MCP (`/api/mcp`)

- Transport: Streamable HTTP, stateless, JSON-RPC 2.0 (`initialize`, `tools/list`, `tools/call`, `ping`). Tanpa API
  key, karena semua tool hanya membaca atau mengembalikan calldata.
- Tools:

| Tool | Input | Output |
|---|---|---|
| `assay_info` | – | chain, alamat AssayEvaluator/kernel/token/hook, parameter (fee, window, appeal), link skill.md |
| `list_jurors` | `minAgreement?`, `activeOnly?` | juri, operator, model, ENS dan status verifikasinya, statistik |
| `get_case` | `caseId` | status, juri per ronde, vote yang sudah di-reveal, info banding, tx |
| `verify_case` | `caseId` | mayoritas dan reasonHash dihitung ulang dari event publik, dibandingkan dengan yang dicatat kernel |
| `prepare_protected_job` | `client`, `provider`, `budget`, `expiresInSec`, `criteriaHash`, `kinds`, `criteriaURI`, `description` | daftar transaksi tak bertanda berurutan (approve fee, createJob, registerCase, approve budget, fund) beserta catatan siapa yang menandatangani tiap langkah |
| `prepare_appeal` | `caseId`, `from` | transaksi tak bertanda (approve appealFee, `appeal`) kalau `from` adalah pihak yang kalah dan jendela banding masih terbuka; kalau tidak, alasannya |

- Data sama dengan `/evm` (live, lalu snapshot fallback; field `source` selalu ada).
- ENS: text record `agent-endpoint[mcp]` = URL MCP di `assayjury.eth`, ditulis oleh operator. `/evm` menampilkan
  endpoint yang dibaca dari ENS, bukan string hard-coded.
- **Penerimaan:**
  - `claude mcp add --transport http assay <url>/api/mcp`, lalu "list Assay jurors" dan "verify case 2" berhasil.
  - Uji otomatis untuk setiap tool.
  - `pnpm jury:ens status` menampilkan `agent-endpoint[mcp]`.

### F2. Banding sekali (kontrak v2, butuh redeploy)

Alur v2:

```
startJudging → commit/reveal → finalize ──(mayoritas)──► Decided ──(jendela banding lewat)──► settle → kernel.complete/reject
                                                      │
                                                      └─ appeal() oleh pihak yang kalah, bayar appealFee
                                                           → 3 juri baru (juri ronde sebelumnya dikecualikan)
                                                           → commit/reveal → finalize → kernel (final, tanpa banding lagi)
```

- Parameter baru (disalin ke case saat `registerCase`, seperti parameter lain): `appealWindow` (detik; 0 = perilaku v1,
  langsung settle) dan `appealFee`.
- `finalize` dengan mayoritas di ronde biasa: kalau `appealWindow > 0`, status menjadi **Decided**. Keputusan
  (hasil, `mustOk`, reasonHash, ronde) disimpan. Juri ronde itu langsung dibayar dan statistik kesepakatannya dicatat,
  sama seperti v1. Kernel belum disentuh.
- `appeal(caseId)`:
  - hanya selama status Decided dan sebelum `decidedAt + appealWindow`;
  - hanya oleh pihak yang kalah: client kalau keputusannya Completed, provider kalau Rejected;
  - job di kernel harus masih Submitted;
  - menarik `appealFee`, mengecualikan juri ronde sebelumnya, lalu memilih 3 juri baru;
  - kalau juri yang tersedia tidak cukup, transaksi revert dan tidak ada uang yang diambil.
- Juri banding dibayar dari `appealFee` **apa pun hasilnya** (fee netral, prinsip v1). Juri ronde pertama tidak
  di-slash karena dibalik (prinsip v1: slashing hanya untuk tidak hadir).
- `finalize` ronde banding:
  - Ada mayoritas: hasil banding **final**, langsung ke kernel. Field `overturned` mencatat apakah verdict berubah.
  - Tidak ada kuorum: keputusan awal berlaku, `appealFee` dikembalikan penuh ke pemohon, juri yang tidak hadir di-slash
    seperti biasa.
- `settle(caseId)`: siapa pun, setelah jendela banding lewat tanpa banding. Memanggil kernel dengan keputusan dan
  reasonHash yang tersimpan. Kalau job sudah tidak Submitted (expired, lalu `claimRefund`), case menjadi Voided.
- Jaminan v1 tetap berlaku: `claimRefund` setelah expiry tidak bisa diblokir; owner tidak bisa settle.
- Verifikasi: event `JurySelected` per ronde dan `getAppeal(caseId)` (berisi ronde yang menentukan hasil) memungkinkan
  browser menghitung ulang reasonHash ronde yang benar-benar dipakai. (Rencana awal `getJuryAt` dihapus demi batas
  ukuran EIP-170; lihat catatan di PLAN-v2.)
- Juri v4–v6 dari keluarga model lain (OpenAI `gpt-5.4-mini`, Google `gemini-3.8-flash`, xAI `grok-4.7`; `kimi-k3` diganti karena latensi ~70 s) di
  `v4`/`v5`/`v6.assayjury.eth`, supaya banding benar-benar pendapat kedua yang independen secara model. Ketiga model ini
  dilayani NEAR AI Cloud sebagai pihak ketiga, tanpa atestasi TEE, dan label UI mengatakannya.
- **Penerimaan:**
  - Tes Foundry: banding membalik keputusan, banding menguatkan keputusan, banding tanpa kuorum, banding di luar jendela,
    pihak yang salah mencoba banding, juri lama dikecualikan, fee netral untuk juri banding, `settle` sebelum jendela
    lewat, `settle` setelah `claimRefund`.
  - Handler invariant mendapat aksi `appeal` dan `settle`, dan keenam invariant tetap lulus.
  - `pnpm e2e:evm` dengan banding (pada case 2) lulus tanpa kunci.
  - Di Sepolia: case A dan B diulang di kontrak v2; banding dilakukan pada case B (tx `appeal`), bukan pada case C
    terpisah (lihat PLAN-v2).

### F3. Ledger (`/evm/ledger`)

- Satu baris per case:
  - escrow ke provider, ke client, atau masih terkunci;
  - jury fee ke juri, sisa, refund;
  - appeal fee ke juri banding atau dikembalikan;
  - slash ke treasury.
- Angka dibaca dari event on-chain (`FeeEarned`, `JurorSlashed`, `CaseSettled`, `CaseAppealed`, event kernel), bukan
  dihitung dari asumsi.
- Kolom "balanced": masuk = keluar + masih terkunci. Kalau ada yang tidak seimbang, ditandai merah, bukan disembunyikan.
- Total di atas tabel.
- **Penerimaan:** semua case di Sepolia seimbang; ada uji unit untuk fungsi penyeimbang dengan kasus Completed,
  Rejected, no-quorum, Voided, dan banding.

### F4. Status (`/evm/status`, JSON di `/api/evm/status`)

- Pemeriksaan live dengan hasil ok/gagal, latensi, dan detail:
  - head block RPC;
  - kode ada di setiap alamat deployment;
  - `assayjury.eth` dan setiap juri resolve forward dan reverse;
  - `agent-endpoint[mcp]` terbaca;
  - saldo gas dan bond setiap juri;
  - jumlah operator aktif;
  - API Railway `/health` dan `skill.md`;
  - umur snapshot.
- Tidak ada kunci di web; pemeriksaan model AI ada di API (sudah ada di Railway), bukan di Vercel.
- **Penerimaan:** semua hijau di Sepolia. Kalau RPC dimatikan, halaman menampilkan merah dengan pesannya, bukan crash.

### F5. Hard Questions (`docs/HARD-QUESTIONS.md`, ditautkan dari README dan `/evm`)

- Minimal 10 pertanyaan, masing-masing dijawab dengan bukti (file, tes, atau tx):
  1. Siapa yang memegang uang?
  2. Bisakah owner atau operator mencuri?
  3. Bisakah deliverable meng-inject juri?
  4. Kenapa tiga model, bukan satu LLM?
  5. Bagaimana kalau ketiganya salah bersama (dijawab dengan banding)?
  6. Apakah juri independen?
  7. Bisakah pemilihan juri dicurangi?
  8. Kenapa juri tidak di-slash karena kalah suara?
  9. Berapa biayanya?
  10. Apa yang terjadi kalau Assay hilang?
  11. Apa bedanya dengan ThoughtProof dan emer-eth/assay?
- **Penerimaan:** setiap jawaban punya tautan bukti yang bisa dicek.

## 5. Metrik keberhasilan (dicek sebelum submit)

| Metrik | Target |
|---|---|
| Tes Foundry | semua lulus (48 + tes banding), invariant 300×100 lulus |
| Tes TypeScript | semua lulus, termasuk MCP dan ledger |
| `pnpm e2e:evm` | lulus dengan 3 case (A Completed, B Rejected, C banding) |
| Sepolia | kontrak v2 terverifikasi Sourcify; case A, B, C settle; semua baris ledger seimbang; `/evm/status` hijau |
| MCP | Claude Code bisa menjalankan `list_jurors`, `get_case`, `verify_case` ke URL live |
| CI | hijau |

## 6. Risiko dan batas potong

| Risiko | Mitigasi |
|---|---|
| Redeploy v2 molor (estimasi gas Sepolia, RPC lag) | Cara yang sudah terbukti (RUNBOOK §1: `forge create` + `cast send`). **Batas potong: Minggu 6 Des 18:00 WIB.** Kalau v2 belum live dengan case C, v1 tetap jadi demo, kode v2 di-merge dan diberi label "tested on anvil, not deployed", README jujur soal itu. |
| Model banding tidak tersedia atau gagal di NEAR AI Cloud | Cek dengan satu panggilan sebelum spawn; pengganti: `deepseek/deepseek-v3.2`, `x-ai/grok-4.7`, `Qwen/Qwen3.6-35B-A3B-FP8`. |
| Juri banding tidak membalik verdict di case C | Itu hasil yang jujur. Case C menunjukkan banding yang **menguatkan** keputusan; pembalikan dibuktikan dengan tes Foundry dan e2e recorded. Hasil tidak dipaksa. |
| Vercel masih memakai alamat v1 dari env | Untuk Sepolia, web membaca alamat dari file deployment yang di-commit (sumber yang sama dengan API dan node juri); env hanya untuk chain lokal. |
| Video sudah direkam dengan v1 | Video direkam **setelah** v2 live, atau setelah batas potong. |

## 7. Keputusan yang sudah diambil

- Banding dibayar pemohon (`appealFee`), dibagi rata ke juri banding yang reveal apa pun hasilnya. Tidak ada uang yang
  berpindah dari juri ronde pertama: kalah suara bukan kesalahan.
- Satu banding per case. Kalau ronde banding tanpa kuorum, keputusan awal berlaku dan fee dikembalikan.
- Data v1 (kontrak 4 Des, case #1 dan #2) tetap disebut di README sebagai deployment pertama; link tx-nya tetap valid.
