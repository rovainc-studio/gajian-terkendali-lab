# Gajian Terkendali 2.0 · Panduan penggunaan MVP

Gunakan nominal dan nama fiktif saat uji. [Product QC](https://product-qc-private.gt2-native-alpha.pages.dev/) adalah jurnal latihan dalam satu tab. Pilih **Mulai sesi latihan** untuk melihat contoh Rp980.000. Memuat ulang halaman memulai latihan baru. Untuk penggunaan Hosted Connected dari HP, masuk dengan Google dan buka workbook privat yang sama dari perangkat mana pun. [Panduan Hosted Connected Alpha](GT2_HOSTED_CONNECTED_ALPHA.md)

## Mulai menggunakan GT2

1. Setelah menerima undangan, buka tautan GT2 dan pilih **Masuk dengan Google** memakai akun pribadi yang akan memiliki workbook.
2. Pada perangkat pertama, isi tanggal dan saldo awal, lalu pilih **Buat spreadsheet pribadi** satu kali. Jika hasilnya belum jelas, hubungkan ulang dengan akun yang sama dan periksa workbook yang ditemukan.
3. Catat transaksi di GT2. Buka **Pengaturan → Penyimpanan pribadi → Buka spreadsheet** untuk melihat workbook Anda. Pertahankan workbook dalam kondisi privat dan lakukan koreksi dari GT2 agar jurnal tetap dapat diverifikasi.
4. Untuk membuka GT2 di perangkat lain, gunakan akun Google yang sama. Jika penyimpanan tertunda, pilih **Periksa ulang simpan** sebelum mencatat ulang. Saat meminta bantuan, cukup laporkan pesan dan versi checkpoint. Simpan token, arsip, dan isi jurnal secara privat.

Hosted Connected menggunakan izin Google `drive.file` dan menyimpan jurnal di satu workbook privat milik akun Anda. Batas saat ini 512 perubahan tersimpan per workbook, termasuk koreksi dan perubahan pengaturan. Saat batas tercapai, pembacaan dan ekspor tetap tersedia setelah verifikasi.

## Mencatat dan memeriksa saldo

- **Ringkasan** memperlihatkan kas tersedia, tabungan, total kas, arus minggu/bulan/tahun, utang aktif, dan rekonsiliasi. Selama verifikasi simpan berlangsung, angka yang terlihat adalah saldo terakhir yang sudah diperiksa.
- **Catat** dimulai dari nominal. Pilih **Masuk**, **Keluar**, atau **Pindah**, lalu periksa tanggal, rekening, kategori, dan biaya tambahan bila ada. Tulis rupiah bulat. Kolom yang menerima saldo negatif menyediakan kontrol tanda **Negatif**. Untuk transfer, kosongkan nominal diterima jika sama dengan kirim; isi nominal aktual jika ada selisih.
- **Riwayat** mengelompokkan transaksi berdasarkan tanggal. Pilih **Semua**, **Pemasukan**, **Pengeluaran**, **Transfer**, atau **Cicilan** untuk menyesuaikan ringkasan, daftar, dan rekap unduhan. Buka detail transaksi lalu pilih **Tinjau untuk koreksi** bila fakta perlu diubah. Untuk membatalkan, buka **Batalkan transaksi** dan isi alasannya. Periksa kembali saldo dan jejak perubahan.
- **Rencana** mengatur hari gajian, perkiraan gaji dan alokasi. Di **Catat → Bayar cicilan**, seluruh debit mengurangi pokok secara default. Centang **Pembayaran mencakup bunga atau biaya** jika ada, lalu periksa ringkasan sebelum menyimpan. GT2 mencatat debit sekali. Di **Utang**, buka kartu utang untuk menghapus salah input tanpa histori atau mengarsipkan tampilan dari Ringkasan. Arsip tampilan mempertahankan utang, histori, dan perhitungan saldo. **Kelola** menampilkan rekening, kategori, saldo awal dan penyesuaian yang didukung mode sesi. Pada iPhone, buka **Pengaturan** di bagian atas untuk menuju **Kelola** atau **Laporan**. **Laporan** menyediakan minggu berjalan, bulan atau tahun pilihan, siklus gajian, dan rentang tanggal. Grafik memakai pengeluaran terklasifikasi dan mencatat pokok terbayar secara terpisah. CSV tersedia setelah histori terverifikasi.

Setelah versi refinement dipublikasikan, buka ulang tab Connected lama sebelum menulis. Metadata dan entri penghapusan baru memerlukan versi aplikasi yang memahami format jurnal tersebut.

Pada kandidat refinement v02, **Rencana → Ubah jadwal** dan **Susun anggaran** atau **Ubah anggaran** membuka panel edit dengan nilai tersimpan. **Riwayat → Unduh rekap transaksi** mengekspor transaksi aktif sesuai filter setelah histori lengkap terverifikasi. Di Hosted Connected, **Pengaturan → Penyimpanan pribadi → Buka spreadsheet** membuka workbook privat yang terverifikasi untuk sesi tersebut.

Pada kandidat kapasitas Hosted berikutnya, peringatan muncul saat sisa penulisan terverifikasi tinggal 20 perubahan. Pilih **Unduh arsip jurnal** untuk menyimpan salinan terverifikasi. Setelah batas tercapai, riwayat, laporan, dan arsip tetap tersedia. Jika simpan tertunda, periksa hasil simpan sebelum mengunduh arsip.

Tombol **Catat cepat** di Ringkasan memilih jenis transaksi dan memfokuskan nominal. Saat menyimpan, ikuti pesan verifikasi sebelum mencatat transaksi berikutnya. Tanda centang muncul setelah perubahan terverifikasi. Preferensi pengurangan gerak perangkat menonaktifkan animasi tanda centang dan indikator verifikasi.

Sebelum menyimpan pengeluaran dengan biaya tambahan, cek **Total debit** di Catat. Di **Ringkasan → Arus kas**, buka **Distribusi kas keluar** untuk melihat pengeluaran, biaya, dan cicilan. **Laporan** memakai periode yang dipilih untuk ringkasan, grafik, dan CSV. Pilih **Siklus gajian berjalan**, **Bulan kalender**, atau **Tahun kalender**. Arus kas bersih menambahkan pencairan utang bruto ke pemasukan sebelum mengurangi total kas keluar. Biaya transfer masuk kas keluar, sedangkan perpindahan pokok antarrekening tetap netral. Di lembar **Sunting anggaran**, batang alokasi dan nominal mengikuti preset yang sedang dipilih.

- **Rencana → Realisasi anggaran** membandingkan pengeluaran terpetakan, pembayaran cicilan, dan perpindahan neto ke simpanan dengan alokasi siklus. Nominal yang belum terpetakan atau belum terklasifikasi ditampilkan terpisah.
- Detail **Transfer** di Riwayat menunjukkan debit rekening asal, dana yang diterima, dan total biaya termasuk selisih kirim dan terima. Rekening yang disembunyikan dari daftar Ringkasan tetap masuk hitungan total kas.
- Pilihan **Tema** di Hosted Connected tersimpan pada browser yang sama jika penyimpanan perangkat tersedia. Pilih **Sistem** untuk mengikuti tema perangkat.

## Pilot lama dengan pengawas

1. Pada perangkat A, buka origin lokal yang disiapkan pengawas, isi kode perangkat yang diberikan secara privat, dan pilih **Siapkan koneksi**. Gunakan akun uji M1 yang sudah disetujui. Aktifkan checkpoint lokal pada perangkat uji sesuai arahan pengawas.
2. Periksa **Tanggal dan saldo awal workbook baru**. Pilih **Buat satu workbook dummy** sekali. Spreadsheet dibuat di My Drive milik akun uji. Pertahankan izin privat dan lakukan perubahan lewat aplikasi selama sesi.
3. Setelah saldo dan versi terverifikasi, unduh identitas workbook dari layar koneksi. Buka **Pengaturan → Periksa atau pulihkan sesi** untuk **Unduh arsip** dan **Unduh bukti terpisah**. Simpan identitas serta arsip secara privat. Simpan bukti terbaru di sumber tepercaya yang terpisah dari workbook, arsip, dan perangkat A.
4. Pada perangkat B, gunakan kode B dan akun yang sama. Masukkan identitas serta bukti terbaru dari sumber terpisah, cocokkan versinya, lalu pilih **Pasangkan dengan bukti**. B memeriksa saldo dan laporan dalam mode baca saja.
5. Saat konfirmasi simpan tertunda, pertahankan checkpoint. Gunakan **Buka checkpoint tersimpan** dengan identitas dan bukti yang dirujuk pengawas, lalu **Periksa ulang simpan** bila tersedia. Pada pilot terbatas, pemeriksaan ACK tidak mengirim ulang batch. Bila hasil tetap meragukan, atau identitas, izin, maupun versi bukti berbeda, hentikan sesi dan laporkan pesan serta nomor versi kepada pengawas. Jaga kerahasiaan kode perangkat, akun, dan workbook.

## Cakupan Connected

| Kemampuan | Cakupan kandidat pilot Connected aktual |
| --- | --- |
| Rekening dan saldo | Pembuatan saldo awal, rekening operasional/simpanan, ubah nama dan sembunyikan rekening, serta penyesuaian saldo bertanggal. |
| Jurnal berjalan | Pemasukan, pengeluaran, biaya, transfer normal termasuk nilai terima positif yang berbeda, kategori, koreksi dan batal beralasan. |
| Rencana, utang dan analisis | Rencana gajian dan alokasi, utang dengan satu pencairan, pencatatan debit cicilan serta konfirmasi pembagian, laporan dari histori terverifikasi. |
| Pemulihan | Baca balik ACK tertunda, pairing baca saja pada B, arsip, identitas dan bukti head terpisah. Bukti terbaru tetap bergantung pada sumber tepercaya; rollback gabungan workbook dan bukti berada di luar jaminan pilot. |
| Khusus latihan | Revisi saldo awal setelah pembuatan, catatan sebelum saldo awal, arsip/pulih rekening, reklasifikasi transaksi lama, transfer dengan penerimaan Rp0, bukti cicilan lama, dan koreksi/batal pembayaran cicilan tertaut. |

Rehearsal dua perangkat memakai fixture berbentuk Google Drive dan Sheets dan memeriksa 12 mutasi pada batas pilot. Build aktual membutuhkan persetujuan satu sesi yang terikat SHA dan akun uji. Penerimaan aktual dan hasil Safari iPhone dicatat pada sesi pemilik. [Oracle dan batas sesi](GT2_MVP_ACCEPTANCE.md)
