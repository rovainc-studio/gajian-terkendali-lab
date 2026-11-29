# Verifikasi M2 · Lab v0.2.0

Basis implementasi adalah `main` pada `34dc2a73`, yang memuat merge PR #7 (`fe26f4a`) dan #8 (`34dc2a7`). Branch `engineering/m2-responsive-shell` disiapkan untuk review.

## Pemeriksaan lokal

| Pemeriksaan | Hasil |
| --- | --- |
| Instalasi dari lockfile dengan Node 24.22.3 dan npm 11.19.1 | `npm ci --cache /tmp/gt-m2-npm` berhasil. Cache terpisah diperlukan karena direktori home pada lingkungan ini hanya dapat dibaca. |
| Typecheck dan build produksi | `npm run typecheck` dan `npm run build` lulus. |
| Unit dan integrasi | `npm test` lulus 56 tes. Tiga tes baru meliputi rekonsiliasi dummy, validasi, baca balik, retry idempoten, dan konflik ID. |
| Regresi M1 | Keempat file tes lama dijalankan tersendiri dan lulus 53 tes. Finance Engine, OAuth, adapter Sheets dan tes M1 sama dengan basis. |
| Browser | Chromium headless 156.0.8078.79, Playwright Core 1.65.1, axe Playwright 4.14.1. Suite memuat hasil build `dist` lewat rute lokal yang diintersep. Permintaan eksternal diblokir selama pengujian. |

## Matriks responsif

Suite memeriksa semua halaman demo dan formulir Catat, lebar dokumen, konten yang terpotong di komponen, target navigasi minimal 44×44 CSS px, font lokal, grafik yang bisa dipilih, tombol privasi nominal, navigasi, fokus validasi, Escape dan pemulihan fokus. Tabel berubah menjadi daftar berisi jenis, kategori, tanggal, rekening, nominal dan biaya pada layar sempit. Di lebar menengah tabel memiliki wadah scroll sendiri saat lebar kolom melampaui kartu.

| Viewport CSS | Terang | Gelap |
| --- | --- | --- |
| 320 × 640 | Lulus | Lulus |
| 360 × 780 | Lulus | Lulus |
| 390 × 844 | Lulus | Lulus |
| 430 × 932 | Lulus | Lulus |
| 768 × 1024 | Lulus | Lulus |
| 1024 × 768 | Lulus | Lulus |
| 1280 × 800 | Lulus | Lulus |
| 1440 × 1000 | Lulus | Lulus |
| 1920 × 1080 | Lulus | Lulus |

Tidak ada horizontal overflow tingkat halaman pada pemeriksaan. [Log Chromium](m2-evidence/chromium.txt) Draf nominal dan catatan bertahan saat dialog terbuka dan viewport diputar pada lebar 320, 768, 1024 dan 1440, termasuk perubahan melintasi breakpoint. Tinggi viewport 340 px digunakan untuk menguji scroll dan fokus formulir dengan area pandang pendek.

## Interaksi dan aksesibilitas

- Pada HP 390 px, tablet 768 px dan desktop 1440 px, suite mencatat pemasukan, pengeluaran dan transfer dengan biaya. Transfer dengan rekening yang sama menghasilkan validasi. Setelah tiga transaksi uji, saldo kas berubah dari Rp1.500.000 ke Rp1.472.500 sesuai ledger.
- Suite mengamati processing sebelum sukses, skenario pending/gagal/konflik, draf yang dapat dibuka kembali, retry lokal dan recovery konflik. Data uji dibaca lagi setelah reload dan tersedia di daftar. Tes penyimpanan menolak sukses ketika baca balik tidak mengonfirmasi penulisan.
- Pencarian transaksi, hasil kosong, pencarian panduan, tur yang bisa dilewati, perubahan tema, persistensi preferensi, serta akses dan tautan kembali dari diagnostik M1 lulus. Path diagnostik menjalankan layar asli dengan konfigurasi Google kosong dalam pengujian browser. Tes M1 yang memakai mock mencakup kontrak Google dan regresi operasi.
- Nama transaksi panjang dan nominal besar yang menghasilkan kas negatif diuji sampai 320 px. Ringkasan menampilkan kekurangan dana. Tampilan rupiah utuh dapat membungkus dalam kolom sempit.
- Pemeriksaan axe dengan aturan WCAG 2.1 A/AA tidak menemukan pelanggaran pada dashboard dan formulir yang diperiksa di 320 dan 1440 px dalam kedua tema. Suite juga memeriksa reduced motion, validasi yang memindahkan fokus ke kolom terkait, dan fokus kembali setelah Escape.

## Screenshot hasil build

| Perangkat simulasi | Terang | Gelap |
| --- | --- | --- |
| HP 390 × 844 | [PNG](m2-evidence/mobile-light.png) | [PNG](m2-evidence/mobile-dark.png) |
| Tablet 768 × 1024 | [PNG](m2-evidence/tablet-light.png) | [PNG](m2-evidence/tablet-dark.png) |
| Desktop 1440 × 1000 | [PNG](m2-evidence/desktop-light.png) | [PNG](m2-evidence/desktop-dark.png) |

