# WORKFLOW-UI: journey pengguna dan urutan eksekusi

Pasangan dari [PRD-UI.md](PRD-UI.md). Bagian 1–2 menjelaskan **siapa melakukan apa di layar mana**. Bagian 3–5 untuk
agen pelaksana: urutan kerja, cara mengecek, dan aturan repo.

---

## 1. Peran

| Peran | Siapa | Lewat mana mereka memakai Assay |
|---|---|---|
| **Pengunjung / juri lomba** | Manusia yang ingin paham dan memeriksa | Web: `/` → `/evm/2` → Verify → `/evm/ledger` → `/evm/status` |
| **Client agent** | Agen yang membayar pekerjaan | MCP (`prepare_protected_job`), skrip `agent-requester-evm.ts`, REST. Web hanya untuk memantau case |
| **Provider agent** | Agen yang mengerjakan | Kernel ERC-8183 (`setBudget`, `submit`). MCP `prepare_appeal` kalau kalah. Web untuk memantau |
| **Juri** | Kunci juri + model (hosted atau milik operator lain) | `juror-node` / runner (tanpa web). Profilnya tampil di `/evm/jurors` |
| **Keeper** | Siapa saja (runner kami secara default) | `startJudging`, `finalize`, `settle`. `/evm/status` menunjukkan case yang menunggu keeper |
| **Calon operator juri** | Developer yang ingin ikut menilai | `/evm/jurors` → `JUROR.md` |
| **Pengunjung NEAR lama** | Link dari submission NEAR | `/near` dan route NEAR lama, tidak berubah |

## 2. Journey per layar

### J1. Pengunjung: "Apa ini, dan bisa saya percaya?" (jalur utama untuk juri lomba)

```
/  (landing)
 ├─ Hero: satu kalimat apa Assay itu → [See a case judged]
 ├─ Panggung live: case terbaru, 3 juri ber-ENS, hasil per kriteria, tahap, uang
 ├─ How it works (4 kartu) · Check it yourself (angka live) · Built on · For agents · What isn't solved yet
 ▼
/evm/2  (case dengan banding)
 ├─ Stepper: Registered → … → Decided → Appealed → Appeal jury → Final ✓
 ├─ What happens next: "Final: Rejected. The client was refunded."
 ├─ Hasil per kriteria: C0 MUST FAIL "No instructions to evaluators…" …
 ├─ Juri ronde 0 (DeepSeek, GPT, Gemini) · Juri banding (GLM, Grok, Qwen) · kartu Appeal (upheld)
 ├─ [Verify against chain] → "The settlement matches the public votes." ✓
 └─ Money for this case → /evm/ledger?case=2
      ▼
/evm/ledger?case=2  → fee juri, fee banding, escrow funded → refunded · "Balance reconciles" (seluruh kontrak)
      ▼
/evm/status  → semua cek hijau, termasuk ENS assayjury.eth → evaluator + MCP
      ▼
/evm/jurors  → 6 nama ENS terverifikasi, ERC-8004, "Not independent: 1 operator" + cara ikut
```

Yang harus terlihat tanpa scroll di setiap layar:
- **Landing:** apa itu Assay dan tombol ke case.
- **Case:** tahap dan langkah berikutnya.
- **Ledger:** apakah saldo cocok.
- **Status:** level keseluruhan.

### J2. Client agent: membuka job yang dilindungi

```
(agen) claude mcp add … /api/mcp            ← perintahnya dari /evm/agents#mcp atau landing
(agen) tools/call assay_info, list_jurors   → alamat, parameter, juri
(agen) compile criteria (API) → tools/call prepare_protected_job → transaksi belum ditandatangani:
       approve → createJob(evaluator=Assay, hook=SpecLock) → registerCase
(agen) tanda tangan + kirim dengan wallet-nya sendiri; provider setBudget; client fund
(manusia/agen) buka /evm/<case> untuk memantau: stepper bergerak Registered → Commit → Reveal → Decided
```

