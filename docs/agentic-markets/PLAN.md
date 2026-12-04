# Assay × ETHGlobal Agentic Markets: rencana kerja

Ditulis 2026-12-04 00:20 WIB, saat hacking baru dimulai. Dokumen ini ikut di-commit karena aturan lomba mewajibkan
"spec files, prompts, and planning artifacts" ada di repo.

---

## 0. Ringkasan keputusan

| Hal | Keputusan |
|---|---|
| Ikut atau tidak | **Ikut.** Konsep Assay cocok dengan tema dan masalahnya nyata di Ethereum saat ini (bukti di §2). |
| Track | **Continuity → "Extend Open Source"**. Repo Assay sudah publik (MIT) dan milikmu. Jangan pilih Classic: proyek yang sudah ada sebelum event tidak boleh ikut partner prize maupun Finalist di Classic. |
| Bentuk Assay di Ethereum | **Bukan escrow baru.** Assay menjadi **evaluator ERC-8183**: juri AI 3 model (commit-reveal) yang dipasang sebagai `evaluator` pada job ERC-8183 mana pun. Escrow tetap memakai kontrak standar ERC-8183. |
| Chain utama | **Ethereum Sepolia.** Nama ENS wajib di Sepolia/Mainnet, ERC-8004 resmi ada di Sepolia, Uniswap juga ada di Sepolia. Kode yang sama bisa di-deploy ke Base nanti, karena job ERC-8183 (Virtuals ACP) aktif di Base. |
| 3 partner prize (maksimal 3) | **ENS** ($5k), **Uniswap Foundation** ($3k umum + $2k khusus Continuity), **Tachi** ($1,75k). Alasan dan alternatif di §5. |
| Kelemahan (pasar kecil, pesaing, juri satu operator) | Penyesuaian di §2.5: satu juri untuk banyak pasar, perbandingan jujur dengan ThoughtProof (sudah diarsipkan), juri permissionless dengan bond + aturan operator berbeda + label independensi yang jujur. |
| Finalist | Pilih **"Finalist and Partner Prizes"**. Hadiah solo kecil (250 USDC), tapi tetap dapat paparan dan dinilai juri utama. |
| Deadline | **Minggu 6 Des 2026, 12:00 EST = Senin 7 Des 2026, 00:00 WIB.** Live judging: Senin 7 Des 12:00 EST = Selasa 8 Des 00:00 WIB. |

---

## 1. Aturan lomba yang mengikat (dari halaman details dan prizes)

Sumber: <https://ethglobal.com/events/agenticmarkets/info/details>, <https://ethglobal.com/events/agenticmarkets/prizes>

- **Format:** async, 3 sampai 10 Des 2026. Tim 1 sampai 5 orang. Proyek lama boleh lewat jalur Continuity.
- **Continuity:** wajib *"clearly document pre-existing work and include new features or functionality developed during
  the hackathon"*. Kelayakan partner prize *"may vary by event and partner"*.
  - Penilaian hanya untuk pekerjaan baru yang dibuat selama event.
- **Version control:** *"Submissions with large single commits or missing histories may be disqualified."* Jadi commit
  harus kecil-kecil dan sering.
- **Include everything:** repo harus membuktikan pekerjaan dibuat selama event. Bedakan dengan jelas mana yang baru dan
  mana yang dipakai ulang.
- **Penggunaan AI (penting untuk repo ini):**
  - Tulis di mana dan bagaimana AI dipakai, sampai level file.
  - *"Submissions that rely entirely on AI without meaningful contributions from team members may not be eligible for
    partner prizes or finalist consideration."*
  - Kalau memakai alur spec-driven, semua spec, prompt, dan artefak perencanaan wajib ada di repo.
  - README sekarang hanya menulis "Code was written with AI coding assistants (Claude Code) and reviewed by the author".
    Itu belum cukup (lihat §7.2).
- **Submit:** lewat Hacker Dashboard. Isi judul, deskripsi, dan link repo. Video demo wajib **2–4 menit**.
- **Partner prize:** maksimal 3, dipilih di langkah terakhir form. Untuk tiap prize, jelaskan integrasinya dan beri
  feedback. Satu partner dengan beberapa track tetap dihitung 1 prize.
- **Video, yang ditolak atau harus diulang:**
  - resolusi di bawah 720p
  - durasi di atas 4 menit atau di bawah 2 menit
  - video dipercepat
  - musik dengan teks tanpa narasi
  - direkam dengan HP
  - suara TTS / AI voiceover
- **Kriteria juri:**
  - Technicality
  - Originality
  - Practicality ("could it be used by its target audience today?")
  - Usability (UI/UX/DX)
  - WOW factor
- **Alur penjurian:** ronde 1 async (sekitar 20% teratas lolos), ronde 2 live 7 menit (4 menit demo, 3 menit tanya
  jawab). Penilaian partner terpisah dan async.

---

## 2. Apakah Assay menjawab masalah nyata di Ethereum sekarang?

### 2.1 Masalah yang terdokumentasi

