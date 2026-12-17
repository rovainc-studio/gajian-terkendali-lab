# GT2 Sprint 04 · Umpan balik simpan dan CSV

Kandidat memakai baseline Customer Alpha `0f50b8d6` dan mempertahankan desain Sprint 02 serta onboarding Sprint 03.

## Pengukuran

| Pemeriksaan | Sprint 03 | Kandidat Sprint 04 |
| --- | ---: | ---: |
| Chunk JavaScript utama hasil build Vite | 503,64 kB | 504,25 kB |
| Chunk utama gzip hasil build | 153,99 kB | 154,19 kB |
| Tombol masuk siap, median WebKit iPhone 13 dengan respons sesi sintetis dan aset lokal | 215 ms | 215 ms |

Untuk pengukuran WebKit, buat konteks baru setiap kali, muat dua artefak bergantian pada origin pelanggan melalui intersepsi lokal, dan ukur waktu dari navigasi hingga tombol Google aktif. Satu pemanasan per artefak diikuti tujuh pengukuran. Rentang 206–228 ms pada baseline dan 202–227 ms pada kandidat. Alur ini mengukur startup halaman masuk dalam fixture dan tidak mewakili perangkat fisik atau sinkronisasi Google.

Tiga sampel HTTPS aktual dari PC pada baseline produksi menunjukkan median total HTML 107 ms, chunk utama 178 ms (151.898 byte transfer), serta state anonim 214 ms. Bukti Google Hosted sebelumnya mencatat satu simpan terverifikasi 4,38 detik, dengan batch tulis 3,19 detik dan baca balik 0,56 detik. Sampel provider itu historis dan menggunakan jurnal uji. Pengukuran ulang pada jurnal Google dummy dengan versi Sprint 03 dan kandidat masih terbuka. [Bukti Hosted sebelumnya](GT2_RELEASE_CRITICAL_PATH.md#p1--jalur-kritis)

Durasi startup lokal berada dalam rentang variasi yang sama. Pertahankan warning ukuran di backlog sampai ada bukti perangkat fisik yang menunjukkan dampak material. Jalur batch, konfirmasi baca balik, pemulihan pending, dan jumlah request tetap sama.

## Perilaku kandidat

- Saat simpan berlangsung, aplikasi menampilkan verifikasi. Saat pengguna memeriksa simpan tertunda, aplikasi menampilkan status pemeriksaan. Tindakan simpan tetap terkunci selama hasil belum pasti. Sesi yang menemukan transaksi tertunda sudah tersimpan menampilkan **Tersimpan** setelah jurnal diverifikasi. Konflik tetap meminta pemeriksaan Riwayat sebelum pengguna mencoba lagi.
- CSV mempertahankan kolom awal dan menambah **Anggaran pengeluaran**, **Perubahan total kas (Rp)**, **Pengeluaran transaksi (Rp)**, dan **Biaya transaksi (Rp)**. Anggaran mengikuti klasifikasi historis saat transaksi dicatat, termasuk koreksi dan pemetaan kosong. Perubahan kas memakai posting rekening dari engine. Pokok transfer internal tidak menambah pengeluaran, sedangkan biaya mengikuti aturan engine.
- Ekspor memakai filter Riwayat yang aktif dan menunggu seluruh histori terverifikasi. Rekap transaksi mencakup transaksi aktif yang ditampilkan Riwayat. Penyesuaian saldo awal dan peristiwa di luar Riwayat tetap tersedia pada jurnal dan laporan kas.
- Ekspor mengutip setiap kolom teks dan menambahkan penanda teks pada awalan yang dapat dianggap formula, termasuk varian lebar penuh. Kolom nominal tetap numerik. Saat mengimpor ulang CSV yang sudah diedit atau disimpan ulang, pilih tipe **Teks** untuk kolom catatan, kategori, dan nama rekening. Perlakuan terhadap format CSV yang disimpan ulang bergantung pada aplikasi spreadsheet. [Panduan CSV Injection dari OWASP](https://community.owasp.org/attacks/CSV_Injection)

Sprint 04 menunggu review. Deployment memerlukan otorisasi tersendiri.
