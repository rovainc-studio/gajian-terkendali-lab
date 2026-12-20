# GT2 Sprint 05 · Paket B — Logo A2

Baseline Paket A dan continuous recording adalah `5309c10839c616cd4746c73d2cb7fd9e24ae486c`. Paket B dalam draft [PR #146](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/146) mencakup identitas visual dan ikon. Paket C dan D tetap freeze. Biaya tambahan Rp0.

## Master dan turunan

Master owner `Ikon Gelembung Hijau Mint Minimalis.png` berukuran 1254 × 1254. SHA-256 `3905f989388ede4e1f6e30a3e28fe9b2ee8d18834cc3a4627bf1bfc091b40fe6`. Master app icon 1024 × 1024 meratakan latar ivory sampai tepi tanpa menskalakan sumbu secara berbeda atau memangkas bentuk bubble. Tiga bentuk utama berada dalam radius 30,71% dari pusat gambar. Maskable 512 memakai artwork yang sama karena seluruh simbol sudah masuk radius aman 40%.

Paket aset lokal berisi PNG asli, master 1024, Apple Touch Icon 180, app icon 192 dan 512, varian maskable 512, favicon satu ICO dengan frame 16 dan 32, serta simbol transparan. SVG flat dan monokrom berisi tiga path vektor tanpa raster tersemat. Kecocokan siluet pada pengukuran mask raster masing-masing 99,45%, 99,42%, dan 98,89%. Owner menyetujui kedua SVG dari contact sheet. File final identik dengan bentuk preview yang disetujui. SVG dan ukuran app icon untuk penggunaan lain berada di paket aset. Runtime menyertakan dua file metadata dan satu raster transparan inline.

## Integrasi tampilan

Judul browser, loading sebelum dan sesudah React, login, header mobile, dan rail desktop memakai identitas A2 dengan ukuran slot yang sudah ada. Welcome screen mempertahankan judul, tur, panduan Catat dan susunan tombol. Identitas yang terlihat di sekitarnya memakai mark yang sama pada header atau sidebar. Tombol Google tetap memakai simbol Google.

Manifest tidak diperlukan untuk favicon dan Apple Touch Icon. URL shortcut Customer Alpha tetap di origin pelanggan. Customer Update Compatibility tetap wajib sebelum deployment untuk melindungi shortcut existing, sesi, entitlement, dan jurnal pengguna. [Panduan Apple Web Clips](https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariWebContent/ConfiguringWebApplications/ConfiguringWebApplications.html) · [Release gate Customer Update Compatibility](GT2_COMMERCIAL_RELEASE_READINESS.md#customer-update-compatibility--deployment-berikutnya)

## Exact public paths

Dua file baru yang diperlukan secara anonim hanya pada hostname kanonis `gt2-customer-alpha.pages.dev`.

| Path | Respons yang diharapkan |
| --- | --- |
| `/favicon.ico` | HTTP 200, ICO 16 dan 32 px |
| `/apple-touch-icon.png` | HTTP 200, PNG 180 × 180 px |

Kedua path masih dialihkan ke Cloudflare Access saat diperiksa pada produksi sebelum perubahan. Saat rilis diotorisasi, tangani dua exact path itu dan pergantian hash JS/CSS dari manifest artefak final sesuai prosedur Customer Alpha existing. Mark dalam aplikasi ditanamkan di CSS, sehingga tidak menambah endpoint gambar lain. Pertahankan public paths yang sudah disetujui dan proteksi alias serta rute sensitif. Daftar Access produksi tidak diubah dalam PR ini.

## QC Safari iPhone fisik

1. Pada perangkat iPhone di Wi-Fi yang sama, buka kandidat privat sintetis. Periksa A2 pada header dan tab, lalu bandingkan tema terang serta gelap. Ikon loading, login, dan sidebar juga tercakup oleh fixture desktop/mobile.
2. Di Catat, tap nominal dan pastikan keyboard numerik terbuka. Scroll menuju kategori, tanggal, rekening, dan catatan. Periksa fokus, safe area, dan posisi tombol Simpan saat keyboard terbuka serta setelah ditutup.
3. Simpan transaksi sintetis lalu isi draf berikutnya saat verifikasi. Periksa pesan recovery batch pertama, Simpan terkunci saat pending, dan draf tetap utuh setelah **Periksa ulang simpan**.
4. Verifikasi Add to Home Screen pada kandidat/lingkungan pelanggan yang diotorisasi untuk pengujian ikon. Catat apakah shortcut lama tetap membuka GT2 di URL kanonis dan apakah shortcut baru menampilkan A2. Fixture LAN bersifat sementara. Perilaku pembaruan artwork shortcut existing tetap menjadi bagian acceptance rilis.

## Temuan terpisah

`customer-auth.test.ts:126` tetap OPEN. Baseline dan Paket A menghasilkan HTTP 200 ketika tes mengharapkan 401. Perubahan Paket B tidak menyentuh autentikasi. [Riwayat regresi Paket A](GT2_SPRINT_05_PERFORMANCE_UX.md#integrasi-continuous-recording--pr-146)

## Validasi lokal

Typecheck dan build frontend komersial lulus. Chromium dan WebKit emulasi iPhone 13 lulus untuk loading, login, metadata dan pasangan ikon di build, dashboard, continuous recording, recovery pending dan isolasi akun. Chromium menghasilkan delapan screenshot login dan dashboard untuk desktop/mobile dalam kedua tema. Regresi terfokus Layout 4, performa, dan Hosted Session lulus 31 tes. Validator artefak Hosted Connected lulus 13 tes, termasuk penolakan paket ikon separuh. QC perangkat fisik dan postflight Customer Alpha masih menunggu tahapan berikutnya.

File runtime baru adalah `layout4-connected/a2-symbol.png` dan dua ikon di `layout4-connected/brand-public/`. Integrasi menyentuh metadata, slot brand login/loading, dan `ProductMark`. Build dan validator menerima dua nama ikon yang tepat. Semua turunan lain dan screenshot tersedia di paket lokal.
