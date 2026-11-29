# Panduan pengguna Gajian Terkendali Lab

## Ruang demo v0.2.2

- Buka **Ringkasan** untuk melihat kas, estimasi aman dibelanjakan, alokasi, grafik, dan transaksi terakhir. Total saldo rekening mencakup tabungan. Pemasukan dan pengeluaran mencakup seluruh transaksi dalam sesi demo. Estimasi per hari memakai asumsi 20 hari. Pilih rentang arus kas November atau kategori pengeluaran untuk melihat rinciannya.
- Pilih **Catat**, isi nominal rupiah, lalu pilih jenis transaksi, rekening dan tanggal. Untuk transfer, pilih rekening asal dan tujuan yang berbeda. Isi biaya aktual jika ada. Ketik 58000 untuk melihat 58.000. Kolom nominal dan biaya juga menerima tempelan seperti Rp 58.000. Geser isi formulir untuk mencapai tombol Simpan demo ketika keyboard terbuka. Pokok transfer tetap di dalam kas dan biaya tercatat sebagai pengeluaran.
- Setelah konfirmasi simpan, transaksi demo tersedia setelah muat ulang di tab yang sama. Draf yang belum disimpan bertahan selama halaman tetap terbuka, termasuk saat memutar layar. Buka **Skenario uji demo** untuk mencoba proses tertunda, gagal dan konflik.
- Gunakan **Cari transaksi** atau saring daftar di **Transaksi**. Daftar di HP dikelompokkan berdasarkan tanggal. Tombol mata menyembunyikan nominal dan grafik. Animasi mengikuti preferensi reduced motion perangkat. **Pengaturan** menyediakan tema Terang, Gelap dan Ikuti sistem. Buka **Tentang aplikasi** untuk **Lisensi & Atribusi**.
- Pilih **Panduan pengguna** untuk mencari topik atau membuka tur. Di HP, panduan, rekening, pengaturan, dan **Diagnostik M1** berada di **Lainnya**. Gunakan akun uji dan spreadsheet dummy saat menjalankan [diagnostik M1](M1_POC.md).

[Screenshot HP, tablet, dan desktop](M2_9_VERIFIKASI.md#screenshot-dan-qc)

## Spesifikasi panduan untuk milestone berikutnya

Wajib tersedia di aplikasi: Help Center, onboarding interaktif yang dapat dilewati dan dibuka ulang, pencarian panduan, bantuan kontekstual, panduan privasi dan troubleshooting. Bahasa Indonesia natural; screenshot nyata setelah UI tersedia; demo tanpa data pribadi.

## Outline
1. Mulai: login Google, izin file, buat/hubungkan spreadsheet, demo.
2. Setup: saldo awal, rekening, kategori, sumber income, siklus gajian, budget.
3. Transaksi: pemasukan, pengeluaran, transfer/fee, split, koreksi, favorit, recurring.
4. Rencana: tujuan rekening, tabungan, dana darurat/cadangan, tagihan, utang.
5. Insight: safe-to-spend, kebocoran, proyeksi, laporan; jelaskan asumsi dan keterbatasan.
6. Sinkronisasi: pending vs synced, retry, offline, konflik, token expired.
7. Data: lokasi spreadsheet, akses, export, backup/restore, disconnect dan cache.
8. Lisensi/update: aktivasi, versi, bantuan, pelaporan bug tanpa data keuangan.

Acceptance: pengguna baru dapat menyiapkan akun dan mencatat transaksi dengan panduan saja; setiap fitur rilis memiliki panduan akurat; panduan tersedia mobile/desktop dan dapat dibuka kembali. Jangan menyebut fitur belum dibangun sebagai tersedia.
