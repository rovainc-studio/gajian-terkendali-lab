# Gajian Terkendali 2.0 · Panduan penggunaan MVP

Gunakan nominal dan nama fiktif saat uji. [Product QC](https://product-qc-private.gt2-native-alpha.pages.dev/) adalah jurnal latihan dalam satu tab. Pilih **Mulai sesi latihan** untuk melihat contoh Rp980.000. Memuat ulang halaman memulai latihan baru. Untuk sesi Connected bersama pengawas, gunakan [paket acceptance](GT2_MVP_ACCEPTANCE.md).

## Mencatat dan memeriksa saldo

- **Ringkasan** memperlihatkan saldo terverifikasi, kas operasional, simpanan, arus dan selisih. Selama verifikasi simpan berlangsung, angka yang terlihat adalah saldo terakhir yang sudah diperiksa.
- **Catat** menyediakan pemasukan, pengeluaran, dan transfer. Pilih tanggal, rekening sumber dan kategori, lalu periksa nominal serta biaya. Tulis rupiah bulat. Kolom yang menerima saldo negatif menyediakan kontrol tanda **Negatif**. Untuk transfer, kosongkan nominal diterima jika sama dengan kirim; isi nominal aktual jika ada selisih.
- **Riwayat** mengelompokkan transaksi berdasarkan tanggal. Gunakan **Saring jenis transaksi** untuk melihat jenis tertentu, lalu buka detail transaksi. Pilih **Tinjau untuk koreksi** bila fakta perlu diubah. Untuk membatalkan, buka **Batalkan transaksi** dan isi alasannya. Periksa kembali saldo dan jejak perubahan.
- **Rencana** mengatur hari gajian, perkiraan gaji dan alokasi. **Utang** menampilkan sisa pokok dan tombol **Bayar cicilan**, yang juga bisa dijangkau dari **Catat**. Pilih utang yang tepat, catat debit sekali, dan isi pembagian ketika diketahui. **Kelola** menampilkan rekening, kategori, saldo awal dan penyesuaian yang didukung mode sesi. Pada iPhone, buka **Pengaturan** di bagian atas untuk menuju **Kelola** atau **Laporan**. **Laporan** menampilkan angka per periode, grafik pengeluaran terklasifikasi, dan unduhan CSV setelah histori terverifikasi.

## Memulai Connected di dua perangkat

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
