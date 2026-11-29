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

## Matriks regresi dan penerimaan implementasi

Semua tanggal dan nominal di bawah adalah input sintetis. Gunakan cakupan, ID, lingkungan, versi, input, hasil aktual, ekspektasi dan selisih ketika mencatat penerimaan. Pemeriksa fixture memvalidasi ekspektasi numerik dan kalender. Hasil terhadap engine M3.1, UI M3.1 dan runtime dummy masih menunggu implementasi yang diotorisasi.

| ID · rujukan | Input atau tindakan | Hasil wajib | Tingkat |
| --- | --- | --- | --- |
| T31-01 · K01 / R01–R02 | `MONEY-01..23`, `MAX ±1`, batas bertanda, format pecahan/eksponen, pembulatan ±2,5. | Nominal aktual tidak dibulatkan. Nol eksplisit sah untuk saldo dan biaya. Kosong untuk saldo belum diisi. Satu hasil overflow memberi anomali konsisten. | Fixture + unit |
| T31-02 · K01 / R01–R02 | Debit dari pengeluaran pokok MAX + fee Rp1 pada rekening saldo awal MAX. Dua rekening dengan saldo MAX dan Rp1. Ulangi dengan −MAX dan −1. | Tolak debit atomik di luar rentang meski saldo akhir Rp−1 masih aman. Tolak subtotal di luar rentang meski rekening individual aman. Buktikan tanpa efek parsial, tanpa angka resmi yang menyesatkan dan tanpa ketergantungan urutan baris. | Unit + integrasi |
| T31-03 · F02 / R01 & R07 | Draf `acct-bank`, 2 Mar 2024, saldo kosong. Konfirmasi kosong, lalu pilih Rp0 dan konfirmasi ulang dengan ID operasi sama. Coba snapshot dengan ID hilang atau ganda. | Draf kosong tetap belum dikonfirmasi. `ZERO-BASELINE/confirmed` aktif sekali. ID hilang/ganda mencegah konfirmasi. Status bantuan mengikuti data yang sudah dikonfirmasi. | Fixture + unit + UI |
| T31-04 · F03 / R01 | Rekening `acct-bank` saldo 20.000, `acct-wallet` saldo −2.000. Balik urutan, ganti label Bank ke Belanja, coba label “  bELANJA  ” dan pasangan label Unicode dengan NFC sama. | ID dan saldo tetap terhubung. Operasional 18.000. Benturan label ditolak, label arsip tetap terreservasi. Dengan 49 ID, ID ke-50 diterima dan ke-51 ditolak walau salah satu diarsip. Sumber berlebih tetap dapat diaudit. | Unit + preflight dummy |
| T31-05 · F03/F13 / R01–R02 | Buka rekening baru Rp0 pada 1 Mar, transfer Rp1.000 masuk, coba mengarsip pada 2 Mar; transfer keluar penuh pada 2 Mar, arsip mulai 3 Mar. Coba posting baru pada 3 Mar, koreksi mundur yang menimbulkan residu Rp1, dan pemulihan 4 Mar. | Tanggal efektif tercatat. Rekening belum tercakup sebelum dibuka. Arsip awal ditolak, arsip 3 Mar sah dan mempertahankan referensi. Posting pada arsip dan koreksi yang merusak saldo nol ditolak. Pemulihan menggunakan ID awal. Percobaan mengubah tipe aktif ditolak sesuai usulan. | Unit + integrasi dummy |
| T31-06 · K02 / R01/R06 | `DATE-01..11`, hari kabisat, tengah malam, akhir tahun, zona alternatif dan DST. Ulangi host zona lain. Ubah zona bisnis setelah transaksi tercatat. | Hari bisnis mengikuti zona konfigurasi. Tanggal efektif yang sudah tersimpan tetap. Instan pencatatan tersendiri. Zona/tanggal tidak valid ditolak. Cocokkan Date/serial dan teks tanggal dengan locale dan runtime sumber. | Fixture + unit + Sheets dummy |
| T31-07 · F02 / R01/R03 | Saldo awal Rp10.000 dikonfirmasi. Sebelum ada histori, revisi dengan alasan menjadi Rp10.500. Setelah satu posting dan pembatalannya, coba revisi kembali dan pindah baseline. | Posisi awal Rp10.500 muncul sekali dengan versi asal dapat ditelusuri. Baseline tetap terkunci setelah pembatalan. Setelah histori, gunakan koreksi bertanggal sesuai kontrak. | Unit + integrasi dummy |
| T31-08 · F04/F06 / R02/R06 | `CASH-JOURNEY` sebelum baseline, pada baseline dan hari berikutnya. Coba posting baru sebelum baseline dan setelah hari bisnis. Majukan jam dua hari dengan baris `future-import` masih dikarantina. | Checkpoint sama dengan JSON. Histori valid tetap dapat dibuka, tanpa efek kas atau count. Tanggal saat ini inklusif. Pengajuan di luar cakupan ditolak. Karantina perlu review sebelum memberi efek. | Fixture + unit + UI |
| T31-09 · F05/F06/F13 / R02/R06 | Mutasi tabungan dalam `CASH-JOURNEY` dan `LEGACY-COMBINED-FEE`. Uji tujuan sama, diterima > dikirim, dan diterima kosong. | Pokok netral terhadap total. Fee sekali, tanpa income atau count tambahan. Kaki ke rekening sendiri dan nominal tujuan berlebih ditolak. Nilai diterima kosong memakai nominal dikirim. Rencana tabungan tidak mengubah kas. | Fixture + unit |
| T31-10 · K07/K08 / R02/R05 | Pencairan bruto Rp100.000, potongan Rp3.000, pembayaran pokok Rp20.000 dan biaya Rp2.000 di `CASH-JOURNEY`. Uji biaya terpisah dengan saldo 0, gross Rp40.000, kredit Rp40.000, debit admin Rp2.000 dan kewajiban Rp45.000. | Kas pencairan pertama +97.000, pembayaran −22.000. Skenario kedua kas Rp38.000, pencairan Rp40.000, biaya Rp2.000, pemasukan biasa Rp0. Kewajiban tidak menentukan gross. Pembayaran tanpa split diklasifikasikan sesuai keputusan terbuka, tanpa menciptakan split. | Fixture + unit + gate kebijakan |
| T31-11 · K01/K02 / R02/R03 | Rekonsiliasi −1.300 dan +500 di `CASH-JOURNEY`, saldo cocok, koreksi terhadap adjustment, prediksi usang, timeout sebelum/sesudah simpan, replay sama/berbeda, dua klien dan edit manual bersamaan. | Rp286.000 pada checkpoint, penyesuaian terpisah, cocok memberi nol event. Koreksi berjejak punya satu efek akhir. Preview usang minta review. Coba ulang setelah cek efek, serta uji kebijakan pemilik dan akses berubah. Tidak ada sukses prematur. | Fixture + unit + integrasi dummy + UI |
| T31-12 · K01/K02 / R02/R09 | Snapshot dengan ID ganda, akun asing, status asing, nominal invalid dan saldo awal hilang. Gunakan satu anomali per percobaan. | Semua konsumen melihat anomali yang konsisten. Tidak muncul saldo resmi atau penulisan turunan. Perbaikan dari data aktual memulihkan proyeksi. Ledger sintetis bersih menunjukkan Rp0 selisih tanpa penjelasan. | Unit + adapter dummy |
| T31-13 · F02/F06/F14/F15 / R01/R07 | Setup Rp0, setup belum terisi dan koreksi saat gagal. Keyboard, pembaca layar, sentuh, tema, reduced motion, zoom 200%, HP 320 px, tablet dan desktop. | Minimum input, status nol/unknown dapat dibedakan, draf dipertahankan dan preview dapat dijelaskan. Dialog kustom punya fokus/label, Escape/Batal, pengembalian fokus dan bantuan kontekstual. Tidak ada overlap atau scroll horizontal. Safari iOS fisik memakai checklist yang ada sebelum rilis komersial. | UI + perangkat |
| T31-14 · F01/F02/F03/F13 / R01/R07/R09 | Verifikasi source, template dan manifest tersanitasi. Jalankan T01–T08/O01–O04, lalu bandingkan akun/Setup/kantong, tipe sel, nilai integer, tipe tanggal dan formula di Sheets dummy. | Hash/provenance tercatat, bukti runtime dan selisih terhadap kontrak direview. Snapshot sumber tetap utuh. Tahan klaim paritas dan gate implementasi sampai bukti relevan terpenuhi. | Gate M0 + runtime dummy |
| T31-15 · F01/F15 / R07/R10 | Jalankan ulang tes lab M1/M2 pada basis ini, termasuk OAuth/Sheets mock, pemeriksaan file dummy dan browser. | Perilaku diagnostik, demo, input rupiah dan responsivitas tetap sesuai baseline. Integrasi Google live dan Safari fisik memerlukan bukti tersendiri. | Regresi lab |

