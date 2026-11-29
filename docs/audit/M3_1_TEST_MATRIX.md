# M3.1 — Fixture sintetis dan matriks penerimaan

29 November 2026 · [Kontrak teknis](M3_1_TECHNICAL_CONTRACT.md) · [Fixture JSON](fixtures/m3_1.json) · [Pemeriksa fixture](fixtures/check-m3_1.mjs)

Seluruh ID, tanggal dan nominal dibuat untuk uji. `LEGACY-COMBINED-FEE` menguji representasi biaya gabungan yang diusulkan dari contoh M3.0. Gunakan artefak terverifikasi untuk membuktikan bentuk baris serta perilaku legacy. Nominal dalam JSON adalah string desimal IDR. `expenses` sudah mencakup `fees`. `count` menghitung transaksi kas efektif dan `adjustmentCount` menghitung penyesuaian terpisah.

## Hitungan ekspektasi independen

Angka di JSON ditetapkan dari kalkulasi berikut. Pemeriksa dengan modul bawaan Node menghitung kembali mutasi, subtotal per tipe, arus dan count tanpa mengimpor engine lab. Ia memakai aritmetika integer eksak, membandingkan persamaan arus dengan jumlah posisi rekening, serta memeriksa urutan input asli dan terbalik.

| Checkpoint | Perhitungan rekening (Rp) | Pemeriksaan total kas (Rp) |
| --- | --- | --- |
| `CASH-JOURNEY/before` · 28 Feb | Sebelum baseline, histori tersedia di luar cakupan. | Status di luar cakupan, tanpa nominal saldo. |
| `CASH-JOURNEY/opening` · awal 29 Feb | Bank 120.000, dompet −5.000, tabungan 30.000. Operasional 115.000. | 120.000 − 5.000 + 30.000 = **145.000**. |
| `CASH-JOURNEY/leap-day` · akhir 29 Feb | Bank 120.000 + 80.000 − 25.000 − 200 = 174.800. Dompet −5.000 − 12.000 − 500 = −17.500. Tabungan 30.000 + 24.500 = 54.500. | 145.000 + 80.000 − (12.000 + 500 + 500 + 200) = **211.800**. Fee 1.200. Count 3. Pemasukan 55.000 serta pokok 12.000 dan fee 200 prabaseline tidak berulang. |
| `CASH-JOURNEY/financing` · akhir 1 Mar | Bank 174.800 + 97.000 − 22.000 = 249.800. Dompet −17.500 + 9.000 = −8.500. Tabungan 54.500 − 9.000 = 45.500. | 211.800 + 100.000 − 3.000 − 20.000 − (1.500 + 400 + 100) = **286.800**. Fee kumulatif 6.200, pengeluaran kumulatif 18.200, pokok dibayar 20.000, count 6. Registrasi utang, rencana, pembatalan dan pokok transfer netral. |
| `CASH-JOURNEY/reconciled` · akhir 2 Mar | Bank 249.800 − 1.300 = 248.500. Dompet −8.500 + 500 = −8.000. Tabungan 45.500. | 286.800 − 1.300 + 500 = **286.000**. Operasional 240.500. Penyesuaian −800 dari dua operasi. Count transaksi tetap 6. |
| `LEGACY-COMBINED-FEE/combined` | Bank 100.000 − 950 − 70 = 98.980. Tabungan 950. | 100.000 − 70 = **99.930**. Fee gabungan utuh Rp70, tanpa pemecahan komponen. Count 1. |
| `ZERO-BASELINE/confirmed` | Operasional 0, tabungan 0. Baseline dikonfirmasi. | Total **0**, semua arus dan count 0. |

Zona pembanding memakai instan yang sama. `2024-12-31T17:00:00Z` adalah 1 Januari di Jakarta (UTC+7) dan 31 Desember di Los Angeles (UTC−8). New York memasuki 11 Maret 2024 pada 04:00Z, sedangkan 10 Maret 04:00Z masih pukul 23.00 hari sebelumnya. Sepasang batas itu membedakan hari kalender dari penambahan 24 jam. Kasus uang memakai integer eksak, termasuk `MAX + 2 − MAX = 2` dan titik tengah `±5/2 → ±3`.

