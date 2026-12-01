# GT2 v0.5.0 · Review lokal

Dokumen ini merekam prototipe PR #37. [Tindak lanjut anggaran, cicilan, dan persiapan Sheets](GT2_V050_CONNECTED_REVIEW.md)

Jalankan dengan Node 24 dan buka **http://127.0.0.1:5179/v050.html**.

```sh
npm ci
npm run dev:v050
```

## Lihat dan coba

| Ukuran | Terang | Gelap |
| --- | --- | --- |
| Ponsel · 390 × 844 | [Ringkasan dan Catat](v050-evidence/mobile-terang.webp) | [Riwayat, filter, Rencana dan Utang](v050-evidence/mobile-gelap.webp) |
| Tablet · 820 × 1180 | [Rencana](v050-evidence/tablet-terang.webp) | [Ringkasan](v050-evidence/tablet-gelap.webp) |
| Desktop · 1440 × 1000 | [Ringkasan](v050-evidence/desktop-terang.webp) | [Utang dan cicilan](v050-evidence/desktop-gelap.webp) |

![Ringkasan desktop dalam tema terang](v050-evidence/desktop-terang.webp)

1. **Ringkasan → Catat.** Kas tercatat Rp6.297.500 pada data awal. Coba transfer contoh dengan biaya Rp2.500, lalu ikuti riwayat, koreksi atau pembatalannya.
2. **Rencana.** Coba tanggal gajian 31, lihat siklus sebelumnya, lalu sertakan pemasukan tambahan dan konfirmasi pembagian. Pemetaan biaya dapat diubah di **Riwayat → Kelola kategori** untuk transaksi berikutnya.
3. **Utang.** Daftarkan contoh, catat pencairan, lalu simpan debit dengan pembagian yang belum diketahui. Konfirmasi alokasi dan periksa bahwa kas tetap sama. Bagian Bukti pembayaran menampilkan jejak alokasi dan pembayaran sebelum saldo awal.
4. **Pengaturan.** Lihat rekonsiliasi Rp0, panduan, pemulihan mock dan reset. Buka ulang menguji pemutaran ulang log di tab yang sama. Halaman yang dimuat ulang memulai data contoh baru.

Foto layar berasal dari Chromium dengan data sintetis. Kartu teknis dipusatkan di Pengaturan. Ringkasan mendahulukan kas, rekening dan Catat. Riwayat memakai daftar dan lembar filter. Saat informasi tidak lengkap, angka yang bergantung padanya ditahan atau diberi label sebagian. Nominal dan tanggal entri memakai pilihan sintetis. Fitur draf Catat memakai alur Connected yang meminta nominal contoh dipilih kembali.

## Verifikasi

- Typecheck dan 522 unit test lulus, termasuk 9 tes baru untuk K06–K07, audit serta pemulihan mock.
- Chromium dan axe lulus untuk Ringkasan, Rencana dan Utang pada tiga ukuran dan dua tema, serta Catat ponsel. Lembar filter tanpa tumpang tindih di Chromium. Skenario UI memverifikasi nominal miliaran, koreksi, pembatalan, pemetaan, biaya transfer, registrasi tanpa kas, debit dan alokasi ulang, rekonsiliasi Rp0, serta replay dan reset. CSP memblokir koneksi dan pengujian mencatat nol akses penyimpanan browser.
- Regresi Chromium M2, sandbox dan Connected dengan Google tiruan lulus. Tujuh tes pengemas Alpha lulus. `dist/`, `dist-sandbox/` dan `dist-alpha/` identik byte per byte dengan basis `5846101`, memakai konfigurasi Alpha sintetis yang sama.
- Safari fisik dan keyboard iOS belum terverifikasi. Unduhan Playwright WebKit ditolak di lingkungan uji. Pemeriksaan hosted PR #35 yang tersisa meliputi Access dan hash/header aktual, isolasi akun, konflik dua perangkat fisik, Safari, serta kategori custom. Gabungkan dalam satu sesi pemilik bila tahap hosted dibuka lagi. [QC hosted 5/5 menurut pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/35#issuecomment-7313538318)

## Usulan amendemen untuk review pemilik

**Anggaran dan rasio.** Pratinjau memasukkan debit cicilan beralokasi pasti ke Kebutuhan & cicilan. Laporan arus kas memperlihatkan biaya dan pokok secara terpisah. Debit tanpa alokasi tampil sebagai arus keluar belum terklasifikasi. Rasio memakai gaji aktual positif atau estimasi. Utang aktif yang tersembunyi masuk rasio. Jika ada komponen belum pasti, rasio menampilkan subtotal diketahui dengan label sebagian dan peringatan >30% menunggu cakupan lengkap. Preset membulatkan keinginan dan tabungan ke bawah. Sisa rupiah masuk kebutuhan. Perubahan tanggal gajian berlaku di akhir siklus berjalan, dengan periode transisi hingga hari gajian baru. Contoh pencairan mencakup satu kali pencairan sebesar pokok terdaftar. Tinjau kebijakan pencairan bertahap, aturan cicilan/rasio akhir dan pemetaan biaya sebelum menyambungkan penyimpanan. Angka aman dipakai menunggu definisi yang disetujui.

**Penyimpanan Connected.** Usulkan revisi layout yang berversi untuk catatan aturan siklus, rencana, registrasi utang, bukti pembayaran lama serta hubungan pembayaran dengan jadwal. Setelah persetujuan, gunakan batch atomik yang sama untuk intent, guard, marker dan head. Wajib baca balik, replay penuh, audit append-only, idempotensi, CAS, penguncian saat status tidak pasti, serta penolakan rollback berdasarkan witness yang sesuai. Layout 2 yang ada tetap menjadi basis pembacaan bersama sampai schema baru dan migrasi dummy terpisah lulus review. Pertahankan batas 64 versi dummy dan batas kepercayaan owner-only. Persetujuan khusus dibutuhkan sebelum uji tulis Sheets atau upload baru. Mock saat ini memakai checkpoint Native tervalidasi, menjalankan ulang aksi K06–K07, dan mencocokkan hash dengan head dalam memori tab. Witness itu hanya berlaku selama tab masih hidup.

Rollback pratinjau lokal dengan menghentikan proses atau menutup draft. Tidak diperlukan perubahan pada GT1.x, live v0.2.2, sandbox atau Alpha protected. Seluruh gate data nyata, audit, migrasi, billing, release, merge dan deployment tetap berlaku. [Issue #36 dan arahan visual](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/36#issuecomment-7313648040)