## Ulangi pemeriksaan

```sh
npm ci
npm run typecheck
npm test
npm test -- tests/ledger.test.ts tests/oauth.test.ts tests/sheets.test.ts tests/spreadsheetReference.test.ts
npm run build

browser_tools="$(mktemp -d)"
npm install --prefix "$browser_tools" --no-save playwright-core@1.65.1 @axe-core/playwright@4.14.1
GT_BROWSER_TOOLS="$browser_tools" CHROMIUM_PATH=/usr/bin/chromium node tests/m2-browser.mjs
```

Setel `GT_SCREENSHOTS` untuk menulis PNG ke folder lain. Script browser tidak menambah dependency ke aplikasi atau menjalankan server yang dipublikasikan.

## Lisensi dan distribusi

Lockfile mempertahankan versi dependency M1. Distribusi browser memuat React, React DOM dan Scheduler (MIT dengan teks lisensi disertakan), Google Sans Flex Latin WOFF2 (SIL OFL 1.1 dengan atribusi dan ketentuan merek dagang) dan Solar Broken/Bold Duotone (CC BY 4.0 dengan kredit 480 Design). Semua lisensi ini mengizinkan penggunaan komersial sesuai ketentuannya. Grafik memakai CSS/SVG tanpa dependency baru. [Pemberitahuan distribusi](../public/licenses/THIRD_PARTY_NOTICES.txt)

Inventaris berdasarkan metadata lisensi lockfile mencakup MIT, Apache-2.0, MPL-2.0 (Lightning CSS untuk tooling), ISC dan BSD-3-Clause. Metadata dibandingkan dengan paket yang terpasang. Tooling build/test disimpan di luar bundle browser M2. Playwright Core dan axe Playwright dipakai sebagai alat uji terpisah berlisensi Apache-2.0 dan MPL-2.0.

## Batas uji dan rollback

- Uji simulasi Chromium mencakup orientasi dan viewport pendek. Keyboard layar fisik, inset notch nyata, Android kelas bawah, Safari/iOS, tablet fisik, dan pemakaian pembaca layar langsung masih perlu uji perangkat.
- OAuth dan Google Sheets live mengikuti catatan checkpoint M1. Uji M2 memakai data dummy dan tidak mengulang otorisasi Google live.
- Simulasi pengeluaran aman memakai horizon tetap 20 hari, dan grafik arus kas menampilkan November 2026. Ringkasan keseluruhan mencakup semua transaksi yang dicatat di tab. Mode demo memakai `sessionStorage`. Status pending adalah simulasi dengan draf di memori. Draf bertahan selama halaman yang sama tetap terbuka, termasuk resize, rotasi dan penutupan formulir.
- Akses preview terkelola gagal pada relay port. Screenshot dan tes berasal dari build lokal dalam Chromium headless. Tidak ada deploy, merge ke main atau perubahan billing yang diperlukan untuk hasil ini.
- Rollback sebelum merge dengan menutup PR. Jika kelak sudah di-merge, siapkan PR revert dari commit merge. Deployment atau rollback deployment memerlukan persetujuan pemilik. Jika versi ditayangkan dengan persetujuan dan perlu dipulihkan, pemilik dapat memilih deployment lab v0.1.1 (`57e25cb`) di Cloudflare Pages.

## 29 November 2026 — Live acceptance checkpoint

PR #9 merged with explicit owner approval at `2fc8a180dff3adf739b25400e16563dd4a84fe66`. Owner screenshot at 12:28 WIB showed Lab v0.2.0 on the existing Pages origin. This establishes browser delivery, not independent Cloudflare build-log verification. Subsequently the owner reported all six manual checklist items LULUS: desktop dashboard; HP dashboard without overflow; light/dark; recording demo income/expense/transfer; processing/success/error feedback; reopening an earlier M1 dummy spreadsheet. [Owner report and review](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/9#issuecomment-7251340998).

M2 accepted for the lab design-foundation scope based on owner smoke checks and the prior Codex evidence. 56 automated tests (including 53 M1), 18 viewport/theme combinations and six screenshots remain reported evidence, not a new independent test run. Tablet physical, Safari/iOS, actual keyboard/safe-area behavior, assistive technology, detailed pending/conflict live checks, both-account access isolation and exact raw-row regression are not established by the six-item report. Retain these for release/reliability QA. Demo session storage, fixed date/horizon and planned navigation features are not production finance or sync. No claim of full commercial readiness.

Next: M3 core migration preparation. Close outstanding M0 artifact/runtime gaps, verify sanitized legacy source/template provenance and agree schema, rules and regression fixtures before any implementation or migration. Keep GT 1.x and existing dummy sheets intact; no real-data access/write, scope change, billing or production migration authorized. Rollback lab v0.2.0 via approved revert or previous v0.1.1 deployment (`57e25cb`). Optional UI polish remains backlog; actual functional defects are blockers.
