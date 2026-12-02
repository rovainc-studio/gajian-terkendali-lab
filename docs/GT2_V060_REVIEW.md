# GT2 v0.6.0 · Ringkasan harian dan laporan

Draft Issue #41 memakai main `52b09f0` sebagai basis. Pratinjau berjalan dengan Node 24, `npm ci`, dan `npm run dev:v050` di `http://127.0.0.1:5179/v050.html`. Data contoh lokal dimulai ulang saat dimuat ulang. [Issue #41](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41)

## Tampilan

| Perangkat | Tema terang | Tema gelap |
| --- | --- | --- |
| Ponsel 390 × 844 | [Ringkasan](v060-evidence/ponsel-ringkasan-terang.webp) · [Laporan](v060-evidence/ponsel-laporan-terang.webp) | [Ringkasan](v060-evidence/ponsel-ringkasan-gelap.webp) · [Laporan](v060-evidence/ponsel-laporan-gelap.webp) |
| Desktop 1440 × 1000 | [Ringkasan](v060-evidence/desktop-ringkasan-terang.webp) · [Laporan](v060-evidence/desktop-laporan-terang.webp) | [Ringkasan](v060-evidence/desktop-ringkasan-gelap.webp) · [Laporan](v060-evidence/desktop-laporan-gelap.webp) |

[Simulasi saat perkiraan belanja menghasilkan defisit](v060-evidence/desktop-simulasi-defisit.webp)

![Ringkasan desktop dalam tema terang](v060-evidence/desktop-ringkasan-terang.webp)

## Yang bisa digunakan

- **Ringkasan** menampilkan Rp6.297.500 kas contoh yang terbagi antara Rp3.697.500 operasional dan Rp2.600.000 tabungan. Sisa alokasi dihitung terhadap pengeluaran serta perpindahan tabungan yang sudah tercatat. Cicilan menampilkan jumlah yang masih terbuka atau tanda belum pasti. Gajian contoh berikutnya 23 hari lagi.
- **Laporan** membuka siklus berjalan secara default dan menyediakan siklus sebelumnya. Pilihan bulanan, tahunan, dan rentang tanggal menghitung arus kas hingga hari bisnis Asia/Jakarta yang diketahui. Periode berjalan dibandingkan dengan rentang tepat sebelumnya, sepanjang jumlah hari yang sudah tercakup. Perbandingan muncul jika kedua rentang mempunyai klasifikasi lengkap dan awal periode terpilih tercakup.
- Posisi awal dan akhir diperiksa terhadap ledger rekening. Pemasukan, pengeluaran ekonomi, pencairan bruto, pokok, perpindahan tabungan, penyesuaian, dan debit belum terklasifikasi ditampilkan terpisah. Kas menggunakan pencairan bruto dan biaya terkait. Jumlah biaya yang belum dipetakan adalah bagian dari pengeluaran. Perpindahan tabungan bersifat internal. Rentang tanpa cakupan, kas belum terkonfirmasi, sebagian cakupan, dan nilai Rp0 memiliki tampilan berbeda.
- Grafik memakai nama dan nilai snapshot transaksi. Satu kategori dapat memiliki beberapa nama historis. Biaya tanpa snapshot terkumpul di satu baris dengan labelnya sendiri. Klik kategori atau arus kas untuk melihat transaksi sumber dengan filter rentang dan status aktif. Riwayat reguler tetap memperlihatkan penggantian dan pembatalan.
- **Catat lokal** dapat dibuka dengan kategori pengeluaran terakhir yang masih aktif. Nominal dipilih ulang. Riwayat mengelompokkan transaksi menurut tanggal, kategori dapat dicari, dan Pengaturan menyediakan panduan memulai data contoh. Simulasi dan unduh CSV tersedia hanya dalam pratinjau lokal.

### CSV lokal

Satu baris berisi batas periode terpilih dan tercakup, status `complete` atau `partial`, serta status klasifikasi `confirmed` atau `partial`. Kolom rupiah bulat bertanda meliputi `income_idr`, `expense_idr`, `financing_idr`, `principal_idr`, `savings_idr`, `adjustments_idr`, `unknown_idr`, `unmapped_idr`, `opening_idr`, `closing_idr`, dan `net_idr`. Ekspor hanya mencakup agregat pilihan. Kategori, baris transaksi, data pembanding, dan cadangan ledger berada di luar cakupan CSV.

## Keputusan kebijakan yang masih diperlukan

| Keputusan | Kandidat yang bisa dicoba | Keputusan sebelum penggunaan nyata |
| --- | --- | --- |
| Dana yang tersedia hingga gajian | Saldo operasional aktual dikurangi sisa jadwal sebelum gajian (termasuk tunggakan dan utang tersembunyi), lalu cadangan pilihan untuk target tabungan yang belum tercapai. Batas harian dibulatkan ke bawah hingga rupiah penuh, termasuk saat defisit. | Tentukan jenis reservasi yang sah dan cara memasangkannya dengan kewajiban, pembayaran parsial, pengeluaran rutin, dan kewajiban di luar jadwal. |
| Proyeksi payday | Dana tersisa dikurangi asumsi belanja harian × jumlah hari kalender Asia/Jakarta, dari hari ini hingga sehari sebelum gajian. Perkiraan gaji dan saldo tabungan dikecualikan. Perhitungan ditahan jika kas, histori, alokasi debit, sisa jadwal, atau asumsi yang dipakai belum diketahui. | Setujui jam pemotongan hari berjalan, jadwal pemasukan mendatang yang dapat dipercaya, serta cara menyajikan ketidakpastian pada asumsi pengguna. |
| Simulasi pembelian | Kandidat membandingkan proyeksi yang sama sebelum dan sesudah mengurangi satu harga pembelian hipotetis. | Putuskan tanggal pembelian, rekening sumber, perlakuan biaya dan cicilan baru, serta syarat cakupan. Perhitungan pembelian belum diimplementasikan. |

Prioritas berikutnya adalah kontrak koreksi/pembatalan debit utang beserta dampak pada hubungan jadwal, lalu pencairan bertahap beserta rekonsiliasi bruto, neto, dan biaya. Recurring, langganan, tujuan/pocket tabungan, serta siklus fleksibel menunggu definisi dan keputusan penyimpanan K06–K09. Angka harian masih eksperimen. Kesiapan komersial masih bergantung pada Access dan aset hosted, Safari fisik, akun kedua dan pasangan perangkat, witness/pemulihan/kapasitas komersial, serta provenance legacy.

## Verifikasi dan rollback

Lihat log pengujian di [bukti otomatis](v060-evidence/verification.txt). Baseline hosted v0.5.0 memakai laporan pemilik untuk 5/5 diagnostik dummy, ledger 32/63, dan rekonsiliasi Rp0. Untuk membatalkan pratinjau lokal, hentikan proses lokal atau tutup draft PR. [Bukti hosted pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/40#issuecomment-7339322237)