| # | Masalah di Ethereum (Des 2026) | Bukti |
|---|---|---|
| P1 | **Evaluator ERC-8183 adalah satu alamat yang dipercaya penuh.** Bagian Security Considerations spec itu sendiri menulis: *"a malicious evaluator can complete or reject arbitrarily"* dan *"No dispute resolution or arbitration; reject/expire is final."* | [ERC-8183](https://eips.ethereum.org/EIPS/eip-8183) |
| P2 | **Lembaga industri mengakui hal yang sama.** EEA (Sept 2026): *"The evaluator remains a trust dependency."* | [EEA, Agentic Payments Landscape](https://entethalliance.org/agentic-payments-standards-landscape/) |
| P3 | **Evaluator di implementasi referensi hanya dibayar saat job lolos.** `evaluatorFeeBP` cuma ditransfer di `complete()`, tidak di `reject()`. Insentifnya condong meloloskan pekerjaan. | kode `AgenticCommerce.sol` di spec ERC-8183 |
| P4 | **Reputasi ERC-8004 dibanjiri Sybil.** Studi Juni 2026 terhadap lebih dari 170 ribu agen: 73,5% reviewer di Ethereum dan 90,6% di Base berperilaku Sybil terkoordinasi. Hanya 3% agen di Ethereum yang punya registration file valid. (Masih preprint.) | [arXiv 2606.26028](https://arxiv.org/abs/2606.26028), dirangkum [Concordium](https://www.concordium.com/article/erc-8004-explained-what-it-solves-and-the-gap-it-leaves) |
| P5 | **Validation Registry ERC-8004 belum dipakai di produksi.** Identitas dan reputasi sudah jalan, tapi validasi independen belum. | [Decipher](https://www.decipherclub.com/so-what-exactly-are-trustless-agents-up-to/) |
| P6 | **Evaluator AI satu model rawan gagal dan disuntik prompt.** Para builder menyebut evaluator sebagai "where the real complexity lives". Satu tim menemukan model tidak sepakat di 10 dari 50 kasus sulit. | [Magicians thread](https://ethereum-magicians.org/t/erc-8183-agentic-commerce/27902?page=2), [EIPsInsight](https://eipsinsight.com/blogs/erc-8183-wants-to-be-the-escrow-standard-for-ai-agents-not-everyone-agrees) |
| P7 | **Evaluator bisa offline.** Job lalu macet di status Submitted sampai kedaluwarsa. Operator Sentinel menyarankan evaluator berupa kontrak dengan finalisasi permissionless. | Magicians thread, posting Sentinel |

### 2.2 Bagaimana Assay menjawabnya

| Masalah | Yang dilakukan Assay | Status |
|---|---|---|
| P1, P2 | 3 juri dengan **model berbeda**, commit-reveal, mayoritas per kriteria. Operator tidak bisa memindahkan escrow. | sudah terbukti di NEAR, di-port ke EVM |
| P3 | **Fee juri dibayar di muka, terpisah dari escrow**, dan dibagi sama rata ke juri yang reveal, apa pun hasil vonisnya. `evaluatorFeeBP` di kernel diset 0. | **baru** |
| P6 | Kriteria dikompilasi dan **hash-nya dikunci sebelum pekerjaan dimulai**. Ada C0 ("deliverable tidak boleh memerintah juri"), prescan injeksi, dan eval 24 kasus: 0 dari 8 deliverable injeksi lolos. | sudah ada, dipakai ulang |
| P7 | `finalize()` dan `startJudging()` bisa dipanggil siapa saja. Kalau quorum tidak tercapai: juri diganti satu kali, lalu reject dan fee dikembalikan. | port |
| P4, P5 | Reputasi juri dan provider dihitung dari **hasil escrow yang benar-benar diselesaikan**, bukan dari rating gratis. Juri punya identitas ERC-8004 dan ENS. | sebagian baru (§5.1), sisanya pasca-hackathon |

### 2.3 Yang sudah ada (originality, jawab dengan jujur)

Assay **bukan yang pertama**:

- **ThoughtProof** sudah deploy evaluator multi-model ERC-8183 di Base mainnet (Maret 2026).
  - Repo-nya ([erc8183-evaluator](https://github.com/ThoughtProof/erc8183-evaluator)) **diarsipkan 6 Nov 2026**, dengan
    label *"HISTORICAL/EXPERIMENTAL … Not production settlement"*.
  - Dari README dan riwayat commit, desainnya: hasil multi-model dari layanan off-chain disimpan on-chain
    (`storeVerification` dengan tanda tangan), lalu `finalize` permissionless, ditambah feedback ERC-8004 dan ambang
    per tier biaya.
  - ThoughtProof kini fokus ke API verifikasi dan standar ERC-8210 (Agent Assurance).
- Sentinel menjual reputasi agen ACP ke registri ERC-8004.
- clawplaza memakai satu koordinator AI dan panel "Arbiters".

Pembeda Assay yang bisa dibuktikan:

1. Kriteria dikunci dengan hash **sebelum** kerja dimulai, bukan menilai teks bebas.
2. **Commit-reveal antar juri**, sehingga juri tidak bisa saling menyalin.
3. **Eval injeksi yang bisa direproduksi tanpa key** (`pnpm eval --recorded`).
4. **Bayaran juri netral terhadap hasil** (P3).
5. Atestasi TEE: hash-nya tercatat on-chain di setiap reveal.
6. Kunci juri hanya bisa vote dan tarik fee.

Sebutkan pesaing di README (bagian Related work) supaya juri tahu kamu sadar posisi.

### 2.4 Apakah akan benar-benar dipakai? (jujur)

**Masalahnya nyata. Pasarnya masih kecil. Ada pesaing.** Angkanya:

- Kontrak ACP Virtuals yang aktif (ERC-8183) mencatat **92 job dibuat dan 59 selesai dalam 7 hari sampai 30 Nov 2026**,
  rata-rata sekitar 29 per hari sejak 1 Okt ([agenteconomy.to](https://agenteconomy.to/virtuals-acp)).
- Kontrak ACP lama hampir mati sejak awal November.
- ERC-8183 dan ERC-8004 keduanya masih **Draft**.

| Faktor | Penilaian |
|---|---|
| Kebutuhan | Tinggi untuk job bernilai dan subjektif (riset, kode, konten). Rendah untuk job murah atau yang bisa dicek otomatis. |
| Biaya | Inferensi sekitar $0,005 per job (3 panggilan). Gas commit+reveal 3 juri ≈ 6 tx + finalize: murah di L2 (Base), mahal di L1. **Produksi harus di L2.** |
| Kelemahan terbesar | **Semua juri masih dijalankan satu operator.** Ini pertanyaan pertama dari orang Ethereum. Penyesuaiannya di §2.5 C. |
| Syarat agar dipakai | (1) cukup ganti alamat `evaluator` di job ERC-8183 yang sudah ada, tanpa kontrak escrow baru; (2) jalan di Base, tempat job ACP berada; (3) juri independen dengan stake; (4) SDK/skill.md untuk agen requester; (5) harga per job yang jelas. |

**Kesimpulan:** layak dibangun sebagai **infrastruktur** (evaluator plug-in), bukan sebagai marketplace sendiri. Plan di
bawah sudah disesuaikan ke arah itu. Pemakaian nyata dalam beberapa bulan bergantung pada pertumbuhan ERC-8183 dan
apakah juri bisa dibuat independen. Tulis ini juga di bagian Limits README.

### 2.5 Penyesuaian untuk tiga kelemahan

#### A. Pasar kecil (92 job ERC-8183 per minggu)

Ukuran pasar tidak bisa diubah dalam 3 hari. Yang bisa dilakukan: tidak bergantung pada satu pasar, dan jujur soal
angkanya.

| Penyesuaian | Dampak | Prioritas |
|---|---|---|
| **Satu juri untuk banyak pasar.** Kontrak EVM yang sama dipakai kernel ERC-8183 mana pun di chain EVM mana pun: Sepolia sekarang, Tachi Signet, dan Base (tempat ACP Virtuals) setelah hackathon. Ditambah pasar NEAR yang sudah jalan (1.185 job di snapshot). Pool juri dipakai bersama. | Permintaan dari beberapa pasar dijumlahkan. Juri independen dapat penghasilan dari semua pasar sekaligus (lihat C). | MUST (sudah inti plan) |
| **Validator ERC-8004.** Setelah `finalize`, kirim `validationResponse` (skor 0–100 + hash bukti) ke Validation Registry. Agen ERC-8004 mana pun bisa minta validasi, tidak harus lewat job ERC-8183. Cek dulu apakah registry ini sudah ter-deploy di Sepolia. Kalau belum, emit event dengan bentuk yang sama dan tulis batasannya. | Jangkauan lebih luas dari ERC-8183 saja. Menjawab P5. | SHOULD |
| **Biaya per job di README** (gas + inferensi, diukur dari case showcase). Tidak ada biaya tetap besar, jadi layanan tetap masuk akal di volume kecil. | Menjawab kriteria Practicality | MUST |
| **API verifikasi per panggilan (x402).** Agen mengirim kriteria + deliverable, dapat bundel vonis 3 model yang ditandatangani, tanpa escrow. | Pasar bayar-per-request jauh lebih besar dari escrow | pasca-hackathon |
| **Uji permintaan nyata.** Tawarkan evaluasi gratis untuk N job pertama ke agen ACP di Base, lalu ukur berapa yang benar-benar memakai Assay. | Bukti, bukan klaim | pasca-hackathon |

#### B. Pesaing

Hasil cek (§2.3): evaluator multi-model ERC-8183 milik ThoughtProof sudah **diarsipkan** dan tidak dipakai untuk
settlement produksi. Artinya dua hal:

- Slot "evaluator ERC-8183 multi-model on-chain" sedang kosong.
- Tapi itu juga **sinyal peringatan**: tim yang sudah membangunnya berhenti, kemungkinan karena permintaannya belum ada.
  Jangan klaim pasar besar.

| Penyesuaian | Prioritas |
|---|---|
| **Perbaiki Related work di README.** Sebut ThoughtProof dengan status sebenarnya. Jangan klaim `finalize` permissionless atau feedback ERC-8004 sebagai hal unik, karena mereka sudah punya. | MUST |
| **Tekankan pembeda yang tidak terlihat di desain mereka:** tiap juri punya key sendiri dan commit-reveal on-chain (bukan satu tanda tangan dari satu layanan), kriteria dikunci hash sebelum kerja, eval injeksi yang bisa direproduksi, bayaran juri netral, aturan operator berbeda (C). Baca kontrak mereka (`src/`) sebelum menulis perbandingan final. | MUST |
| **Kompatibel, bukan bersaing.** Bundel vonis Assay mengikuti bentuk Verification Output Schema di thread ERC-8210 (`verdict` APPROVE/DENY/UNCERTAIN, `subject`, `assessors[]`, `validUntil`), supaya bisa jadi bukti klaim ERC-8210. Cek thread-nya dulu, karena masih draft. | COULD |
| **Evaluator luar sebagai juri.** Lewat adaptor, layanan evaluator lain (termasuk pesaing) bisa menjadi salah satu juri. Pesaing berubah jadi operator juri tambahan. | pasca-hackathon |

#### C. Independensi juri (semua dijalankan satu operator)

Tidak bisa diselesaikan penuh dalam 3 hari. Yang bisa: membuat sistemnya **terbuka untuk operator lain**, dan **jujur
saat belum independen**.

| Penyesuaian | Detail | Prioritas |
|---|---|---|
| Pendaftaran juri permissionless dengan bond | Siapa saja bisa `registerJuror` dengan menyetor bond (MockUSDC di testnet). Naik dari SHOULD ke MUST. | **MUST** |
| Slashing hanya untuk kesalahan objektif | Tidak commit, tidak reveal, atau reveal tidak cocok: bond dipotong sedikit, dan juri dinonaktifkan setelah N kali. **Tidak pernah** dipotong karena beda pendapat dengan mayoritas, karena itu memaksa juri ikut-ikutan. | **MUST** |
| Aturan operator berbeda | Tiap juri tercatat dengan `operator` (alamat yang mendaftarkannya). Seleksi memilih maksimal 1 juri per operator. Kalau operator aktif kurang dari 3, case tetap jalan tapi ditandai `independent = false` on-chain. | **MUST** |
| Label jujur | Halaman case menampilkan "3 operator berbeda" atau "Belum independen: 1 operator". Label yang sama dipakai di README dan video. | **MUST** |
| Paket juror node | `pnpm juror` dan image Docker `assay-juror`: jalan dengan key dan API key model milik operator sendiri (endpoint OpenAI-compatible apa saja). `JUROR.md` menjelaskan cara gabung dalam 10 menit. | **MUST** |
| Rekrut operator luar | Jumat pagi, posting di Discord ETHGlobal: ajak hacker lain menjalankan satu juri (bond dari faucet MockUSDC). Target minimal 1 operator luar ikut di case showcase. | SHOULD (tidak bisa dijamin) |
| Keragaman provider inferensi | Juri satu case tidak boleh semuanya memakai provider yang sama. Ini mengurangi titik gagal infrastruktur, walau belum independensi operator. | COULD |

**Sisa kelemahan yang wajib ditulis jujur:**

- Satu orang tetap bisa mendaftarkan beberapa operator (Sybil). Bond membuatnya mahal, tapi tidak mencegahnya.
- Di testnet, bond MockUSDC tidak punya nilai ekonomi. Yang didemokan adalah mekanismenya.
- Jalan jangka panjang: seleksi berbobot reputasi juri, banding ke juri yang lebih besar dengan biaya ditanggung pihak
  yang kalah (mirip Kleros), dan VRF untuk seed seleksi.

---

## 3. Penyesuaian konsep

### 3.1 Kalimat satu baris (untuk form dan video)

> **Assay is a decentralized AI jury that any ERC-8183 job can use as its evaluator.** Criteria are hash-locked before
> work starts; three different models judge, commit, then reveal; the escrow is released or refunded by majority, and
> jurors are paid the same whatever the verdict.

### 3.2 Arsitektur Ethereum

```
Requester agent ──createJob(evaluator = AssayEvaluator)──► ERC-8183 kernel (AgenticCommerce, escrow USDC)
      │  registerCase(criteriaHash, kinds, juryFee)  ──────► AssayEvaluator (Sepolia)
      │                                                        │ startJudging → pick 3 jurors (ENS + ERC-8004 ids)
Provider agent ──submit(jobId, sha256(deliverable))──► kernel   │ commitVote ×3 → revealVote ×3 (evidence, TEE hash)
                                                               │ finalize (anyone) → kernel.complete / kernel.reject
Jury runner (existing, + chain-evm.ts) ◄── events ─────────────┘ juror fee: withdraw, or withdrawAsETH via Uniswap
NEAR AI Cloud (3 models, TEE)  ·  Spec Compiler + blob store (existing API)  ·  web (wagmi) + ENS resolution
```

### 3.3 Yang lama, baru, dan dibuang

| Bagian | Status |
|---|---|
| `packages/jury` (Spec Compiler, judge, prescan, providers, attestation, eval) | **dipakai ulang tanpa perubahan** |
| `services/api` (compile, blob store, skill.md) | dipakai ulang; `skill.md` dapat bagian EVM |
| `services/workers/src/jury-runner.ts` (interface `Chain`) | dipakai ulang; **baru:** `chain-evm.ts` |
| `contracts/juri` (Rust, NEAR) | tetap ada, tidak diubah |
| **`contracts/evm/`** (Solidity, Foundry) | **baru**: AssayEvaluator, SpecLock hook, deploy scripts, tests |
| Kernel ERC-8183 | **dipakai ulang** dari implementasi referensi EIP-8183 (CC0); vendor tanpa modifikasi logika, dicatat di README |
| Web: wizard + halaman job EVM + verify-on-chain + ENS | **baru** |
| Integrasi ENS, ERC-8004, Uniswap, deploy Tachi | **baru** |
| Mode Partial/Split | **tidak di-port.** ERC-8183 hanya mengenal complete atau reject. Tetap jalan di NEAR saja. |
| Trust Score dari market.near.ai | tidak di-port (datanya khusus NEAR). Di Ethereum diganti statistik juri dan provider dari event kernel (§5.1, stretch). |

---

## 4. Desain teknis

### 4.1 Kontrak (`contracts/evm/`, Foundry, solc 0.8.28)

```
contracts/evm/
  foundry.toml                 # evm_version = "shanghai" agar portabel ke Tachi (lihat risiko R3)
  src/AssayEvaluator.sol       # juri: registry, case, commit-reveal, tally, payout, stats
  src/AssaySpecLockHook.sol    # IACPHook: fund() ditolak kalau kriteria belum terdaftar
  src/vendor/erc8183/          # AgenticCommerce.sol + IACPHook.sol dari EIP-8183 (CC0), tidak diubah
  src/mocks/MockUSDC.sol       # 6 desimal, faucet publik untuk demo
  test/*.t.sol                 # unit + skenario
  test/vectors.json            # vektor uji commitment yang dibaca Foundry (vm.readFile) dan Vitest
  script/Deploy.s.sol, script/DemoCase.s.sol
```

**`AssayEvaluator`: state dan fungsi**

- `Juror { operator, payout, ensNode, erc8004Id, model, active, votes, agreements, missed, bond }`
- `Case { kernel, jobId, client, provider, criteriaHash, kinds[], criteriaURI, juryFee, round, jury[3], commitDeadline,
  revealDeadline, status, commits, reveals, paramsSnapshot }`
- `registerJuror(juror, payout, ensNode, erc8004Id, model)`:
  - Permissionless. `msg.sender` tercatat sebagai `operator` dan wajib menyetor `jurorBond`.
  - `exitJuror()`: bond kembali setelah masa tunggu dan tanpa case yang masih terbuka.
- Slashing (§2.5 C), hanya untuk kesalahan objektif: tidak commit, tidak reveal, atau reveal tidak cocok.
  - Potongan bond masuk ke treasury.
  - Juri dinonaktifkan setelah `maxMisses` kali.
- `registerCase(kernel, jobId, criteriaHash, kinds, criteriaURI)`:
  - Revert kecuali `getJob(jobId).status == Open`, `msg.sender == client`, dan `evaluator == address(this)`.
  - Menarik `juryFee` dari client. Parameter disalin ke case saat itu juga, jadi perubahan parameter oleh owner tidak
    berlaku surut.
- `startJudging(caseId)`:
  - Siapa saja boleh memanggil, saat job di kernel berstatus `Submitted`.
  - Seleksi Fisher–Yates dengan seed `keccak(prevrandao, caseId, round)`. Client dan provider dikecualikan.
  - Maksimal 1 juri per `operator`.
  - Kalau operator aktif kurang dari 3, kursi sisa diisi dari operator yang sama dan case diberi `independent = false`.
    Flag ini ikut di event `JurySelected` dan `CaseSettled`.
- `commitVote(caseId, commitment)`: hanya juri case itu, sebelum `commitDeadline`.
- `revealVote(caseId, verdicts[], injectionFlag, evidenceHash, salt, attestationHash, model)`:
  - Dicek dengan `commitment == keccak256(abi.encode(chainid, address(this), caseId, juror, verdicts, injectionFlag,
    evidenceHash, salt))`.
  - Ada `chainid` dan alamat kontrak di dalamnya untuk mencegah replay.
- `finalize(caseId)`:
  - Siapa saja boleh memanggil, lebih awal kalau semua juri sudah reveal, atau setelah `revealDeadline`.
  - Tally sama seperti `tally.rs`: PASS kalau jumlah PASS ≥ mayoritas; semua MUST lolos → `kernel.complete(jobId,
    reasonHash, "")`, selain itu `kernel.reject(...)`.
  - `reasonHash = keccak(criteriaResult, evidenceHash[], attestationHash[])` supaya bisa dicek ulang di browser.
- Tanpa quorum:
  - Juri diganti 1 kali, dengan mengecualikan juri yang tidak reveal.
  - Setelah itu `kernel.reject` dan `juryFee` dikembalikan ke client.
- `withdraw()` ke alamat `payout` juri. Versi Uniswap `withdrawAsETH(minOut)` ada di §5.2.

**Invarian (tulis tesnya):**

1. Tidak ada fungsi owner yang bisa memanggil `complete` atau `reject`. Satu-satunya jalan adalah `finalize` dari hasil
   reveal.
2. Juri tidak bisa memanggil `kernel.complete` langsung (revert `Unauthorized`). **Ini demo "aksi ditolak" untuk video.**
3. Reveal yang tidak cocok dengan commit akan revert.
4. Bayaran juri sama besar untuk vonis complete maupun reject.
5. `claimRefund` di kernel tetap jalan setelah `expiredAt` (tidak bisa diblokir oleh Assay).

**Daftar tes Foundry minimum:**

- job jujur → Completed
- injeksi → Rejected
- non-juri tidak bisa commit
- reveal sebelum fase commit selesai ditolak
- finalize lebih awal saat semua sudah reveal
- tanpa quorum → restart → reject + fee dikembalikan
- hook SpecLock menolak `fund` tanpa kriteria terdaftar
- pembagian fee
- juri memanggil `kernel.complete` → revert
- bond juri yang tidak reveal dipotong; juri yang kalah suara mayoritas **tidak** dipotong
- 3 operator → `independent = true`; 1 operator dengan 3 juri → tetap terpilih, `independent = false`
- tidak ada dua juri dari operator yang sama dalam satu case selama operator lain tersedia
- vektor commitment sama dengan versi TypeScript

**Catatan keamanan untuk README:**

- `prevrandao` bisa dibias oleh proposer. Cukup untuk testnet; produksi memakai VRF.
- Kontrak belum diaudit.

### 4.2 Off-chain

| File | Isi |
|---|---|
| `packages/shared/src/evm.ts` | ABI (hasil `forge inspect`), `buildCommitmentEvm()` versi viem dan tesnya terhadap `test/vectors.json` |
| `services/workers/src/chain-evm.ts` | implementasi interface `Chain` yang sudah ada (activeJobs, getJob, startJudging, commit, reveal, finalize, nowNs) dengan viem; key juri dari `EVM_VERIFIER_KEYS_JSON` di `.env` (tidak pernah di-commit) |
| `services/workers/src/jury-main.ts` | `JURY_CHAIN=near\|sepolia\|tachi` |
| `services/workers/src/e2e-evm.ts` | `pnpm e2e:evm`: anvil lokal, deploy, satu case penuh dengan juri rekaman. Jalan juga di Windows. |
| `services/api/src/skill.ts` | bagian "Use Assay as your ERC-8183 evaluator" (alur agen requester dan provider) |
| `examples/agent-requester-evm.ts` | contoh SDK: compile kriteria → createJob → registerCase → fund → ikuti vonis |
| `services/workers/src/juror-node.ts`, `Dockerfile.juror`, `JUROR.md` | juror node untuk operator luar: satu key juri, satu model (OpenAI-compatible), `registerJuror` + bond, lalu loop judge/commit/reveal memakai runner yang sama |
| `apps/web` | wagmi + viem (MetaMask/injected); `/protected/new?chain=sepolia`, `/protected/sepolia/[id]` dengan **Verify against chain**, `/jury?chain=sepolia` dengan nama ENS |
| CI | job `forge test` dan `pnpm e2e:evm` |

---

## 5. Partner prize: pilihan dan apa yang dibangun

### 5.1 ENS: "Best Integration of AI Agents with ENSv2" ($5k: $2k / $1,5k / $1k / $500)

**Syarat:**

- ENS harus jelas memperbaiki identitas atau discoverability agen, bukan tempelan kosmetik.
- Nama terdaftar di Sepolia/Mainnet dan bisa di-resolve.
- Demo fungsional tanpa nilai hard-coded.
- **Link live demo wajib** (video saja tidak cukup).

**Yang dibangun (juri = armada agen di bawah satu namespace, persis ide yang mereka tulis):**

1. Satu nama Sepolia (mis. `assayjury.eth`). Juri menjadi subname `v1.` / `v2.` / `v3.assayjury.eth`, dengan `addr` ke
   EOA juri.
2. Text record per juri:
   - `agent-context` (ENSIP-26): peran, model, cara verifikasi
   - `agent-endpoint[web]`: halaman juri di Assay
   - `agent-registration[<ERC-7930 IdentityRegistry Sepolia>][<agentId>] = "1"` (ENSIP-25), yang menautkan nama ke
     identitas ERC-8004 juri
   - `assay.model`, `assay.agreement` (persentase sepakat dengan mayoritas)
3. **Enhanced Access Control:** key tiap juri diberi hak mengubah **hanya** record `assay.*` miliknya sendiri. Juri
   memperbarui `assay.agreement` setelah tiap case; juri tidak bisa mengubah `addr` atau record lain.
4. **Loop spawn dan prune** (ide dari brief ENS):
   - `pnpm jury:spawn`: membuat subname, record, identitas ERC-8004, lalu `registerJuror`.
   - `pnpm jury:prune`: juri dengan tingkat kesepakatan di bawah ambang setelah N vote akan dinonaktifkan di kontrak dan
     ditandai `assay.status=retired`.
5. UI dan runner menampilkan serta memverifikasi juri lewat ENS. Badge "verified" muncul kalau `addr` cocok **dan**
   record ENSIP-25 cocok dengan entri ERC-8004. Tanpa nama terverifikasi, juri tidak ditampilkan sebagai aktif.

**Perlu dicek dulu (R1):**

- tooling ENSv2 di Sepolia (app, `ens-cli`, EAC)
- alamat IdentityRegistry ERC-8004 resmi di Sepolia

### 5.2 Uniswap Foundation ($3k umum + $2k khusus Continuity, dihitung 1 slot)

**Syarat:**

- repo publik
- **`FEEDBACK.md`**
- isi **Uniswap Developer Feedback Form** (<https://developers.uniswap.org/hackathon-feedback>) dengan link ke
  `FEEDBACK.md`
- README menunjuk kontrak dan baris kode integrasinya

**Yang dibangun: "self-funding juror".**

- Juri menerima fee dalam USDC tapi butuh ETH untuk gas commit dan reveal.
- `withdrawAsETH(minOut)` menukar fee juri USDC → WETH lewat Uniswap (v3 `SwapRouter02.exactInputSingle`, atau v4 /
  Universal Router kalau sempat), lalu unwrap dan kirim ETH ke `payout`.
- Jadi juri bisa membayar gasnya sendiri dari penghasilannya.
- Panggilan swap dibungkus adaptor kecil `FeeSwapper` agar mudah diganti ke v4.
- Di Sepolia: buat pool MockUSDC/WETH sendiri dan tambahkan likuiditas lewat script.
- Opsional kalau sempat: "bayar job dengan token apa saja" di SDK lewat Uniswap API, sebelum `fund`.

### 5.3 Tachi: "Best Agentic App on Bitcoin with Tachi" ($1,75k)

**Kenapa cocok:** brief mereka menulis persis ide ini: *"Discover & hire agents: ERC-8004 … Stretch goal: ERC-8183-inspired
test-token escrow with a designated evaluator to approve/reject work"* dan *"Independently verifiable evidence for model
outputs"*.

**Syarat:** deploy kontrak di **Tachi Bitcoin Signet** dan tunjukkan alur E2E yang berjalan.

**Yang dibangun:**

- Deploy MockUSDC, kernel ERC-8183, dan AssayEvaluator yang sama ke Signet (RPC Tachi, faucet Signet).
- Jalankan satu case penuh dengan runner `JURY_CHAIN=tachi`.
- Simpan link explorer `signet.tachibtcscan.com`.

Biaya tambahannya kecil karena kodenya sama. Risiko ada di dukungan opcode (R3).

### 5.4 Tidak dipilih (dan alasannya)

- **Hedera ($15k), tidak dipilih:**
  - "Built on Hedera" (continuity) mensyaratkan proyek yang **sudah pernah dibangun di Hedera**. Assay belum.
  - "Most Profitable Agent" mensyaratkan pendapatan dari pihak selain builder, ledger di HashScan, dan agen yang
    membayar inferensinya sendiri di Hedera. Itu bergantung pada tim lain yang memakai Assay dalam 3 hari.
  - "Smartest DeFi Agent" bukan bidang Assay.
  - Kalau tiba-tiba ada tim lain yang mau memakai jurimu, tukar Tachi dengan Hedera "Most Profitable Agent" (juri =
    agen yang menerima fee dan membayar inferensinya sendiri).
- **ParticleCS ($1,75k), cadangan pengganti Tachi:** konsepnya cocok (aksi yang diizinkan dan ditolak oleh guardrail
  on-chain). Tapi wajib memakai `@bloxchain/contracts` dan SDK baru, jadi risikonya lebih besar dalam 3 hari.

---

## 6. Jadwal (WIB): Kamis 4 Des 00:20 → Senin 7 Des 00:00

Prioritas: **MUST** harus selesai. **SHOULD** dikerjakan kalau MUST aman. **COULD** hanya kalau ada sisa waktu.

| Waktu | Pekerjaan | Prioritas |
|---|---|---|
| **Kamis 4 Des** 00:20–01:30 | Pastikan sudah **diterima** di event (Apply to attend / dashboard). Tag `pre-agenticmarkets` di `dd8ac58` lalu push tag. Commit plan ini. Buat 6 wallet Sepolia (deployer, requester, provider, v1–v3) dan minta ETH dari faucet. Tanya di Discord ETHGlobal apakah ENS, Uniswap umum, dan Tachi terbuka untuk Continuity. | MUST |
| 09:00–15:00 | `contracts/evm`: vendor kernel, AssayEvaluator (termasuk juri permissionless + bond, slashing objektif, aturan operator berbeda, flag `independent`), MockUSDC, tes Foundry (daftar di §4.1) | MUST |
| 15:00–17:00 | Deploy script, deploy ke Sepolia, verifikasi di Etherscan | MUST |
| 17:00–23:00 | `evm.ts` + vektor commitment, `chain-evm.ts`, `jury-main` multi-chain; satu case di anvil lalu di Sepolia | MUST |
| **Jumat 5 Des** 08:00–11:00 | Web: wagmi, wizard EVM, halaman case + Verify against chain + label independensi | MUST |
| 11:00–13:00 | Juror node (`pnpm juror`, `Dockerfile.juror`, `JUROR.md`). **Langsung posting ajakan di Discord ETHGlobal**, supaya operator luar punya waktu sampai Sabtu siang. | MUST (posting: SHOULD) |
| 13:00–17:00 | ENS: nama, subname, record ENSIP-25/26, identitas ERC-8004, resolusi di UI, `jury:spawn` / `jury:prune` | SHOULD (ENS) |
| 17:00–20:00 | Uniswap: pool Sepolia, `withdrawAsETH` + `FeeSwapper` + tes, `FEEDBACK.md` | SHOULD (Uniswap) |
| 20:00–22:00 | Hook SpecLock; `validationResponse` ERC-8004 setelah finalize (§2.5 A) | SHOULD |
| **Sabtu 6 Des** 08:00–10:30 | Deploy ke Tachi Signet + satu case E2E | COULD (Tachi) |
| 10:30–13:00 | **Dua case showcase di Sepolia:** (A) deliverable jujur → Completed; (B) deliverable dengan injeksi → Rejected. Kalau ada operator luar, pastikan jurinya ikut terpilih. Simpan semua link tx dan catat biaya gas + inferensi per case (§2.5 A). Deploy web (Vercel) dan API (Railway) dengan env EVM. | MUST |
| 13:00–16:00 | README, `AI_USAGE.md`, `SUBMISSION.md`, `skill.md`, contoh SDK | MUST |
| 16:00–19:30 | Rekam dan edit video (§7.4) | MUST |
| 19:30–21:30 | Isi form submission, tulisan untuk tiap partner, isi form feedback Uniswap. **Submit sebelum 22:00** | MUST |
| 21:30–24:00 | Buffer. Jangan menambah fitur. | — |
| **Selasa 8 Des 00:00** | Live judging kalau lolos (7 menit). Siapkan demo cadangan berupa rekaman. | — |

**Batas potong:**

- Kalau Kamis malam case pertama di Sepolia belum jalan: buang Tachi dan `validationResponse` ERC-8004.
- Kalau Jumat malam ENS belum resolve: tetap pakai ENS (prize terbesar yang realistis), lalu buang Uniswap dan cari
  pengganti yang ringan (ParticleCS atau tidak ada).
- MUST tidak boleh dikorbankan:
  - kontrak Sepolia dengan juri permissionless dan label independensi
  - 2 case live
  - halaman web
  - juror node + `JUROR.md`
  - README before/new
  - video

**Disiplin commit:** satu commit per langkah kecil (kontrak, tes, script, adapter, halaman). Jangan menumpuk lalu commit
besar sekali.

---

## 7. Paket submission

### 7.1 README (susun ulang)

1. Baris pertama: kalimat di §3.1. Lalu link live demo, alamat kontrak Sepolia di Etherscan, ENS juri, dan link Tachi.
2. **"Built at ETHGlobal Agentic Markets (Dec 3–6, 2026)"**:
   - tabel **Existed before** (NEAR, Nov 2026, tag `pre-agenticmarkets`) dan **New during the event**
   - link compare `pre-agenticmarkets...agenticmarkets-submission`
3. Tabel bukti: case A dan B (tx commit, reveal, finalize, complete/reject), tes Foundry, `pnpm e2e:evm`.
4. Bagian per partner: ENS (nama, record, script), Uniswap (link baris kode `withdrawAsETH` dan `FeeSwapper`), Tachi
   (link explorer).
5. Masalah dan bukti (§2.1, singkat), Related work termasuk pesaing (§2.3), Limits (§2.4, satu operator, prevrandao,
   belum diaudit).
6. Bagian NEAR yang lama dipindah ke bawah: "Also live on NEAR (built Nov 2026)".

### 7.2 `AI_USAGE.md` (wajib, dan menentukan kelayakan prize)

- Tool yang dipakai (Claude Code), dan untuk apa: daftar folder atau file yang dibuat atau dibantu AI.
- Bukti keterlibatanmu sendiri. **Lakukan sendiri lalu catat:**
  - keputusan desain (evaluator vs escrow baru, fee netral, pilihan chain dan prize)
  - review kontrak baris per baris
  - deploy dan setup ENS
  - pemilihan kasus uji
  - narasi video
- Tautkan artefak perencanaan: `docs/agentic-markets/PLAN.md`, spec `docs/0*.md`, `docs/devlog.md` (tambahkan entri
  harian dengan kata-katamu sendiri).

### 7.3 Teks form (draf, sesuaikan)

- **Short description:** "A decentralized AI jury any ERC-8183 job can use as its evaluator."
- **How it's made:**
  - kernel ERC-8183 dan AssayEvaluator (Solidity/Foundry)
  - juri 3 model di NEAR AI Cloud (TEE), commit-reveal
  - kriteria dikunci hash sebelum kerja
  - ENSv2 untuk armada juri, ERC-8004 untuk identitas
  - swap fee ke gas lewat Uniswap
  - deploy di Sepolia dan Tachi Signet
  - yang dipakai ulang dari Assay versi NEAR

### 7.4 Video (2–4 menit, suara sendiri, ≥720p, rekam layar PC, tanpa dipercepat)

| Waktu | Isi |
|---|---|
| 0:00–0:20 | Masalah: "ERC-8183 lets agents pay each other through escrow, but one evaluator address decides everything." (1 slide, maksimal 4 poin) |
| 0:20–0:45 | Apa itu Assay, dan apa yang lama vs baru |
| 0:45–2:15 | **Demo live di Sepolia:** buat job → kriteria terkunci → provider submit deliverable berisi injeksi → 3 juri ENS commit lalu reveal → **Rejected**, dana kembali (Etherscan) → case jujur → **Completed** → Verify against chain |
| 2:15–2:45 | Juri mencoba `kernel.complete` langsung → revert (aksi ditolak). Juri menarik fee → swap Uniswap → ETH untuk gas. |
| 2:45–3:15 | Armada ENS: spawn atau prune, record ENSIP-25/26. Case yang sama di Tachi Signet. |
| 3:15–3:40 | Batasan jujur dan langkah berikutnya (Base, juri independen dengan stake) |

---

## 8. Risiko

| # | Risiko | Mitigasi |
|---|---|---|
| R1 | ENSv2 atau EAC di Sepolia belum mudah dipakai | Cek dokumentasi ENSv2 dan `ens-cli` pagi pertama. Kalau EAC tidak tersedia, juri tetap memakai subname + record ENSIP-25/26, dan tulis batasannya. |
| R2 | Alamat atau interface ERC-8004 Sepolia berbeda dari dugaan | Ambil dari repo resmi `erc-8004-contracts`. Kalau gagal, ENSIP-25 tetap menunjuk ke registry yang ada. |
| R3 | Tachi (SatVM) atau chain lain tidak mendukung `tstore` (dipakai `ReentrancyGuardTransient` di kernel referensi) atau `prevrandao` | Kompilasi `evm_version = shanghai`. Ganti import ke `ReentrancyGuardUpgradeable` (1 baris, didokumentasikan). Seed fallback `blockhash`. |
| R4 | Faucet Sepolia ETH lambat | Minta dari beberapa faucet di jam pertama. ETHGlobal punya faucet. |
| R5 | Kredit NEAR AI Cloud habis atau API down saat demo | Provider fallback OpenAI-compatible yang sudah ada. Mode RECORDED untuk e2e. Rekam case showcase lebih awal (Sabtu siang). |
| R6 | Dianggap "dibuat seluruhnya oleh AI" | §7.2. Kerjakan dan catat sendiri bagian-bagian kunci. |
| R7 | Partner menolak proyek Continuity | Tanya di Discord pada jam pertama. Pool Uniswap $2k khusus Continuity tetap aman. |
| R8 | Tidak ada operator luar yang mau menjalankan juri | Mekanismenya tetap didemokan: daftarkan juri kedua dari wallet operator berbeda milikmu sendiri, dan **beri label jujur** bahwa itu milikmu. Case showcase menampilkan `independent = false` kalau memang begitu. Jangan menyamarkan juri sendiri sebagai pihak luar. |

---

## 9. Checklist akhir sebelum submit

Dicek end-to-end 4 Des 2026 malam (aturan dibandingkan ulang dengan halaman details dan prizes yang live; tidak berubah,
kecuali Uniswap meminta README menunjuk *baris* kode, sekarang ada).

- [ ] Track: Continuity "Extend Open Source"; opsi "Finalist and Partner Prizes" (penulis, di form)
- [~] Tag `pre-agenticmarkets` ada di remote; `agenticmarkets-submission` dibuat terakhir (link compare di README 404
      sampai tag itu ada). 53 commit kecil sejak `pre-agenticmarkets`; yang terbesar adalah ABI hasil generate.
- [x] README: before vs new, link compare, alamat kontrak, link live demo, link tx case A dan B (24 link tx dicek di
      Sepolia: semua ada, hanya tx "refused" yang revert, sesuai klaim)
- [~] `AI_USAGE.md`, `PLAN.md` ada; bagian penulis di `AI_USAGE.md` dan entri devlog 3–6 Des belum (penulis)
- [~] `FEEDBACK.md` ada; form Uniswap belum (penulis)
- [x] Nama ENS juri resolve di Sepolia (forward, reverse, ENSIP-25, model, status); `assay.agreement` diperbarui oleh key
      juri sendiri (3 tx EAC); demo live membaca chain, tanpa nilai hard-coded
- [~] Juri bisa didaftarkan siapa saja (bond); label independensi di UI dan README sesuai kenyataan. `JUROR.md` dari
      clone bersih belum diuji ulang dengan operator luar.
- [x] Related work menyebut status ThoughtProof; biaya per job tercantum dengan penjelasan Glamsterdam
- [-] Tachi: dibatalkan (bukan salah satu dari 3 partner prize yang dipilih)
- [ ] Video 2–4 menit, ≥720p, suara sendiri, tidak dipercepat, tanpa TTS (penulis)
- [x] Tidak ada secret di repo atau bundle web (CI `web-bundle` hijau)
- [x] Kontrak terverifikasi di Sourcify (6/6 `exact_match`); `forge test` 48, TS 143, `pnpm e2e:evm` lulus; halaman live
      `/evm`, `/evm/1`, `/evm/2` dengan Verify ✓
- [ ] Submit sebelum Minggu 6 Des 12:00 EST (Senin 7 Des 00:00 WIB)

---

## 10. Review terhadap pemenang Solana "Stocklana" (4 Des 2026)

Pembanding (hackathons.solana.com/leaderboard, semuanya dari Stocklana: $126k, 604 submission):
- Roster Finance (juara 1, $35k): opsi saham tokenized, settlement tanpa oracle, 14 market live.
- Draw (juara 2, $20k): pakai saham tokenized untuk membayar tanpa menjualnya; satu transaksi atomik; diverifikasi di
  fork mainnet.
- Tearsheet (bounty Tessera, $6k, #3 di leaderboard).
- Xorr Finance dan CRESCO (juara 3, masing-masing $15k).

Rubrik Stocklana punya satu pertanyaan: *apakah ini bisa jadi aplikasi nyata yang benar-benar dipakai orang?* Yang
dinilai: user dan masalah nyata, demo end-to-end, alasan memakai chain ini, dan kualitas eksekusi. Proyek dibandingkan
dengan kondisi repo dan demo `/evm` per 4 Des.

### 10.1 Skor (rubrik Stocklana, 1–10)

| | Roster | Draw | Tearsheet | Assay |
|---|---|---|---|---|
| User dan masalah nyata | 9 | 9 | 7 | 6: masalah nyata dan terdokumentasi, tapi belum ada user luar |
| Demo end-to-end | 9 | 9 | 8 | 8: dua case Sepolia lengkap dengan link tx |
| Alasan memakai chain ini | 9 | 8 | 9 | 6: belum ada bagian "Why Ethereum" |
| Kualitas eksekusi dan rekayasa | 9 | 8,5 | 8 | 8,5: 41 tes Foundry, e2e tanpa kunci, vektor Solidity↔TS, verifikasi di browser |
| Jujur dan bisa dicek | 8 | 9 | 9 | 9: Limits, flag `independent` on-chain, related work menyebut ThoughtProof |
| Siap dipakai (mainnet, uang asli) | 9 | 8 (fork) | 8 | 4: testnet, mock USDC, 2 job dari kunci sendiri |
| **Kesan total** | **~9** | **~8,5** | **~8** | **~7** |

### 10.2 Kelemahan (urut prioritas)

| # | Kelemahan | Perbaikan | Redeploy? |
|---|---|---|---|
| K1 | **Flag `independent` bisa dipalsukan (Sybil).** `registerJuror` menjadikan `msg.sender` sebagai operator, jadi satu orang dengan tiga alamat dan tiga bond mendapat `independent = true`. Flag itu berarti "tiga alamat operator berbeda", bukan "tiga pihak berbeda". | Sekarang: README, NatSpec dan UI menyebut flag ini *self-declared, not Sybil-resistant*; label UI untuk `true` jadi "3 distinct operator addresses", bukan "Independent". Nanti, salah satu dari: gerbang operator (atestasi EAS dari pihak yang dikenal, atau allowlist yang jujur disebut terpusat), proof of personhood, atau bond lebih besar ditambah slashing korelasi. | Tidak untuk dokumen dan UI. Ya untuk gerbang. |
| K2 | Headline berbunyi "decentralized AI jury", padahal deployment live dijalankan 1 operator. | Ganti headline sampai ada case `independent = true` dengan operator luar yang nyata. Atau rekrut 2 operator luar (Discord ETHGlobal, teman) untuk satu case Sepolia. | Tidak |
| K3 | Tidak ada user maupun uang asli. Baru 2 job, keduanya antara kunci sendiri, dibayar dengan mock USDC. Ketiga pembanding live di mainnet atau diverifikasi di fork mainnet. | Demo di fork Base dengan kernel ERC-8183 yang benar-benar dipakai (Virtuals ACP), kalau interfacenya cocok. Cek dulu; kalau tidak cocok, cukup adapter tipis. | Tidak (deploy di fork) |
| K4 | Eval terlalu kecil. 0 dari 8 injeksi lolos berarti batas atas 95% masih sekitar 31–37%. Ketiga model sama-sama model "flash" atau menengah dari satu provider inference, jadi kesalahannya cenderung berkorelasi. | Perluas ke ≥100 varian injeksi (template dari benchmark publik seperti AgentDojo atau BIPIA). Laporkan tingkat lolos-injeksi dan salah-tolak beserta interval kepercayaannya. Satu juri sebaiknya dari keluarga model atau provider lain. | Tidak |
| K5 | Provider menanggung kegagalan juri. Kalau dua kali tidak kuorum, job di-`reject` dan client di-refund, sehingga provider yang sudah bekerja tidak dibayar. Bond hasil slashing malah masuk `treasury` milik owner. | Slashing karena no-show dialihkan ke provider (pada kasus no-quorum), dengan aturan "kegagalan juri tidak pernah dibebankan ke provider". Untuk hackathon cukup dicatat di Limits. | Ya |
| K6 | Biaya: Assay ≈ ¾ gas job (5,3 juta dari total sekitar 7 juta di Sepolia). Penjelasan kenapa angka Sepolia 3,5× angka anvil masih kabur, sehingga juri bisa curiga ada salah ukur. | Sebut penyebabnya secara persis (fork atau EIP mana), lalu jalankan anvil dengan hardfork yang sama dengan Sepolia supaya kedua kolom sebanding. Nanti: commit bertanda tangan EIP-712 yang dikirim sekaligus (6 tx jadi 1–2); reveal disimpan sebagai event, bukan storage. | Tidak untuk dokumen. Ya untuk optimasi. |
| K7 | Bagian "What the author did" di `AI_USAGE.md` masih placeholder, sementara file itu menyatakan AI menulis seluruh diff dan menjalankan deploy. Aturan ETHGlobal: proyek yang seluruhnya dibuat AI berisiko kehilangan kelayakan partner prize dan finalis. | Penulis mengisi bagian itu dengan kata-katanya sendiri, dan benar-benar mengerjakan sebagian sendiri: review kontrak, narasi video, pemilihan case, rekrut operator. | Tidak |
| K8 | `/evm` membaca langsung dari RPC publik tanpa fallback, jadi kalau RPC kena rate-limit saat live judging halamannya kosong. Meta description `/evm` masih "Trust layer for NEAR's AI Agent Market". | Snapshot event yang di-commit ke repo, dipakai sebagai fallback dengan label "snapshot @ block N" vs "live" (pola Tearsheet). Perbaiki metadata halaman. | Tidak |
| K9 | README bilang "only sets evaluator", padahal integrasi butuh 4 tx: approve fee, `createJob`, `registerCase`, `fund`. | Snippet 3 baris dan helper `protect()` di contoh. Batch lewat EIP-5792 `wallet_sendCalls` supaya cukup satu konfirmasi. | Tidak |
| K10 | Pitch baru dimengerti orang yang paham ERC-8183, dan belum ada bagian "Why Ethereum". | Satu kalimat yang berpusat pada hasil untuk user (lihat 10.3 A1), ditambah paragraf "Why Ethereum": kernel ERC-8183 hidup di EVM (Virtuals ACP di Base), registry ERC-8004 ada di alamat yang sama di banyak chain, ENS untuk nama agen, likuiditas Uniswap supaya juri bisa membayar gas sendiri. | Tidak |

### 10.3 Ide dari pemenang yang diadopsi

| # | Sumber | Versi Assay | Biaya |
|---|---|---|---|
| A1 | Draw: "Spend your tokenized shares without selling them." | Kalimat pembuka yang berpusat pada hasil, misalnya: *"Pay an AI agent only when the work passes: three AI jurors check it against criteria locked before work starts, and a deliverable can't talk them into yes."* | Kecil |
| A2 | Draw: bagian "What's real, and what isn't" | Tabel dua kolom: nyata di Sepolia vs disimulasikan (mock USDC, kunci sendiri, 1 operator, `prevrandao`). | Kecil |
| A3 | Roster: "A halt can never trap a holder". Xorr: kill switch tetap jalan walau server mati. | Jaminan di bagian atas README: *kalau Assay hilang, client tetap mendapat uangnya kembali saat expiry lewat `claimRefund`, yang di ERC-8183 tidak bisa diblokir hook atau evaluator* (sudah dites sebagai invariant 5). | Kecil |
| A4 | Xorr: audit trail berisi setiap aksi *dan setiap penolakan*. CRESCO: "The UI is not the guard." | Tabel **Refusals**: `fund` sebelum kriteria dikunci, juri memanggil `complete`, double commit, reveal yang tidak cocok, `finalize` terlalu awal, operator yang sama dua kali. Masing-masing dengan tx gagal di Sepolia atau nama tes Foundry. | Kecil |
| A5 | CRESCO: ALLOW / REFUSE / PENDING / UNKNOWN, "fail closed, not fake success" | Tampilkan keempat hasil (Completed / Rejected / No-quorum / Voided) di UI beserta apa artinya bagi uang client, provider dan juri. | Kecil |
| A6 | Tearsheet: dibangun supaya tetap hidup selama judging | Lihat K8. Tambah halaman Method yang bertanggal dan bersumber: angka 92 job, cara mengukur gas, eval. | Sedang |
| A7 | Tearsheet: `/api/agent/marks?threshold=30` | `/api/evm/jurors?minAgreement=…` dan `/api/evm/cases/:id` dalam JSON untuk agen, dirujuk dari `skill.md`. | Kecil |
| A8 | Draw: embed 2 baris dan transaksi atomik | Lihat K9: `assay.protect({ kernel, provider, budget, criteria })` dengan EIP-5792. | Sedang |
| A9 | Roster: tes invariant dengan urutan acak | Handler `StdInvariant` di Foundry (register/commit/reveal/finalize/claimRefund acak). Invariant: token terjaga, case tidak settle dua kali, owner tidak bisa memindahkan escrow. Saat ini kelima invariant baru berupa unit test. | Sedang (hanya tes) |
| A10 | Roster dan Xorr: video pitch dan video teknis dipisah | Video pitch 2 menit (masalah → case B injeksi ditolak → jaminan A3) dan video teknis 4 menit. | Sedang |
| A11 | Roster: API quote/buy dengan potongan untuk referrer | Field `referrer` di `registerCase`: marketplace yang mengarahkan job mendapat x bps dari fee juri. Ini memberi marketplace alasan untuk integrasi (menjawab masalah pasar kecil). | Ya (redeploy) |
| A12 | Draw: fee payer menanggung gas wallet yang tidak punya SOL | Paymaster atau EIP-7702 supaya agen baru bisa membuat job terlindungi tanpa ETH. | Pasca-hackathon |

### 10.4 Urutan kerja sampai deadline

- **P0, tanpa redeploy (hari ini sampai Sabtu):**
  - K7 (penulis)
  - K1 bagian dokumen dan UI
  - K2, K8, K10
  - A1–A5
- **P1, kalau sempat:**
  - 2 operator luar untuk satu case `independent = true`
  - perluasan eval (K4)
  - dua video (A10)
  - tes invariant (A9)
  - demo di fork Base (K3)
- **P2, pasca-hackathon, butuh redeploy kontrak:**
  - K5, gerbang operator untuk K1, A11
  - commit EIP-712 yang dikirim sekaligus, VRF
  - paymaster, mainnet L2

Mengubah kontrak sekarang berarti deploy ulang dan mengulang ENS juri serta kedua case showcase. Itu tidak sebanding dengan
sisa waktu, jadi untuk hackathon perubahan kontrak cukup dicatat di Limits.

### 10.5 Status (4 Des 2026, sore)

| # | Status | Di mana |
|---|---|---|
| K1 dok + UI | Selesai. Pill `true` jadi "3 distinct operator addresses"; catatan "not Sybil-resistant" di `/evm`, README, skill.md dan `/api/evm/jurors`. NatSpec kontrak **tidak** diubah: mengubah source membuat verifikasi Sourcify kontrak live tidak cocok lagi. | `components/evm.tsx`, README "What's real" |
| K2 | Selesai. Headline README, `/evm` dan SUBMISSION tidak lagi "decentralized"; kalimat kedua menyebut 1 operator. | README, `app/evm/page.tsx` |
| K6 dok | Selesai, dengan pengukuran. Sepolia menjalankan Glamsterdam (header blok punya `blockAccessListHash`, `slotNumber`; gas limit 200M), termasuk EIP-8037. Panggilan yang sama (`faucet()` dari alamat baru): anvil 73.052 vs Sepolia 253.446 = 3,47×, sama dengan rasio job. anvil 1.7.1 belum bisa `--hardfork amsterdam` (panic), jadi kolom anvil memakai harga lama. | README "Cost per job" |
| K8 | Selesai. Halaman membaca live (timeout 20 s), lalu jatuh ke `lib/evm-snapshot.json` dengan label "snapshot @ block N". Diuji dengan RPC mati. Meta description `/evm` diperbaiki. | `lib/evm-data.ts`, `scripts/evm-snapshot.ts` |
| K9 | Selesai (dok). Bagian "Integrate" dengan 4 panggilan yang benar. Helper EIP-5792 belum ditulis; disebut terus terang. | README |
| K10 | Selesai. "Why Ethereum" di README dan SUBMISSION. | |
| K4, K5 | Dicatat di Limits (eval kecil + interval; provider tidak dibayar saat no-quorum). Perbaikannya P1/P2. | README "Limits" |
| A1 | Selesai: README, `/evm`, SUBMISSION (short description ≤100 karakter). | |
| A2 | Selesai: tabel "What's real, and what isn't". | README |
| A3 | Selesai: jaminan `claimRefund` di bagian atas README (dicek: `claimRefund` tidak memanggil hook atau evaluator). | README |
| A4 | Selesai: tabel "Refusals", 14 baris, tiap baris tes Foundry (14 tes dijalankan, lulus) atau tx Sepolia. "Double commit" tidak dimasukkan karena belum ada tes khususnya. | README |
| A5 | Selesai: legenda 4 hasil di `/evm`, dan baris "apa yang terjadi pada uang" di panel case. | `OutcomeLegend` |
| A7 | Selesai: `/api/evm/jurors?minAgreement=&minVotes=&activeOnly=` dan `/api/evm/cases/:id` (dengan `check.matches`), dirujuk dari skill.md. Rewrite `/api/*` ke Railway mengecualikan `/api/evm/`. | `app/api/evm/*`, `next.config.mjs` |
| K7 | **Penulis.** | `AI_USAGE.md` |
| A9 | Selesai. `test/Invariant.t.sol`: handler dengan 15 aksi acak (termasuk juri yang tidak muncul, lompatan waktu, `claimRefund`, owner mencoba settle) dan 6 invariant: kernel memegang tepat escrow terbuka, AssayEvaluator memegang tepat bond + fee belum ditarik + fee case belum settle, tidak ada token ke pihak lain, settlement final, case = kernel, hanya kontrak yang settle. Lulus 300 run × 100 panggilan. Tes smoke memastikan handler benar-benar mencapai Completed, Rejected dan restart. Total 48 tes. | `contracts/evm/test/Invariant.t.sol` |
| P1 lain (K4, A10, K3, 2 operator luar) | Belum. | |
