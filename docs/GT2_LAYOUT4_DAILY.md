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

## Kandidat REST dummy menuju Private Beta

```sh
npm exec vite -- build --config vite.layout4-daily-rest.config.ts
npm exec vite -- preview --config vite.layout4-daily-rest.config.ts
```

Buka `http://127.0.0.1:4174` dan pilih **Mulai sesi latihan**. Kandidat memakai formulir harian dan engine Layout 4 yang sama. Setup, pembacaan sel literal, batch atomik dan baca balik berjalan melalui transport REST yang dipakai dalam proof Sheets. Fixture lokal menjawab permintaan Drive dan Sheets di memori halaman. Kebijakan browser menutup koneksi jaringan aplikasi. Kandidat ini hanya menerima loopback dan tidak memuat login Google atau IndexedDB.

Anggaran proof tetap berlaku pada fixture, termasuk 120 baca Sheets, 45 tulis Sheets, 15 panggilan Drive, batas versi 64, dan jendela 60 menit pada jam simulasi. Setiap tab memakai fixture sendiri. Muat ulang membuang sesi. **Latihan memulihkan simpan** menahan konfirmasi setelah batch diterima fixture. **Periksa ulang simpan** memverifikasi kandidat melalui baca balik. Unduh arsip dan bukti head sebagai dua file terpisah saat saldo terverifikasi. Ekspor memeriksa ulang pemilik fixture dan memverifikasi replay terhadap checkpoint di memori. Kandidat tidak menyediakan impor arsip atau pemulihan ke workbook baru.

Jalankan pemeriksaan kandidat dengan `GT_BROWSER_TOOLS=/path/to/browser-tools node tests/layout4-daily-browser.mjs --rest` setelah build. Tes browser memblokir akses penyimpanan dan panggilan jaringan aplikasi. Tes Vitest meliputi konflik dua klien kooperatif, batas kepemilikan, kegagalan sebelum simpan, respons hilang, duplikasi, dan verifikasi arsip. Perilaku provider yang telah diamati tetap terbatas pada [uji aktual yang tercatat](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7370279138). Pairing aktual dari aplikasi harian, sumber bukti independen lintas perangkat, pengeditan manual workbook, dan pemulihan provider masih di luar lingkup. Persetujuan uji aktual sebelumnya sudah terpakai.
