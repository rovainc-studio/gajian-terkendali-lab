# Rencana regresi dan strategi migrasi M0

## Bukti pengujian aktual

Jalankan skrip berikut dari root repository setelah mengekstrak lampiran di luar checkout. Gunakan source kandidat dengan hash yang tercantum di [audit](LEGACY_AUDIT.md). Skrip menggunakan modul bawaan Node dan menyediakan mock dalam memori untuk SpreadsheetApp, LockService, binding serta tanggal. Data fixture sepenuhnya dummy.

```sh
TZ=Asia/Jakarta node --test-reporter=tap docs/audit/legacy-checks.cjs /path/hasil-ekstraksi/legacy/v1.3.2
```

Dieksekusi pada Node v24.22.3. Hasil 12 pemeriksaan, 12 lulus, 0 gagal, 0 dilewati. T01–T08 memeriksa hasil yang diharapkan dari kandidat. O01–O04 mencatat penyimpangan yang terbukti pada kandidat sehingga hasil lulus pada empat observasi itu berarti perilaku tersebut berhasil dikonfirmasi.

| ID | Assertion yang lulus |
| --- | --- |
| T01 | JavaScript `Code.gs` dan satu skrip inline `Index.html` dapat diparse. |
| T02 | Gajian tanggal 31 menghasilkan siklus 29 Feb–31 Mar pada tahun kabisat dan 31 Des–31 Jan saat pergantian tahun. |
| T03 | Setelah transaksi dummy, BCA Rp10.655, DANA Rp950 dan kas total Rp11.605. Pengeluaran siklus Rp395, biaya Rp95 dan pokok transfer Rp950. Baris batal, sebelum baseline atau masa depan dikecualikan dari saldo. |
| T04 | Satu baris untuk retry ID yang sama dan pembatalan kedua idempoten. Kas kembali Rp10.000. |
| T05 | Utang tak tertaut dapat dihapus tanpa mengubah ledger dan saldo. Utang dengan referensi tercatat dan referensi yang sama setelah batal ditolak. |
| T06 | Pokok cicilan mengurangi sisa utang, fee tidak mengurangi pokok. Rasio 40% dengan satu cicilan belum ditentukan, utang yang disembunyikan tetap diperhitungkan, dan pembatalan memulihkan kewajiban. |
| T07 | Pengeluaran mingguan Rp105 dan bulanan Rp175, tahun parsial, tabungan Rp200, perubahan minggu sepadan Rp85. |
| T08 | Setup yang ditinjau dengan Rp0 tetap memenuhi satu langkah panduan. |
| O01 | ID yang sama dengan perubahan nominal tetap mendapat tanda duplikat; ledger mempertahankan nilai pertama. |
| O02 | Rekening tidak dikenal memberi Rp0 pada snapshot, Rp100 pada budget terpetakan dan Rp100 pada insight. |
| O03 | Satu baris pengeluaran Rp100 + fee Rp5 dihitung satu transaksi di snapshot dan dua komponen di insight. |
| O04 | Kunci baseline terbuka saat satu-satunya transaksi berstatus batal. |

Pemeriksaan tambahan yang dijalankan ialah CRC seluruh lima entri ZIP, SHA-256 sumber, scan pola sensitif tiga file teks legacy, inspeksi PNG, dan pemeriksaan statis terhadap 153 ID DOM dan rujukan literal. Tidak ada aplikasi 2.0 atau manifest package untuk install/build. Fungsi browser, formula Google Sheets, runtime Apps Script, deployment/izin aktual, kompatibilitas template, perilaku lock riil, migrasi, dan OAuth belum diuji. Mock tidak memodelkan evaluasi formula, otorisasi, format/timing Sheets, konkurensi, atau timeout jaringan.

## Matriks regresi yang direncanakan

Buat fixture dengan kas awal, kalender tetap, dua rekening reguler, dua kantong, utang aktif/lunas tanpa dan dengan referensi, budget lama dan per siklus, serta data rusak yang sengaja diisolasi. Untuk setiap kasus rekam versi, timezone/locale, input dummy, ekspektasi, hasil, dan selisih. Gunakan hasil kandidat sebagai pembanding dan catat perubahan semantik yang disetujui.

