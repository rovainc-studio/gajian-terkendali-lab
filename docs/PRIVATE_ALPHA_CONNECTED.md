# GT2 Connected Native UI · dummy

Basis `d65634c`. Gunakan akun uji M1 dan file dummy buatan aplikasi. Tahap ini mengotorisasi pilihan sintetis, penyimpanan layout 2, dan uji lokal. Data nyata, origin baru, migrasi dan deployment tetap melalui gate masing-masing. [Otorisasi Issue #29](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/29#issuecomment-7298529518)

## Jalankan di salinan lokal repo

Pakai Node 24 dan port 5173. Perintah terakhir mengambil ID klien publik dari konfigurasi M1. [Origin M1 yang tercatat](INFRASTRUCTURE.md#oauth-client-configuration)

```sh
git fetch origin private-alpha-native-ui
git switch --detach origin/private-alpha-native-ui
npm ci
VITE_GOOGLE_CLIENT_ID="$(awk '/apps\.googleusercontent\.com$/ { print; exit }' docs/INFRASTRUCTURE.md)" npm run dev:connected
```

1. Buka `http://localhost:5173/connected-alpha.html`. Siapkan lalu hubungkan Google dengan akun uji M1. Pilih **Buat dummy baru**, **Gunakan saldo awal contoh**, lalu konfirmasi. Harapkan kas **Rp150.000**, selisih **Rp0**, versi 1.
2. Pilih **Catat** dan preset **Rp12.345.678.901** pada pemasukan. Setelah status terverifikasi, kas menjadi **Rp12.345.828.901**. Muat ulang halaman, hubungkan akun yang sama, lalu buka dummy tersimpan. Versi, saldo dan riwayat harus cocok. Dari Riwayat, koreksi pemasukan menjadi **Rp250.000**. Harapkan kas **Rp400.000**, selisih **Rp0**, dengan transaksi sumber dan jejak koreksi di riwayat.
3. Buka **Diagnostik teknis** dan jalankan sekali. Rangkaian membuat dummy terpisah untuk simpan/baca ulang dalam sesi yang sama, koreksi, injeksi timeout/retry, dua klien dalam satu sesi, serta cadangan dan recovery pada file korban baru. Catat masing-masing **Lulus/Gagal**, versi, kas, selisih, status HTTP konflik dan durasi. Jika ada langkah gagal, rangkaian berhenti. Kirim bukti tanpa data identitas, token, ID file, proof atau konten cadangan.
4. Dari **File dummy dan sesi**, unduh proof setelah versi terverifikasi. Impor di perangkat kedua dengan akun pemilik yang sama. Cocokkan versi dan saldo. Siapkan transaksi contoh yang berbeda pada versi awal yang sama, lalu simpan dari kedua perangkat. Amati apakah penulis kedua gagal saat preflight atau saat batch. Pada akun uji lain, coba impor proof yang sama dan pastikan file ditolak. Bukti balapan satu sesi tidak menggantikan pemeriksaan ini.

## Hasil dan batas

UI Native memakai kembali formulir, CurrencyInput, rekening, riwayat, kategori, rekonsiliasi dan K05. Nominal, catatan, alasan dan nama yang baru ditulis berasal dari preset. Kategori historis dan isi dummy yang sudah terverifikasi tetap dapat dibaca. Saat menyimpan, tampilan mempertahankan versi terverifikasi sampai baca balik selesai. Jika hasil ambigu atau versi usang, mutasi dibekukan. Baca ulang menyelesaikan commit yang sudah diterima. Retry identik tersedia selama kandidat masih ada di tab asal. Setelah reload, hanya proof dan pending yang dipulihkan dari IndexedDB. Batas 64 versi tetap berlaku.

**Lokal, Node 24.22.3.** Typecheck, 495/495 Vitest dan regresi terpisah M1/M2 56/56 lulus. Chromium lulus untuk M2 18/18, sandbox ber-CSP 8/8 dan preview loopback 8/8. Suite Connected memakai endpoint Google tiruan dan lulus untuk seluruh alur UI, menahan hasil saat readback tertunda, reload, retry identik, CAS antartab, pairing antarprofil, penolakan akun/marker/izin/skema/target, serta hasil diagnostik Lulus dan Gagal. Route Connected menghasilkan 404 pada mode default dan Host salah. Build produksi (14 file) dan sandbox (12 file) identik byte demi byte dengan `d65634c`. Peringatan font sandbox juga muncul pada basis.

Bukti Google aktual sebelumnya mencakup login M1, pembuatan dummy, versi 4 dengan selisih Rp0, unduhan dan penolakan rollback. Verifikasi ulang UI baru dengan Google aktual, relogin/reopen lengkap, hasil race server, retry, akun kedua dan pairing fisik masih terbuka. Setelah bukti tersebut direview, keputusan berikutnya adalah persetujuan hosting Connected Alpha. [Bukti dan batas pada Issue #29](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/29#issuecomment-7298529518)
