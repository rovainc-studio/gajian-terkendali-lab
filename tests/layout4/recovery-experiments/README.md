# Eksperimen pemulihan Connected Daily

Jalankan dari root repo dengan Node 24 dan dependensi proyek yang sudah tersedia. Ketiga harness memakai data fiktif, fixture REST atau workbook memori. Kunci Ed25519 dibuat sementara setiap run. Harness berada di luar entry aplikasi dan direktori sementara dihapus saat run berakhir.

| Harness | Skenario | Kriteria lulus |
| --- | --- | --- |
| `browser-witness.mjs` | Putuskan browser writer, pasangkan profil baru dengan head 3 terpisah, tolak bukti hilang/usang/berubah/salah workbook, uji head 4 yang sudah diverifikasi tapi belum memiliki witness. | Pairing head 3 merekonsiliasi Rp0. Profil baru tidak menulis. Rollback workbook bersama witness lama yang autentik bisa lolos. |
| `unpublished-head.mjs` | Simpan kandidat logis persis bertanda tangan sebelum mutasi 4. Hentikan worker setelah baca balik, sebelum publikasi. | Verifikasi baca-saja menerbitkan witness 4 tepat sekali dan pairing merekonsiliasi Rp0. Kandidat hilang/salah/rusak dan baca balik yang berbeda menahan publikasi. |
| `storage-rollback.mjs` | Simulasikan kehilangan host dan rollback disk dengan replika kandidat/bukti/kit, cadangan kunci, serta catatan pembanding terpisah. Hilangkan konfirmasi setelah commit publikasi. | Head 4 terbit satu kali, pairing tetap berhasil tanpa kunci privat setelah publikasi. Salinan lama ditolak jika pembanding mutakhir. Jika semua salinan, pembanding, dan workbook mundur bersama, head lama bisa diterima. |

```sh
node tests/layout4/recovery-experiments/unpublished-head.mjs
node --disable-warning=ExperimentalWarning tests/layout4/recovery-experiments/storage-rollback.mjs
```

Dua perintah ini keluar dengan kode 0 dan baris terakhir `PASS fixture-only`. Hasil mencakup jumlah tulis sebelum dan sesudah setiap percobaan. Ringkasan storage mencatat transisi kandidat dan publikasi 3/3 → 4/3 → 4/4.

Untuk harness browser gunakan Chromium yang tersedia di `/usr/bin/chromium`, direktori tooling Playwright dengan `package.json` dan paket `playwright-core` yang cocok, serta port loopback 5173 yang kosong. Build berikut hanya untuk fixture lokal.

```sh
npm exec vite -- build --config vite.layout4-connected.config.ts
GT_BROWSER_TOOLS=/path/to/browser-tools node tests/layout4/recovery-experiments/browser-witness.mjs
```

Run browser keluar dengan kode 0 dan ringkasan `PASS | Connected fixture only`. Permintaan di luar loopback diblokir dan menyebabkan tes gagal. Lima tulis yang dilaporkan merupakan provisioning dan empat transaksi untuk menyiapkan skenario.

Versi asli percobaan pada `fece42c85719d1a7f4e0510968c700fad150f8c6` tersimpan di PR #65. Harness browser sekarang mengikuti konfirmasi sumber bukti di UI fixture. Bukti awal tercatat pada [uji profil](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7373862840), [head belum terbit](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7373998250) dan [rollback penyimpanan](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7374342444).

Tanda tangan memverifikasi asal dan integritas artefak. Freshness bergantung pada pembanding yang benar-benar mutakhir dan bertahan di domain kegagalan independen. Pada eksperimen, pemisahan menggunakan direktori dan worker dengan satu mesin; SQLite menerapkan urutan dan publikasi atomik di fixture. Bukti ini tidak mencakup kegagalan fisik, rotasi kunci, atau jaminan freshness produksi. Jangan menjalankan harness pada Google, menyimpan data pengguna di harness, atau memakai kunci fixture untuk penggunaan nyata.
