# M1 — POC diagnostik Google Sheets

Deployment pertama v0.1.0 menggunakan merge PR #4 `219f82629b82bf589ffff31d9ae9cd0bf378d792`. Patch v0.1.1 disiapkan dari commit itu pada branch `engineering/m1-v0.1.1-persistence`. Deployment kedua dari merge PR #5 `57e25cb` berhasil setelah pemilik merge untuk uji persistence. Deployment berikutnya, migrasi produksi dan pengaktifan billing memerlukan persetujuan terpisah. [Bukti verifikasi M1](M1_VERIFIKASI.md)

## Menjalankan secara lokal

1. Gunakan Node.js 24. Dari direktori repository, jalankan perintah berikut.

   ```sh
   npm ci
   npm run typecheck
   npm test
   npm run build
   cp .env.example .env.local
   ```

2. Isi `VITE_GOOGLE_CLIENT_ID` di `.env.local` dengan ID publik klien web dari [konfigurasi infrastruktur](INFRASTRUCTURE.md). Setelah mengubahnya, mulai ulang Vite atau ulangi build. Jangan menambahkan Client Secret, JSON kredensial, atau token.
3. Jalankan `npm run dev`. Pada Lab v0.2.0, buka `http://localhost:5173/?diagnostik=m1`. Pada v0.1.x, buka `http://localhost:5173`. Cocokkan origin dengan yang tercatat di Google. Halaman dapat dibuka tanpa ID klien, dengan tombol koneksi nonaktif. Untuk uji integrasi aktual, gunakan akun uji terdaftar setelah jadwal uji disepakati.

## Perilaku POC

- GIS meminta `drive.file` dengan popup dan pilihan akun. Token hanya di memori dan dikirim ke endpoint Google melalui header Authorization. Reload, kedaluwarsa dan putus koneksi membersihkan sesi serta tampilan. Putus koneksi juga mencoba mencabut izin Google. Jika pencabutan gagal, periksa akses aplikasi dari Akun Google.
- Drive membuat spreadsheet di akun pengguna dengan penanda privat aplikasi. POC memeriksa kepemilikan akun dan penanda sebelum membuka file melalui Sheets. Pada v0.1.1, tempel ID atau tautan HTTPS Google Sheets dari `docs.google.com/spreadsheets/d/…` untuk membuka file lagi. Aplikasi hanya mengambil ID dari path. Query dan fragmen seperti `gid` diabaikan. Versi aplikasi terlihat di header. Bila respons pembuatan hilang, tombol **Coba lagi** mencari permintaan yang sama di Drive tanpa mengirim pembuatan kedua. Jika indeks Drive belum menemukan file, tunggu dan cek **My Drive** untuk nama `GT2 Lab M1 Dummy · …` sebelum memulai ulang sesi. Jangan bagikan file uji antarakun.
- Sheets membuat tab beserta header dalam satu batch. Tiga transaksi menggunakan ID dan posisi baris tetap. Penulisan menambahkan named range unik per ID dan isi baris dalam batch atomik. Retry membaca keadaan aktual sebelum menulis. Bila ID dan isi sama, data dipertahankan. Bila ID sama dengan isi berbeda, aplikasi melaporkan konflik. Jaminan ini terbatas pada tiga fixture dan bergantung pada keunikan named range serta atomisitas Sheets. Edit manual yang berlangsung bersamaan, penghapusan penanda, dan kebijakan koreksi berjejak untuk transaksi nyata belum didukung.
- Finance Engine menggunakan rupiah integer. Untuk fixture standar, 3 transaksi menghasilkan pemasukan Rp100.000, pengeluaran Rp47.500 (Rp45.000 belanja dan Rp2.500 biaya transfer), saldo dompet −Rp17.500, saldo tabungan Rp70.000 dan saldo kas Rp52.500. Pokok mutasi Rp70.000 hanya berpindah rekening. Panduan uji dapat dibuka langsung di layar diagnostik. Help Center lengkap, onboarding, koreksi, dan fitur lain tetap mengikuti [persyaratan panduan](USER_GUIDE.md) serta [wishlist terbuka](WISHLIST.md).

