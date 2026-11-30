# GT2 Native Sandbox v0.3.2 — Transaction Experience

Basis `main` `cf0c54d`. Jalankan `npm ci` dan `npm run dev:native`, lalu buka `http://127.0.0.1:5173/native-preview.html`. Build sandbox lokal memakai `npm run build:sandbox`. Gunakan data sintetis. **Riwayat** membuka daftar lengkap, filter gabungan dan **Kelola kategori**. [Amendemen untuk review](audit/M3_1_TECHNICAL_CONTRACT.md#usulan-perluasan-lingkup-sintetis-v032-untuk-review)

## Hasil

| Pemeriksaan | Hasil aktual |
| --- | --- |
| Input rupiah | Chromium menguji mengetik `1000000` → `1.000.000`, sisip dan ganti digit di tengah dengan kursor tetap, Backspace/Delete pada titik, seleksi, paste Rp, paste pecahan yang ditolak, nilai kosong, dan event input tanpa data karakter. Saldo negatif `−Rp1.000.000.001`, transaksi Rp1.000.000.000, format biaya transfer dan format penyesuaian diperiksa. |
| K03 dan riwayat | Uji inventaris label, benturan nama, validasi jenis, ID tetap, metadata lama setelah perubahan dan arsip, konflik retry, audit dan reset. Alur browser menyimpan catatan, mengubah dan mengarsipkan kategori kustom, menggabungkan pencarian serta jenis/rekening/kategori/rentang tanggal, dan menemukan fee dengan filter Biaya Admin. |
| Ledger dan regresi | Typecheck, build, 404 tes Vitest dan 56 tes regresi M1/M2 yang dijalankan terpisah lulus. Chromium lulus 8 kombinasi sandbox dengan CSP, 8 kombinasi preview loopback dan 18 kombinasi M2. Fixture miliaran dan fee tetap rekonsiliasi Rp0. Pemantauan sandbox mencatat nol akses penyimpanan dan nol koneksi nonlokal. Build produksi identik byte demi byte dengan basis pada 14 file. |

[Log pengujian](native-sandbox-032-evidence.txt)

## Batas

Pengujian browser memakai Chromium. Live typing, kursor dan overlap tanggal pada Safari iPhone fisik masih perlu QA. Kolom saldo memakai mode keyboard teks agar tanda minus tersedia. Riwayat dan metadata hanya hidup dalam memori halaman, dengan arsip untuk pemilihan berikutnya. Mapping kategori bersifat metadata. K04 selisih pokok diterima, K05 koreksi/batal, re-klasifikasi histori, penyimpanan, dan migrasi tetap di luar draft ini.

Perubahan menyentuh `src/native-preview/`, bootstrap label sandbox, penamaan paket lokal, tes dan dokumentasi. Sebelum merge, rollback dengan menutup draft PR. Merge, publikasi build dan deployment membutuhkan persetujuan terpisah.