| ID | Cakupan | Kasus, kriteria lulus dan tingkat uji |
| --- | --- | --- |
| R01 | F02–F03, F14 | Siklus tanggal 1/29/30/31, Februari biasa/kabisat, tengah malam dan tahun baru; baseline inklusif, akhir siklus eksklusif; setup nol, urutan akun tertukar, akun duplikat dan safety lock. Unit + Sheets dummy. T02/T08 dan O04 mencakup sebagian. |
| R02 | F04–F06 | Ketiga tipe, fee nol/non-nol, transfer dengan selisih, asal=tujuan ditolak, kategori/akun asing dan nominal buruk, sebelum baseline/masa depan/batal. Rekonsiliasi debit/kredit, kas total dan arus bersih. Unit + UI + Sheets dummy. T03/O02 mencakup sebagian. |
| R03 | F04, F07 | Timeout sebelum/sesudah append, retry payload sama dan ID sama dengan payload berbeda, refresh, dua klien, pembatalan dua kali, dan 10 catatan terakhir. Satu efek untuk satu operasi dan konflik eksplisit sesuai keputusan D02. Unit mock + integrasi. T04/O01 mencakup sebagian. |
| R04 | F08, F16 | Manual dan ketiga preset dengan sisa pembulatan, input melebihi basis, gaji aktual vs estimasi, gaji tambahan/batal, fallback v0.6 dan mapping, upsert per siklus, budget tidak mengubah kas. Unit + UI + Sheets dummy. |
| R05 | F09–F11 | Buat/edit opsi, K–L kosong, formula H–J pada locale uji, pembayaran pra-mulai/prabaseline/lewat tempo/lebih dari sisa/batal, batas 30%, rasio tanpa gaji. Hapus utang tanpa referensi termasuk kartu lunas, tolak ID ganda, referensi aktif/batal, dan race hapus vs bayar. Rekonsiliasi saldo, budget, semua utang dan riwayat sebelum/sesudah. Unit + Sheets dummy + browser. T05–T06 mencakup sebagian. |
| R06 | F06, F12–F13 | Minggu sepadan, batas baseline, bulan/tahun historis dan parsial, hari masa depan, kategori fee dan count, saldo kantong dan tarik/isi. Uji pergantian periode UI, laporan kosong dan breakdown. Unit + browser. T07/O02/O03 mencakup sebagian. |
| R07 | F01, F14–F15 | Ikat salinan benar/salah, pemulihan akses, onboarding Rp0, menu/link, help, health check, error/loading, keyboard, reduced motion dan perangkat. Integration dummy dan review visual. |
| R08 | M1/M6 | Dua akun uji terpisah, scope `drive.file`, buat/pilih file yang diizinkan, kepemilikan dan penolakan file lain, denied consent, expiry/revoke, disconnect, logout, dan inspeksi log/cache. Error kuota/retry memakai mock atau injeksi kegagalan yang terkendali. Tes live memerlukan persetujuan tahap terkait. |
| R09 | M3/M6 | Dry run migrasi dengan template bersih, tab tambahan, format/ID lama, row rusak, retry, perubahan input setelah preview, cancel, rollback, dan ekspor/restore. Rekonsiliasi independen cocok dan file 1.x tetap bisa dipakai. |
| R10 | M1/M7 | Build reproducible, validasi kuota/biaya Rp0, update frontend yang telah disetujui dengan file dummy tetap utuh, rollback versi dan QC perangkat nyata. Catat versi, bukti dan persetujuan terpisah. |

## Strategi migrasi yang diusulkan

1. **Verifikasi sumber.** Bandingkan versi live dan semua tab terhadap kandidat pada template bersih/dummy milik pemilik. Minta artefak D01. Tetapkan timezone, locale, versi skema serta kebijakan histori. Simpan inventaris backup tanpa menaruh nilai dan ID file pribadi di GitHub.
2. **Siapkan salinan.** Setelah uji disetujui, pemilik membuat atau memilih salinan dummy di akunnya. Pertahankan workbook dan deployment 1.x sebagai rollback. 2.0 mengakses file melalui `drive.file` dengan persetujuan pengguna. Simpan backup dan target migrasi di akun pengguna.
3. **Preflight baca saja.** Fingerprint header, versi/mapping dan snapshot sumber; enumerasi tab termasuk yang tidak dikenal. Periksa ID duplikat, tanggal string vs sel Date, status, uang integer/rentang, akun/kategori asing, rumus, referensi putus, tab kurang dan K–L opsional. Tampilkan rincian konflik lokal untuk keputusan. Hentikan write jika ada selisih yang belum diputuskan atau input berubah sejak preview.
4. **Normalisasi tanpa membuang histori.** Pertahankan ID transaksi/utang, timestamp, status, catatan, referensi, fee gabungan, siklus/estimasi dan saldo awal. Kaitkan nama rekening ke ID baru secara deterministik dan simpan pemetaan di file pengguna. Simpan representasi mentah terpisah pada salinan untuk baris historis, termasuk batal/prabaseline serta data di luar skema. Pertahankan formula sumber sebagai bukti di backup dan bandingkan hasil formula dengan engine; perubahan formula perlu review.
5. **Jalankan dry run historis.** Bandingkan jumlah/ID per status, nominal dan fee, saldo setiap rekening, arus bersih, transfer, tabungan, sisa utang/status/rasio, budget per siklus dan agregat kalender. Kriteria lulus ialah nol rupiah selisih tanpa penjelasan, tanpa ID hilang/ganda, seluruh linkage tertelusur, dan semua fitur F01–F16 yang tervalidasi memiliki jalur parity. Selisih aturan lama dilaporkan beserta persetujuan pemilik.
6. **Commit migrasi hanya setelah persetujuan.** Tulis ke target terpisah, dengan versi skema, ID operasi, penanda tahap dan fingerprint sumber/tujuan tersimpan di file pengguna. Preflight ulang sebelum menulis. Jika write putus, verifikasi checkpoint dan keadaan nyata sebelum retry. Operasi replay harus menghasilkan ID dan isi yang sama. Sinkronisasi dua arah tetap usulan terbuka dan memerlukan pengujian konsistensi.
7. **Rollback dan exit.** Jika rekonsiliasi gagal atau akses bermasalah, hentikan write 2.0, gunakan kembali 1.x/salinan backup yang diverifikasi, lalu periksa transaksi yang dibuat setelah cutover agar tidak hilang saat rekonsiliasi balik. Jika memakai sheet staging, simpan bukti lokal atau di file pengguna sebelum pembersihan eksplisit. Untuk PR M0 sendiri, pemilik dapat menutup draft bila memilih tidak melanjutkan; artefak audit tidak memiliki efek runtime.

Saat ini proses siap untuk review M0. Uji migrasi aktual dan pekerjaan M1 bergantung pada persetujuan serta artefak dummy.