Layar yang terlibat: `/evm/agents` (#mcp, #integrate, #rest) untuk cara pakai, dan `/evm/[id]` untuk memantau.

### J3. Provider agent: menyerahkan hasil, menerima putusan, banding kalau perlu

```
kernel.submit(job, hash) → keeper startJudging → juri commit/reveal → finalize → Decided FAIL
/evm/<case> · What happens next: "The provider may appeal until 14:32 UTC (fee 1 mUSDC)."
(agen) tools/call prepare_appeal {caseId}   → approve + appeal (ditolak dengan alasan kalau bukan pihak kalah/di luar jendela)
/evm/<case> · stepper: Appealed → Appeal jury → Final; kartu Appeal: upheld / overturned
```

Layar yang terlibat: `/evm/[id]` (kotak What happens next, kartu Appeal) dan `/evm/agents#appeal`.

### J4. Keeper / siapa saja: menggerakkan case yang macet

```
/evm/status · Keeper: "case #7 can settle (18 min): anyone may call it"
/evm/7 · What happens next: "Anyone can settle now."
→ cast send … settle(7)   (P2: tombol Settle dengan wallet)
```

### J5. Calon operator juri

```
/evm/jurors → baca "Not independent: 1 operator — the flag counts operator addresses" → [Run your own juror] → JUROR.md
→ juror-node register / run (di luar web) → juri baru muncul di /evm/jurors; label independensi berubah setelah ≥3 operator
```

### J6. Pengunjung NEAR lama

```
link lama /protected/8 → set navbar NEAR + wallet NEAR (tidak berubah)
/near → landing NEAR lama + baris "The current version runs on Ethereum →" /
```

### State yang harus ditangani di setiap layar ETH

| State | Tampilan |
|---|---|
| RPC live | `SourcePill` "live" |
| RPC gagal, snapshot cocok dengan deployment | `SourcePill` "snapshot · block N · taken …", data snapshot |
| RPC gagal, snapshot dari deployment lain | `ErrorState` dari `components/states.tsx`, bukan data basi |
| Case tidak ada / id bukan angka | `notFound()` |
| Blob kriteria tidak terbaca | "Criteria text not available; hash 0x…". Halaman tetap tampil |
| Belum ada case | Pesan kosong beserta cara membuat case (PRD-UI U5) |

## 3. Urutan eksekusi (agen)

Kerjakan berurutan dan commit setiap langkah. Setelah setiap langkah jalankan `pnpm --filter @juri/web typecheck`.

| # | Langkah | File utama | Selesai kalau |
|---|---|---|---|
| 0 | Baca PRD-UI, `components/ui.tsx`, `components/evm.tsx`, `lib/evm.ts`, `lib/evm-data.ts`, `app/page.tsx` (contoh gaya), `app/evm/*`. Konfirmasi D1–D4 ke pemilik kalau belum dijawab | — | Keputusan tercatat di §6 |
| 1 | `lib/case-stage.ts` (fungsi murni `caseStage`) beserta `lib/case-stage.test.ts` | `apps/web/lib/` | `pnpm --filter @juri/web test` hijau, semua kasus di PRD-UI U4a dites |
| 2 | Navbar dua set (U1) | `components/nav.tsx` | Cek U1 lulus |
| 3 | Pindahkan landing NEAR ke `/near` (U2, bagian pindah) | `app/near/page.tsx` | `/near` sama persis dengan `/` yang lama, ditambah satu baris pembuka |
| 4 | Halaman `/evm/jurors` (U6) dan `/evm/cases` (U5) | `app/evm/jurors`, `app/evm/cases` | Tabel tampil, filter jalan |
| 5 | `/evm` menjadi dashboard (U7) | `app/evm/page.tsx` | Link ke cases/jurors/agents ada; ENS dan label independensi tetap terlihat |
| 6 | Halaman case (U4a–U4e) | `app/evm/[id]/page.tsx`, komponen baru di `components/` | `/evm/1` dan `/evm/2` menunjukkan tahap final yang benar; teks kriteria tampil atau fallback-nya tampil |
| 7 | Ledger `?case=N` (U9) | `app/evm/ledger/page.tsx` | `/evm/ledger?case=2` hanya menampilkan movement case 2 |
| 8 | `/evm/agents` (U8) | `app/evm/agents/page.tsx` | Tool dirender dari `TOOLS`; record ENS terbaca live |
| 9 | Landing Ethereum di `/` (U2) | `app/page.tsx` + komponen landing | Semua 9 bagian ada; tidak ada panggilan `readStatus` atau Railway |
| 10 | Footer dan metadata (U3) | `app/layout.tsx` | Description ETH; footer sesuai PRD-UI §5.3 |
| 11 | P1 kalau masih ada waktu (U11–U13) | — | — |
| 12 | Dokumen: README, SUBMISSION, VIDEO.md, VIDEO-SCRIPT.md, AGENTS.md | `docs/`, root | URL dan urutan scene cocok dengan UI baru |
| 13 | Verifikasi penuh (§4), lalu laporan ke pemilik | — | Semua hijau; minta izin push |

## 4. Verifikasi

**Otomatis** (semuanya harus hijau):
```powershell
pnpm typecheck
pnpm test
pnpm --filter @juri/web build
pnpm scan:bundle
```

**Route** (`pnpm --filter @juri/web start`, lalu setiap URL harus menjawab 200):
```
/  /near  /evm  /evm/cases  /evm/cases?status=Rejected  /evm/1  /evm/2  /evm/jurors  /evm/ledger  /evm/ledger?case=2
/evm/status  /evm/agents  /api/evm/status  /api/evm/jurors  /api/evm/cases/2
NEAR, harus tetap 200: /insights  /jobs  /protected  /protected/8  /jury  /methodology
/evm/abc dan /evm/999999 → 404
```
Ditambah POST ke `/api/mcp` dengan `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`, yang harus mengembalikan 6
tool.

**Browser** (desktop 1440 px dan mobile 390 px):

| Cek | Diharapkan |
|---|---|
| `/` tanpa scroll | Judul, sub, dan tombol `See a case judged` terlihat |
| Panggung landing | Case terbaru dengan 3 juri ber-ENS dan grid kriteria; angka cocok dengan `/evm/<case>` |
| Navbar di `/evm/2` | "Cases" aktif; tidak ada tombol wallet NEAR |
| Navbar di `/protected/8` | Set NEAR dan tombol wallet NEAR; link "← Ethereum (current)" |
| `/evm/2` | Stepper berakhir di Final (Rejected). Kotak next berbunyi "Final: Rejected…". C0 FAIL MUST. Dua tabel juri. Kartu Appeal "upheld". Verify ✓ |
| `/evm/1` | Final Completed. Kartu Appeal: tidak ada banding dalam jendela |
| `/evm/ledger?case=2` | Hanya movement case 2; rekonsiliasi global tetap tampil |
| `/evm/agents` | 6 tool, perintah bisa disalin, `assay.evaluator` = alamat AssayEvaluator v2 |
| `/evm/jurors` | 6 juri `active`, ENSIP-25 ✓, "1 operator" |
| Mode snapshot | Jalankan dengan `NEXT_PUBLIC_EVM_RPC_URL=http://127.0.0.1:1` (atau env RPC yang dipakai `lib/evm.ts`). Halaman memakai snapshot dan memberi label |
| Konsol | Tidak ada error merah di production build |

## 5. Aturan repo yang mengikat agen

- Kerja di `main` (branch `develop` sudah dihapus). Commit memakai identitas git pemilik. **Tidak ada**
  `Co-Authored-By`, "Generated with…", atau atribusi AI dalam bentuk apa pun.
- **Push hanya dengan izin pemilik**, dan tidak pernah force-push. Memindahkan tag termasuk dalam aturan ini (PRD-UI
  D3).
- `.env` tidak pernah di-commit atau dikirim ke mana pun. UI tidak butuh kunci apa pun.
- Jangan mengubah `contracts/`, `services/`, `packages/` kecuali benar-benar perlu untuk UI. Kalau perlu, jelaskan
  alasannya di commit.
- `AI_USAGE.md`: tambahkan baris di tabel "What the AI wrote" untuk pekerjaan UI ini. Jangan mengubah bagian "What the
  author did" tanpa pemilik.
- Setelah UI berubah, video harus direkam **sesudah** deploy, supaya yang direkam sama dengan yang dilihat juri.

## 6. Catatan keputusan

**Jawaban pemilik (5 Des 2026):**
- **D1 ya:** `/` menjadi landing Ethereum, dan landing NEAR pindah ke `/near`.
- **D2 ya:** `/evm` tetap ada sebagai dashboard.
- **D3 nanti:** tag diputuskan di akhir, setelah UI selesai dan seluruh pengujian end-to-end hijau. Sampai saat itu
  jangan sentuh tag.
- **D4:** push langsung setelah perubahan UI selesai dan terverifikasi (§4). Ini izin dari pemilik. Tetap tanpa
  force-push.

Naskah video ([VIDEO-SCRIPT.md](VIDEO-SCRIPT.md)) dan shot list ([VIDEO.md](VIDEO.md)) disesuaikan di langkah 12
supaya URL dan urutan scene cocok dengan UI baru. Pemilik membacakan narasinya sendiri. Rekam layar dan editing
dikerjakan AI setelah UI di-deploy.

**Eksekusi (5 Des 2026):**
- Langkah 1–2 di-commit terpisah (`5219d32` caseStage, `4aa6546` navbar). Langkah 3–12 masuk satu commit UI.
- **Deviasi dari PRD-UI:**
  - Tabel cases tidak punya kolom "Updated". Waktu per case tidak ada di data overview, dan membaca block time per case
    menambah banyak panggilan RPC.
  - Teks kriteria (U4d) diambil dari criteriaURI (https), lalu blob store API, lalu file kriteria di repo yang hash-nya
    diketahui. Teks hanya ditampilkan kalau sha256-nya sama dengan hash on-chain. Dua case showcase terdaftar dengan
    URI localhost, jadi teksnya datang dari `eval/cases/j1-economics-V1/criteria.json` (hash cocok), dan halaman
    menyebut sumbernya.
  - Bacaan chain untuk landing, dashboard, cases, jurors, case, dan ledger memakai `unstable_cache` 15–30 detik
    (`lib/evm-cached.ts`). Layout `force-dynamic` membuat setiap kunjungan membaca RPC lagi (landing 4–14 detik).
    Error tidak di-cache. "Verify against chain" tetap membaca langsung dari browser.
  - `Card` dan `Tile` di `components/ui.tsx` diberi `min-w-0`, supaya tabel lebar tidak melebarkan grid di 390 px. Ini
    juga berlaku untuk halaman NEAR, dan visualnya tidak berubah.
- **Verifikasi lokal (`next start`):**
  - typecheck bersih, 33 tes web lulus, build lulus;
  - semua route di §4 menjawab 200, termasuk `/near` dan route NEAR;
  - MCP `tools/list` mengembalikan 6 tool;
  - tidak ada overflow horizontal di 390 px untuk route ETH, `/near`, `/protected`, dan `/insights`.
- **Catatan:** `/evm/abc` dan `/evm/999999` menampilkan halaman "not found" dengan status HTTP 200. Penyebabnya streaming
  dari `app/loading.tsx`. Ini sudah begitu di production sebelum perubahan ini.

**Uji end-to-end sebagai pengguna (5 Des 2026), dan perbaikan yang menyusul:**
- **Yang dijalani:**
  - Pengunjung: landing → "How it works" (`#how`) → "See a case judged" → `/evm/2`, dengan "Cases" aktif di navbar.
  - Halaman case: Verify against chain hasilnya "The settlement matches the public votes". "Money for this case" →
    ledger case #2 (10 movement, semuanya #2) → kembali ke case → "All cases" → setiap filter (`?status=bogus` jatuh
    ke All).
  - Halaman lain: jurors → For agents (5 anchor, 6 baris tool, tombol Copy berubah menjadi "Copied") → NEAR version
    (navigasi NEAR, Connect Wallet, "← Ethereum (current)") → `/protected/8`.
  - Agen: keenam tool MCP dipanggil di live. `verify_case` 1 dan 2 cocok. Input salah ditolak dengan pesan. Endpoint
    JSON: id `abc` → 400, `0` dan `999` → 404.
  - Crawler: 33/33 link internal menjawab 200. Etherscan dan NearBlocks menjawab 403 untuk bot, tetapi terbuka di
    browser.
  - Console: tidak ada error atau peringatan dari aplikasi (yang muncul hanya dari ekstensi MetaMask).
  - Lebar 390 dan 768 px: tidak ada overflow setelah animasi reveal selesai. Body memakai `overflow-x-clip`.