### Ekspektasi review PR #16

- **Kapasitas.** 48 aktif terlihat + 1 aktif tersembunyi + 50 arsip memberi 49 akun aktif sebelum penambahan. Penambahan ke-50 sah dan seluruh 50 referensi arsip tetap ada. Pemulihan pada 49 aktif memakai ID lama dan menyisakan 49 arsip dari 50, sementara jumlah referensi historis tetap 50. Penambahan atau pemulihan pada 50 aktif tidak mengubah data. Skenario volume membaca 0, 50, dan 1.000 arsip dengan dua aktif, memakai ID dan referensi sintetis unik. Angka volume adalah ukuran dataset uji. Kapasitas, latensi dan biaya baca runtime tetap perlu diukur.
- **Arsip.** Dari saldo tercatat Rp12.500 dan kas Rp52.500, membuka opsi arsip tidak mengubah angka. Transfer aktual Rp12.400 dengan biaya Rp100 membuat saldo sumber Rp0 dan kas Rp52.400. Transfer Rp12.399 dengan biaya yang sama meninggalkan Rp1 dan belum memenuhi syarat arsip. Jika saldo benar-benar teramati Rp0 dan pencatatan yang hilang belum diketahui, penyesuaian eksplisit −Rp12.500 menghasilkan kas Rp40.000. Rekening tetap aktif hingga konfirmasi arsip terpisah pada tanggal yang memenuhi syarat. Menyembunyikan rekening dengan −Rp12.000 menjaga kas Rp28.000 dan kewajiban tertaut Rp42.000. Saldo belum diketahui tidak bisa dianggap Rp0.
- **Sesuaikan saldo.** Rp10.000 menjadi Rp10.500 lewat revisi awal sebelum ada histori, dengan nol transaksi penyesuaian. Setelah transaksi dikomit lalu dibatalkan, konteks saldo awal meminta review. Jika pengguna mengonfirmasi saldo berjalan Rp10.500 setelah beralih konteks, saldo awal tetap Rp10.000 dan penyesuaian bertanggal +Rp500 muncul sekali. Saldo cocok, pratinjau kedaluwarsa dan batal tidak menghasilkan perubahan finansial.
### Kebijakan transfer Rp0 dan alokasi utang

Ekspektasi berikut ditetapkan dari angka awal dan mutasi yang ditinjau. Pemeriksa mencocokkannya dengan JSON dan menghitung ulang arus kas tanpa mengimpor kode aplikasi. Status posting dan bentuk pelaporan diusulkan untuk review.

| Kasus sintetis | Ekspektasi independen |
| --- | --- |
| `POLICY-TRANSFER-OMITTED` | Sumber Rp150.000 − Rp100.000 = Rp50.000, tujuan Rp10.000 + Rp100.000 = Rp110.000. Kas Rp160.000, biaya Rp0, count 1. |
| `POLICY-TRANSFER-POSITIVE` | Sumber Rp150.000 − Rp100.000 − Rp500 = Rp49.500, tujuan Rp10.000 + Rp98.000 = Rp108.000. Kas Rp157.500 = Rp160.000 − Rp2.500 biaya, count 1. |
| `POLICY-TRANSFER-ZERO` | Rp0 eksplisit memerlukan review. Debit tidak diketahui. Nol posting, nol count, tujuan tetap Rp10.000, saldo sumber dan kas resmi kosong. Biaya tidak diketahui. |
| `POLICY-TRANSFER-ZERO-OBSERVED` | Satu debit aktual Rp96.000 dari sumber Rp150.000 memberi Rp54.000. Tujuan tetap Rp10.000. Kas Rp64.000 = Rp160.000 − Rp96.000 belum terklasifikasi, count 1. Nominal dikirim Rp100.000 dan biaya calon Rp500 tidak menentukan posting atau pengeluaran. |
| `POLICY-TRANSFER-ZERO-NO-DEBIT` | Debit aktual Rp0 terkonfirmasi. Kas Rp160.000, tujuan Rp10.000, nol posting dan nol count. Biaya tetap belum diklasifikasikan dan transfer tetap perlu ditinjau. |
| `POLICY-UNKNOWN-DEBT-SPLIT` | Saldo awal Rp50.000 − pembayaran aktual Rp22.000 = Rp28.000, count 1. Debit belum terklasifikasi Rp22.000. Komponen pokok dan biaya kosong. Referensi utang tetap tertaut. |
| `POLICY-ALLOCATION-CONFIRMED` dan `RETRY` | Pokok Rp20.000 + bunga Rp1.500 + admin Rp400 + penalti Rp100 = debit awal Rp22.000. Debit belum terklasifikasi menjadi Rp0, biaya Rp2.000. Kas Rp28.000 dan count 1 pada konfirmasi maupun retry. |
| `POLICY-ALLOCATION-WRONG-PAYMENT`, `MISSING`, `SUM`, `CONFLICT`, `STALE` | Referensi salah, komponen tidak lengkap, total Rp23.000, konflik ID, dan pratinjau usang masing-masing ditolak. Kas Rp28.000, count 1 dan alokasi efektif sebelum upaya dipertahankan. |
| `POLICY-ALLOCATION-REVISION` | Revisi tertaut menggantikan Rp20.000 pokok + Rp2.000 biaya dengan Rp20.500 pokok + Rp1.500 biaya. Keduanya berjumlah Rp22.000. Kas Rp28.000 dan count 1. |

