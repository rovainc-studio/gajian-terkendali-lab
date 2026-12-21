# Handover GT2 · Sprint 05 Paket A+B

Mulai dari [Owner Hub](GT2-OWNER-HUB.html) dan [checkpoint Sprint 05](docs/GT2_RELEASE_CRITICAL_PATH.md). Aplikasi `598246d` masuk lewat PR #146 pada `c12bb0c`. Konfirmasi deployment yang dilaporkan owner di Pages sebelum tindakan. [Serah terima tanpa AI](docs/owner/MAINTENANCE_HANDOVER.md). Bagian lama berikut adalah arsip per tanggal, termasuk target rollback saat itu.

## Sprint 04 GT2 · Feature Freeze 17 Desember 2026

Customer Alpha aktif pada `3eb98a39` dengan aplikasi `66bbaa3`. PR #143 masuk `main` pada `ec4e7ee`. Postflight lulus dan Feature Freeze berlaku. Rollback utama adalah `0f50b8d6`, dengan paket recovery `159b235` tetap tersedia. Checkout publik tetap tertutup. Handoff komersial menargetkan maksimal lima pembeli melalui undangan, dengan satu acceptance dan keputusan owner sebelum melanjutkan gelombang. [Checklist keputusan](docs/GT2_FINAL_LAUNCH_CHECKLIST.md) [Bukti rilis](docs/GT2_RELEASE_CRITICAL_PATH.md#gt2-sprint-04--feature-freeze) · [Commercial Release Readiness Report](docs/GT2_COMMERCIAL_RELEASE_READINESS.md)

## Sprint 03 GT2 · Rilis terkontrol 17 Desember 2026