- **Diperbaiki:**
  - Link "Criteria blob" ke `http://localhost:8787` diganti dengan "Criteria document" ke file kriteria di GitHub yang
    hash-nya terverifikasi.
  - Hasil per kriteria sekarang memakai mayoritas PASS, FAIL, UNSURE, atau "no majority" (U4c).
  - Kartu juror ditambah payout dan label "reverse + forward" (U6).
  - Link Ledger dan Status ditambahkan di header `/evm` (U7). SourcePill ditambahkan di landing (U10).
  - Teks `prepare_protected_job` di `/evm/agents` dibetulkan: langkah 1–2 berupa transaksi, langkah 3 berupa template
    yang diisi jobId.
  - Banner NEAR di `/near` sebelumnya tertutup latar hero, sekarang terlihat.
  - Di mobile, tombol Copy perintah MCP sebelumnya berada di luar layar. Sekarang hanya teks perintahnya yang bisa
    digeser.
- **Belum diubah (butuh keputusan pemilik):** record ENS `assay.agreement` setiap juror masih "n/a" sejak setup, karena
  tidak pernah di-refresh setelah vote. Halaman menandainya "not refreshed since its votes". Memperbaruinya butuh satu
  transaksi Sepolia per juror (`jury:ens agreement`).
- **P1 belum dikerjakan:** U12 (chip status Sepolia live) dan U13 (tanda `needs a keeper`). Saat ini tidak ada case
  yang overdue.
