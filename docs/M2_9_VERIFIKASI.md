# Verifikasi M2.9 · GT Lab v0.2.1

Commit implementasi `2662701` berada pada cabang `ui/v0.2.1-contrast-led-minimalism` berbasis merge PR #11 (`71e7de9`). PR #12 di-merge pada `1893a43`. Penerimaan live dan tindak lanjut tercatat di bawah. Penerimaan fondasi lab v0.2.0 tercatat terpisah. [Checkpoint M2](M2_VERIFIKASI.md#29-november-2026--live-acceptance-checkpoint)

## Implementasi

- Kanvas ivory atau near-black, permukaan putih atau graphite, dan sage untuk aksi utama serta pilihan aktif. Estimasi harian memakai bidang ink sebagai fokus. Saldo rekening, termasuk tabungan, dan arus eksternal mencakup seluruh transaksi dalam sesi demo. Estimasi memakai asumsi 20 hari dan rencana alokasi tampil terpisah dari saldo rekening. Kekurangan dana memiliki pesan dan tautan ke rincian.
- Di HP, transaksi dikelompokkan berdasarkan tanggal. Chip berlabel dan berikon membedakan pemasukan, pengeluaran biasa, dan transfer. Tanggal, kategori, arah rekening, nominal bertanda, dan biaya aktual dapat dibaca di daftar serta tabel pada layar yang lebih lebar.
- Catat langsung memfokuskan kolom nominal. Formulir mempertahankan draf saat ditutup atau viewport berubah. Validasi kembali ke kolom terkait. Skenario tertunda dan gagal menyediakan retry dengan ID tetap, sedangkan konflik mengembalikan fokus untuk meninjau draf.
- Grafik arus kas memakai empat rentang tanggal November 2026 dengan sumbu dan legenda. Pilih rentang untuk melihat nilai pasti. Grafik kategori memakai pengeluaran sesi, termasuk biaya aktual, dan dapat dipilih untuk melihat porsi. Tombol mata menyembunyikan nominal dan geometri grafik.

## Bukti pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| Instalasi, typecheck dan build | `npm ci`, `npm run typecheck`, dan `npm run build` lulus dengan Node 24.22.3 dan npm 11.19.1. |
| Unit dan integrasi | 56/56 lulus. Regresi M1 dijalankan terpisah dan lulus 53/53. |
| Responsif Chromium | 18/18 kombinasi, yaitu lebar 320, 360, 390, 430, 768, 1024, 1280, 1440, dan 1920 px pada tema terang/gelap. |
| Geometri dan input | Navigasi, akses panduan/diagnostik, target nav 44 px, fokus, Escape, viewport setinggi 340 px, draf lintas rotasi, nama panjang, nominal besar/negatif, serta inset aman simulasi 23/27/19/20 px. |
| Kontras dan aksesibilitas | Axe WCAG 2.1 A/AA pada Ringkasan dan Catat di 320 dan 1440 px untuk kedua tema. Masing-masing tema lulus 29 pasangan token dengan batas 4,5:1 untuk teks dan 3:1 untuk kontrol, fokus, dan warna data yang diperiksa. |
| Skenario transaksi | Pemasukan, pengeluaran, transfer dan fee, validasi rekening asal/tujuan, status tertunda/gagal/konflik, retry, penyimpanan setelah muat ulang, pencarian, privasi dan persistensi tema. |
| Motion | Empat skenario Chromium, yaitu normal dan reduced motion di tema terang 390 px dan gelap 1440 px. |

[Log instalasi, typecheck, regresi dan build](m2-9-evidence/verification.txt) · [Log Chromium](m2-9-evidence/chromium.txt)

### Motion

Tes mengamati animasi yang sedang berjalan melalui Web Animations API, termasuk pergantian halaman 200 ms, tekan/pilihan 160 ms, masuk/keluar drawer 250 ms, perubahan data batang dan cincin 330 ms, indikator proses, serta tanda centang sukses. Penghematan gerak menampilkan nilai akhir tanpa animasi nonesensial. Tes juga mengubah preferensi saat penghitung masih berjalan.

