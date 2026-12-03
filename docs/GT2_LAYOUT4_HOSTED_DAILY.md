# GT2 Layout 4 · Hosted Daily Preview

Pratinjau privat memakai formulir dan pembukuan Layout 4 yang sama dengan kandidat harian lokal. Sesi latihan menyimpan perubahan di memori halaman dan dimulai ulang saat reload atau halaman ditutup. Semua data yang dimasukkan harus fiktif. Build hosted hanya berisi HTML, CSS, JavaScript, header, 404, dan lisensi. Vite membuang modul loopback dan IndexedDB dari bundle. CSP menutup koneksi aplikasi. [Lingkup Issue #41](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7363487341)

## Checklist review dari HP

1. Buka URL privat bila hasil release sudah tercatat di Issue #41. Masuk melalui Cloudflare Access. Pilih **Mulai sesi latihan** dan periksa saldo awal Rp980.000 dari dua rekening contoh.
2. Catat pemasukan Rp1.000, pengeluaran Rp400 dengan biaya Rp20, lalu transfer Rp250 dari Kas operasional ke Dana simpanan dengan biaya Rp10. Saldo tercatat menjadi Rp980.570 dan Dana simpanan Rp80.250. Selisih laporan tetap Rp0.
3. Tinjau pengeluaran melalui riwayat. Koreksi nominal menjadi Rp300. Batalkan transfer. Saldo tercatat menjadi Rp980.680 dan Dana simpanan kembali ke Rp80.000.
4. Coba buka rekening latihan, ubah kategori contoh, atau simpan hari gajian. Klik **Latihan memulihkan simpan**, siapkan simulasi, catat Rp1.200 dan pilih **Periksa ulang simpan**. Pastikan transaksi tampil satu kali.
5. Periksa formulir saat keyboard angka dan pemilih tanggal terbuka, tema gelap, posisi tombol dan status setelah simpan. Muat ulang untuk memastikan formulir saldo awal kembali.

Anggaran, utang, penyesuaian saldo, dan transfer dengan nominal kirim dan terima berbeda belum tersedia. Foto layar di bawah diambil dari build statis pada Chromium dengan viewport yang disimulasikan. [HP 320 terang](layout4-hosted-evidence/daily-320-light.png) · [HP 390 gelap](layout4-hosted-evidence/daily-390-dark.png) · [Tablet terang](layout4-hosted-evidence/daily-768-light.png) · [Desktop gelap](layout4-hosted-evidence/daily-1440-dark.png)

## Reproduksi artefak

```sh
npm ci
npm run typecheck
npm exec vite -- build --config vite.layout4-hosted.config.ts
GT_BROWSER_TOOLS=/path/ke/browser-tools node tests/layout4-daily-browser.mjs --hosted
```

Artefak reproducible berada di `dist-layout4-hosted`. Tes Chromium memeriksa asset langsung, header, riwayat, pending, reset sesi, aliran transaksi dan axe. `GT_BROWSER_TOOLS` mengarah ke instalasi lokal Playwright dan axe. [Tes browser](../tests/layout4-daily-browser.mjs)