[Regresi M0 R01–R10](REGRESSION_AND_MIGRATION.md#matriks-regresi-yang-direncanakan) · [Checklist iPhone](../V0_2_2_VERIFIKASI.md#checklist-safari-di-iphone-fisik)

## Verifikasi PR kesiapan

Dijalankan dari root repo dengan Node 24.22.3 dan npm 11.19.1. Instalasi awal gagal karena cache npm default tidak dapat ditulis. Instalasi lockfile berhasil dengan cache di direktori temporer. Perangkat dan workbook legacy tidak dipakai untuk verifikasi ini.

| Pemeriksaan | Hasil |
| --- | --- |
| `npm ci --cache /tmp/gt2-m31-npm-cache --no-audit --no-fund` | Lulus, 45 paket terpasang dari lockfile. |
| `npm test` | Lulus, 56/56 di 5 berkas. |
| `npm test -- tests/ledger.test.ts tests/oauth.test.ts tests/sheets.test.ts tests/spreadsheetReference.test.ts` | Lulus, 53/53 regresi M1 di 4 berkas. |
| `npm run typecheck`, `npm run build` | Keduanya lulus. Vite 8.4.0 memproses 30 modul. |
| `node tests/m2-browser.mjs` dengan `GT_BROWSER_TOOLS`, `GT_SCREENSHOTS` temporer dan Chromium 156.0.8078.79 | Lulus. 18 kombinasi viewport/tema, empat skenario motion, cek input/tanggal/viewport, 29 pasangan kontras per tema dan pemeriksaan Axe. Tes memakai build lokal dan memblokir request keluar. Ikuti [perintah setup v0.2.2](../V0_2_2_VERIFIKASI.md#ulangi-pengujian-otomatis) untuk mengulang. |
| `node docs/audit/fixtures/check-m3_1.mjs` | Lulus di TZ UTC dan America/Los_Angeles, 3 ledger, 7 checkpoint dalam dua urutan, 23 kasus uang, 11 kasus tanggal. |
| `node --check docs/audit/legacy-checks.cjs` | Sintaks lulus. Eksekusi 12 cek legacy terblokir karena source kandidat absen. |
| Validasi dokumentasi | 54 tautan lokal/anchor, format PROGRESS.csv, 5 ID keputusan, 15 ID matriks, rujukan checkpoint dan whitespace diff lulus. |
| Gate runtime/artefak M0, pengujian engine M3.1, Safari iPhone fisik dan regresi Google live | Terbuka. Bukti lab dan fixture sintetis tidak menggantikan gate ini. |
