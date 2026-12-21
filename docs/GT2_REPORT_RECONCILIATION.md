# Rekonsiliasi Unduh Rekap GT2

## Temuan awal

Tree aplikasi 598246d sama dengan main c12bb0c. Sebelum perubahan, empat tes category-mapping lulus termasuk pembuatan CSV sintetis. Di layout4-daily/main.tsx, exportHistory memanggil historyCsv lalu saveFile (Blob, URL objek, anchor). Unduhan JSON adalah arsip terpisah. Tidak ditemukan handler XLSX/PDF pada jalur ini maupun dependensi pembuat kedua format. Contoh XLSX/PDF lama milik owner tidak tersedia untuk perbandingan.

CSV Sprint 04 berisi 14 kolom transaksi tanpa desain cetak. Hanya jenis transaksi yang difilter. Debit cicilan belum memisahkan pokok dan biaya untuk pembaca CSV. Sekarang tiga kolom disisipkan sebelum Catatan untuk pokok, biaya pembiayaan dan debit belum terklasifikasi. Integrasi berbasis nomor kolom perlu menyesuaikan. BOM, koma, CRLF, pengutipan, pemeriksaan NFKC dan tiga kolom penutup dipertahankan.

## Sampel 1 November sampai 1 Desember 2026

31 transaksi aktif sintetis, seluruh kategori dan jenis. Saldo awal Rp980.000. Data berasal dari fixtures REST lokal. Koreksi mengganti Rp100 dengan Rp50.000. Transfer Rp250.000 memindahkan uang antar rekening dengan biaya Rp13. Pembayaran Rp200.000 terdiri dari pokok Rp180.000 dan biaya Rp20.000.

| Ukuran (Rp) | Engine | CSV | XLSX | PDF |
|---|---:|---:|---:|---:|
| Pemasukan | 12.500.000.000 | 12.500.000.000 | 12.500.000.000 | 12.500.000.000 |
| Pengeluaran dan biaya | 961.657 | 961.657 | 961.657 | 961.657 |
| Pokok terbayar | 180.000 | 180.000 | 180.000 | 180.000 |
| Belum terklasifikasi | 0 | 0 | 0 | 0 |
| Arus kas bersih | 12.498.858.343 | 12.498.858.343 | 12.498.858.343 | 12.498.858.343 |

Pengeluaran = belanja Rp941.000 + biaya transaksi Rp657 + biaya pembiayaan Rp20.000. Kas akhir engine Rp12.499.838.343 setelah saldo awal. Selisih Rp0. CSV menjumlahkan F untuk Pemasukan, P + Q + K untuk pengeluaran, J untuk pokok, L untuk belum terklasifikasi dan O untuk perubahan kas. Debit cicilan tidak ditambahkan lagi.

## Reproduksi dan batas

- Jalankan npm ci dan npx vitest run --testTimeout=60000 --maxWorkers=2 tests/layout4/{report,category-mapping,pilot-finance,journal-continuity,journal-hosted-volume-storage}.test.ts di Bash. 25 tes lulus. Untuk menghasilkan ulang sampel gunakan Node 24, pilih direktori keluaran baru, lalu jalankan `GT2_SAMPLE_DIR=/tmp/gt2-review npx vitest run tests/layout4/report.test.ts` di Bash. File bernama GT2.csv, GT2.xlsx, GT2.pdf di direktori tujuan akan ditulis ulang. Tes juga memeriksa signature dan jumlah halaman PDF.
- Komponen unduhan dibangun lokal dengan Vite. Chromium dan WebKitGTK 2.52 mengunduh tiga format. Pengujian terisolasi dari sesi Google. Belum diuji di Safari iPhone atau akun nyata.
- Parser csv dan openpyxl membandingkan tiap baris, tipe tanggal dan angka, lima sheet, filter, freeze panes dan ketiadaan formula. PyMuPDF membaca ringkasan dan merender seluruh tiga halaman A4. Inspeksi visual mencakup kepala tabel berulang, catatan panjang, nomor halaman dan transfer.
- Cakupan mengikuti transaksi aktif Riwayat. Mutasi di luar Riwayat seperti penyesuaian saldo tidak diikutkan. Anggaran menunjukkan realisasi historis tanpa biaya. Tanggal dan kategori tambahan hanya berlaku untuk unduhan. Excel dibatasi 15 digit demi presisi. Gunakan CSV untuk nominal lebih panjang. Font DejaVu Sans tidak mencakup semua emoji atau aksara.
- Build klien hosted-commercial memakai origin dan ID sintetis. Chunk utama naik dari 154,99 menjadi 157,96 kB gzip (+2,97 kB). Chunk dinamis XLSX 929 kB (257 kB gzip), PDF 1.458 kB (631 kB gzip). Vite memberi peringatan ukuran. ExcelJS, jsPDF dan AutoTable berlisensi MIT, font DejaVu memakai ketentuan Bitstream Vera dan tambahan domain publik sesuai LICENSE. Lisensi disertakan saat build. Seluruh pemrosesan laporan lokal. Uji volume maksimum untuk PDF dan XLSX di perangkat terbatas masih diperlukan.
- Rollback kode melalui revert PR setelah persetujuan. Tidak ada migrasi. Jangan deploy dari draft.


## Verifikasi tambahan

- Chromium dengan filter 15 November 2026 dan kategori Gaji menghasilkan satu transaksi. Perubahan kas Rp12.500.000.000 pada ketiga format. Periode kosong menonaktifkan unduhan. Tanggal terbalik dan kegagalan memuat modul XLSX menampilkan pesan.
- Pemeriksaan koordinat teks, urutan tanggal per transaksi dan identitas halaman lulus. Jumlah Kategori, Cicilan dan Anggaran cocok dengan sumber. CSV dari tes identik dengan unduhan Chromium dan hasil render pratinjau PDF sama.
- Di luar ekspor, tes sintetis `tests/layout4/customer-auth.test.ts:126` menerima HTTP 200 ketika mengharapkan 401. Terulang pada kode aplikasi baseline dan branch ekspor saat dijalankan terpisah. Perlu peninjauan terpisah sebelum rilis. Tidak ada perubahan autentikasi atau verifikasi akun nyata.
- Suite Layout 4 pada 02648b7 dengan dua worker menghasilkan 179 lulus, 2 dilewati dan 3 gagal. Selain kasus autentikasi di atas, pilot-capacity dan sheets-proof (512 versi) melewati timeout 60 detik saat pengujian paralel. Batas tes tidak diubah. Tes laporan diperluas sesudahnya untuk memeriksa PDF dan menghasilkan ulang tiga sampel. Tes tersebut dan typecheck lulus.
- Uji tambahan GT2_MAX_DEPTH_READBACK untuk 29.994 baris dihentikan setelah 20 menit tanpa hasil akhir, melampaui timeout 15 menit dalam tes. Kapasitas maksimum belum terverifikasi.
