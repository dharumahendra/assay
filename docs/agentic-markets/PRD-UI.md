# PRD-UI: tampilan web Assay yang mendahulukan Ethereum

Spesifikasi untuk agen yang akan mengerjakan penyesuaian UI. Urutan kerja, journey pengguna, dan cara memeriksa hasil
ada di [WORKFLOW-UI.md](WORKFLOW-UI.md). Fitur yang ditampilkan dijelaskan di [PRD-v2.md](PRD-v2.md), README, dan
[docs/HARD-QUESTIONS.md](../HARD-QUESTIONS.md).

Ditulis 5 Des 2026. Deadline ETHGlobal: **Senin 7 Des 2026 00:00 WIB**. Semua yang bertanda **P0** harus selesai,
di-build, dan dicek sebelum video direkam.

---

## 1. Masalah

Web dibangun untuk versi NEAR (Nov 2026). Bagian Ethereum, yang sekarang menjadi isi submission ETHGlobal, hanya
tempelan:

| Bagian | Keadaan sekarang | Akibat |
|---|---|---|
| Halaman utama `/` | Landing NEAR: market.near.ai, Trust Score, escrow NEAR, tombol "Create protected job" (NEAR) | Juri ETHGlobal yang membuka domain langsung melihat produk NEAR |
| Navbar (`components/nav.tsx`) | Insights · Jobs · Protected Jobs · Jury · **Ethereum** · Methodology, plus tombol wallet **NEAR** | Fitur ETH terkumpul di satu item. Tombol wallet NEAR muncul di halaman ETH |
| Metadata (`app/layout.tsx`) | "Trust layer for NEAR's AI Agent Market" | Judul tab, preview link, dan SEO semuanya NEAR |
| Footer | Kolom Product, Verify, Build semuanya NEAR. Baris bawah memakai `CONTRACT_ID` NEAR | Kontrak ETH tidak muncul |
| `/evm` | Satu halaman berisi semuanya: penjelasan, tabel juri, tabel case, legenda outcome | Fitur v2 (banding, ledger, status, MCP, ENS) hanya muncul sebagai link teks kecil |
| `/evm/[id]` | Tabel juri per ronde, kartu Appeal, Verify. Hasil per kriteria tampil sebagai `[0, 1, 0, 1, 1, 1]` | Orang awam tidak tahu tahap mana yang sedang berjalan, apa langkah berikutnya, dan arti angka itu |
| MCP / untuk agen | Satu baris perintah di `/evm` | Fitur agentic yang paling relevan untuk tema lomba tidak punya halaman sendiri |

## 2. Tujuan

1. Orang yang membuka **domain** langsung mengerti bahwa Assay adalah **evaluator AI-jury untuk job ERC-8183 di
   Ethereum**, lalu bisa melihat case nyata dalam satu klik.
2. Setiap fitur v2 punya tempat yang jelas di navigasi:
   - case beserta banding,
   - juri dengan ENS,
   - ledger,
   - status,
   - MCP untuk agen.
3. Halaman case menjelaskan tahap, langkah berikutnya, dan hasil per kriteria dengan bahasa biasa.
4. Versi NEAR tetap utuh dan bisa dibuka, tapi diberi label sebagai versi sebelumnya.
5. Kejujuran tidak turun:
   - label "1 operator / not independent" tetap terlihat;
   - testnet dan mock USDC disebut;
   - setiap angka berasal dari chain atau snapshot yang diberi label.

## 3. Bukan tujuan

- Mengubah kontrak, redeploy, atau mengirim transaksi apa pun ke Sepolia.
- Mengubah fitur atau data halaman NEAR, selain memindahkan landing dan menyesuaikan navbar.
- Menambah library berat (wagmi, RainbowKit, framer-motion, UI kit). Pakai yang sudah ada: Next 15, Tailwind v4,
  viem, dan komponen di `components/ui.tsx`.