Rujukan perilaku API. [GIS OAuth](https://developers.google.com/identity/oauth2/web/reference/js-reference) · [Pembuatan spreadsheet](https://developers.google.com/workspace/sheets/api/guides/create) · [Batch Sheets](https://developers.google.com/workspace/sheets/api/guides/batch) · [Named range](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/request#AddNamedRangeRequest).

## Deployment Cloudflare Pages oleh pemilik

Lakukan setelah review, persetujuan deployment yang terpisah, dan merge oleh pemilik. Sebelum menjadikan lab publik, periksa batas penggunaan tanpa biaya, kewenangan origin dan kebijakan akses lab. Repo GitHub privat tidak membatasi siapa yang dapat membuka situs Pages. Daftar akun uji Google membatasi pemberian token pada mode Testing.

1. Masuk ke Cloudflare, buka **Workers & Pages** dan lanjutkan konfigurasi Pages dari GitHub untuk `rovainc-studio/gajian-terkendali-lab`. Gunakan plan Free dan subdomain `pages.dev`. Jika langkah meminta upgrade, pembelian domain atau pengaktifan billing, hentikan dan catat.
2. Isi pengaturan berikut, lalu periksa kembali sebelum menyimpan.

   | Pengaturan | Nilai |
   | --- | --- |
   | Project name | `gajian-terkendali-lab` |
   | Production branch | `main` |
   | Framework preset | None |
   | Root directory | Root repository (biarkan kosong jika UI mengizinkan) |
   | Build command | `npm run build` |
   | Build output directory | `dist` |
   | Variabel build | `NODE_VERSION=24.22.3` |
   | Variabel build | `VITE_GOOGLE_CLIENT_ID` dari konfigurasi infrastruktur |

3. Aktifkan publikasi hanya setelah persetujuan. Matikan preview branch otomatis melalui **Settings → Build → Branch control → Preview branch → None**. Jangan gunakan Functions, database, analytics finansial atau domain berbayar. Publikasikan hasil `dist`.
4. Catat URL HTTPS aktual dan commit di **Deployments**. Di Google Auth Platform, buka klien **GT Lab Web Client**, lalu cocokkan **Authorized JavaScript origins** dengan origin aktual, tanpa path. Pertahankan mode External/Testing dan scope `drive.file` serta biarkan redirect URI kosong. Origin preview berbeda dari origin produksi lab.
5. Jalankan checklist lewat origin aktual. Pastikan dashboard Cloudflare dan Google menunjukkan pemakaian dalam kuota gratis serta tiadanya tagihan yang diperlukan. Catat bukti tahap ini dari dashboard tanpa identitas atau informasi tagihan sensitif. Ketentuan publik penyedia membantu memperkirakan biaya dan status akun aktual tetap perlu diperiksa. Rujukan resmi. [Build Pages](https://developers.cloudflare.com/pages/configuration/build-configuration/) · [Kontrol branch](https://developers.cloudflare.com/pages/configuration/branch-build-controls/) · [Batas Pages](https://developers.cloudflare.com/pages/platform/limits/) · [Kuota Sheets](https://developers.google.com/workspace/sheets/api/limits/) · [Kuota Drive](https://developers.google.com/workspace/drive/api/guides/limits).

## Checklist OAuth dan isolasi dua akun Google

Checklist historis per 28 November 2026. Untuk status penerimaan 29 November dan perbedaan kualitas bukti, lihat [checkpoint v0.1.1](M1_VERIFIKASI.md#29-november-2026--live-acceptance-checkpoint-v011). Kotak di bawah merupakan catatan awal dan prosedur regresi, bukan status terbaru. Gunakan profil browser A dan B yang terpisah, masing-masing dengan satu akun uji yang sudah terdaftar. Beri label lokal File A dan File B. Simpan ID file hanya di catatan uji lokal, dan gunakan label tersebut di PR.

| Cek | Tindakan dan hasil yang diharapkan |
| --- | --- |
| [ ] Origin dan consent | Consent per-file dan koneksi A serta sesi kedua teramati di Pages. Untuk melengkapi pengujian, gunakan origin yang diizinkan. Tutup popup, tolak izin, lalu coba kembali. Status menunjukkan kegagalan yang jelas, dan aksi spreadsheet tetap nonaktif sampai izin diberikan. Di layar consent, pastikan akses terbatas pada file yang digunakan aplikasi. |
| [ ] A membuat File A | Pembuatan, tulis, baca ulang, dan kecocokan tiga transaksi A telah teramati. Di profil A periksa **Share** untuk pemilik A dan akses umum **Restricted**. |
| [ ] B membuat File B | File B sudah dibuat. Buka file asli di profil B, lalu cocokkan isi dan total. Pastikan pemiliknya B, akses umum **Restricted**, dan ID berbeda dari File A. |
| [x] A menolak File B lewat ID | Dengan A terhubung, masukkan ID File B ke input **Buka**. Harapkan penolakan, tanpa isi file atau aksi tulis. Periksa File B di profil B untuk memastikan data tetap seperti semula. |
| [x] B menolak File A lewat ID | Arah sebaliknya teramati di v0.1.0. Ulangi kedua arah memakai URL pada deployment kedua. |
| [ ] Retry dan dua tab | Retry File A mempertahankan tiga transaksi. Buat file dummy baru lalu buka file yang sama di dua tab profil A dan jalankan tulis hampir bersamaan. Baca ulang di kedua tab, cocokkan tiga baris dan saldo standar. Rate limit, putus jaringan setelah write, dan respons ambigu diuji dengan mock untuk menghindari membanjiri API. |
| [ ] Konflik ID | Pada file dummy tersendiri yang sudah diisi, ubah nominal pada baris dengan ID `m1_gaji` lewat Sheets. Klik **Tulis 3 transaksi dummy**. Harapkan konflik, lalu periksa bahwa nilai edit tetap utuh. |
| [ ] Token kedaluwarsa | Biarkan sesi A terbuka sampai masa token Google habis. Pastikan kontrol file dan data dibersihkan. Hubungkan kembali sebagai A, buka File A, dan cocokkan data. Uji juga pencabutan akses aplikasi lewat Akun Google dengan tab masih terbuka dan catat kapan API menolak akses karena propagasi pencabutan dapat tertunda. |
| [x] Disconnect dan reload File A | Kontrol nonaktif saat terputus. Setelah reload dan reotorisasi, File A dibuka via ID dan tiga transaksi cocok. Pencabutan remote dan expiry alami masih terbuka. |
| [ ] Deployment kedua | Jalankan [checklist persistence](#checklist-deployment-kedua-dan-persistence) setelah persetujuan terpisah. |
| [ ] Rp0 | Periksa plan Cloudflare Free, kuota dan billing aktual di dashboard penyedia tanpa mengaktifkan billing. |

Catat untuk tiap baris tanggal, SHA commit, origin, browser/perangkat, label akun A/B, hasil lulus/gagal dan gejala teramati. Sanitasi bukti agar email, ID file, data pribadi, kredensial dan token tetap lokal.

## Checklist deployment kedua dan persistence

Prosedur sebelum deployment kedua, dipertahankan sebagai checklist regresi; hasil aktual lihat checkpoint terbaru di atas. Jalankan dengan dua profil browser dan **File A serta File B asli dari deployment pertama**. Hindari membuat file pengganti selama pembandingan.

- [ ] **Ambil baseline sebelum deployment.** Pada v0.1.0 (`219f826`), buka file masing-masing melalui ID. Catat secara lokal ID spreadsheet, nama tab, setiap ID transaksi beserta nominal dan biaya, jumlah transaksi serta saldo. File A seharusnya memiliki tiga transaksi dan kas Rp52.500. Konfirmasi isi File B dari akunnya sendiri. Jika File B kosong, catat kosong. Kelulusan untuk file kosong hanya membuktikan file dapat dibuka dan tetap kosong. Untuk pembuktian retensi transaksi File B, fixture harus sudah ada dan dicatat sebelum deployment.
- [ ] **Verifikasi rilis baru.** Setelah pemilik mengizinkan deployment kedua, catat SHA yang benar-benar dibangun, waktu, hasil build dan origin dari Cloudflare Pages. Buka origin lab yang sama di kedua profil, lalu muat ulang hingga header menampilkan **v0.1.1**. Pertahankan OAuth client dan origin lab yang sama.
- [ ] **Buka dan bandingkan data lama.** Dengan akun A, buka File A via URL lengkap dari Google Sheets dan baca ulang. Dengan B, buka File B via ID. Ulangi dengan format sebaliknya pada masing-masing akun. Cocokkan identitas file asli, tab, jumlah, ID dan isi baris, biaya dan saldo dengan baseline. Selesaikan pembandingan ini sebelum memakai tombol tulis.
- [ ] **Ulangi akses silang dengan URL.** A mencoba URL File B, B mencoba URL File A. Harapkan penolakan, tanpa data terbuka atau tombol tulis aktif. Setelah itu buka ulang file sendiri dan cocokkan kembali isi dengan baseline. Uji juga URL host asing dan pastikan aplikasi menolaknya secara lokal.
- [ ] **Ulangi retry dan reconnect.** Pada file uji yang sudah berisi tiga fixture, jalankan **Tulis 3 transaksi dummy** sekali lagi. Jumlah dan isi baris tetap sama. Putuskan koneksi, reload, lalu hubungkan kembali dan buka file yang sama untuk memastikan data tetap ada.
- [ ] **Catat hasil dan hentikan uji jika data berbeda.** Catat tanggal, origin, SHA lama/baru, versi UI, label A/B dan hasil pembandingan yang disanitasi. Jika identitas, isi atau akses berubah, hentikan penulisan dan gunakan rollback. Periksa pengaturan preview branch serta plan Free, billing dan kuota tanpa mengaktifkan layanan berbayar.

## Rollback

Sebelum merge, pemilik dapat menutup PR. Jika versi sudah di-merge, buat PR revert dari commit penggabungan. Jika nanti sudah ada deployment yang diotorisasi, pemilik dapat memilih **Rollback to this deployment** di Cloudflare untuk deployment v0.1.0 pada `219f826` jika v0.1.1 bermasalah atau mematikan deployment otomatis. Jika deployment pertama bermasalah, hentikan publikasi lab dan cabut akses aplikasi untuk akun uji melalui Akun Google. File dummy tetap di Drive pemilik untuk pemeriksaan dan pembersihan manual. [Panduan rollback Pages](https://developers.cloudflare.com/pages/configuration/rollbacks/).
