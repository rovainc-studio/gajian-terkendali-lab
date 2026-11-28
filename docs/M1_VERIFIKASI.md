# Bukti verifikasi M1

## v0.1.0 — Verifikasi lokal sebelum PR #4

28 November 2026 · Branch `engineering/m1-technical-poc`, berbasis `ea072be2a89bd0a96da81a33f9fd48ef804133a9`. Versi yang direview tercantum pada commit dan head PR.

| Pemeriksaan yang dijalankan | Hasil |
| --- | --- |
| Node `v24.22.3`, npm `11.19.1` | Versi lingkungan aktual. |
| `npm install` dan `npm ci` | Keduanya lulus dengan cache yang dapat ditulis (`--cache /tmp/gt2-m1-npm`). Clean install memasang 45 paket sesuai lockfile. Percobaan pertama terhambat lokasi cache home yang tidak dapat ditulis. |
| `npm run typecheck` | Lulus tanpa diagnostik TypeScript. |
| `npm run build` | Lulus dengan Vite 8.4.0. `dist` berisi HTML, CSS dan JavaScript. Ukuran total sekitar 73,28 kB gzip tanpa pustaka GIS yang dimuat dari Google saat konfigurasi tersedia. |
| `npm test` | **15 lulus dari 15** pada tiga file dengan Vitest 5.1.2, tanpa tes dilewati. Cakupan meliputi engine finansial, consent dan scope mock, create/open/ownership mock, read/write, retry setelah respons hilang, dua penulis, konflik ID, token expiry, kuota, dan disconnect. |
| `npm audit` | Melaporkan 0 kerentanan saat pemeriksaan. |
| Chromium 156 headless (GIS, Drive dan Sheets diintersep) | Lulus pada lebar 1280 px serta 320 px dengan tema gelap. Alur membuat file, retry setelah perubahan tersimpan, baca ulang, panduan, saldo negatif, disconnect, penolakan file lain, buka kembali, dan penyimpanan browser kosong. Percobaan pertama menemukan masalah receiver `fetch`. Perbaikan diuji ulang di Chromium dan ditambah tes regresi. |

Uji Chromium memakai mock pada origin lokal. Pemeriksaan ini membuktikan alur aplikasi terhadap respons terkontrol. Keunikan named range pada request bersamaan dan atomisitas batch mengikuti kontrak API dan masih perlu dibuktikan pada Sheets aktual. Alur POC terbatas pada fixture dengan posisi tetap.

## v0.1.0 — Bukti live pemilik pada PR #4

Pemilik mengizinkan deployment awal pada 28 November 2026 (Asia/Jakarta) dari `main` `219f82629b82bf589ffff31d9ae9cd0bf378d792`. Screenshot yang diringkas di PR mencatat Node 24.22.3, 45 paket, build Vite 189 ms, tiga artefak diunggah, dan halaman diagnostik aktif di `https://gajian-terkendali-lab.pages.dev`. [Bukti awal](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/4#issuecomment-7242251914)

| Skenario | Bukti yang tercatat |
| --- | --- |
| OAuth | Tampilan consent per-file sesuai `drive.file` dan status terhubung pada akun A serta sesi uji kedua. |
| File A | Buat, tulis, baca ulang dan retry menghasilkan tiga transaksi. Pemasukan Rp100.000, pengeluaran Rp47.500 termasuk biaya transfer Rp2.500, kas Rp52.500, dompet −Rp17.500, tabungan Rp70.000. Pemilik mengonfirmasi isi spreadsheet cocok. |
| Isolasi A/B | Kedua arah ditolak saat akses langsung melalui Google Sheets dan percobaan di aplikasi. Tampilan transaksi kosong dan kontrol tulis nonaktif. File B sudah dibuat menurut urutan uji. Isi dan total File B masih harus dikonfirmasi oleh B. |
| Reconnect File A | Setelah disconnect, reload dan reotorisasi, File A dibuka lagi dengan ID dan isi serta agregatnya cocok. Kontrol transaksi sebelumnya nonaktif saat terputus. Bukti ini mencakup pemulihan sesi dan baca ulang. [Uji reconnect](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/4#issuecomment-7242276286) |
| Temuan UX | v0.1.0 menolak URL penuh. Warna UI bersifat sementara untuk diagnostik. |

Bukti berupa ringkasan screenshot dan konfirmasi pemilik. Penerimaan masih menunggu pemeriksaan Owner/Restricted dua file, isi dan total File B, denied consent, expiry alami, pencabutan remote, dua tab menulis serentak, konflik ID dengan edit manual, deployment kedua dan persistence A/B, serta konfirmasi preview branch, plan Free, billing dan kuota aktual. Tautan privasi dan ketentuan belum tampil pada consent dan perlu dilengkapi sebelum rilis publik.

## v0.1.1 — Verifikasi lokal patch

Branch `engineering/m1-v0.1.1-persistence` berbasis `219f826`, memakai Node 24.22.3, npm 11.19.1, Vite 8.4.0 dan Vitest 5.1.2.

| Perintah | Hasil aktual |
| --- | --- |
| `npm ci --cache /tmp/gt2-m1-npm` | Lulus, 45 paket terpasang dari lockfile. |
| `npm run typecheck` | Lulus tanpa diagnostik. |
| `npm run build` | Lulus, menghasilkan HTML, CSS dan JavaScript. |
| `npm test` | **53/53 lulus** pada empat file. Cakupan baru mencakup validasi ID dan URL, pemblokiran input tidak valid sebelum request, pemeriksaan penanda/kepemilikan via URL, serta buka-baca dan retry tanpa write untuk fixture v0.1.0. |
| Chromium headless dengan mock | Lulus pada dev server dan preview build lokal dengan ID OAuth dummy, pada desktop dan lebar 320 px dengan tema gelap. Versi terlihat, file yang sama terbuka lewat ID dan URL panjang, URL host asing ditolak sebelum request, dan URL file akun lain tetap ditolak. |

Patch belum diuji di Pages atau dengan akun Google aktual. Gunakan [checklist deployment kedua dan persistence](M1_POC.md#checklist-deployment-kedua-dan-persistence) untuk melengkapi bukti.

M0 menggunakan bukti audit yang ada di main dan komentar PR #3. ZIP, source legacy, PNG dan berkas provenance yang dirujuk belum tersedia untuk audit ulang di checkout ini. Pekerjaan runtime, review artefak dan verifikasi scaffold M0 dicatat di [handover](../HANDOVER.md#m0--sisa-audit).
