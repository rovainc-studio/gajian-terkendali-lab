# GT2 Layout 4 · Jurnal latihan lokal

Jurnal latihan terpisah memakai saldo awal, pemasukan, pengeluaran, transfer dengan biaya terpisah, rekening, kategori, tinjauan koreksi atau pembatalan, dan pengaturan gajian. Ringkasan dan saldo rekening berasal dari checkpoint yang diterima setelah baca balik terverifikasi. Riwayat sesi tersimpan dipulihkan dari replay arsip. Perubahan anggaran, utang, penyesuaian saldo, dan transfer dengan nominal kirim dan terima berbeda belum tersedia. Semua angka dan nama harus fiktif. [Lingkup dan delegasi](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7351692859) · [Checkpoint lanjutan](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7362625761)

## Menjalankan dan memulihkan

```sh
npm ci
npm exec vite -- build --config vite.layout4-daily.config.ts
npm exec vite -- preview --config vite.layout4-daily.config.ts --port 4173 --strictPort
```

Buka `http://127.0.0.1:4173`. Sesi standar memakai memori halaman dan berakhir ketika dimuat ulang. Untuk latihan reload, centang penyimpanan browser sebelum mulai atau melanjutkan. Workbook tetap di memori proses loopback dan checkpoint serta pending tetap di IndexedDB origin tersebut. Setelah reload, centang kembali dan pilih **Lanjutkan sesi tersimpan**. Jika ada pending, pilih **Periksa ulang simpan**. Tombol **Perbarui sesi tersimpan** memeriksa ulang head dan riwayat setelah perubahan di tab lain.

Jika proses lokal berhenti, gunakan **Pulihkan dari arsip** dengan dua file yang sudah disimpan, yaitu arsip dan bukti head tepercaya yang disimpan terpisah. Ekspor kedua file dari versi yang sama ketika saldo siap dan tanpa penulis lain. Versi atau isi yang berbeda gagal verifikasi. Jika tidak ada cadangan tepercaya, workbook yang hanya berada di memori proses tidak dapat dipulihkan. Browser tidak mendeteksi rollback serentak atas checkpoint dan workbook ke versi yang cocok. Sesi halaman yang memilih mode tanpa penyimpanan tidak mengakses IndexedDB.

Endpoint opt-in hanya digunakan untuk origin loopback yang sama. Proses lokal menghitung ulang intent berdasarkan checkpoint, bukti dan sel jurnal sebelum publikasi. Pengecekan envelope fisik dilakukan sebelum pending sebagai permintaan preflight loopback tambahan. Angka dua baca dan satu tulis dihitung pada meter emulator, di luar preflight HTTP lokal serta cadangan dan replay. Benchmark 10.000 mutasi mengukur emulator Node. Jalur ini tidak memakai akun, OAuth, Google Sheets, Cloudflare atau penyimpanan eksternal. [Benchmark dan model kepercayaan](GT2_LAYOUT4_REVIEW.md)

## Pemeriksaan

```sh
npm run typecheck
npm test -- --maxWorkers=3
GT_BROWSER_TOOLS=/path/to/browser-tools node tests/layout4-daily-browser.mjs
```

Tes browser memerlukan Chromium serta direktori lokal yang berisi `playwright-core` dan `@axe-core/playwright`. Build terpisah ada di `dist-layout4-daily`. Tidak ada workflow atau instruksi unggah kandidat ini. Hentikan proses loopback untuk mengakhiri workbook latihan. Revert PR melalui review bila perlu menarik perubahan kode.
