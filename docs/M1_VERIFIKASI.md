# Bukti verifikasi M1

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

Status penerimaan M1 masih terbuka untuk OAuth dan API Google aktual, kepemilikan serta isolasi lintas dua akun, deployment Pages awal dan kedua, serta verifikasi biaya dan kuota pada dashboard. Belum ada perubahan pada GT 1.x, deployment, migrasi, atau billing. Gunakan [checklist pemilik](M1_POC.md#checklist-oauth-dan-isolasi-dua-akun-google) untuk mencatat bukti berikutnya.

M0 menggunakan bukti audit yang ada di main dan komentar PR #3. ZIP, source legacy, PNG dan berkas provenance yang dirujuk belum tersedia untuk audit ulang di checkout ini. Pekerjaan runtime, review artefak dan verifikasi scaffold M0 dicatat di [handover](../HANDOVER.md#m0--sisa-audit).