Customer Alpha Aktif pada `0f50b8d6-aaf7-4329-81f7-750918fda18b` dengan aplikasi `a62aa3a`. QC Safari iPhone owner PASS dan satu Direct Upload lulus postflight. Rollback utama adalah `ec857ad8` (`02440a3`); paket recovery `159b235` tetap tersedia. Sprint 04 berjalan pada branch terpisah dan memerlukan otorisasi deployment sendiri. [Bukti rilis](docs/GT2_RELEASE_CRITICAL_PATH.md#gt2-sprint-03--customer-onboarding--help)

## Sprint 02 GT2 · Rilis terkontrol 16 Desember 2026

Customer Alpha aktif pada deployment `ec857ad8-3297-4fce-a381-5c42bcae576d` dari head `02440a3`. Owner meluluskan alur kategori dan desain Catat final pada Safari iPhone fisik. PR #139 masuk `main` pada `e741ff0`. Direct Upload satu kali lulus postflight tanpa checkout ulang dan dengan biaya infrastruktur tambahan Rp0. Untuk pemulihan jurnal yang sudah memakai `Draft.budgetGroup`, gunakan paket kompatibel `159b235`. [Bukti rilis dan checksum](docs/GT2_SPRINT_02_JOURNAL_COMPATIBILITY.md#rilis-produksi--16-desember-2026)

## GT2 Early Access · Release closure 15 Desember 2026

Saat penutupan Early Access, Customer Alpha menjalankan `a20884a` pada deployment `be109284-97f5-4c34-8e64-62b49c4dc67b`. Fulfillment otomatis Lynk aktif dengan satu trigger Apps Script tiap 10 menit dan hanya memproses order setelah cutoff rollout. Acceptance aktual otomatis membuktikan satu payment proof, satu penerbitan, satu email, dan entitlement `paid` setelah aktivasi. Deployment `dd4159b8` adalah baseline manual historis. [Bukti release, backlog, dan fallback](docs/GT2_RELEASE_CRITICAL_PATH.md#gt2-early-access--baseline-operasional)

## Keputusan pemilik

- GT 1.x tetap live. Baseline yang dikonfirmasi pemilik adalah v1.3.2 Patch Hapus Utang dan template asli. Gunakan data dummy baru untuk M1. Master dan duplikat 1.x berada di luar lingkup.
- M0 disetujui sebagai dokumentasi audit dan PR #3 sudah di-merge pada `ea072be2a89bd0a96da81a33f9fd48ef804133a9`. Pemilik mengizinkan implementasi POC dummy dalam instruksi M1. Deployment, migrasi produksi serta pengaktifan billing memerlukan persetujuan terpisah. [Review pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/3#issuecomment-7241209111)
- Target Rp0 dan file Google Sheets milik pengguna. Prinsip D02 meliputi satu engine finansial, mutasi internal netral terhadap arus eksternal, biaya aktual sebagai pengeluaran, saldo negatif apa adanya, konflik ID ditolak, serta koreksi berjejak. Rincian rekonsiliasi saldo, utang historis dan kasus tepi masih terbuka.
- Arah visual tetap permukaan solid yang ringkas dengan tampilan terang/gelap dan aksesibilitas. Arah aksen Sage & Ink / Calm Financial Confidence disetujui pada 29 November; token detail dan kepatuhan distribusi aset masih perlu review. Panduan pengguna in-app wajib. Issue #41 membekukan implementasi tambahan wishlist selama tahap kesiapan beta.

## M0 — Sisa audit

Bukti sebelumnya meliputi delapan pemeriksaan baseline dan empat observasi penyimpangan dari fixture Node, inspeksi statis template XLSX arsip dan konfirmasi pemilik. Validasi runtime Google Sheets dan Apps Script, formula hasil konversi, tab runtime, fingerprint deployment, manifest, scopes, trigger, locale, zona waktu, dan konfigurasi sharing masih tertunda. Lampiran ZIP, source legacy, PNG dan `AUDIT_INPUT.md` yang dirujuk tidak tersedia di checkout ini. Audit artefak yang dapat diulang, pemeriksaan sanitasi/hak pakai sebelum impor, dan review serta perluasan scaffold regresi M0 tetap terbuka. Scaffold di `docs/audit/legacy-checks.cjs` memerlukan `Code.gs` dan `Index.html` ber-hash sesuai laporan, sehingga M1 memakai bukti terdokumentasi dan belum menjalankan ulang skrip M0. [Audit](docs/audit/LEGACY_AUDIT.md) · [Regresi dan migrasi](docs/audit/REGRESSION_AND_MIGRATION.md) · [Keputusan D01–D08](docs/audit/DESIGN_AND_DECISIONS.md)

## M1 — v0.1.1 live; gate POC diterima

Deployment awal PR #4 `219f826`, lalu update otomatis dari PR #5 `57e25cb` berhasil pada origin lab yang sama. Dua file dummy lama terbaca dengan agregat konsisten, OAuth per-file, penolakan akses silang via ID dan pemulihan sesi teramati. Pemilik melaporkan URL lengkap, Owner/Restricted kedua file, dua tab tanpa duplikasi, konflik ID, denied consent, expiry dan revoke lulus. Patch mencatat 53 tes otomatis lulus menurut Codex. Screenshot billing/kuota: Workers Free, tanpa metode pembayaran, Google Cloud tanpa linked billing, kuota API tidak mendekati batas. [Rincian bukti dan batas](docs/M1_VERIFIKASI.md#29-november-2026--live-acceptance-checkpoint-v011).

Gate M1 diterima untuk lingkup dummy melalui merge PR #6 e659007 oleh pemilik; lihat komentar transisi M2 pada PR tersebut. Tetap catat regresi silang URL dua arah dan pembandingan raw row, detail log tes manual, serta kapasitas dan kebijakan produksi. Tidak ada persetujuan migrasi, perubahan skema, billing atau rilis publik. M0 tetap memiliki sisa audit. Rollback aplikasi melalui deployment lab v0.1.0 pada `219f826` bila masih tersedia atau PR revert yang disetujui; file dummy tetap di Drive pemilik.

## M2 — Lab v0.2.0 live; gate design foundation diterima

Branch `engineering/m2-responsive-shell` berbasis `main` `34dc2a7` (PR #7 dan #8). Shell Ledger, token Sage & Ink, tema terang/gelap/sistem, dashboard, pencarian, quick entry dummy, panduan, dan lisensi tersedia. Pengeluaran dan biaya aktual dihitung oleh Finance Engine M1. Catatan demo disimpan per tab dan keberhasilan baru ditampilkan setelah baca balik. Diagnostik M1 tersedia melalui menu dan `?diagnostik=m1`.

Instalasi, typecheck, build, 56 tes otomatis, 53 regresi M1, dan 18 kombinasi viewport-tema lulus. Enam screenshot dan hasil interaksi Chromium disertakan. Uji perangkat fisik, pengujian ulang Google live, dan sisa audit M0 tetap tercatat. PR #9 merged dengan persetujuan pemilik pada `2fc8a18`; screenshot pemilik mengonfirmasi v0.2.0 tayang. Pemilik melaporkan enam uji live lulus (desktop, HP tanpa overflow, tema, tiga jenis transaksi demo, proses/sukses/gagal, buka ulang file dummy M1). Gate M2 diterima untuk fondasi lab. Tablet fisik, Safari/iOS, detail keyboard/safe-area, aksesibilitas perangkat, pending/conflict live dan regresi M1 menyeluruh belum terverifikasi. Pengujian Codex tidak dijalankan ulang secara independen. Merge/deployment berikutnya tetap memerlukan persetujuan pemilik. Sebelum merge, rollback dengan menutup PR. Setelah merge, gunakan PR revert dan persetujuan terpisah untuk deployment rollback. [Bukti, batas uji, dan rollback](docs/M2_VERIFIKASI.md)

## Aturan kontinuitas

Perbarui PROGRESS.csv, CHANGELOG.md dan HANDOVER.md setiap milestone dengan commit, bukti, blocker, keputusan, rollback dan tindakan berikutnya. Pertahankan wishlist dan fitur legacy yang masih berlaku.

## M3.0 — Audit legacy dan persiapan Core Finance

Dokumentasi M3.0 berbasis main v0.2.2 (merge PR #13, `a5de127`). [Audit M3.0](docs/audit/M3_0_CORE_FINANCE.md) memetakan F01–F16, mencatat sisa audit M0 dan gap M1, serta mengusulkan kontrak K01–K09 dan kriteria penerimaan M3.1–M3.6. Scaffold regresi legacy tersedia dan sintaksnya lulus pemeriksaan Node. Eksekusi ulang, pencocokan hash dan audit runtime tertunda karena source legacy, template bersih dan manifest belum tersedia. Hash yang dicatat adalah referensi dari M0. Typecheck, build dan 56 tes otomatis lab lulus dalam verifikasi dokumentasi M3.0.

Pemilik meninjau kontrak, menyediakan artefak yang disanitasi dan menyepakati fixture serta bukti runtime dummy sebelum implementasi tahap terkait. M3.0 terbatas pada dokumentasi. Design system dan CurrencyInput v0.2.2 menjadi baseline; quick theme toggle sun/moon dan investigasi tanggal Safari iOS fisik tetap backlog. [Wishlist](docs/WISHLIST.md) · [Checklist iPhone](docs/V0_2_2_VERIFIKASI.md#checklist-safari-di-iphone-fisik)

Sebelum merge, rollback dengan menutup PR. Sesudah merge, gunakan PR revert dokumentasi dengan persetujuan pemilik. Pesan merge aktual memakai `[CF-Pages-Skip]` untuk melewati deployment Pages. [Aturan infrastruktur](docs/INFRASTRUCTURE.md#cost-quota-and-build-checkpoint--29-november-2026)

## v0.2.1 — Contrast-led Minimalism

Implementasi M2.9 (`2662701`) berbasis merge PR #11 (`71e7de9`) pada cabang `ui/v0.2.1-contrast-led-minimalism`. Ringkasan menonjolkan estimasi harian dan membedakan saldo rekening, arus eksternal, serta rencana alokasi. Catat dimulai dari nominal. Daftar HP dikelompokkan menurut tanggal dan grafik dapat dipilih. Motion normal serta reduced motion tercakup dalam tes Chromium. Finance Engine, diagnostik M1, OAuth, kontrak Sheets dan skema data sama dengan basis.

Typecheck, build, 56 tes, 53 regresi M1 terpisah, 18 kombinasi viewport-tema dan empat skenario motion lulus. PR #12 di-merge pada `1893a43`. Pemilik menerima penyempurnaan visual setelah melaporkan 8/8 cek live lulus, termasuk keyboard numerik di iPhone dan buka ulang spreadsheet dummy M1. Pemilik melaporkan overlap tanggal Safari berulang dan meminta pemisah ribuan otomatis. Validasi Safari perangkat secara menyeluruh, aksesibilitas perangkat dan regresi Google live penuh masih terbuka. [Bukti dan cara uji ulang](docs/M2_9_VERIFIKASI.md) · [QC pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/12#issuecomment-7252892006)

## v0.2.2 — Usability & Safari Fix

Implementasi `69e8129` pada cabang `fix/v0.2.2-usability-safari` berbasis merge PR #12 (`1893a43`). Catat memakai `CurrencyInput` untuk nominal dan biaya aktual, dengan pemisah ribuan saat mengetik dan nilai digit di draf. Lebar tanggal native dibatasi oleh kolom dan sheet menggulir ke kontrol fokus ketika visual viewport menyusut. Bukti otomatis, batas Safari, dan checklist iPhone ada di [verifikasi v0.2.2](docs/V0_2_2_VERIFIKASI.md).

PR #13 di-merge pada `a5de127`. Checklist iPhone dan regresi Google live penuh tetap terbuka; status deployment v0.2.2 belum diverifikasi di M3.0. Sebelum merge, rollback dengan menutup PR. Sesudah rilis yang disetujui, pemulihan memakai PR revert atau deployment lab v0.2.1 yang disetujui pemilik. Dropdown filter serta kategori granular/kustom masuk M3. Paritas inti anggaran dan utang masuk M3 dan fitur perencanaan lanjutan masuk M5.

## M3.1 — Kesiapan Finance Engine

Pemilik menyetujui 42 prinsip K01–K09 serta arah teknis D31 dengan revisi di PR #16. Branch `docs/m3-1-finance-engine-readiness` berbasis `main` `4d95fb2`. Batas sementara 50 berlaku pada rekening aktif, termasuk yang disembunyikan. Arsip memerlukan saldo aktual tercatat Rp0, mempertahankan ID dan histori, dan diuji kapasitasnya terpisah. Pengguna bisa mencatat transfer aktual, memilih **Sesuaikan saldo**, atau menyembunyikan rekening dengan saldo dan kewajiban tetap diperhitungkan. Satu alur **Sesuaikan saldo** menangani perubahan saldo awal dan saldo berjalan dengan pratinjau sesuai konteks serta simpan terkonfirmasi. [Prinsip disetujui](docs/audit/APPROVED_FINANCE_CONTRACTS.md) · [Review pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/16#issuecomment-7254966539) · [Kontrak M3.1](docs/audit/M3_1_TECHNICAL_CONTRACT.md)

Verifikasi ulang lulus untuk fixture kas, uang, tanggal, kapasitas, arsip dan penyesuaian, serta 56 tes lab, 53 regresi M1 terpisah, typecheck, build dan 18 kombinasi viewport/tema Chromium. Kapasitas arsip yang didukung di runtime masih terbuka. Scaffold M0 lulus cek sintaks. Source, template dan manifest legacy belum ditemukan di workspace dan cabang repo yang diperiksa. Hash, replay legacy, runtime dummy dan paritas masih belum terverifikasi. Merge PR #16 tercatat pada `8efc736`. Pemilik kemudian menyetujui review wajib untuk transfer diterima Rp0 eksplisit dan pencatatan sekali atas pembayaran utang aktual dengan alokasi belum terkonfirmasi. Pemilik kemudian menyetujui amendemen gate GT2 Native pada PR #17 dan mengotorisasi implementasi terisolasi yang dicatat pada Sprint 01 di bawah. [Keputusan pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/16#issuecomment-7255134945) · [Usulan gate dan tugas coding](docs/audit/M3_1_TECHNICAL_CONTRACT.md#usulan-amendemen-gate-m31) [Matriks dan bukti](docs/audit/M3_1_TEST_MATRIX.md)

Safari date field pada iPhone fisik dan animated sun/moon quick theme toggle tetap backlog. Sebelum merge, rollback dengan menutup PR. Setelah merge yang disetujui, gunakan PR revert dokumentasi. Pesan merge aktual memakai `[CF-Pages-Skip]`. [Checklist iPhone](docs/V0_2_2_VERIFIKASI.md#checklist-safari-di-iphone-fisik) · [Wishlist](docs/WISHLIST.md)

## M3.1 Native Sprint 01 — Money & Date Engine

Implementasi `3c3cb7c` di cabang `engineering/m3-1-native-money-date` berbasis `main` `847eead` (merge PR #17). Modul TypeScript menyediakan rupiah kanonis bertanda, batas mutasi atomik, agregasi eksak, pembulatan rasional eksplisit, tanggal Gregorian, konversi IANA, aritmetika hari kalender, serta cakupan baseline. [Persetujuan pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/17#issuecomment-7255293091) · [API, contoh dan bukti uji](engineering/m3_1-native/README.md)

Lulus 156 tes native di masing-masing zona UTC dan America/Los_Angeles, 56 regresi unit M1/M2, regresi Chromium, serta checker fixture di kedua zona. Typecheck mencakup semua modul dan tes native. Build lokal identik byte demi byte dengan build dari `847eead`.

PR #18 di-merge pada `7682445`. Pemilik mengotorisasi Sprint 02 dengan data sintetis. Gate legacy, integrasi, penyimpanan, migrasi dan rilis tetap berlaku. Sebelum merge, rollback dengan menutup PR. Jika kelak sudah di-merge dengan persetujuan pemilik, buka PR revert untuk seluruh perubahan Sprint 01 dan gunakan `[CF-Pages-Skip]` pada pesan commit merge aktual. [Aturan Pages](docs/INFRASTRUCTURE.md#cost-quota-and-build-checkpoint--29-november-2026)

## M3.1 Native Sprint 02 — Account & Baseline Engine

Implementasi `78151d0` di cabang `m3-1-native-sprint-02` berbasis `main` `7682445` (merge PR #18). Registry memakai ID permanen, label ternormalisasi, riwayat efektif, batas 50 akun aktif termasuk tersembunyi, serta arsip dan pemulihan berdasarkan bukti saldo. Baseline membedakan draf kosong dari konfirmasi Rp0, menyimpan revisi saldo berjejak sebelum histori, dan memproyeksikan posisi awal terpisah untuk operasional, tabungan dan total. [Otorisasi pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/18#issuecomment-7255484234) · [API, contoh kontrak dan bukti](engineering/m3_1-native/README.md#sprint-02--account--baseline-engine)

Lulus 210 tes native pada masing-masing zona UTC dan America/Los_Angeles, 266 tes unit total, 56 regresi M1/M2, regresi Chromium, checker fixture kedua zona, typecheck dan build. Direktori `dist` identik byte demi byte dengan build basis. Dataset 0, 50 dan 1.000 arsip adalah bukti sintetis. Kapasitas arsip runtime dan seluruh gate kompatibilitas legacy, integrasi, penyimpanan, migrasi dan rilis masih terbuka.

Sprint 03 wajib memproyeksikan saldo ledger secara independen pada akhir hari sebelum setiap arsip historis dan memeriksanya terhadap bukti Rp0, termasuk setelah koreksi mundur dan untuk rekening yang kemudian dipulihkan. [Persyaratan Sprint 03](engineering/m3_1-native/README.md#persyaratan-sprint-03-untuk-batas-arsip)

PR #19 di-merge pada `43c1e5a` dan pemilik mengotorisasi Ledger dengan data sintetis. Rollback Sprint 02 melalui PR revert dengan persetujuan pemilik. Gunakan `[CF-Pages-Skip]` pada pesan commit merge aktual. [Otorisasi Sprint 03](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/19#issuecomment-7255964210) · [Aturan Pages](docs/INFRASTRUCTURE.md#cost-quota-and-build-checkpoint--29-november-2026)

## M3.1 Native Sprint 03 — Ledger Projection Engine

Cabang `m3-1-native-sprint-03` berbasis `main` `43c1e5a`. Engine memakai posting per rekening dan persamaan arus kas independen, mengagregasi rupiah dengan `BigInt` sebelum memeriksa batas harian, serta membedakan cakupan kas dan klasifikasi. Setiap batas arsip historis diperiksa dari saldo hasil ledger, termasuk setelah pembatalan dan perubahan bertanggal mundur. Batas prabaseline tetap tercatat belum terverifikasi. [API dan invariant](engineering/m3_1-native/README.md#sprint-03--ledger-projection-engine)

Revisi PR #20 menyatukan validasi bukti pembukaan dan mewajibkan histori lengkap untuk revisi saldo awal. Histori parsial menahan angka, sedangkan pengunci yang bertentangan atau revisi sesudah versi pengunci membuat snapshot invalid. [PR #20](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/20)

Lulus 298 tes native di masing-masing zona UTC dan America/Los_Angeles, 354 tes unit total, 56 regresi M1/M2 terpisah, regresi Chromium, checker fixture di kedua zona, typecheck dan build. Keempat belas berkas `dist` identik byte demi byte dengan basis. Mutasi dan replay audit penyesuaian menunggu Sprint 04. Gate legacy, integrasi, penyimpanan, migrasi dan rilis tetap berlaku. [Log verifikasi](engineering/m3_1-native/sprint-03-verification.txt)

Sebelum merge, rollback dengan menutup PR. Jika kelak sudah di-merge, gunakan PR revert atas seluruh perubahan Sprint 03 setelah persetujuan pemilik. Gunakan `[CF-Pages-Skip]` pada pesan commit merge aktual. [Aturan Pages](docs/INFRASTRUCTURE.md#cost-quota-and-build-checkpoint--29-november-2026)

## M3.1 Native Sprint 04 — Adjustment & Audit Engine

Implementasi `617c96b` di cabang `gt2/m3-1-native-sprint-04-adjustment-audit` berbasis merge PR #20 `bcde8ae`. Sprint menyediakan pratinjau **Sesuaikan saldo**, revisi saldo awal sebelum histori, rekonsiliasi bertanggal dengan delta tetap, koreksi dan pembatalan berjejak, serta konfirmasi dan revisi alokasi pembayaran utang. Setiap kandidat memakai histori lengkap eksplisit dan melewati proyeksi serta rekonsiliasi independen. ID operasi dan versi logis menjaga replay in-memory. [Otorisasi pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/20#issuecomment-7256922762) · [Draft PR #21](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/21) · [API](engineering/m3_1-native/README.md#sprint-04--adjustment--audit-engine)

Lulus 321 tes native pada masing-masing zona UTC dan America/Los_Angeles, 377 tes total, 56 regresi M1/M2 terpisah, oracle independen di kedua zona, Chromium, typecheck dan build. Keempat belas berkas `dist` identik byte demi byte dengan build basis. Bukti hanya mencakup engine sintetis dan regresi aplikasi yang sudah ada. Gate legacy, integrasi, penyimpanan, kapasitas runtime, migrasi, dan rilis tetap berlaku. [Log verifikasi](engineering/m3_1-native/sprint-04-verification.txt) · [Matriks M3.1 Native](docs/audit/M3_1_TEST_MATRIX.md#penerimaan-terkonsolidasi-m31-native)

Sebelum merge, rollback dengan menutup PR. Jika kelak merge disetujui, rollback melalui satu PR revert atas seluruh perubahan Sprint 04. Gunakan `[CF-Pages-Skip]` pada pesan commit merge aktual sesuai aturan Pages. [Aturan Pages](docs/INFRASTRUCTURE.md#cost-quota-and-build-checkpoint--29-november-2026)

## GT2 v0.3.0 — Native Finance Preview

Implementasi `0c75f29` pada cabang `native-finance-preview-v0.3.0` berbasis merge PR #22 `b9d6a55`. Jalankan `npm ci` dan `npm run dev:native`, lalu buka `http://127.0.0.1:5173/native-preview.html`. Setup, saldo terkonfirmasi, transaksi, penyesuaian dan audit memakai Native Finance Engine dengan state sintetis dalam memori. [Otorisasi pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/22#issuecomment-7257296565)

Typecheck, 395 tes Vitest, delapan kombinasi Chromium dan regresi M1/M2 lulus. Keempat belas berkas `dist` identik dengan basis. Safari iPhone fisik dan regresi Google live belum diuji pada tahap ini. Kelengkapan replay audit independen tetap menjadi gate penyimpanan persisten. Review implementasi di PR dan rollback sebelum merge dengan menutupnya. [Checklist, hasil, screenshot, dan batas](docs/NATIVE_PREVIEW_VERIFIKASI.md)

## GT2 v0.3.0 — Sandbox Online

Build statis `npm run build:sandbox` menghasilkan `dist-sandbox/` untuk QA iPhone setelah persetujuan deployment. Preview lokal tetap opt-in, dan 14 berkas `dist/` identik dengan basis `5632fc0`. [Verifikasi P0, manifest dan cara membuat ZIP](docs/SANDBOX_ONLINE_VERIFIKASI.md)

## GT2 Native Sandbox v0.3.1 — Kelola rekening

Draft Issue #26 pada basis `dfc8978`. Pembukaan memakai tanggal bisnis setelah baseline dengan saldo Rp0. Rename dan visibilitas menjaga ID, saldo dan histori. [Pengujian, risiko dan rollback](docs/NATIVE_SANDBOX_031_VERIFIKASI.md)

## GT2 Native Sandbox v0.3.2 — Transaction Experience

Draft di atas `cf0c54d` memperbaiki input nominal dan menambah metadata kategori/catatan serta Riwayat di sandbox sintetis. [Amendemen, pengujian dan rollback](docs/NATIVE_SANDBOX_032_VERIFIKASI.md)

## GT2 v0.4.0 — Private Alpha tahap A

Draft Issue #29 berbasis `9149146`. Pemilik melaporkan Safari iPhone sandbox v0.3.2 lulus 11/11 smoke check. Bukti ini laporan pemilik. QC header/hash live dan ID deployment masih terbuka. Overlap tanggal dan tata letak filter ditunda. [QC pemilik PR #28](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/28#issuecomment-7286048203)

Tahap A menyediakan K05, bukti kelengkapan, round-trip dan recovery dengan penyimpanan mock in-memory. Review usulan schema, trust boundary bukti kepala tahan lama dan penanganan penulis bersaing sebelum menyetujui tahap B dummy. Tahap C memerlukan bukti B dan izin origin/OAuth/deployment terpisah. [Rencana, batas, dan log](docs/PRIVATE_ALPHA_STAGE_A.md)

## GT2 v0.4.0 — Private Alpha tahap B

Draft berbasis `bc5cefd` menyiapkan preflight Drive/Sheets baca-saja, layout native-only, perencana batch dan harness konflik dua perangkat. Guard metadata menahan batch yang bertabrakan dalam simulasi. Jika guard dihapus, batch usang bisa masuk dan witness independen harus menahannya. Tahap B dummy aktual menunggu izin dan persetujuan rancangan witness. [Implementasi, bukti dan uji dummy](docs/PRIVATE_ALPHA_STAGE_B.md)

## GT2 Private Alpha — layout incremental

Basis `7b9516f`. Layout 2 menyimpan genesa dan satu intent per mutasi. Harness lokal mencakup guard permanen, konflik dua sesi, checkpoint, backup, recovery dan uji 100–10.000 mutasi. Persetujuan layout serta batas kepercayaan alpha owner-only tetap satu keputusan. [Bukti dan syarat uji dummy](docs/PRIVATE_ALPHA_INCREMENTAL.md)

## GT2 Private Alpha Connected

Basis `2406387`. Harness dummy opt-in di origin M1 localhost dengan transport layout 2 dan CAS checkpoint IndexedDB. Uji Sheets aktual memerlukan pop-up akun uji pemilik. [Satu urutan uji owner dan hasil lokal](docs/PRIVATE_ALPHA_CONNECTED.md)

## GT2 Connected Native UI

Basis `d65634c`. UI Native memakai preset sintetis dengan commit layout 2 dan pembacaan terverifikasi. Diagnostik menjalankan satu rangkaian dummy terpisah. Verifikasi Sheets aktual memerlukan alur owner dengan akun uji M1. [Runbook dan hasil](docs/PRIVATE_ALPHA_CONNECTED.md)

## GT2 Private Alpha Connected Online

Basis `92ca969`. Build `dist-alpha` dan ZIP terpisah untuk review. Persiapan mencakup usulan Access pada apex serta alias, origin M1 yang pasti dan rollback. Proyek dan runtime hosted menunggu persetujuan owner. [Build, bukti dan panduan](docs/PRIVATE_ALPHA_CONNECTED_ONLINE.md)

### Status hosted per 1 Desember 2026

Pemilik melaporkan Connected Alpha protected online dan diagnostik dummy 5/5. Pemeriksaan Access serta hash dan header aktual, isolasi akun, konflik dua perangkat fisik, Safari dan kategori custom masih terbuka. [Laporan pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/35#issuecomment-7313538318)

## GT2 v0.5.0 — Review UI dan K06–K07

Basis `5846101`. Jalankan `npm run dev:v050` pada loopback untuk review Ringkasan, Catat, Riwayat, Rencana, Utang, Rekening dan Pengaturan. Status kas bersumber dari Native Finance Engine. Perubahan dan pemulihan tab memakai log mock sintetis, dengan versi dan hash head dalam memori. Ketiga build lama identik terhadap basis. Aturan anggaran/rasio akhir dan perubahan schema layout Connected tetap menunggu review. Hentikan proses lokal untuk rollback. [Screenshot, hasil uji dan amendemen](docs/GT2_V050_REVIEW.md)

## GT2 v0.5.0 — Perhitungan dan persiapan Connected

PR #37 merged pada `78286a6` sebagai prototipe sintetis lokal. Tindak lanjut memperbaiki total dan konfirmasi anggaran, cakupan status cicilan, serta replay intent. Layout 3 calon hanya diuji dengan workbook dummy mock dan checkpoint terpisah. Protected Connected Alpha tetap memakai layout 2. Skema baru dan aturan percobaan menunggu satu keputusan pemilik sebelum uji Sheets. Status QC hosted dari PR #35 dan seluruh gate tetap berlaku. [Paket review dan bukti](docs/GT2_V050_CONNECTED_REVIEW.md)

## GT2 v0.5.0 — Connected layout 3 dummy

PR #38 merged pada `b5ee0bf`. Pemilik menyetujui aturan K06–K07 yang ditinjau dan tulis uji terbatas pada file dummy baru. PR #39 menghubungkan UI lokal ke layout 3 dengan OAuth M1, replay intent, checkpoint/pending IndexedDB, guard atomik, serta retry dan cadangan terverifikasi. PR #39 merged pada `ddda0f6`. Pemilik melaporkan uji Google aktual 5/5 di localhost, ledger 32/63 dan rekonsiliasi Rp0 pada 2 Desember 2026. Protected Alpha layout 2 dan tiga build lama tetap identik. Pemeriksaan hosted PR #35 tetap terbuka. [Langkah uji, screenshot, dan batas](docs/GT2_V050_CONNECTED_DUMMY.md)

## GT2 v0.5.0 — Kandidat protected HTTPS

ZIP reproducible untuk origin apex proyek `gt2-native-alpha` yang ada. Tiga build lama identik terhadap `ddda0f6`; layout 2 dan bukti lokal dilindungi oleh pemisahan marker serta origin. Paket dan uji simulasi selesai. Unggah, pemeriksaan Access aktual, dan QC hosted tetap menunggu persetujuan terpisah. [Checksum, panduan dan rollback](docs/GT2_V050_PROTECTED_CANDIDATE.md)

### Bukti hosted per 2 Desember 2026

PR #40 di-merge pada `52b09f0`. Screenshot pemilik di apex protected menunjukkan v0.5.0, lima tahap diagnostik Google Sheets dummy lulus, ledger 32/63, tiga rekening aktif, saldo awal 25 Oktober 2025, dan rekonsiliasi Rp0. Bukti ini berasal dari tampilan pemilik. Alias baru, Access apex/alias/aset langsung, status Analytics, header/hash terautentikasi, Safari fisik, isolasi akun kedua serta pairing/konflik antarperangkat fisik masih terbuka. [Bukti hosted pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/40#issuecomment-7339322237)

## GT2 v0.6.0 — Draft Issue #41

Basis `52b09f0`. Ringkasan, laporan K08, penyaringan ke Riwayat, serta Catat dan panduan contoh tersedia untuk review. Proyeksi dan CSV sintetis dibatasi ke pratinjau lokal. Bukti browser, batas cakupan dan usulan keputusan simulasi tersedia di panduan review. Rollback sebelum merge dengan menutup draft PR atau menghentikan pratinjau lokal. [Review dan verifikasi](docs/GT2_V060_REVIEW.md)

## GT2 v0.6.0 — Simulasi beli dan rencana harian

PR #42 di-merge pada `d40e049` dan menjadi basis batch lanjutan Issue #41. Pratinjau lokal membandingkan proyeksi sebelum dan sesudah satu pembelian tunai hipotetis. Perhitungan mempertahankan jadwal dengan pokok Rp0 jika sisa bunga masih ada atau belum pasti. Laporan mencatat hari pengeluaran dan kontribusi kategori yang dapat diperiksa di Riwayat. Rollback draft dengan menutup PR. Pemeriksaan hosted v0.5.0, perangkat fisik dan gate komersial di atas tetap terbuka. [Persetujuan pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/42#issuecomment-7342932965) · [Tampilan, bukti otomatis dan usulan kontrak](docs/GT2_V060_SIMULASI.md)

## GT2 v0.6.0 — Prototipe utang dan kalender finansial

PR #43 di-merge pada `9abaa9c` dan menjadi basis batch lanjutan Issue #41. Koreksi/pembatalan dan pencairan bertahap berjalan pada salinan sintetis terpisah di memori. Kalender dan target tabungan membaca jadwal, transaksi, dan anggaran yang sudah ada. Kesiapan aturan tulis, hosted, akun/perangkat dan gate komersial tetap terbuka. Rollback sebelum merge dengan menutup draft. [Tampilan, bukti otomatis dan paket keputusan](docs/GT2_V060_UTANG_KALENDER.md)

## GT2 — Feature freeze dan kesiapan Private Beta

PR #44 di-merge pada `3d4c2c6` dan menjadi basis tahap kesiapan Issue #41. Mode loopback harian memakai tanggal Asia/Jakarta, input bebas terverifikasi, setup rekening dan gajian serta pemeriksaan cadangan dengan bukti head di tab. Fixture deterministik dan Connected dummy tetap tersedia. Batas layout 3 memblokir pemakaian rutin dan pengukuran layout 2 menunjukkan kebutuhan baca terbatas. Keputusan berikutnya mencakup layout beta bersegmen, pemulihan lintas perangkat, dan kontrak utang yang masih terbuka. Bukti hosted dan gate rilis sebelumnya tetap berlaku. Rollback dengan menutup draft atau PR revert. [Keputusan, kriteria rilis, screenshot dan hasil otomatis](docs/GT2_PRIVATE_BETA_READINESS.md)

## GT2 — Layout 4 penyimpanan sintetis bersegmen

Draft PR #47 berbasis `ad83a43`. Layout 4 memakai mock Node owner-only, jurnal append-only, guard atomik per versi, snapshot terverifikasi, indeks terautentikasi dan pemulihan dengan bukti terpisah. Revisi `ac715bb` menahan pembacaan saat status simpan di tab lain berubah dan memvalidasi rantai serta ambang rotasi sebelum batch. Typecheck dan 583 tes reguler lulus. Benchmark 10.000 commit serta restore berekonsiliasi Rp0. Lima build lama identik. Pemetaan alamat ke sel fisik Sheets, witness komersial, pairing lintas perangkat dan gate hosted/migrasi masih terbuka. Review independen dan bukti head tercatat pada PR #47. Rollback kode sebelum merge cukup dengan menutup draft. [Draft PR #47](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/47) · [Desain, hasil dan gate Layout 4](docs/GT2_LAYOUT4_REVIEW.md)

## GT2 Layout 4 · Autonomous Delivery Loop

PR #47 di-merge pada `1575872` setelah review independen atas head `591e0ed`. Pratinjau sintetis privat dipublikasikan pada deployment `8955246f-c5a2-417d-a9eb-ab3ed65e1800`. Publikasi berikutnya mengikuti gate dan bukti baru. [Checkpoint publikasi](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7351566260) [Runbook review privat](docs/GT2_LAYOUT4_PRIVATE_DELIVERY.md)

## GT2 Layout 4 · Kandidat harian sintetis

PR #54 digabung pada `a53f951`. Grid emulator beralokasi tetap dan penyimpanan checkpoint IndexedDB opt-in lulus review independen. Benchmark 10.000 mutasi cocok dengan oracle kas sampai Rp0. Kandidat harian terpisah menggunakan komponen formulir Native, engine Layout 4 dan workbook loopback di memori. Cadangan arsip dan bukti dipisah. Restart workbook memerlukan arsip dan bukti tepercaya. Batas pemakaian dan prosedur uji ada di panduan lokal. [Bukti PR #54](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/54#issuecomment-7352087532) · [Panduan lokal](docs/GT2_LAYOUT4_DAILY.md)

## GT2 Layout 4 · Hosted Daily Preview

PR #56 menyediakan build statis sintetis untuk pemeriksaan HP. Kandidat memakai memori halaman, CSP ketat, formulir latihan dan laporan yang berasal dari engine Layout 4. Jalur rilis tersendiri memakai alias preview harian dan mempertahankan preview sebelumnya. Status upload dan bukti provider dicatat pada Issue #41. [Checklist HP dan jalur rilis](docs/GT2_LAYOUT4_HOSTED_DAILY.md) · [Rencana proof Google Sheets dummy](docs/GT2_LAYOUT4_SHEETS_PROOF_PLAN.md)

## GT2 Layout 4 · Persiapan proof Google Sheets dummy

Pemilik melaporkan QC Hosted Daily 5/5 untuk keterbacaan, entry, koreksi/batal, terang/gelap dan layout iPhone. Kandidat yang diperiksa berasal dari merge PR #60 `2964cfb`. PR #61 menggabungkan harness lokal pada `771fb2fdc67e55a6ac34f689f0472ac5d6fc559c`. Harness menggunakan OAuth M1 `drive.file`, pemeriksaan pemilik/app, pemetaan fisik dan engine Layout 4. Mock mencakup balapan satu head, pending, respons hilang, 401/403/429, tamper, arsip dan rekonsiliasi Rp0. [QC pemilik dan otorisasi persiapan](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7364958711) · [Runbook proof dan batas](docs/GT2_LAYOUT4_SHEETS_DUMMY_RUNBOOK.md)

## GT2 Layout 4 · Hasil uji aktual dan lanjutan di Codex Cloud

Uji provider aktual **lulus** pada 3 Desember 2026 pukul 13.44.06–13.49.15 WIB, dengan persetujuan satu kali `#7370114377` dan checkout PR #61. Dua profil browser independen menggunakan akun uji yang sama pada satu workbook fiktif privat di My Drive, dengan izin hanya untuk pemilik. Pembacaan proyek M1 mengonfirmasi Drive API dan Sheets API aktif, scope `drive.file` dan tanpa akun billing tertaut. Vite dan kedua profil khusus uji telah ditutup. Workbook tetap privat. [Persetujuan](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7370114377) · [Bukti proyek M1](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7369696803) · [Hasil aktual](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7370279138)

- Kedua profil membaca head 0 dan kas Rp980.000. Batch A diterima sebagai head 1 dan batch B ditolak HTTP 400. Batch dengan guard duplikat juga ditolak HTTP 400 dan sel sentinel tetap kosong. Kandidat B tidak dikirim ulang.
- Simulasi gangguan sebelum kirim membutuhkan tepat satu penulisan saat retry. Simulasi hilangnya respons setelah ACK dipulihkan tanpa penulisan kedua. Tiga mutasi sintetis berhasil. A memverifikasi arsip dan rekonsiliasi kas Rp978.431, tabungan Rp80.000, serta selisih Rp0. B memverifikasi head 3 dari bukti terpisah.
- Pemakaian total 23 panggilan Drive, 20 baca Sheets dan 6 tulis Sheets, termasuk provisioning dan penolakan. Seluruhnya di bawah batas runbook. Biaya tambahan Rp0.

Untuk kelanjutan Issue #41 di Codex Cloud, cocokkan basis kerja dengan `main` terkini dan gunakan hasil aktual untuk meninjau kelayakan prototipe REST terisolasi dengan klien kooperatif dan workbook dummy privat. Pertahankan feature freeze dan gunakan fixture/mock untuk pekerjaan persiapan. Tinjau batas guard terhadap edit manual atau klien nonkooperatif, freshness bukti terpisah, serta jalur pemulihan sebelum mengusulkan perluasan. Bukti satu balapan provider dan simulasi retry belum mencakup CAS umum, restore ke workbook terpisah, atau kesiapan produksi. Persetujuan satu kali sudah terpakai. Percobaan provider baru, restore, perubahan OAuth/izin, migrasi, deployment, atau data finansial riil memerlukan otorisasi terpisah. Pertahankan GT1, layout 1–3, produksi v0.5.0, Hosted Daily privat, serta batas billing saat ini. [Arah Issue #41](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7364727427) · [Kriteria keputusan transport](docs/GT2_LAYOUT4_SHEETS_PROOF_PLAN.md#pemulihan-dan-keputusan)

## GT2 Layout 4 · Kandidat harian REST dummy

Formulir GT2 Daily memakai transport proof REST dalam kandidat loopback terpisah. Fixture Drive dan Sheets di memori menjalankan bentuk permintaan, guard, pending, baca balik, arsip dan rekonsiliasi yang dipakai engine. Kandidat hanya berjalan dengan data fiktif dalam satu tab dan menyediakan ekspor arsip serta bukti head terpisah. Pengujian provider aktual dari PR #62 menjadi rujukan, dan iterasi kandidat memakai fixture/mock dengan Rp0 biaya tambahan. Penggunaan workbook aktual dari aplikasi harian, restore provider, perubahan OAuth atau deployment memerlukan otorisasi terpisah. Hentikan preview untuk menarik kandidat lokal. [Cara menjalankan, pengujian dan batas](docs/GT2_LAYOUT4_DAILY.md#kandidat-rest-dummy-menuju-private-beta)

## GT2 Layout 4 · Connected Daily Alpha

Kandidat terisolasi menggunakan formulir Daily, fixture Drive dan Sheets, transport REST proof, aktivasi eksplisit, pairing dengan bukti head terpisah, dan checkpoint serta pending opt-in dalam IndexedDB. Jalur aktual terpisah di loopback dan membutuhkan persetujuan baru untuk satu workbook fiktif, akun uji dan OAuth M1 `drive.file`. Pengujian dalam batch ini hanya fixture. Mode aktual, restore workbook, dan aktivasi data nyata tetap berada di jalur otorisasi terpisah. Hentikan preview untuk menarik kandidat lokal atau ajukan revert dengan marker skip untuk menarik kode. [Kandidat, prosedur dan paket acceptance](docs/GT2_CONNECTED_DAILY_ACCEPTANCE.md)

## GT2 Connected Daily · Gate pemulihan Private Beta

Acceptance aktual satu kali lulus pada PR #64 dengan dua profil dan satu workbook fiktif, lima mutasi berhasil, satu konflik HTTP 400, arsip cocok, dan rekonsiliasi Rp0. Otorisasi itu sudah terpakai. PR #65 menyimpan eksperimen head/witness, pemulihan batch sebelum witness terbit, serta rollback replika. Dengan kandidat persis dan pembanding mutakhir, pemulihan fixture menerbitkan witness head 4 satu kali tanpa menulis workbook. Rollback serentak workbook dan seluruh sumber yang terlihat menerima head lama yang konsisten. [Acceptance aktual](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7373424972) · [Eksperimen dan reproduksi](tests/layout4/recovery-experiments/README.md)

Jalur fixture lokal meminta konfirmasi sumber dan versi bukti sebelum pairing atau buka checkpoint. Perubahan identitas atau bukti membatalkan konfirmasi. Pengguna tetap bertanggung jawab memastikan versi terakhir dari sumber eksternal tepercaya. Paket gate merangkum pilihan pemulihan manual versus witness tahan rollback, gap K01–K09, batas transport 64 mutasi dan histori, serta uji pemulihan aktual yang memerlukan otorisasi baru. Status Private Beta belum siap diaktifkan. [Paket gate](docs/GT2_CONNECTED_DAILY_BETA_GATE.md)

## GT2 · Pilot sintetis K01–K08

Arah pilot terbatas memakai kit recovery milik pengguna tanpa jaminan anti-rollback absolut. Mode loopback `connected-pilot` memakai marker dummy terpisah, berhenti saat menemukan bukti tidak valid dan memverifikasi histori per segmen. Batas fixture 512 mutasi diuji melalui rotasi dan replay dengan rekonsiliasi Rp0. Profil proof aktual tetap di 64. Alur sintetis mencakup setup rekening dan saldo, transaksi dan biaya, penyesuaian, anggaran gajian, laporan periode, serta cicilan dasar dan pembagian tanpa debit kedua. [Panduan pilot, cakupan dan batas](docs/GT2_PILOT_LOCAL.md)

Identitas workbook pilot dapat diunduh bersama arsip dan witness yang disimpan terpisah. Halaman awal pilot memeriksa kecocokan kit secara offline sebelum pairing. Prosedur untuk acceptance baru dan verifikasi bukti Access terpisah berada dalam [paket gate](docs/GT2_PILOT_ACCEPTANCE_PLAN.md).

## GT2 · Kandidat actual-pilot terbatas dan acceptance

Kandidat aktual terpisah memakai batas 12 mutasi, persetujuan satu run terikat SHA, pemeriksaan binding/pemilik/izin, dan perangkat B baca-saja. Rehearsal Chromium membuktikan head 12, kas Rp981.250, simpanan Rp80.240 dan selisih Rp0. Gabungan 62 Drive, 41 baca Sheets, 13 tulis termasuk seed. Pending yang direncanakan pulih dengan baca balik dan nol tulis tambahan. Latihan memakai fixture, jam pacing virtual, dan dua konteks browser. Google belum dipanggil.

Paket acceptance menetapkan oracle setiap head, plafon runtime, dua perangkat fisik pada satu origin loopback privat, dan cara menangani ketidakpastian. Run Google baru memerlukan komentar pemilik yang cocok dengan SHA kandidat. Gate kapasitas 512 dan 10k di provider tetap terpisah. Verifikasi Access ditunda sampai preflight deployment yang relevan diotorisasi. [Kandidat](docs/GT2_ACTUAL_PILOT_CANDIDATE.md) · [Paket acceptance](docs/GT2_PILOT_ACCEPTANCE_PLAN.md)

## GT2 · Product Completion lokal

Kandidat fixture dari basis PR #73 menambah arsip rekening berbukti saldo nol, tinjauan transfer dengan penerimaan nol, perbandingan periode, dan cache histori terverifikasi. Ekspor fixture 512 menghindari pengulangan metadata di halaman tengah. Proof lama dan kandidat aktual tetap terpisah. Jalankan satu sesi lewat `npm run test:gt2-product` dengan variabel browser tools. [Runbook lokal dan backlog](docs/GT2_PRODUCT_COMPLETION.md)

## GT2 · Penutupan gap Product Completion fixture

Kandidat fixture menambahkan revisi saldo awal berjejak sebelum lock, transaksi prabaseline yang tidak diposting ulang, reklasifikasi historis per transaksi, serta koreksi dan pembatalan pembayaran cicilan tertaut. Pokok historis bersumber dari bukti pembagian terkonfirmasi dan dipisahkan dari kas serta biaya berjalan. Alur seluler memakai navigasi bagian, formulir siap papan ketik, dan petunjuk status. Checklist QC lokal dan batas aturan tersisa berada dalam satu runbook. SHA kandidat QC dicatat bersama bukti review pada Issue #41. Acceptance aktual PR #73 mempertahankan SHA dan batas semula. [Runbook Product Completion](docs/GT2_PRODUCT_COMPLETION.md)

## GT2 · QC hosted fixture terisolasi

Mode `hosted-product-qc` menghasilkan artefak statis terpisah dengan jurnal hanya di memori tab. Formulir harian menyiapkan rekening aktif dan memvalidasi nominal transfer di tempat. Status pending terlihat saat pengguna berada di bagian lain. Checklist lokal dan rencana gate privat tersedia untuk SHA kandidat di Issue #41. Publikasi serta QC pemilik ditunda. [Runbook](docs/GT2_HOSTED_PRODUCT_QC.md)

Preflight `npm --silent run prepare:gt2-hosted-rc -- <SHA>` membangun fixture dua kali dari checkout bersih dan mencatat manifest yang cocok. Perintah berjalan lokal. Kandidat juga memeriksa batas nominal pada formulir, melepas pilihan rekening yang menjadi tidak berlaku saat tanggal berubah, dan mengembalikan fokus setelah simpan terverifikasi. [Prosedur RC](docs/GT2_HOSTED_PRODUCT_QC.md#preflight-release-candidate)

## GT2 · Kandidat MVP setelah QC iPhone

QC pemilik pada preview PR #77 menerima fungsi dasar dan alur utang, lalu menemukan input rupiah, date picker, dan hierarki tampilan yang perlu diperbaiki. Kandidat revisi menata ulang alur harian menjadi Ringkasan, Catat, Riwayat, Rencana, Kelola, dan Laporan. Uji latihan tetap memakai data fiktif. [QC pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7402920841)

Build Connected memakai UI yang sama di atas engine serta jalur REST yang sudah tersedia. Rehearsal dua perangkat memakai pagar pilot aktual dan respons Drive/Sheets dari fixture. Kandidat aktual revisi tetap meminta otorisasi pemilik baru yang terikat SHA. PR #73, produksi, Hosted Daily, dan deployment Product QC PR #77 tetap menjadi acuan terpisah. [Panduan dan langkah acceptance](docs/GT2_MVP_ACCEPTANCE.md)

## GT2 · Gate pembaruan Product QC

Workflow Hosted Product QC mematok kandidat PR #80 dan artefak PR #77 sebagai pemulihan. Preflight baca-saja membuktikan versi yang sedang memegang alias, manifest kedua versi, kredensial, Access, serta baseline produksi dan Hosted Daily. Jika kandidat yang memegang alias gagal verifikasi, workflow dapat mengunggah ulang byte PR #77 satu kali ke branch yang sama. Workflow memverifikasi alias dan hostname immutable hasil pemulihan sebelum menyentuh deployment kandidat gagal. [Runbook rilis dan pemulihan](docs/GT2_HOSTED_PRODUCT_QC.md#workflow-github-actions-hosted-product-qc)

Panduan pengguna mengikuti alur setup, jurnal, pairing, dan pemulihan yang tersedia. Uji fixture membedakan cakupan Hosted QC dari cakupan Connected pilot aktual. [Panduan pengguna dan cakupan Connected](docs/GT2_MVP_USER_GUIDE.md) · [Sesi acceptance](docs/GT2_MVP_ACCEPTANCE.md)

## GT2 · Design Integration

Jurnal Layout 4 mengadopsi referensi v0.5.0 untuk ringkasan, rel desktop, navigasi bawah, filter riwayat, dan pengaturan. Bukti visual dan pemeriksaan input mendampingi kandidat yang sama untuk Hosted Product QC dan Connected. Alias Product QC yang aktif memakai PR #80, yang dipatok sebagai artefak pemulihan untuk rilis penerus. Publikasi privat dan sesi Google aktual masing-masing memerlukan otorisasi baru. [Bukti dan persiapan](docs/GT2_DESIGN_INTEGRATION.md)

## GT2 · Kandidat autentikasi pelanggan

Build komersial terisolasi memakai Google OIDC, entitlement D1 dan pemulihan sesi 30 menit. PR #136 dilanjutkan dari Cloud `669d701` dengan adapter Lynk.id, verifikasi ulang pembayaran melalui Open API, dan penerbitan kode serta pencabutan oleh operator. Konfigurasi Lynk.id dan Cloudflare pelanggan serta smoke test aktual menunggu otorisasi. [Kontrak, bukti, konfigurasi dan rollback](docs/GT2_COMMERCIAL_AUTH_SESSION.md)

Dua P1 review ulang `761389d` ditangani melalui gate proxy agregat sebelum D1 dan baca balik seed committed sebelum pointer aktif. Typecheck, 40 tes, build dan smoke offline lulus. Review ulang independen dan binding DO belum selesai. Untuk pilot tertutup, buktikan Access pada apex dan setiap alias. Untuk rilis publik yang mengisolasi kuota privat, alternatif Rp0 adalah akun Cloudflare Free pelanggan yang terpisah. [Rincian preflight akun dan provider](docs/GT2_COMMERCIAL_AUTH_SESSION.md#kelayakan-ingress-dan-isolasi-kuota)

## GT2 · Commercial Acceptance PASS

PR #136 mencatat baseline komersial aktual pada commit aplikasi `dd4159b8`, deployment Customer Alpha `497f5276`. Checkout voucher Lynk Rp0 dengan `block_id: null` berhasil. Readback D1 mengonfirmasi satu payment proof, satu penerbitan key, dan satu entitlement `paid`. Aktivasi akun yang sesuai, workbook baru, onboarding, dashboard, dan tautan akses dari receipt Lynk lulus berdasarkan bukti owner. Baseline manual ini mendahului rollout fulfillment otomatis. Biaya tambahan Rp0. [Bukti dan batas baseline](docs/GT2_COMMERCIAL_AUTH_SESSION.md#gt2-commercial-acceptance-pass)
