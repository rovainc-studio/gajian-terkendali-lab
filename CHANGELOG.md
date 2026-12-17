# Changelog

## GT2 · Sprint 04 Sinkronisasi, CSV dan Feature Freeze

Status simpan, pemulihan simpan tertunda dan konflik lebih jelas. CSV menambah anggaran historis, perubahan kas, pengeluaran dan biaya dari engine, serta menangani awalan teks yang menyerupai formula. Uji Google dummy dan postflight lulus. Customer Alpha menjalankan `66bbaa3` pada `3eb98a39`. [Bukti rilis dan Feature Freeze](docs/GT2_RELEASE_CRITICAL_PATH.md#gt2-sprint-04--feature-freeze)

## GT2 · Sprint 03 Customer Onboarding & Help

Jurnal baru menampilkan sambutan opsional, tur tiga langkah dan panduan Catat. FAQ tersedia sebelum masuk dan di Pengaturan, bersama panduan pintasan iPhone dan Android. Buyer guide menjelaskan rollover otomatis dan batas hingga 1.024 perubahan per buku. Customer Alpha menjalankan `a62aa3a` pada deployment `0f50b8d6` sejak 17 Desember 2026. [Bukti rilis](docs/GT2_RELEASE_CRITICAL_PATH.md#gt2-sprint-03--customer-onboarding--help)

## GT2 · Sprint 02 UX dan kategori

Pemetaan kategori pengeluaran dapat disesuaikan dan dipakai saat mencatat. Belanja mendukung pemetaan per transaksi. Pilihan pemasukan dan pengeluaran terpisah, kategori custom tetap tersedia, dan Catat tampil sebagai tombol bulat di tengah navbar mobile. Owner meluluskan Safari iPhone fisik. Customer Alpha menjalankan `02440a3` pada deployment `ec857ad8` dengan biaya tambahan Rp0. Paket `159b235` menjadi target rollback yang memahami metadata baru. [Postflight dan checksum](docs/GT2_SPRINT_02_JOURNAL_COMPATIBILITY.md#rilis-produksi--16-desember-2026)

## GT2 · Early Access Automatic Fulfillment

Notifikasi merchant Lynk yang terautentikasi dan payment proof D1 memicu satu penerbitan dan pengiriman key melalui Gmail merchant. Key pembelian baru berlaku 24 jam dan terikat ke akun Google pembeli. Template HTML dan teks memakai nama pengirim Gajian Terkendali. Onboarding menggunakan kembali verifikasi Drive callback pada sesi dan token yang sama selama 60 detik. Customer Alpha menjalankan `a20884a` dan trigger merchant aktif setiap 10 menit. Biaya tambahan Rp0. [Bukti release dan batas operasional](docs/GT2_RELEASE_CRITICAL_PATH.md#gt2-early-access--baseline-operasional)

## GT2 · Commercial Acceptance PASS

Baseline Early Access `dd4159b8` lulus untuk checkout aktual voucher Lynk 100%, verifikasi item dengan `block_id: null`, penerbitan key manual, aktivasi akun, workbook baru, onboarding, dan dashboard. Receipt Lynk memuat tautan akses GT2. Baseline ini tersedia sebagai rollback jalur manual. Biaya tambahan Rp0. [Bukti baseline](docs/GT2_COMMERCIAL_AUTH_SESSION.md#gt2-commercial-acceptance-pass)

## GT2 · Kandidat autentikasi komersial

Build pelanggan terisolasi memulihkan sesi Google 30 menit dan memeriksa entitlement D1 sebelum permintaan workbook. Aktivasi, refund, dan revokasi tersedia melalui kontrak order bertanda tangan dan terbukti pada fixture. [Konfigurasi dan bukti](docs/GT2_COMMERCIAL_AUTH_SESSION.md)

Adapter Lynk.id memverifikasi signature dan detail pembayaran Open API sebelum aktivasi GT2. Pesanan GT2 terverifikasi berstatus `PAID` memenuhi syarat aktivasi dengan nominal aktual berapa pun, termasuk Rp0. Aturan Early Access untuk `block_id` kosong memakai nama item persis dari Order API merchant. Operator menerbitkan kode dari detail pesanan dan mencabut akses ketika refund atau revokasi terkonfirmasi. [Prosedur operator Lynk.id](docs/GT2_COMMERCIAL_AUTH_SESSION.md#penerbitan-dan-pencabutan-kode)

Worker pelanggan memeriksa kepemilikan privat, penanda GT2, rantai workbook dan kontrak request sebelum operasi data Google. Admission lintas isolate membatasi awal login dan proxy. [Preflight perbaikan keamanan](docs/GT2_COMMERCIAL_AUTH_SESSION.md#preflight-untuk-perbaikan-review-6318737858)

Gate proxy agregat berjalan sebelum lookup D1. Pointer volume baru mensyaratkan baca balik seed yang cocok dengan seal predecessor dan guard PROJECT. [Bukti review ulang](docs/GT2_COMMERCIAL_AUTH_SESSION.md#verifikasi-lokal)

## GT2 · Proof Google Sheets dummy Layout 4

Paket localhost menguji transport Sheets dengan fixture provider untuk balapan dua penulis, pending, ownership, batas panggilan dan replay arsip. Runbook menyiapkan uji aktual dalam satu workbook fiktif setelah persetujuan eksplisit. [Runbook dan batas](docs/GT2_LAYOUT4_SHEETS_DUMMY_RUNBOOK.md)

## GT2 · Layout 4 sintetis

Mock Node menambahkan jurnal bersegmen, checkpoint dan indeks terautentikasi, retry persis serta pemulihan dari arsip dan bukti terpisah. Klien menahan pembacaan saat simpan di tab lain belum terkonfirmasi, dan batch memvalidasi rantai jurnal sebelum publikasi. Benchmark mencatat 10.000 mutasi berurutan dan pemulihan dengan rekonsiliasi Rp0. [Desain dan bukti](docs/GT2_LAYOUT4_REVIEW.md)

## GT2 · Feature freeze dan kesiapan Private Beta

Mode loopback harian menyiapkan saldo awal, input transaksi bebas, siklus dan anggaran memakai tanggal Asia/Jakarta, serta cadangan JSON yang diperiksa dengan bukti head dalam tab. Pengukuran kapasitas layout 2 dan 3 menjadi dasar usulan jurnal bersegmen. [Bukti dan keputusan](docs/GT2_PRIVATE_BETA_READINESS.md)

## GT2 v0.6.0 · Prototipe utang dan kalender finansial

Pratinjau lokal menambahkan koreksi dan pembatalan pembayaran serta pencairan bertahap pada salinan data contoh. Kalender baca-saja menampilkan gajian dan cicilan. Target tabungan mengikuti setoran neto dan alokasi siklus. [Tampilan dan paket keputusan](docs/GT2_V060_UTANG_KALENDER.md)

## GT2 v0.6.0 · Simulasi beli dan rencana harian

Pratinjau lokal membandingkan saldo hingga gajian sebelum dan sesudah pembelian tunai contoh. Jadwal terbuka tetap diperhitungkan saat pokok mencapai Rp0. Laporan menampilkan hari pengeluaran dan kontribusi tiap transaksi dalam kategori. [Tampilan dan usulan kebijakan](docs/GT2_V060_SIMULASI.md)

## GT2 v0.6.0 · Draft Issue #41

Ringkasan memisahkan saldo operasional dan tabungan serta menampilkan sisa alokasi dan cicilan. Laporan K08 menambahkan rentang siklus, kalender dan pilihan tanggal, perbandingan dengan rentang setara serta transaksi sumber di Riwayat. Pratinjau lokal menambahkan CSV sintetis, Catat dari kategori terakhir, panduan memulai dan simulasi hingga gajian. [Tampilan dan hasil uji](docs/GT2_V060_REVIEW.md)

## GT2 v0.5.0 · Connected dummy layout 3

UI opt-in dengan Google Sheets dummy, baca balik, pending yang bertahan saat reload, serta satu rangkaian diagnostik akun uji M1. [Langkah uji dan bukti](docs/GT2_V050_CONNECTED_DUMMY.md)

## GT2 v0.5.0 · Penyempurnaan anggaran dan cicilan

Total dan sisa anggaran dengan konfirmasi defisit manual, pembulatan preset sesuai acuan legacy, status jadwal dari bukti teralokasi, serta persiapan layout incremental berbasis intent di mock. [Paket review](docs/GT2_V050_CONNECTED_REVIEW.md)

## GT2 v0.5.0 · Pratinjau lokal

Shell Native untuk alur Catat, Riwayat, rekening dan Pengaturan. Siklus gajian, rencana pengeluaran serta tabungan, registrasi dan pembayaran cicilan, dan pemulihan memakai mock sintetis dalam memori. [Tampilan dan bukti review](docs/GT2_V050_REVIEW.md)

## Private Alpha · Connected Online

Build dummy HTTPS tersendiri, CSP untuk GIS, paket Direct Upload yang dapat direproduksi, dan runbook Access serta rollback. [Panduan](docs/PRIVATE_ALPHA_CONNECTED_ONLINE.md)

## Private Alpha · Connected Native UI

Alur Native untuk setup, rekening, transaksi, kategori, riwayat dan koreksi memakai preset dummy yang tersambung ke layout 2. Diagnostik diringkas menjadi satu rangkaian. [Runbook](docs/PRIVATE_ALPHA_CONNECTED.md)

## Private Alpha · Connected dummy

Harness localhost dengan OAuth M1, commit dan readback layout 2, checkpoint lintas tab, pengujian konflik dan recovery pada file dummy baru. [Runbook dan bukti](docs/PRIVATE_ALPHA_CONNECTED.md)

## Private Alpha v0.4.0 · draft layout incremental

Layout 2 dengan genesa dan mutasi immutable, compact guard, checkpoint mock dan recovery dari backup terverifikasi. [Usulan kontrak dan hasil uji](docs/PRIVATE_ALPHA_INCREMENTAL.md)

## Private Alpha v0.4.0 · draft tahap B

Preflight Google Sheets baca-saja, skema native-only, perencana batch dengan guard metadata dan harness dummy untuk konflik, kapasitas dan recovery. [Bukti dan persetujuan yang diperlukan](docs/PRIVATE_ALPHA_STAGE_B.md)

## Private Alpha v0.4.0 · draft tahap A

K05, bukti kelengkapan revisi, serialisasi kanonis, recovery dan penyimpanan mock lokal. Siapkan usulan schema dan QA dummy untuk review. [Tahap A–C](docs/PRIVATE_ALPHA_STAGE_A.md)

## Native Sandbox v0.3.2 · draft Transaction Experience

Separator ribuan langsung di seluruh kolom rupiah, kategori bawaan dan kustom, catatan, serta riwayat dengan pencarian dan filter. [Verifikasi dan batas](docs/NATIVE_SANDBOX_032_VERIFIKASI.md)

## Native Sandbox v0.3.1 · draft kelola rekening

Tambah rekening Rp0 setelah tanggal baseline, ubah nama, dan sembunyikan/tampilkan kembali dengan ID serta histori tetap. [Bukti dan batas uji](docs/NATIVE_SANDBOX_031_VERIFIKASI.md)

## Sandbox Online v0.3.0 · build siap review

Tambah build statis terpisah dengan peringatan data sintetis, CSP, 404 dan aset berlisensi. [Hasil P0 dan paket review](docs/SANDBOX_ONLINE_VERIFIKASI.md)

## 2026-11-29 — GT2 v0.3.0 · Native Finance Preview

Tambahkan preview sintetis opt-in di Vite loopback dengan setup saldo awal bertanda, Ringkasan dari Native Finance Engine, Catat tiga jenis transaksi, penyesuaian berpratinjau dan bukti audit, toggle matahari/bulan, serta reset. Implementasi `0c75f29` berbasis merge PR #22 `b9d6a55`. Lulus 395 tes Vitest, delapan kombinasi Chromium, dan regresi M1/M2. Build produksi identik dengan basis. [Cara menjalankan, bukti, dan batas](docs/NATIVE_PREVIEW_VERIFIKASI.md)

## 2026-11-29 — M3.1 Native Sprint 04 · Adjustment & Audit Engine

Tambahkan pratinjau saldo awal dan berjalan, penyesuaian berdelta tetap, koreksi dan pembatalan berjejak, replay audit in-memory, serta revisi alokasi pembayaran tanpa menambah debit kas. Kandidat memakai histori lengkap eksplisit dan diproyeksikan ulang termasuk pada batas arsip historis. Implementasi `617c96b` berbasis merge PR #20 `bcde8ae`. Lulus 321 tes native per zona, 377 tes total, 56 regresi M1/M2, Chromium, oracle independen, typecheck dan build identik dengan basis. Rollback melalui penutupan PR atau PR revert setelah merge yang disetujui. [Draft PR #21](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/21) · [API dan bukti](engineering/m3_1-native/README.md#sprint-04--adjustment--audit-engine)

## 2026-11-29 — M3.1 Native Sprint 03 · Ledger Projection Engine

Tambahkan proyeksi ledger sintetis dengan posting rekening eksak, rekonsiliasi kas independen, status kas dan klasifikasi terpisah, dan validasi ulang saldo Rp0 di batas arsip historis. Basis `43c1e5a` (merge PR #19). Validasi bukti pembukaan dipakai bersama dan revisi saldo awal memerlukan histori lengkap dengan pengunci yang konsisten. Lulus 298 tes native per zona, 354 tes unit total, regresi Chromium, checker fixture, typecheck dan build identik dengan basis. Rollback melalui penutupan PR atau PR revert sesudah merge yang disetujui. [API dan bukti](engineering/m3_1-native/README.md#sprint-03--ledger-projection-engine)

## 2026-11-29 — M3.1 Native Sprint 02 · Account & Baseline Engine

Tambahkan registry rekening dengan ID permanen, riwayat efektif, arsip dengan bukti Rp0, serta pemulihan dengan batas kapasitas. Baseline bertanda membedakan kosong dari Rp0, menjaga tanggal setelah konfirmasi, dan merekam revisi sebelum histori dikomit. Proyeksi awal menjumlahkan operasional, tabungan dan total secara eksak. Implementasi `78151d0`, basis `7682445`. Lulus 210 tes native per zona, 266 tes total, 56 regresi M1/M2, Chromium, checker fixture, typecheck dan build identik dengan basis. Rollback lewat penutupan PR atau PR revert setelah merge yang disetujui. [API dan bukti](engineering/m3_1-native/README.md#sprint-02--account--baseline-engine)

## 2026-11-29 — M3.1 Native Sprint 01 · Money & Date Engine

Tambahkan primitif rupiah kanonis dan tanggal bisnis yang terisolasi pada `3c3cb7c` berbasis `847eead`. Validasi membedakan saldo belum diisi dan Rp0, memeriksa mutasi atomik, menjaga agregasi eksak, serta menentukan hari bisnis dari zona IANA. Lulus 156 tes native per zona host, 56 regresi M1/M2, Chromium, checker fixture, typecheck dan build identik dengan basis. Sprint 01 siap review dan gate lanjutan tetap berlaku. Rollback melalui penutupan PR atau PR revert setelah merge yang disetujui. [API dan hasil](engineering/m3_1-native/README.md)

## 2026-11-29 — M3.1 · Usulan gate GT2 Native

Ajukan gate unit terisolasi pada basis `8efc736`. Kontrak dan fixture mencakup review transfer diterima Rp0 dan satu debit aktual pada pembayaran utang dengan alokasi belum terkonfirmasi. Gate kompatibilitas, penyimpanan, migrasi dan rilis tetap berlaku. Bukti, blocker dan urutan kerja tercatat di kontrak dan matriks. Rollback melalui penutupan PR atau PR revert dokumentasi setelah persetujuan. [Usulan gate](docs/audit/M3_1_TECHNICAL_CONTRACT.md#usulan-amendemen-gate-m31) · [Matriks uji](docs/audit/M3_1_TEST_MATRIX.md)

## 2026-11-29 — M3.1 · Kesiapan Finance Engine

Rinci rekening ber-ID stabil, saldo awal, baseline, tanggal bisnis, koreksi berjejak dan rekonsiliasi kas berdasarkan prinsip pemilik pada `4d95fb2`. Revisi PR #16 membatasi 50 rekening aktif, memisahkan uji kapasitas arsip, dan menambah pilihan transfer aktual, sesuaikan saldo atau sembunyikan rekening. **Sesuaikan saldo** memakai satu alur untuk saldo awal dan berjalan. Kebijakan transfer diterima Rp0 dan alokasi pembayaran utang yang belum diketahui masih terbuka saat merge PR #16. Fixture, 56 tes lab, 53 regresi M1 terpisah, typecheck, build dan regresi Chromium lulus. Gate artefak dan runtime legacy serta otorisasi implementasi tetap terbuka. Rollback lewat penutupan PR atau PR revert dokumentasi. [Review pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/16#issuecomment-7254966539) · [Kontrak](docs/audit/M3_1_TECHNICAL_CONTRACT.md) · [Hasil verifikasi](docs/audit/M3_1_TEST_MATRIX.md)

## 2026-11-29 — M3.0 · Audit legacy dan persiapan Core Finance

Catat status paritas F01–F16, sisa audit M0, gap engine M1, keputusan pemilik K01–K09 dan kriteria penerimaan M3.1–M3.6 berdasarkan v0.2.2 (merge PR #13, `a5de127`). Sintaks scaffold legacy diperiksa. Source, template dan manifest absen sehingga hash belum dapat dicocokkan ulang, fixture legacy belum dapat dijalankan ulang, dan validasi runtime masih terbuka. Review mencakup dokumentasi dan kontrak usulan. Rollback lewat penutupan PR atau PR revert dokumentasi. [Audit dan kriteria penerimaan](docs/audit/M3_0_CORE_FINANCE.md)

## 2026-11-29 — Lab v0.2.2 · Usability & Safari Fix

Nominal transaksi dan biaya memakai pemisah ribuan otomatis melalui `CurrencyInput`. Validasi tetap menerima nominal rupiah bulat dengan keyboard numerik. Lebar kontrol tanggal native mengikuti kolom Catat, dan sheet menjaga kontrol fokus terlihat saat visual viewport menyusut. Rilis menunggu review pemilik dan verifikasi iPhone fisik. [Bukti dan checklist](docs/V0_2_2_VERIFIKASI.md)

## 2026-11-29 — Lab v0.2.1 · Contrast-led Minimalism

Tajamkan fokus estimasi harian, pisahkan saldo rekening dari rencana alokasi, kelompokkan transaksi HP berdasarkan tanggal, dan buka Catat langsung pada nominal. Grafik menampilkan skala dan detail yang bisa dipilih. Navigasi, tombol, drawer, grafik, angka, proses, dan sukses memiliki motion yang mengikuti preferensi perangkat. Lulus 56 tes, 53 regresi M1 terpisah, 18 kombinasi viewport dan tema, serta empat skenario motion Chromium. Pemilik menerima penyempurnaan lab setelah 8/8 cek live. Tindak lanjut mencakup pemisah ribuan dan overlap tanggal pada Safari. [Verifikasi dan rollback](docs/M2_9_VERIFIKASI.md) · [QC pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/12#issuecomment-7252892006)

## 2026-11-29 — Lab v0.2.0 · M2

Shell Ledger dan navigasi responsif, token Sage & Ink, tema terang/gelap/sistem, Google Sans Flex, serta Solar lokal. Dashboard dummy, quick entry tiga jenis, keadaan feedback, panduan in-app, dan lisensi tersedia. Quick entry mengonfirmasi penyimpanan browser per tab. Diagnostik M1 dibuka dari menu atau `?diagnostik=m1`. Instalasi, build, 56 tes, dan 18 kombinasi viewport-tema diverifikasi. Versi ini disiapkan di branch review. [Bukti dan screenshot](docs/M2_VERIFIKASI.md)

## 2026-11-28 — GitHub documentation baseline
Created planning documentation, architecture candidate, wishlist, visual direction, user guide specification, roadmap and progress tracker. GitHub read/write verified on docs/gt2-foundation (README commit 23b1764). No application code changes, deployments or live app tests. Review required before merge.

## 2026-11-28 — Infrastructure setup handover
PR #1 merged (c202d25). Google MFA/project/APIs/OAuth client/minimal scope/three test users and Cloudflare repository authorization verified. Added infrastructure details and engineering start guide. Cloudflare build form not saved, no deployment or live OAuth tests. Documentation-only PR; no application code or finance data changes.

## 2026-11-28 — Audit legacy M0

Mengaudit kandidat v1.3.2 dan PNG terhadap main pada `14397bf4b45968c6aebf3dae8dc678930dc4a426` dalam branch `docs/m0-legacy-audit`. Menambahkan inventaris fitur dan kaitan wishlist, skema/formula, risiko, kajian UI, daftar keputusan, rencana regresi dan migrasi, serta skrip pemeriksaan dengan fixture dummy. Delapan pemeriksaan baseline lulus dan empat observasi penyimpangan dikonfirmasi. Lihat [audit M0](docs/audit/LEGACY_AUDIT.md) untuk temuan, batas pengujian, dan hasil. Status M0 dalam review.

## 2026-11-28 — Owner review baseline dan prinsip finansial

Pemilik mengonfirmasi v1.3.2 Patch Hapus Utang dan template asli; master tidak di-deploy dan pengujian menggunakan duplikat. Pemeriksaan statis template arsip tercatat di komentar PR #3. Prinsip D02 disetujui: satu Finance Engine, transfer internal bukan income/expense, biaya transfer aktual tetap expense, saldo minus apa adanya, konflik ID ditolak, validasi dan count konsisten, koreksi dan baseline berjejak. Workflow rekonsiliasi saldo terpisah masih usulan detail. Tidak ada pengujian baru, coding aplikasi, perubahan spreadsheet, merge atau deployment. M0 masih review; M1 belum diotorisasi.

## 2026-11-28 — POC teknis M1

Mulai M1 dari merge PR #3 `ea072be` atas persetujuan implementasi dummy oleh pemilik. Tambahkan React, TypeScript, Vite, lockfile, layar diagnostik dan panduan di aplikasi, GIS `drive.file`, adapter Drive/Sheets dan engine finansial dummy. Tambahkan uji unit dan integrasi dengan mock serta checklist uji live dua akun. Catat hasil lokal, sisa pekerjaan M0, instruksi Cloudflare Pages untuk pemilik dan rollback. Deployment, OAuth/Sheets live, migrasi dan billing tetap di luar hasil verifikasi ini. [Panduan M1](docs/M1_POC.md) · [Bukti](docs/M1_VERIFIKASI.md)

## 2026-11-28 — M1 v0.1.0 live dan patch v0.1.1

Pemilik melaporkan deployment awal dari merge PR #4 `219f826`, OAuth dengan consent per-file, simpan-baca dan retry tiga transaksi File A, penolakan akses silang A/B, dan pemulihan File A setelah disconnect, reload dan reotorisasi. Isi File B masih perlu dicocokkan. [Uji live](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/4#issuecomment-7242251914) · [Reconnect](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/4#issuecomment-7242276286)

Patch v0.1.1 menerima ID atau URL Google Sheets yang tervalidasi dan menampilkan versi aplikasi. Jalur data tetap memakai ID, penanda file dan pemeriksaan pemilik yang sama. Typecheck, build dan 53 tes lulus, termasuk pembacaan fixture lama via ID dan URL serta retry tanpa menambah transaksi. Deployment kedua dan persistence File A/B menunggu persetujuan serta uji pemilik. [Checklist](docs/M1_POC.md#checklist-deployment-kedua-dan-persistence) · [Bukti](docs/M1_VERIFIKASI.md)

## 2026-11-29 — Checkpoint penerimaan M1

PR #5 sudah merged pada `57e25cb`. Cloudflare auto-deploy v0.1.1 berhasil. Kedua file lama terbaca dengan agregat konsisten; pemilik melaporkan URL lengkap, Owner/Restricted, dua tab, konflik ID dan uji izin/expiry/revoke lulus. Screenshot billing dan kuota aktual mengonfirmasi konfigurasi tanpa billing wajib pada lab. Gate POC direkomendasikan diterima setelah review pemilik; regresi dan sisa M0 tetap terbuka. [Bukti dan keterbatasan](docs/M1_VERIFIKASI.md#29-november-2026--live-acceptance-checkpoint-v011). Dokumentasi saja, tidak ada kode aplikasi, pengujian ulang, deployment atau perubahan billing. M2 siap diskusi, belum diotorisasi implementasi.

## 2026-11-29 — M2 visual direction

PR #6 merged pada `e659007`; M1 diterima untuk lingkup POC dengan sisa regresi dan M0 tetap terbuka. Pemilik menyetujui Sage & Ink / Calm Financial Confidence sebagai arah visual dan emosional. Ledger tetap acuan layout. Catat palet kandidat, prinsip komunikasi berdasarkan data dan usulan information architecture di [DESIGN.md](docs/DESIGN.md). IA dan token final belum disetujui; tidak ada coding aplikasi, deployment, atau perubahan kontrak data/OAuth. Tracker Excel belum diperbarui.

## 2026-11-29 — M2 working specification / launch-first

Owner approved soft feedback states and launch-first prioritization; no endless UI polishing. DESIGN.md records the working IA/dashboard, Solar license requirements, status triggers/recovery, responsive/theme/motion foundations and M2 acceptance criteria. Token refinements remain backlog unless usability/accessibility blockers. Documentation only; no installed assets, test rerun, code, deployment or release. Existing M1 and legacy preserved. Next: owner authorizes one M2 Codex task; review evidence before any app merge. Excel tracker not updated.

## 2026-11-29 — M2 v0.2.0 live acceptance

PR #9 merged dengan izin pemilik pada `2fc8a18`. Screenshot browser pemilik memperlihatkan v0.2.0; enam pengujian smoke live dilaporkan lulus. Terima fondasi lab M2 dengan sisa QA perangkat dan regresi sebagaimana [checkpoint](docs/M2_VERIFIKASI.md#29-november-2026--live-acceptance-checkpoint). M3 masuk persiapan audit/kontrak; M0 masih memiliki pekerjaan terbuka. Dokumentasi saja, tanpa pengujian ulang independen, kode, skema, deployment atau billing baru. Excel tracker belum diperbarui.

## 2026-11-29 — v0.2.1 refinement brief

Owner approves hierarchy-first Contrast-led Minimalism refinement: 60–30–10 neutral ivory/ink and selective sage; distinct light/dark contrast; transaction readability; amount-first entry; chart clarity; purposeful motion including reduced motion. Record scope and acceptance in docs/DESIGN.md M2.9. M2 lab gate remains accepted; M3/M4 model work deferred to its milestone. Documentation only; no implementation, test rerun, dependency change, deployment or new migration. Tracker Excel not updated.

## 2026-11-29 — Approved Core Finance principles
Consolidated K01–K09 owner approvals and UX clarifications in docs/audit/APPROVED_FINANCE_CONTRACTS.md. Documentation only; no runtime changes or new test execution. Technical contracts and artifact/runtime validation remain open.