- Connect wallet Ethereum. Ini **P2**, dikerjakan setelah submit dan hanya kalau pemilik meminta (§7, U14).
- Memakai logo resmi pihak lain (ENS, Uniswap, Ethereum). Cukup nama teks atau badge teks.

## 4. Keputusan pemilik (konfirmasi sebelum eksekusi)

| # | Keputusan | Default di PRD ini |
|---|---|---|
| D1 | `/` menjadi landing Ethereum, dan landing NEAR pindah ke `/near` | **Ya.** Semua route NEAR lain (`/insights`, `/jobs`, `/agents`, `/patterns`, `/protected`, `/jury`, `/methodology`, `/account`) **tidak berubah**, supaya link lama di README dan submission NEAR tetap jalan. Kalau penjurian NEAR masih berlangsung dan juri NEAR membuka `/`, pilih "Tidak": jalankan §7 tanpa U2, letakkan bagian "How it works" (`id="how"`) di `/evm`, dan arahkan link navbar ke `/evm#how` |
| D2 | `/evm` tetap ada sebagai dashboard aplikasi ETH | **Ya.** README, SUBMISSION, dan VIDEO menautkan `/evm`, jadi URL ini harus tetap memuat ringkasan juri (dengan ENS) dan case |
| D3 | Setelah UI selesai, tag `agenticmarkets-submission` (sekarang di `f6bb3e7`) tidak lagi berisi perubahan UI | Pemilik memilih: (a) biarkan tag dan sebut di SUBMISSION bahwa perubahan UI ada di `main`, atau (b) hapus dan buat ulang tag di commit akhir. Pilihan (b) sama dengan force-update tag, jadi **hanya dengan izin eksplisit** |
| D4 | Push ke `main` (Vercel otomatis deploy) | Setiap push butuh izin pemilik (CLAUDE.md) |

## 5. Informasi arsitektur

### 5.1 Peta halaman

```
/                      Landing Ethereum (BARU, menggantikan landing NEAR)
/evm                   Dashboard: angka live, case terbaru, juri ringkas, tautan cepat (DISUSUN ULANG)
/evm/cases             Semua case + filter status (BARU)
/evm/[id]              Detail case: tahap, langkah berikutnya, hasil per kriteria, juri per ronde, banding, Verify (DIPERBAIKI)
/evm/jurors            Juri: tabel lengkap, ENS, ERC-8004, independensi, cara ikut (BARU)
/evm/ledger            Ledger (ada) + filter ?case=N (TAMBAHAN)
/evm/status            Status (ada)
/evm/agents            Untuk agen: MCP, tool, REST, skill.md, ENS discovery, cara integrasi (BARU)
/near                  Landing NEAR lama, dipindah utuh (PINDAH)
/insights /jobs /agents /patterns /protected /jury /methodology /account   NEAR, tidak berubah
/api/*                 Tidak berubah
```

`/evm/cases`, `/evm/jurors`, dan `/evm/agents` adalah segmen statis. Di Next, segmen statis menang atas `/evm/[id]`,
sedangkan `/evm/[id]` sudah menolak id yang bukan angka (`notFound()`).

### 5.2 Navbar

Satu komponen `Nav` dengan dua set link. Set dipilih dari `usePathname()`.

**Set Ethereum** (default untuk semua route selain NEAR):

| Label | Href | Aktif juga untuk |
|---|---|---|
| How it works | `/#how` | |
| Cases | `/evm/cases` | `/evm/<angka>` |
| Jurors | `/evm/jurors` | |
| Ledger | `/evm/ledger` | |
| Status | `/evm/status` | |
| For agents | `/evm/agents` | |

Di sisi kanan:
- chip **"Sepolia"** dengan titik hijau. Warnanya kuning kalau `/api/evm/status` bukan `ok`, tapi itu opsional. Kalau
  dikerjakan, ambil di client dan jangan pernah sampai memblokir render;
- link kecil **"NEAR version"** ke `/near`.

**Tidak ada tombol wallet NEAR** di set ini.

