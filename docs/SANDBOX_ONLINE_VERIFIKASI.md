# Sandbox Online v0.3.0

Build review berbasis `5632fc0` (merge PR #24). Sandbox memakai Native Finance Preview dan Native Finance Engine yang sama, dengan entri statis, output dan header khusus. [Kontrak](audit/M3_1_TECHNICAL_CONTRACT.md#usulan-amendemen-gate-sandbox-online-v030) · [Otorisasi pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/24#issuecomment-7266352275)

## Buat ZIP yang diperiksa

Untuk mereproduksi artefak v0.3.0, gunakan checkout commit `51ba725` (PR #25), Node 24, npm dan Python 3.

```sh
npm ci
npm run build:sandbox
python3 scripts/package-sandbox.py ../gt2-sandbox-artifact
(cd ../gt2-sandbox-artifact && sha256sum -c gt2-v0.3.0-sandbox.sha256)
```

ZIP berisi 12 file dan berukuran 435.130 byte. `index.html`, `404.html` dan `_headers` berada di root ZIP. Skrip menolak file di luar daftar, memeriksa referensi bundle dan membuat ZIP dengan metadata tetap. [Manifest dan SHA-256 per file](sandbox-online-evidence/gt2-v0.3.0-sandbox.manifest.txt) · [SHA-256 ZIP hasil review](sandbox-online-evidence/gt2-v0.3.0-sandbox.sha256)

## P0 praunggah

- Typecheck, build produksi, build sandbox dan 395 tes Vitest lulus. Semua 14 berkas `dist/` identik byte demi byte dengan build `5632fc0`. Perbedaan basis `8d6a32d` dengan `5632fc0` hanya dokumen kontrak. Regresi browser M2 lulus pada 18 kombinasi viewport/tema. Preview lokal lulus delapan kombinasi dengan opt-in dan pagar loopback yang sama.
- Chromium 156 menguji artefak lokal dengan header persis dari kontrak. Lulus empat viewport (320, 390, 768 dan 1440 px) dalam dua tema termasuk setup, Catat, saldo awal, penyesuaian, audit, reset, reload, tab baru, tanggal, fokus, dan reduced motion. Kas Rp138.000, selisih rekonsiliasi Rp0 dan setelah penyesuaian menjadi Rp135.000. Pemantauan mencatat nol request nonlokal, payload finansial, cookie, akses storage/cache/IndexedDB, service worker dan beacon. CSP memblokir uji `fetch` same-origin. Peringatan tampil saat halaman digulir dan saat formulir dibuka.
- Pemeriksaan ZIP dan checksum lulus. Vite mempertahankan URL font pada CSS. Build menyalin font berlisensi ke URL tersebut dan Chromium mengonfirmasi pemuatannya dengan CSP aktif. [Log](sandbox-online-evidence/verification.txt)

Ulangi browser sandbox dengan `GT_BROWSER_TOOLS=/path/ke/alat node tests/native-preview-browser.mjs --sandbox` setelah build. [Persiapan alat Playwright/axe M2](V0_2_2_VERIFIKASI.md)

## Direct Upload setelah izin terpisah

1. Cocokkan commit, ZIP dan SHA-256 dengan artefak yang disetujui. Buka **Workers & Pages → Create application → Drag and drop** pada akun Free. Pilih proyek baru khusus sandbox, misalnya `gt2-native-sandbox`, dan verifikasi nama proyek sebelum mengunggah.
2. Unggah **ZIP saja**. Biarkan proyek tanpa koneksi Git, domain kustom, Functions dan analytics. Catat URL HTTPS dan ID deployment sandbox. [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)
3. Jalankan P0 pascaunggah dan checklist iPhone pada kontrak. Safari iPhone fisik dan respons aktual Cloudflare menunggu deployment yang disetujui. Jika perlu menutup akses, hapus hanya proyek sandbox sesuai prosedur kontrak. [Checklist](audit/M3_1_TECHNICAL_CONTRACT.md#checklist-penerimaan-1)