## Matriks regresi dan penerimaan implementasi

Semua tanggal dan nominal di bawah adalah input sintetis. Gunakan cakupan, ID, lingkungan, versi, input, hasil aktual, ekspektasi dan selisih ketika mencatat penerimaan. Pemeriksa fixture memvalidasi ekspektasi numerik, kalender dan skenario review di atas. Hasil terhadap engine M3.1, UI M3.1 dan runtime dummy masih menunggu implementasi yang diotorisasi. Bagian unit terisolasi dirinci dalam usulan amendemen yang menunggu persetujuan. Persyaratan T31-14 tetap menjadi dasar gate Legacy Compatibility. [Usulan amendemen](M3_1_TECHNICAL_CONTRACT.md#usulan-amendemen-gate-m31)

| ID · rujukan | Input atau tindakan | Hasil wajib | Tingkat |
| --- | --- | --- | --- |
| T31-01 · K01 / R01–R02 | `MONEY-01..23`, `MAX ±1`, batas bertanda, format pecahan/eksponen, pembulatan ±2,5. | Nominal aktual tidak dibulatkan. Nol eksplisit sah untuk saldo dan biaya. Kosong untuk saldo belum diisi. Satu hasil overflow memberi anomali konsisten. | Fixture + unit |
| T31-02 · K01 / R01–R02 | `MONEY-24/25` untuk debit atomik MAX + fee Rp1 dan saldo akhir −MAX − Rp1. Jumlah dua rekening MAX dan Rp1, lalu ulangi dengan −MAX dan −1. | Tolak debit atomik di luar rentang meski saldo akhir Rp−1 masih aman. Tolak subtotal di luar rentang meski rekening individual aman. Buktikan tanpa efek parsial, tanpa angka resmi yang menyesatkan dan tanpa ketergantungan urutan baris. | Unit + integrasi |
| T31-03 · F02 / R01 & R07 | Draf `acct-bank`, 2 Mar 2024, saldo kosong. Konfirmasi kosong, lalu pilih Rp0 dan konfirmasi ulang dengan ID operasi sama. Coba snapshot dengan ID hilang atau ganda. | Draf kosong tetap belum dikonfirmasi. `ZERO-BASELINE/confirmed` aktif sekali. ID hilang/ganda mencegah konfirmasi. Status bantuan mengikuti data yang sudah dikonfirmasi. | Fixture + unit + UI |
| T31-04 · F03 / R01 | Balik urutan rekening dengan saldo Rp20.000 dan −Rp2.000. Ubah label Bank jadi Belanja dan coba benturan kapital, spasi atau NFC. Jalankan kasus `ACTIVE-*` untuk menambah, memulihkan, mengarsip atau membaca sumber dengan >50 aktif. | ID dan saldo tetap terhubung, operasional Rp18.000, dan benturan label ditolak. Batas sementara 50 hanya untuk aktif, termasuk tersembunyi. Aktif ke-50 sah, ke-51 ditolak. Arsip melepas slot pada tanggal efektif. Pulihkan dengan ID yang sama. Snapshot berlebih dan referensi historis tetap utuh. | Fixture + unit + preflight dummy |
| T31-05 · F03/F13 / R01–R02 | Jalankan kasus permintaan arsip, sembunyikan, transfer aktual, saldo teramati Rp0, saldo tak diketahui, dan konfirmasi `ARCHIVE-*` selain kasus volume. Uji buka rekening baru Rp0, posting pada tanggal arsip, koreksi sebelum arsip yang menyisakan Rp1, dan pemulihan eksplisit. | Arsip meminta Rp0 yang terkonfirmasi pada akhir hari sebelumnya. Masing-masing jalur memakai angka faktual dan pratinjau, tanpa gerakan otomatis. Sembunyikan menjaga saldo, kas, tautan kewajiban dan status aktif. Transfer atau penyesuaian terverifikasi mendahului arsip terpisah. Tolak posting pada arsip dan koreksi yang merusak invariant nol. Pertahankan ID, tipe dan rujukan historis. | Fixture + unit + integrasi dummy + UI |
| T31-06 · K02 / R01/R06 | `DATE-01..11`, hari kabisat, tengah malam, akhir tahun, zona alternatif dan DST. Ulangi host zona lain. Ubah zona bisnis setelah transaksi tercatat. | Hari bisnis mengikuti zona konfigurasi. Tanggal efektif yang sudah tersimpan tetap. Instan pencatatan tersendiri. Zona/tanggal tidak valid ditolak. Cocokkan Date/serial dan teks tanggal dengan locale dan runtime sumber. | Fixture + unit + Sheets dummy |
| T31-07 · F02 / R01/R03 | Gunakan **Sesuaikan saldo** untuk `ADJUST-OPENING`, `ADJUST-OPENING-LOCKED` dan `ADJUST-DATED`. Coba pindah tanggal baseline setelah pembatalan. | Pratinjau sesuai konteks. Sebelum histori, Rp10.500 efektif sekali, versi awal dapat ditelusuri dan nol transaksi penyesuaian. Pembatalan tidak membuka baseline. Saat revisi awal terkunci, jelaskan pilihan kepada pengguna dan tinjau ulang konteks sebelum mencatat penyesuaian bertanggal. | Fixture + unit + integrasi dummy + UI |
| T31-08 · F04/F06 / R02/R06 | `CASH-JOURNEY` sebelum baseline, pada baseline dan hari berikutnya. Coba posting baru sebelum baseline dan setelah hari bisnis. Majukan jam dua hari dengan baris `future-import` masih dikarantina. | Checkpoint sama dengan JSON. Histori valid tetap dapat dibuka, tanpa efek kas atau count. Tanggal saat ini inklusif. Pengajuan di luar cakupan ditolak. Karantina perlu review sebelum memberi efek. | Fixture + unit + UI |
| T31-09 · F05/F06/F13 / R02/R06 | Mutasi tabungan di `CASH-JOURNEY` dan `LEGACY-COMBINED-FEE`. Uji tujuan sama, diterima > dikirim, diterima kosong dan `POLICY-TRANSFER-ZERO`. | Pokok netral, biaya sekali, tanpa count tambahan. Tujuan sama dan diterima > dikirim ditolak. Diterima kosong memakai nominal dikirim. Rp0 eksplisit perlu review. Debit sumber yang terkonfirmasi masuk sekali sebagai arus belum terklasifikasi. Jika belum diketahui, kas resmi ditahan. Rekening tujuan tanpa kredit. | Fixture + unit |
| T31-10 · K07/K08 / R02/R05 | Pencairan bruto Rp100.000, potongan Rp3.000, pembayaran pokok Rp20.000 dan biaya Rp2.000 di `CASH-JOURNEY`. Uji gross Rp40.000, debit admin terpisah Rp2.000, kewajiban Rp45.000 dan `POLICY-UNKNOWN-DEBT-SPLIT`. | Kas pencairan pertama +97.000, pembayaran −22.000. Skenario kedua kas Rp38.000, pencairan Rp40.000, biaya Rp2.000, pemasukan biasa Rp0. Kewajiban tidak menentukan gross. Kasus tanpa split mendebit kas Rp22.000 sekali. Alokasi awal belum terkonfirmasi. Bukti alokasi Rp20.000 pokok dan Rp2.000 biaya mengganti klasifikasi, dengan kas, referensi, dan count tetap. Uji retry, konflik, revisi dan input salah. | Fixture + unit |
| T31-11 · K01/K02 / R02/R03 | Gunakan **Sesuaikan saldo** untuk rekonsiliasi −1.300 dan +500 di `CASH-JOURNEY`, lalu `ADJUST-NO-DIFFERENCE`, `ADJUST-STALE`, `ADJUST-CANCEL`. Uji koreksi penyesuaian, timeout sebelum/sesudah simpan, retry identik atau konflik, dua klien, perubahan akses dan edit manual. | Pratinjau menunjukkan saldo dan dampak kas. Checkpoint Rp286.000 dengan arus penyesuaian terpisah. Saldo cocok, batal dan pratinjau usang tidak mengubah saldo. Isian tetap tersedia saat gagal. Satu efek akhir dengan audit, konfirmasi setelah baca balik. | Fixture + unit + integrasi dummy + UI |
| T31-12 · K01/K02 / R02/R09 | Snapshot dengan ID ganda, akun asing, status asing, nominal invalid dan saldo awal hilang. Gunakan satu anomali per percobaan. | Saldo awal kosong memberi status missing. Fakta kas yang belum lengkap memberi partial, dengan cakupan tanpa angka resmi. ID ganda, akun/status asing dan nominal invalid memberi invalid. Perbaikan dari data aktual memulihkan proyeksi. Ledger sintetis bersih menunjukkan Rp0 selisih tanpa penjelasan. | Unit + adapter dummy |
| T31-13 · F02/F06/F14/F15 / R01/R07 | Setup Rp0 dan kosong, **Arsipkan rekening** dengan saldo tersisa, dan **Sesuaikan saldo** dari detail, setelan saldo awal dan arsip. Uji keyboard, pembaca layar, sentuh, tema, reduced motion, zoom 200%, HP 320 px, tablet dan desktop. | Rekening dan tanggal dari konteks, nominal aktual kosong, alasan hanya ketika menyimpan perubahan. Bahasa netral, tiga opsi arsip mudah dipahami, pratinjau sesuai konteks dan detail teknis disembunyikan. Dialog punya nama/fokus, Escape/Batal, fokus kembali, status yang diumumkan dan bantuan kontekstual. Draf bertahan saat gagal. Layout bebas overlap dan scroll horizontal. Safari iOS fisik tetap dicek sebelum rilis komersial. | UI + perangkat |
| T31-14 · F01/F02/F03/F13 / R01/R07/R09 | Verifikasi source, template dan manifest tersanitasi. Jalankan T01–T08/O01–O04, lalu bandingkan akun/Setup/kantong, tipe sel, nilai integer, tipe tanggal dan formula di Sheets dummy. | Hash/provenance tercatat, bukti runtime dan selisih terhadap kontrak direview. Snapshot sumber tetap utuh. Tahan klaim paritas dan gate implementasi sampai bukti relevan terpenuhi. | Gate M0 + runtime dummy |
| T31-15 · F01/F15 / R07/R10 | Jalankan ulang tes lab M1/M2 pada basis ini, termasuk OAuth/Sheets mock, pemeriksaan file dummy dan browser. | Perilaku diagnostik, demo, input rupiah dan responsivitas tetap sesuai baseline. Integrasi Google live dan Safari fisik memerlukan bukti tersendiri. | Regresi lab |
| T31-16 · F03 / D31-02 / R01/R09 | Jalankan `ARCHIVE-VOLUME-0`, `ARCHIVE-VOLUME-50` dan `ARCHIVE-VOLUME-1000` dengan jumlah aktif tetap 2. Ulangi penelusuran ID dan histori seluruh dataset di dummy, termasuk referensi lama dan pemulihan dengan ID awal. | Nol ID atau referensi hilang, duplikat atau terpangkas. Batas aktif tidak membatasi pembacaan arsip. Catat volume aktif/arsip, jumlah baca, latensi, ukuran dan jika relevan kuota. Pemilihan kapasitas arsip yang didukung menunggu bukti runtime. | Fixture + kapasitas runtime dummy terpisah |

[Regresi M0 R01–R10](REGRESSION_AND_MIGRATION.md#matriks-regresi-yang-direncanakan) · [Checklist iPhone](../V0_2_2_VERIFIKASI.md#checklist-safari-di-iphone-fisik)

## Verifikasi PR kesiapan

Dijalankan ulang untuk revisi PR #16 dari root repo dengan Node 24.22.3 dan npm 11.19.1. Instalasi lockfile memakai cache di direktori temporer. Perangkat dan workbook legacy tidak dipakai untuk verifikasi ini.

| Pemeriksaan | Hasil |
| --- | --- |
| `npm ci --cache /tmp/gt2-m31-npm-cache --no-audit --no-fund` | Lulus, 45 paket terpasang dari lockfile. |
| `npm test` | Lulus, 56/56 di 5 berkas. |
| `npm test -- tests/ledger.test.ts tests/oauth.test.ts tests/sheets.test.ts tests/spreadsheetReference.test.ts` | Lulus, 53/53 regresi M1 di 4 berkas. |
| `npm run typecheck`, `npm run build` | Keduanya lulus. Vite 8.4.0 memproses 30 modul. |
| `node tests/m2-browser.mjs` dengan `GT_BROWSER_TOOLS`, `GT_SCREENSHOTS` temporer dan Chromium 156.0.8078.79 | Lulus. 18 kombinasi viewport/tema, empat skenario motion, cek input/tanggal/viewport, 29 pasangan kontras per tema dan pemeriksaan Axe. Tes memakai build lokal dan memblokir request keluar. Ikuti [perintah setup v0.2.2](../V0_2_2_VERIFIKASI.md#ulangi-pengujian-otomatis) untuk mengulang. |
| `node docs/audit/fixtures/check-m3_1.mjs` | Lulus di TZ UTC dan America/Los_Angeles. 3 ledger, 7 checkpoint dalam dua urutan, 23 kasus uang, 11 kasus tanggal, 9 kasus kapasitas, 8 kasus arsip, dan 6 kasus Sesuaikan saldo. Dua kasus kebijakan divalidasi sebagai terbuka tanpa ekspektasi posting atau klasifikasi. |
| `node --check docs/audit/legacy-checks.cjs` | Sintaks lulus. Eksekusi 12 cek legacy terblokir karena source kandidat absen. |
| Validasi dokumentasi | Tautan lokal dan anchor, format PROGRESS.csv, 5 ID keputusan, 16 ID matriks, rujukan checkpoint dan whitespace diff lulus. |
| Gate runtime/artefak M0, pengujian engine M3.1, Safari iPhone fisik dan regresi Google live | Terbuka. Bukti lab dan fixture sintetis tidak menggantikan gate ini. |

## Verifikasi usulan gate GT2 Native

Dijalankan pada `main` `8efc736` dengan perubahan dokumen dan fixture PR ini. Node 24.22.3, npm 11.19.1 dan Chromium 156.0.8078.79.

| Pemeriksaan | Hasil |
| --- | --- |
| Instalasi lockfile, typecheck dan build lokal | Lulus. 45 paket dari lockfile dan 30 modul saat build. |
| `npm test` dan regresi M1 terpisah seperti pada tabel di atas | 56/56 di 5 berkas dan 53/53 di 4 berkas. |
| `node tests/m2-browser.mjs` dengan alat uji yang sudah ditetapkan, di direktori sementara | Lulus. 18 kombinasi viewport/tema, empat skenario motion, input/validasi/pemulihan, navigasi diagnostik M1, kontras dan Axe. Permintaan keluar diblokir. |
| `TZ=UTC node docs/audit/fixtures/check-m3_1.mjs` dan perintah yang sama dengan `TZ=America/Los_Angeles` | Lulus di kedua zona. 3 ledger dan 7 checkpoint dalam dua urutan akun dan peristiwa, 25 kasus uang, 11 tanggal, 9 kapasitas, 8 arsip, 6 penyesuaian, 5 transfer, 1 pembayaran tanpa alokasi dan 8 upaya alokasi. |
| Sintaks scaffold legacy dan pemeriksaan diff | `node --check docs/audit/legacy-checks.cjs` dan `git diff --check` lulus. Pemeriksaan diff aplikasi, tes M1/M2 dan lockfile kosong. |
| Bukti yang masih diperlukan | Unit engine menunggu persetujuan amendemen dan otorisasi. Replay legacy menunggu artefak tersanitasi. Google Sheets/Apps Script dummy, kapasitas arsip, regresi Google live dan Safari iPhone fisik belum dijalankan. |

## Penerimaan terkonsolidasi M3.1 Native

Bukti lokal mencakup Sprint 01–04 dengan data sintetis. Status berikut berlaku pada basis merge PR #20 `bcde8ae` dan perubahan Sprint 04. [Bukti Sprint 04](../../engineering/m3_1-native/sprint-04-verification.txt) · [API dan invariant](../../engineering/m3_1-native/README.md)

| Kasus | Bukti unit terisolasi | Gate dan bukti tersisa |
| --- | --- | --- |
| T31-01–02 · Rupiah, overflow | Lulus. Operasi eksak, penjumlahan harian dan kumulatif, serta penolakan overflow. | Uji adapter dan integrasi dengan pembacaan dan penyimpanan yang akan dipilih. |
| T31-03–05 · Baseline, rekening, arsip | Lulus. Konfirmasi Rp0, saldo kosong, identitas, batas aktif 50, arsip dan pulih, rekonsiliasi batas historis sesudah koreksi. | Preflight Sheets dummy, alur pengguna, dan pemeriksaan fisik. |
| T31-06 · Tanggal bisnis dan zona | Lulus. Fixture kalender dan dua zona host. | Verifikasi sel Date/serial, locale, runtime dan penyimpanan zona. |
| T31-07–08 · Revisi awal dan cakupan | Lulus. Revisi sebelum histori, pengunci setelah pembatalan atau impor, tanggal efektif, histori prabaseline, dan karantina. | Integrasi setup, pratinjau, dan review pada UI. |
| T31-09–10 · Transfer dan pembayaran | Lulus. Arus transfer, debit pembayaran tunggal, split parsial, alokasi baru dan koreksi dengan kas dan count tetap. | Pemetaan legacy dan kewajiban historis menunggu artefak, replay serta bukti runtime. |
| T31-11–12 · Penyesuaian, audit dan hasil invalid | Lulus. Delta positif/negatif/nol, versi usang, replay dan konflik, delta beku, rantai koreksi, referensi, arsip historis, dan status kas/klasifikasi. | UI **Sesuaikan saldo**, hak akses aktor, write/read-back, retry setelah timeout, dua penulis, respons hilang, edit manual, dan pemilihan adapter. |
| T31-13 · UX dan perangkat | Regresi Chromium lokal mencakup aplikasi M1/M2. | Alur M3.1, aksesibilitas perangkat, serta Safari iPhone fisik. |
| T31-14 · Kompatibilitas legacy | Scaffold lulus pemeriksaan sintaks. | Hash dan provenance sumber, template dan manifest tersanitasi, T01–T08/O01–O04, Sheets/Apps Script dummy, dan review selisih/paritas. |
| T31-15 · Regresi M1/M2 | Lulus. 56 tes M1/M2, Chromium dan 14 berkas `dist` identik dengan basis. | Regresi Google live penuh dan Safari perangkat. |
| T31-16 · Kapasitas arsip | Lulus untuk volume sintetis 0, 50 dan 1.000 arsip. | Kapasitas yang didukung, jumlah baca, integritas baca balik, latensi, ukuran dan kuota di runtime. |

Integrasi aplikasi, pilihan adapter dan penyimpanan, migrasi K09/R09 serta QA dan otorisasi rilis tetap memiliki gate tersendiri. Hasil unit in-memory membuktikan keputusan atas snapshot yang diberikan. Atomisitas penyimpanan dan perilaku penulis paralel masih memerlukan bukti runtime.