Penyimpanan lokal normal langsung menulis dan membaca ulang sesi. Indikator proses diamati pada skenario simulasi tertunda/gagal/konflik. Toast muncul setelah baca ulang berhasil. Penghitung berjalan hingga 460 ms menuju nilai yang sudah dikonfirmasi. Pada dua penyimpanan berurutan, tes memeriksa nilai pertengahan, kelanjutan dari angka yang sedang tampil dan hasil akhir Rp799.979. Pohon aksesibilitas langsung memuat nilai pasti. Tes juga membandingkan hasil akhir batang dan cincin dengan seri demo serta menyembunyikan nominal di tengah transisi untuk memeriksa teks, label aksesibel, dan geometri grafik.

### Screenshot dan QC

| Tampilan | Terang | Gelap |
| --- | --- | --- |
| Ringkasan HP 390 × 844 | [PNG](m2-9-evidence/mobile-light.png) | [PNG](m2-9-evidence/mobile-dark.png) |
| Ringkasan tablet 768 × 1024 | [PNG](m2-9-evidence/tablet-light.png) | [PNG](m2-9-evidence/tablet-dark.png) |
| Ringkasan desktop 1440 × 1000 | [PNG](m2-9-evidence/desktop-light.png) | [PNG](m2-9-evidence/desktop-dark.png) |
| Catat HP | [PNG](m2-9-evidence/catat-mobile-light.png) | [PNG](m2-9-evidence/catat-mobile-dark.png) |
| Catat tablet | [PNG](m2-9-evidence/catat-tablet-light.png) | [PNG](m2-9-evidence/catat-tablet-dark.png) |
| Catat desktop | [PNG](m2-9-evidence/catat-desktop-light.png) | [PNG](m2-9-evidence/catat-desktop-dark.png) |
| Transaksi HP | [PNG](m2-9-evidence/transaksi-mobile-light.png) | [PNG](m2-9-evidence/transaksi-mobile-dark.png) |

QC meninjau hierarki nominal dan warna aksen, keterbacaan label grafik, pengelompokan transaksi, fokus nominal, serta posisi aksi di kedua tema.

### Ulangi pengujian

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

Setel `GT_SCREENSHOTS` untuk memilih direktori hasil. Suite memuat build lokal `dist` di Chromium 156.0.8078.79 dan memblokir permintaan keluar. Google Sans Flex, Solar, React dan Scheduler tetap memakai aset dan pemberitahuan distribusi yang sama. [Lisensi](../public/licenses/THIRD_PARTY_NOTICES.txt)

## Penerimaan live pemilik · 29 November 2026

Pemilik menerima penyempurnaan visual v0.2.1 setelah melaporkan 8/8 cek live lulus. Cek mencakup hierarki/kontras terang dan gelap, halaman HP tanpa overflow, label jenis transaksi, kenyamanan Catat dan keyboard, motion navigasi/drawer, motion angka/grafik, feedback proses/sukses/gagal, dan buka ulang spreadsheet dummy M1. Laporan pemilik menyebut tangkapan layar iPhone Safari memperlihatkan keyboard numerik dan label transaksi. Pemilik juga melaporkan overlap berulang di sekitar kontrol tanggal pada Safari dan meminta pemisah ribuan otomatis saat mengetik. Reproduksi fisik overlap dan pengujian perbaikan dicatat di [verifikasi v0.2.2](V0_2_2_VERIFIKASI.md). [Komentar QC pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/12#issuecomment-7252892006)

## Batas uji dan rollback

- QA memakai Chromium headless. Safari/iOS, Android dan tablet fisik, keyboard virtual, notch perangkat, pembaca layar langsung, serta OAuth/Sheets live masih terbuka. Efek keluar drawer menggunakan dukungan transisi top layer browser. Browser lama memakai penutupan dialog native.
- Sebelum merge, rollback dengan menutup PR. Jika versi ini kelak dirilis, pulihkan v0.2.0 melalui PR revert atau pilihan deployment lab sebelumnya dengan persetujuan pemilik. Penerimaan ini berlaku untuk lingkup penyempurnaan lab v0.2.1.