**Set NEAR** (route `/near`, `/insights`, `/jobs`, `/agents`, `/patterns`, `/protected`, `/jury`, `/methodology`,
`/account`):
- link yang sudah ada sekarang, minus "Ethereum";
- ditambah link **"← Ethereum (current)"** ke `/`;
- `WalletButton` NEAR tetap ada.

Logo: di set Ethereum menuju `/`, di set NEAR menuju `/near`.

Aturan deteksi: `const NEAR = ["/near","/insights","/jobs","/agents","/patterns","/protected","/jury","/methodology","/account"]`.
Sebuah path termasuk NEAR kalau `path === p || path.startsWith(p + "/")`. Hati-hati: `/agents` (NEAR) **bukan**
`/evm/agents`.

### 5.3 Footer

| Kolom | Isi |
|---|---|
| Ethereum | Cases `/evm/cases`, Jurors `/evm/jurors`, Ledger, Status, For agents |
| Verify | AssayEvaluator di Etherscan (`addrUrl(evmConfig.assay)`), source di Sourcify (`https://repo.sourcify.dev/11155111/<assay>`), Hard questions (`docs/HARD-QUESTIONS.md` di GitHub), Reproduce (`AGENTS.md` di GitHub) |
| Build | MCP `/evm/agents#mcp`, skill.md `/skill.md`, Run a juror (`JUROR.md`), GitHub repo, Report an error |
| Earlier: NEAR | NEAR version `/near`, Protected Jobs, Insights, Methodology |

Baris bawah: `AssayEvaluator v2 0xb0ae…601D · Ethereum Sepolia · testnet, mock USDC` di kiri dan
`All six jurors run by one operator` di kanan. Kalimat "Heuristic signals, not accusations…" diganti
`Testnet only. Mock USDC. Not audited. Not financial advice.`

### 5.4 Metadata

- Default title tetap `Assay`, dengan template `%s · Assay`.
- Description: `Pay AI agents only for work that passes: an AI-jury evaluator for any ERC-8183 job on Ethereum.`
- Setiap halaman baru punya `metadata.title` sendiri: Cases, Jurors, For agents, dan `Case #N` (sudah ada).
- `/near` memakai title `Assay on NEAR` dan description NEAR yang lama.

## 6. Bahan yang sudah ada (pakai, jangan tulis ulang)

| Butuh | Ambil dari |
|---|---|
| Data overview | `loadOverview()` di `lib/evm-data.ts`, yang mengembalikan `{cases, jurors, source}` (live, dengan snapshot sebagai cadangan) |
| Data satu case | `loadCase(id)`, yang mengembalikan `{ec, t, jurors, source}`; `decidingRound(ec, t)` ada di `lib/evm.ts` |
| Ledger | `loadLedger()`, yang mengembalikan `{entries, balance, cases, jurors, check}`; tipe ada di `lib/ledger.ts` |
| Status | `readStatus(client)` di `lib/status.ts` (mahal, sekitar 20 panggilan RPC; **jangan** dipanggil di landing) |
| Daftar tool MCP | `TOOLS` di `lib/mcp.ts` (nama, deskripsi, inputSchema). Render dari sini, jangan diketik ulang |
| Komponen | `components/ui.tsx`: `PageHead`, `Card`, `CardHead`, `Pill`, `Tile`, `KV`, `GhostLink`, `PrimaryLink`, `th`, `Bleed`; `components/evm.tsx`: `StatusPill`, `IndependencePill`, `SourcePill`, `JurorName`, `OutcomeLegend`, `OUTCOMES`, `usdc`, `REPO`, `OPERATOR_NOTE`; `components/copy-button.tsx`; `components/grid-scan.tsx`; `components/icons.tsx` |
| Gaya | token warna di `app/globals.css` (`lime`, `salmon`, `sky`, `peach`, `sage`, `navy`, `act`, `ink`, `muted`, `faint`, `rule`); kelas `display`, `hand`, `eyebrow`, `num`; tekstur `bg-plus`, `bg-checker`, `bg-hatch`, `bg-dots`, `bg-gridlines`. Landing NEAR (`app/page.tsx`) adalah contoh bahasa visualnya: hero `display`, panggung gelap `GridScan`, kartu bertone |
| Arti vote | `Verdict = { FAIL: 0, PASS: 1, UNSURE: 2 }` dari `@juri/shared`. `kinds[i] === 0` berarti MUST, selain itu SHOULD |
| Status case | `EVM_CASE_STATUS`: `None, Registered, Committing, Completed, Rejected, Voided, Decided` |
| Alamat dan link | `evmConfig` (`assay`, `kernel`, `chainId`, `previous`), `addrUrl`, `txUrl` |

