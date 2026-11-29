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

Status saat PR patch dibuat: belum diuji di Pages. Lihat checkpoint live terbaru di bawah untuk hasil sesudah merge.

M0 menggunakan bukti audit yang ada di main dan komentar PR #3. ZIP, source legacy, PNG dan berkas provenance yang dirujuk belum tersedia untuk audit ulang di checkout ini. Pekerjaan runtime, review artefak dan verifikasi scaffold M0 dicatat di [handover](../HANDOVER.md#m0--sisa-audit).

## 29 November 2026 — Live acceptance checkpoint v0.1.1

Baseline aplikasi: merge PR #5 `57e25cb404f25529278fd2d04f2140f3bdfb2622`. Deployment production lab otomatis berhasil dari main; origin tetap https://gajian-terkendali-lab.pages.dev. Deployment awal PR #4 `219f826` masih terlihat di daftar deployment. Preview branch tercatat None pada screenshot konfigurasi dan branch patch dilewati; main automatic deployment aktif.

| Pemeriksaan | Hasil dan kualitas bukti |
| --- | --- |
| Update dan persistensi A/B | Screenshot v0.1.1 menunjukkan kedua ID file dummy asli dapat dibuka kembali, masing-masing 3 transaksi; pemasukan Rp100.000, pengeluaran Rp47.500, kas Rp52.500, dompet -Rp17.500, tabungan Rp70.000. Perbandingan agregat teramati; snapshot mentah setiap baris sebelum/sesudah tidak diaudit independen. |
| URL lengkap file milik sendiri | Lulus menurut laporan checklist pemilik. |
| Kepemilikan dan privasi | Dialog Share salah satu file memperlihatkan Owner dan Restricted; pemilik melaporkan file lainnya juga Owner dan Restricted. Penolakan akses silang melalui ID terlihat pada v0.1.0; pengujian silang melalui URL v0.1.1 kedua arah belum tercatat secara eksplisit. |
| Reconnect | Screenshot dan laporan pemilik menunjukkan disconnect, reload, reotorisasi dan file lama terbaca. |
| Concurrent write dan konflik | Pemilik melaporkan dua tab menulis dengan jumlah tetap tiga dan uji konflik ID pada file dummy terpisah lulus. Detail timestamp, log request, dan pemeriksaan nilai manual tidak tersedia. |
| Denied consent, expiry, revoke | Lulus menurut checklist pemilik; tidak ada log rinci waktu expiry alami atau propagasi remote revoke. |
| Build dan tes | Laporan Codex untuk patch mencatat clean install, typecheck, build, 53/53 tes serta Chromium mock lulus. Tidak dijalankan ulang dalam review dokumentasi ini. |
| Biaya dan kuota | Screenshot aktual 29 November menunjukkan Google Cloud project tanpa billing account, Workers Free aktif tanpa payment method, panel Spectrum pada Billable usage menampilkan No data (bukan audit seluruh invoice). Sheets: baca/tulis masing-masing 300 request/menit/proyek dan 60/menit/user. Drive: 1.000.000 unit/menit/proyek dan 325.000 unit/menit/user; dashboard juga menampilkan previous request quotas. Kedua API menunjukkan 0 kuota dengan current usage >90% dan 0 dengan 7-day peak >90%; penggunaan saat screenshot 0% untuk baris proyek yang ditampilkan. |

Sumber bukti: [deployment kedua](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/5#issuecomment-7242475450), [persistence dan sharing](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/5#issuecomment-7248264132), [laporan checklist pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/5#issuecomment-7248312739), [billing awal](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/5#issuecomment-7248880998), dan screenshot dashboard pemilik terbaru tanggal 29 November 2026 yang diringkas di atas. Tidak menyimpan screenshot mentah, email, token atau ID spreadsheet.

### Rekomendasi gate M1

Gate arsitektur POC pada ROADMAP.md telah memiliki bukti dasar: deployment tanpa billing wajib, OAuth dan create/read/write, isolasi dua akun, update mempertahankan data. Rekomendasi: terima M1 dengan batas lingkup POC setelah review/merge pemilik; persetujuan implementasi M2 terpisah. Ini bukan sertifikasi keamanan, audit invoice, kesiapan komersial, atau persetujuan migrasi nyata. Jangan menyebut pengujian yang hanya dilaporkan sebagai independen. Uji silang URL dua arah dan perbandingan baris lengkap, bukti detail expiry/revoke/concurrent/conflict, dan pengujian perangkat serta beban lebih luas tetap menjadi backlog regresi sebelum rilis, dengan pengujian ulang bila kontrak data/akses berubah. Sisa M0 tidak ditutup: artefak legacy, skema/formula/runtime, scaffold dan utang historis perlu validasi sebelum migrasi. Privacy policy, terms, OAuth production/verification, licensing, sync/recovery dan kapasitas produksi tetap terbuka.
