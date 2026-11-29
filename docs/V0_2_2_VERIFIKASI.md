# Verifikasi GT Lab v0.2.2

Implementasi `69e8129` berbasis `1893a43` (merge PR #12), cabang `fix/v0.2.2-usability-safari`.

## Penerimaan v0.2.1

Pada 29 November 2026, pemilik menerima penyempurnaan visual v0.2.1 dengan 8/8 cek live lulus. Pemilik melaporkan keyboard numerik dan label transaksi terlihat pada iPhone Safari, serta overlap berulang di sekitar kolom tanggal. Dropdown filter dan kategori granular/kustom masuk M3. Paritas inti anggaran dan utang masuk M3, dan perencanaan lanjutan masuk M5. [Komentar QC pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/12#issuecomment-7252892006) · [Rincian penerimaan v0.2.1](M2_9_VERIFIKASI.md#penerimaan-live-pemilik--29-november-2026)

## Catat

- `CurrencyInput` menggunakan input teks dengan `inputMode="numeric"` untuk nominal dan biaya. Pemisah ditambahkan pada tampilan dan posisi kursor mengikuti jumlah digit yang ada sebelum kursor. Backspace atau Delete pada titik hasil format menghapus digit di arah yang sama. Tempelan menerima digit, format ribuan Indonesia, dan awalan opsional `Rp`. Masukan ambigu seperti `2.500,50` tetap bisa dilihat dan dikoreksi.
- Draf menyimpan digit tanpa separator atau string kosong, serta teks yang masih perlu koreksi. Validasi demo meneruskan integer rupiah aman ke Finance Engine. Nominal harus lebih dari nol, biaya kosong menjadi nol. Pemformatan bekerja pada string digit sehingga tidak melakukan pembulatan.
- Kolom tanggal sudah memiliki `width: 100%`, `min-width: 0`, dan aturan global border-box di v0.2.1. Kemungkinan luapan berasal dari ukuran intrinsik kontrol atau konten internalnya saat WebKit iPhone menghitung track grid tunggal yang sebelumnya otomatis. Kontrol ada di grid dan posisi sheet ditentukan terpisah oleh Visual Viewport. Flex hanya mengatur pilihan jenis dan deret aksi, yang dapat membungkus. Track kini eksplisit `minmax(0, 1fr)`, dan batas inline tanggal berlaku pada kotak border, termasuk padding. Pseudo-elemen nilai tanggal WebKit dapat menyusut dan tetap rata awal. Tidak ada penggantian `type="date"` atau appearance native.
- Posisi drawer mengikuti tinggi dan offset Visual Viewport. Jika tinggi menyusut sesudah input fokus, drawer menggulir kontrol tersebut ke area yang terlihat. Scroll internal juga mencapai aksi simpan. Padding safe area, draf, pengembalian fokus dan transisi drawer tetap aktif.

## Hasil pengujian · 29 November 2026

| Pemeriksaan | Hasil |
| --- | --- |
| Node 24.22.3 dan npm 11.19.1 | Instalasi lockfile, typecheck dan build produksi lulus. |
| Vitest dan regresi M1 | 56/56 lulus, termasuk pengulangan terpisah 53/53 untuk Finance Engine, OAuth, referensi spreadsheet dan adapter Sheets. |
| Matriks responsif Chromium 156.0.8078.79 | 18/18 kombinasi terang/gelap pada 320, 360, 390, 430, 768, 1024, 1280, 1440 dan 1920 px. Termasuk tanggal di grid, rotasi, draf, fokus, inset simulasi, dan akses Diagnostik M1. |
| Motion dan kontras Chromium | Empat skenario motion normal/reduced lulus. Masing-masing tema lulus 29 pasangan kontras dan cek Axe pada Ringkasan/Catat di 320 dan 1440 px. |
| CurrencyInput dan viewport Chromium | Kedua tema lulus pengelompokan, seleksi dan penggantian tengah, Backspace/Delete pada titik, paste, kosong/nol, validasi integer aman, simpan nominal 58000 dan biaya 2500, tanggal wajib, serta akses simpan dengan Visual Viewport simulasi 280 px dan offset atas 88 px. |
| WebKitGTK 2.52.6 di Linux | Geometri tanggal transfer dan fee lulus di 320, 500 dan 780 px pada v0.2.2, dengan appearance native `auto`. Pembandingan v0.2.1 juga berada dalam batas kolom, sehingga overlap iPhone belum direproduksi. |

[Log pengujian](v0-2-2-evidence.txt)

Safari iOS fisik belum diuji. WebKitGTK menguji layout dengan port Linux. Picker iOS, tindakan keyboard virtual, bilah Safari, notch, dan reproduksi overlap pemilik masih memerlukan perangkat fisik. Chromium memakai simulasi inset dan Visual Viewport. Pengujian Google memakai regresi otomatis M1 dengan data dummy dan mock, di samping pengecekan akses layar diagnostik di browser. Regresi Google live penuh dan pembaca layar perangkat masih terbuka.

## Ulangi pengujian otomatis

```sh
npm ci
npm run typecheck
npm test
npm test -- tests/ledger.test.ts tests/oauth.test.ts tests/sheets.test.ts tests/spreadsheetReference.test.ts
npm run build

browser_tools="$(mktemp -d)"
screenshots="$(mktemp -d)"
npm install --prefix "$browser_tools" --no-save playwright-core@1.65.1 @axe-core/playwright@4.14.1
GT_BROWSER_TOOLS="$browser_tools" GT_SCREENSHOTS="$screenshots" CHROMIUM_PATH=/usr/bin/chromium node tests/m2-browser.mjs
```

## Checklist Safari di iPhone fisik

Gunakan build v0.2.2 yang disajikan melalui server pengujian yang sudah diizinkan. Gunakan transaksi demo dan catat model iPhone, versi iOS, orientasi, tema dan langkah reproduksi. Hindari data pribadi pada bukti.

1. Buka **Catat** dari Ringkasan di Safari. Pastikan fokus nominal dan keyboard numerik. Ketik `58000`, pilih dan ganti digit di tengah, lalu uji backspace di sebelah titik. Tempel `Rp 58.000` dan `58.000,50`. Coba nominal kosong dan nol. Ulangi pada biaya **Transfer** dan periksa biaya kosong boleh disimpan.
2. Buka, ubah, dan batalkan picker **Tanggal**. Pastikan kolom tanggal tetap di dalam sheet, sejajar dengan labelnya dan bebas overlap dengan biaya, rekening, atau catatan. Ulangi dengan pengeluaran dan transfer, dalam orientasi potret dan lanskap, dengan bilah Safari terbuka dan menciut.
3. Fokuskan biaya dan catatan di bagian bawah. Saat keyboard muncul, pastikan kolom aktif terlihat dan form dapat digulir sampai **Simpan demo**. Uji keyboard buka/tutup, pergantian fokus, rotasi saat draf terisi, serta jarak dari home indicator. Pastikan tanggal dan nominal tetap tersimpan dalam draf saat menutup lalu membuka Catat.
4. Simpan satu transfer dengan nominal `58.000` dan biaya `2.500`. Pastikan hanya satu baris baru, keduanya tampil benar, tanggal sesuai pilihan, dan tombol Catat kembali dapat digunakan. Ulangi pada tema gelap dan dengan **Kurangi Gerakan** aktif.

Sebelum merge, rollback dengan menutup PR. Setelah rilis yang disetujui, pulihkan v0.2.1 lewat PR revert atau deployment lab sebelumnya dengan persetujuan pemilik.