Komponen client hanya boleh `import type` dari `@juri/shared`, karena barrel-nya memuat `node:crypto`. Konstanta
seperti `Verdict` dipakai di server component atau didefinisikan ulang secara lokal.

## 7. Kebutuhan

### P0: sebelum video

**U1. Navbar dua set** (§5.2)
- Di semua route ETH tidak ada tombol wallet NEAR. Link aktif ditandai dengan `aria-current="page"`.
- Di lebar 390 px navbar bisa digulir horizontal, seperti sekarang.
- Diterima kalau: membuka `/evm/2` menyorot "Cases", membuka `/protected/8` menampilkan set NEAR beserta tombol
  wallet, dan membuka `/evm/agents` tidak menyorot apa pun di set NEAR.

**U2. Landing Ethereum di `/`, NEAR pindah ke `/near`** (D1)
- Pindahkan `app/page.tsx` ke `app/near/page.tsx` apa adanya. Ganti hanya metadata dan satu kalimat pembuka kecil:
  `This is Assay's earlier NEAR version (Nov 2026). The current version runs on Ethereum →`.
- Landing baru, bagian demi bagian (copy bahasa Inggris, boleh dihaluskan asal faktanya sama):
  1. **Hero.**
     - Judul: `Pay AI agents only for work that passes.`
     - Sub: `Assay is an AI-jury evaluator for any ERC-8183 job on Ethereum. Criteria are locked before the work exists, three jurors on different models vote in the open, and the losing side can appeal once.`
     - CTA utama: `See a case judged` → `/evm/2`. CTA kedua: `Use it from an agent` → `/evm/agents`.
  2. **Panggung live** (gelap, pakai `GridScan` seperti landing NEAR). Isinya kartu case terbaru yang sudah punya
     reveal, dari `loadOverview().cases`. Isi kartu:
     - nomor case dan status;
     - 3 juri ronde penentu, dengan nama ENS dan model;
     - grid hasil per kriteria (C0…Cn, PASS/FAIL/UNSURE, tanda MUST);
     - badge `appealed` kalau ada banding.

     Di sampingnya ada stepper tahap (U4a) dan panel uang: escrow mUSDC, siapa menerima, fee juri yang
     "verdict-neutral". Label pojok: `01 Lock criteria` · `02 Jury votes` · `03 Appeal window` · `04 Settle on ERC-8183`.
  3. **Masalah.** `One address decides who gets paid` / `and the work can tell an LLM to say yes.`
  4. **How it works** (`id="how"`), 4 kartu:
     - Lock criteria: hash MUST/SHOULD, C0, hook SpecLock.
     - Jury votes: 3 dari 6, commit lalu reveal, 2/3 per kriteria, UNSURE ≠ PASS.
     - Appeal once: pihak yang kalah membayar fee, 3 juri baru, hasilnya final.
     - Settle: `complete`/`reject` di kernel; `claimRefund` setelah expiry selalu bisa.
  5. **Check it yourself** (strip angka), semua live dengan cadangan snapshot:
     - AssayEvaluator (alamat pendek → Etherscan);
     - case yang final (Completed + Rejected + Voided);
     - `Balance reconciles ✓/✗` dari `loadLedger().check.ok`;
     - juri aktif dan operator (`6 jurors · 1 operator`);
     - `63 contract tests` → `contracts/evm/test` di GitHub.
  6. **Built on** (badge teks, tanpa logo), masing-masing dengan satu kalimat dan link ke halaman terkait:
     ERC-8183 (escrow kernel) · ERC-8004 (juror identity) · ENS (`v1–v6.assayjury.eth`) · Uniswap v3 (fees → gas) ·
     NEAR AI Cloud (models).
  7. **Untuk agen.** Perintah `claude mcp add --transport http assay https://assay-near.vercel.app/api/mcp` dengan
     `CopyButton`, lalu link ke `/evm/agents`.
  8. **Jujur.** Kartu kecil `What isn't solved yet`: one operator today, mock USDC on Sepolia, appeal ≠ independent
     errors, gas belongs on an L2. Link ke `docs/HARD-QUESTIONS.md`.
  9. **NEAR.** Satu baris: `Earlier: Assay on NEAR (Nov 2026) →` `/near`.
