# Native Finance Preview v0.3.0

Implementasi `0c75f29` berbasis `b9d6a55` (merge PR #22). Preview memakai Native Finance Engine dan komponen presentasi M2. [Kontrak integrasi dan checklist](audit/M3_1_TECHNICAL_CONTRACT.md#usulan-amendemen-gate-integrasi-native-finance-preview-v030) · [Persetujuan pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/22#issuecomment-7257296565)

## Jalankan lokal

Gunakan Node 24 dari checkout PR.

```sh
npm ci
npm run dev:native
```

Buka **http://127.0.0.1:5173/native-preview.html**. Jika port 5173 sedang dipakai, tambahkan `-- --port 5177` dan gunakan port tersebut di URL. Setup dimulai dengan satu rekening operasional dan saldo kosong. Tambahkan rekening tabungan, isi saldo awal dengan angka contoh, dan konfirmasikan. **Catat** membuka formulir transaksi. **Sesuaikan saldo** di baris rekening membuka pratinjau, lalu tindakan konfirmasi membuat bukti audit yang bisa dibuka di rekening. **Reset**, muat ulang, dan tab baru memulai setup kosong dengan tema terang.

## Hasil checklist

| Prioritas | Hasil aktual |
| --- | --- |
| P0 Isolasi | Dev tanpa opt-in dan permintaan dengan host non-loopback memperoleh HTTP 404. Vite menolak bind `0.0.0.0` untuk mode preview. URL yang sama di server build menampilkan shell M2 melalui fallback SPA. 14 berkas `dist` identik byte demi byte dengan basis. Seluruh alur Chromium mempertahankan sentinel tema dan draf M2, dengan 0 akses storage, cookie, IndexedDB atau Cache API, 0 WebSocket, 0 request nonlokal, serta 0 modul M1/OAuth/Google yang dimuat. Reset, muat ulang dan tab baru memulai setup awal independen. |
| P0 Saldo dan transaksi | Dari kas awal Rp120.000, pemasukan Rp50.000, pengeluaran Rp30.000 dan transfer Rp40.000 dengan fee Rp2.000 menghasilkan operasional Rp78.000, tabungan Rp60.000, kas Rp138.000, pemasukan Rp50.000, pengeluaran Rp32.000 dan selisih Rp0. Bedakan kosong/Rp0 dan verifikasi saldo negatif, 50/51 rekening, pecahan, overflow, rekening sama/tidak dikenal, serta tanggal di luar cakupan. Kandidat yang ditolak mempertahankan snapshot, dan histori parsial menahan angka resmi. |
| P0 Penyesuaian dan commit | Dari fixture yang sama, saldo teramati operasional Rp75.000 menghasilkan delta −Rp3.000 dan total Rp135.000. Arus pemasukan dan pengeluaran tetap. Verifikasi revisi saldo awal berjejak, lock setelah commit pertama, dampak penyesuaian mundur, Batal/Escape, saldo cocok, preview usang, kandidat gagal, retry identik, klik ganda, konflik ID dan replay audit. |
| P1 UI | Alur Chromium lulus di 320×640, 390×844, 768×1024 dan 1440×1000 dalam dua tema. Geometri drawer tanggal diperiksa juga di 320×340 dengan fokus pada kontrol native dan panggilan picker. Lulus Escape, pemulihan fokus, status, aktivasi tema lewat sentuh/klik/keyboard, animasi dan reduced motion. Axe WCAG 2/2.1 A/AA pada setup 390 px, ringkasan 390 dan 1440 px, serta drawer penyesuaian 390 px gelap melaporkan 0 pelanggaran. Safari iPhone fisik belum diuji. |
| P0 Regresi | Typecheck dan build lulus. Vitest 395/395, termasuk 18 tes controller baru dan 56 regresi M1/M2 yang dijalankan ulang terpisah dengan mock OAuth/Sheets. `tests/m2-browser.mjs` lulus 18 kombinasi viewport/tema, alur simpan/baca balik dan draf M2, serta jalur `?diagnostik=m1`. |

[Bukti keluaran pengujian](native-preview-evidence/verification.txt)

## Screenshot Chromium

| Tampilan | Terang | Gelap |
| --- | --- | --- |
| HP 390×844 | [Ringkasan](native-preview-evidence/mobile-light.png) | [Ringkasan](native-preview-evidence/mobile-dark.png) · [Konfirmasi penyesuaian](native-preview-evidence/mobile-adjustment-dark.png) |
| Desktop 1440×1000 | [Ringkasan](native-preview-evidence/desktop-light.png) | [Ringkasan](native-preview-evidence/desktop-dark.png) |

Screenshot ringkasan memakai tangkapan halaman penuh pada viewport yang dicatat.

## Ulangi pemeriksaan

Jalankan `npm run typecheck`, `npm run build`, dan `npm test`. Untuk Chromium, pakai Playwright Core dan axe versi yang sudah dipakai regresi M2 dari direktori alat terpisah. [Setup alat](V0_2_2_VERIFIKASI.md)

Jalankan preview opt-in pada port 5173. Di terminal terpisah jalankan `npm run dev -- --host 127.0.0.1 --port 5174 --bypass-lock` dan `npm run preview -- --host 127.0.0.1 --strictPort --port 5175` untuk pembanding.

```sh
GT_BROWSER_TOOLS=/path/ke/alat GT_SCREENSHOTS=/tmp/gt2-native-shots node tests/native-preview-browser.mjs
GT_BROWSER_TOOLS=/path/ke/alat GT_SCREENSHOTS=/tmp/gt2-m2-shots node tests/m2-browser.mjs
```

`CHROMIUM_PATH` dapat menunjuk ke biner lain jika Chromium ada di lokasi selain `/usr/bin/chromium`.

## Batas

Cakupan data sintetis lokal mengikuti PR #22. Rekening dibuat saat setup. Transfer mengkredit nominal pokok yang sama ke tujuan, dengan biaya tambahan opsional. Koreksi atau pembatalan transaksi, arsip rekening, utang, anggaran, dan laporan periode berada di luar preview ini.

QA perangkat fisik Safari, Google live, kompatibilitas legacy, migrasi, dan rilis masih terbuka. Penyimpanan persisten memerlukan bukti independen atas kelengkapan replay audit. Sebelum merge, rollback dengan menutup PR implementasi.