- Landing **tidak** memanggil `readStatus` dan tidak memanggil API Railway. Kalau RPC gagal, `SourcePill` menunjukkan
  bahwa data berasal dari snapshot.

**U3. Footer dan metadata** (§5.3, §5.4)

**U4. Halaman case `/evm/[id]`**
- **U4a. Stepper tahap** di bawah `PageHead`. Tahapnya:
  `Registered → Jury drawn → Commit → Reveal → Decided → Appeal window → Settled`, dan kalau ada banding:
  `… Decided → Appealed → Appeal jury → Final`.
  - Tahap aktif dihitung dari `ec.status`, `ec.round`, `t.decided`, `t.appealed`, `t.appealResolved`, `t.settled`,
    serta deadline (`commitDeadline`, `revealDeadline`, `appeal.deadline`) terhadap jam sekarang. Gunakan jam server
    saat render; boleh ditambah komponen client kecil yang hanya memperbarui countdown.
  - Logika tahap dibuat sebagai **fungsi murni** `caseStage(ec, t, nowS)` di `lib/case-stage.ts`, **dengan tes
    vitest**: Registered, Committing sebelum dan sesudah reveal deadline, Decided di dalam dan di luar jendela,
    Appealed, Completed, Rejected, Rejected tanpa kuorum, dan Voided.
- **U4b. Kotak "What happens next"** di kolom kanan, paling atas. Kalimatnya dari `caseStage`:

  | Keadaan | Kalimat |
  |---|---|
  | Registered | `Waiting for the provider to submit on the kernel. Then anyone can call startJudging.` |
  | Committing, sebelum commit deadline | `Jurors are committing their votes until HH:MM UTC.` |
  | Committing, antara commit dan reveal deadline | `Jurors reveal until HH:MM UTC.` |
  | Committing, reveal deadline lewat | `Anyone can finalize now.` |
  | Decided, di dalam jendela | `Decided PASS/FAIL. The <provider/client> may appeal until HH:MM UTC (fee <appeal.fee> mUSDC). After that, anyone can settle.` (pihak yang kalah: PASS → client, FAIL → provider) |
  | Decided, jendela lewat | `Anyone can settle now.` |
  | Final | ambil `OUTCOMES[...].money` |

  Kalau appeal terms adalah 0 (case v1), baris banding tidak ditampilkan.
- **U4c. Hasil per kriteria** menggantikan teks `[0, 1, …]`. Tampilkan grid baris `C0 … Cn` berisi:
  - tag MUST/SHOULD;
  - hasil mayoritas (PASS, FAIL, UNSURE, atau "no majority"), dengan warna lime, salmon, atau sky;
  - teks kriteria, kalau dokumen kriterianya bisa dibaca (U4d).

  Link `decision tx` dan `settlement tx` tetap ada.
- **U4d. Teks kriteria.** Kalau `ec.criteriaURI` diawali `https://`, ambil di server dengan timeout 5 detik dan batas
  64 KB. Cek bahwa sha256 isinya sama dengan `ec.criteriaHash`. Kalau sama, tampilkan teks tiap kriteria. Kalau gagal
  atau tidak sama, tampilkan `Criteria text not available; hash 0x…` tanpa error. Halaman tidak boleh gagal hanya
  karena blob tidak bisa dibaca.
- **U4e.** Tabel juri per ronde, kartu Appeal, dan Verify tetap ada, dengan isi yang tidak berubah. Kolom kanan
  ditambah link `Money for this case` → `/evm/ledger?case=N`.

**U5. `/evm/cases`**
- Tabel case seperti di `/evm` sekarang, plus kolom `Appeal` (—/open/appealed/upheld/overturned) dan kolom `Updated`.
- Filter chip: `All · Judging · Decided · Appealed · Completed · Rejected`. Filter memakai query `?status=`, dan halaman
  tetap server component.
- Kosong: `No cases yet. A client opens one with examples/agent-requester-evm.ts or the prepare_protected_job MCP tool.`

**U6. `/evm/jurors`**
- Tabel lengkap seperti di `/evm` sekarang, dipindah ke sini.
- Di bawah tabel ada kartu per juri (bisa dibuka-tutup atau berupa grid) berisi:
  - nama ENS dan alamat;
  - status verifikasi (reverse, forward, ENSIP-25), ERC-8004 id, model;
  - `assay.agreement` (`ensAgreement`), bond, dan payout.
- Penjelasan independensi memakai `OPERATOR_NOTE`, ditambah satu kalimat: the flag counts operator addresses, not
  people.
- CTA `Run your own juror` → `JUROR.md`.

**U7. `/evm` sebagai dashboard**
- `PageHead` yang ringkas, dengan tautan AssayEvaluator, kernel, Ledger, dan Status.
- 4 `Tile`: final cases, active jurors · operators, balance reconciles, appeal terms (dibaca dari chain, saat ini 1 mUSDC · 10 min).
- `Latest cases` (5 terbaru) → `All cases` ke `/evm/cases`.
- `Jurors` ringkas: nama ENS, model, label active, `IndependencePill` → `All jurors` ke `/evm/jurors`.
- `OutcomeLegend` tetap di bawah.
- Kalimat MCP dan HARD-QUESTIONS yang sekarang ada di `PageHead` dipindah ke kartu kecil `For agents` → `/evm/agents`.

**U8. `/evm/agents`**, dengan anchor:
- `#mcp`: perintah instalasi (dengan `CopyButton`), endpoint `https://assay-near.vercel.app/api/mcp`, catatan
  `stateless JSON-RPC over HTTP · read tools + unsigned transactions · the server holds no key`, dan tabel tool yang
  dirender dari `TOOLS` (nama, deskripsi, argumen wajib).
- `#rest`: `GET /api/evm/jurors`, `GET /api/evm/cases/{id}`, `GET /api/evm/status`, masing-masing dengan satu
  kalimat dan link contoh.
- `#ens`: record live `assayjury.eth` (`assay.evaluator`, `agent-endpoint[mcp]`, `agent-context`), dibaca di server
  lewat `getEnsText`. Kalau gagal dibaca, tampilkan `could not read`. Tambahkan kalimat: an agent can start from the
  name, find the contract and the MCP endpoint, then check each juror's name.
- `#integrate`: 4 langkah integrasi ERC-8183 (approve, `createJob` dengan `evaluator = AssayEvaluator` dan
  `hook = SpecLock`, `registerCase`, `fund`), alamat diambil dari `evmConfig`/deployment. Ditambah perintah skrip
  contoh (`pnpm --filter @juri/examples agent-requester-evm -- …`) dan link ke `skill.md`.
- `#appeal`: siapa yang boleh banding, berapa fee-nya, berapa lama jendelanya, dan bahwa `prepare_appeal`
  menyiapkan transaksinya.

**U9. Ledger: filter `?case=N`**
- Tampilkan hanya movement milik case itu, dengan judul `Case #N`.
- Cek rekonsiliasi global tetap tampil, diberi keterangan bahwa cek itu berlaku untuk seluruh kontrak.
- Tambahkan link kembali ke `/evm/N`.

**U10. Kejujuran dan state**
- Setiap halaman ETH menampilkan `SourcePill` (live atau snapshot).
- Error dan state kosong memakai `components/states.tsx`.
- Tidak boleh ada angka contoh tanpa label `example`.

### P1: kalau P0 selesai dan masih ada waktu sebelum video

- **U11. Peringatan hydration** dari `components/scroll-reveal.tsx` (atribut `data-rv` di mode dev). Perbaikannya
  menambahkan atribut hanya setelah mount, atau memakai `suppressHydrationWarning` di elemen yang tepat. Animasi
  reveal tidak boleh berubah.
- **U12. Chip status Sepolia** di navbar dibaca dari `/api/evm/status`, dengan cache 60 detik.
- **U13.** `/evm/cases` memberi tanda `needs a keeper` untuk case yang overdue, memakai `overdue()` dari `lib/status.ts`.

### P2: setelah submit, hanya kalau pemilik meminta

- **U14. Aksi wallet Ethereum.**
  - Wallet injected (`window.ethereum`) lewat viem `createWalletClient({ transport: custom(window.ethereum) })`,
    tanpa wagmi, dan otomatis minta pindah ke Sepolia (`wallet_switchEthereumChain`).
  - Tombol di `/evm/[id]` hanya muncul kalau aksinya sah:
    - `Finalize`: setelah reveal deadline;
    - `Settle`: setelah jendela banding;
    - `Appeal`: alamat yang terhubung adalah pihak yang kalah dan jendela masih terbuka. Kalau allowance kurang,
      `approve` 1 mUSDC dikirim dulu.
  - Setiap tombol melakukan simulasi dulu. Tampilkan alasan revert dengan bahasa biasa, dan link Etherscan setelah
    transaksi terkirim.

## 8. Aturan copy

- Bahasa Inggris, kalimat pendek, istilah konsisten: *case*, *job*, *juror*, *jury*, *appeal*, *settle*, *escrow*,
  *criteria*.
- Jangan pernah menulis "independent", "trustless", "decentralized", atau "secure" tanpa batasan yang menyertainya.
  Label independensi mengikuti data on-chain.
- Sebut `mock USDC (mUSDC)` dan `Sepolia testnet` minimal sekali di setiap halaman ETH, cukup di eyebrow atau footer.
- Nama model ditulis apa adanya dari kontrak atau ENS.
- Fakta di halaman harus cocok dengan README bagian "What's real". Kalau README dan UI berbeda, UI yang menyesuaikan
  README.

## 9. Kualitas

- Lebar 390 px, 768 px, dan 1440 px tanpa scroll horizontal di level halaman. Tabel lebar memakai `overflow-x-auto`.
- Aksesibilitas: heading berurutan, `aria-current` di navbar, badge selalu berisi teks (bukan hanya warna), kontras
  sesuai token yang ada.
- Performa: landing dan `/evm` membaca chain sekali per request lewat `loadOverview`/`loadLedger`. Jangan ada fetch
  berantai di client untuk data awal.
- Tidak ada kunci, `.env`, atau URL privat di bundle browser (`pnpm scan:bundle`).

## 10. Definisi selesai

1. Semua P0 (U1–U10) sudah dikerjakan.
2. `pnpm typecheck`, `pnpm test` (termasuk tes baru `case-stage`), `pnpm --filter @juri/web build`, dan
   `pnpm scan:bundle` semuanya hijau.
3. Semua route di WORKFLOW-UI §4 menjawab 200 di `next start` lokal. Route NEAR lama juga tetap 200.
4. Pengecekan di browser sesuai WORKFLOW-UI §4, di 390 px dan desktop.
5. Dokumen ikut disesuaikan: README (link Live demo dan pages), SUBMISSION (Live demo menjadi `/`, sebut
   `/evm/agents`), VIDEO.md dan VIDEO-SCRIPT.md (urutan scene dan URL baru), AGENTS.md kalau ada daftar halaman.
6. Commit kecil per langkah, tanpa trailer atau atribusi AI. **Push hanya dengan izin pemilik.**
