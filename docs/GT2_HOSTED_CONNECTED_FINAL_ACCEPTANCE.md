# Final Functional Acceptance Hosted Connected Alpha

Rencana perubahan gate untuk [otorisasi #7436529104](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7436529104). Berlaku untuk URL `https://gt2-connected-alpha.pages.dev/`, SHA `dd3f5d4e3fcd596165327096fe15f295166127dc`, manifest `45d87fe671d10bef717acee40c7005d8a82d665b9d59ce3b83b1a5c5f6b4ab87`, deployment `dc59129f-c739-48c3-bd37-a25890307bc5`. [Postflight](https://github.com/rovainc-studio/gajian-terkendali-lab/actions/runs/47509622096/job/145641756044) membuktikan artefak aktif dan Access.

## Gate sebelum OAuth aktual

- Periksa ulang deployment aktif pada hostname kanonis, manifest, dan Access secara read-only tepat sebelum OAuth. Pertahankan build aktif dan OAuth M1 `drive.file`. Mode aktual dari PR #61 dan #64 hanya berlaku untuk kandidat dan alur asal. Pilot aktual juga terikat ke build, origin, dan marker loopback. Hosted Alpha memakai anggaran baru pada tiap login. Anggaran itu tidak membatasi satu run yang melintasi refresh, login ulang, atau perangkat.
- Adaptasi penghitung dan gate one-run dari pilot di sisi pengawas HTTPS. Hitung semua permintaan provider sebelum dikirim, termasuk percobaan gagal, batas waktu, dan pembacaan setup dan snapshot. Gunakan satu pencatatan bersama untuk profil penulis dan pembaca. Tolak request yang melampaui batas sebelum diteruskan. Pertahankan OAuth browser langsung dan jangan menyimpan token, surel, URL provider lengkap, payload, atau ID workbook di log. Tidak perlu mengubah deployment atau menambah infrastruktur.
- Plafon yang diusulkan mengikuti [pilot aktual terdokumentasi](GT2_ACTUAL_PILOT_CANDIDATE.md), yaitu 60 menit, 76 Drive, 64 baca Sheets, 13 tulis Sheets, maksimal 55 percobaan provider gabungan per 60 detik dan jeda minimal 2.100 ms per profil. Dari total itu, penulis maksimal 64 Drive, 48 baca, dan 13 tulis. Pembaca maksimal 12 Drive, 16 baca, dan 0 tulis. Skenario membatasi diri pada enam mutasi berhasil, satu pembuatan bila perlu dan satu seed bila workbook baru, sehingga maksimal tujuh batch tulis yang direncanakan. Sebelum menyalakan transport aktual, buat trace sintetis rute ini termasuk verifikasi tiap head, pembatalan, refresh, login ulang, dan perangkat kedua. Buktikan jumlah panggilan dalam batas, penghitung tetap sama lintas login, pembaca tidak bisa menulis, dan satu run tidak bisa dikonsumsi ulang. Gunakan batas yang lebih ketat jika berlaku. Berhenti jika runtime fisik tidak dapat dipantau dengan batas yang sama.
- Baca receipt sebelumnya serta penanda konsumsi dan pembuatan secara read-only. Setelah akun uji yang dikenal menyelesaikan Access dan consent, lakukan discovery terbatas melalui appProperties. Sebelum mutasi, cocokkan identitas workbook privat owner-only dengan bukti fiktif yang diketahui dan verifikasi head. Jika kosong dan tidak ada penanda pembuatan yang belum pasti, buat satu workbook. Jika ada satu file yang status fiktifnya tidak diketahui, beberapa hasil, atau penanda tanpa hasil pasti, hentikan. Jangan memakai workbook proof lama, menimpa file, mereset penanda, atau mengulang tulis yang meragukan.

## Oracle independen untuk satu sesi

Gunakan dua rekening fiktif, ops Rp900.000 dan tabungan Rp80.000. Pilih tanggal yang sama dalam periode laporan. Cocokkan ID/head, saldo per rekening, rekonsiliasi Rp0, dan perubahan laporan setelah tiap langkah. Untuk input `900000`, amati `900.000` sebelum konfirmasi.

| Head | Tindakan | Ops | Tabungan | Total |
| --- | --- | ---: | ---: | ---: |
| 0 | Saldo awal | Rp900.000 | Rp80.000 | Rp980.000 |
| 1 | Pemasukan Rp1.000 | Rp901.000 | Rp80.000 | Rp981.000 |
| 2 | Pengeluaran Rp400 dan biaya Rp20 | Rp900.580 | Rp80.000 | Rp980.580 |
| 3 | Transfer ke tabungan Rp250 dan biaya Rp10 | Rp900.320 | Rp80.250 | Rp980.570 |
| 4 | Catat utang awal Rp10.000 tanpa pencairan | Rp900.320 | Rp80.250 | Rp980.570 |
| 5 | Bayar lewat Catat Rp500, pokok Rp450 dan bunga Rp50 | Rp899.820 | Rp80.250 | Rp980.070 |
| 6 | Batalkan pengeluaran pada head 2 | Rp900.240 | Rp80.250 | Rp980.490 |

Pada head 3, transfer tidak menambah pemasukan dan hanya biaya Rp10 menambah pengeluaran. Pada head 5, verifikasi satu debit Rp500, pokok terbayar Rp450 dan sisa pokok Rp9.550. Pada head 6, cek pembatalan tetap di histori dan utang konsisten. Buka kembali head 6 setelah refresh, tutup sesi dan masuk lagi, lalu buka dari perangkat lain dengan akun yang sama. Satu penulis saja. Laporkan perangkat fisik hanya jika ada bukti dari perangkat tersebut. Selisih, penolakan autentikasi tak terduga, atau tulis yang tidak pasti menghentikan sesi tanpa pengiriman ulang maupun restore.

## Bukti dan status

- [PR #61](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/61) punya [receipt Google aktual historis](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7370279138) untuk atomisitas, guard dan idempotensi. [PR #64](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/64) menguji kandidat Connected Daily pada fixture. Bukti tersebut memberi cakupan berbeda dari acceptance HTTPS PR #94.
- Saat menyusun rencana ini, runner Cloud menerima HTTP 403 dari proxy sebelum koneksi ke hostname privat. Akses pengguna melalui Cloudflare dan Google belum diuji ulang. Tidak ada panggilan Google, mutasi, atau file baru pada PR #94.
- Untuk kesiapan komersial, verifikasi acceptance HTTPS dan perangkat kedua, relogin pada browser yang dilaporkan, kapasitas aktual dan waktu replay pada histori panjang, serta jalur setelah batas Alpha 512. Batas 64 hanya berlaku pada proof historis. Kesiapan OAuth produksi dan kebijakan akses komersial membutuhkan keputusan terpisah.

## Rehearsal dan prasyarat Windows

`tests/layout4-hosted-acceptance-rehearsal.mjs` memeriksa manifest PR #94, melayani bundle pada URL HTTPS kanonis lewat intersepsi browser lokal, dan menjalankan dua profil Chromium dengan provider fiktif bersama. Script hanya memakai fixture. Tidak ada listener untuk perangkat lain. Trace permintaan direkam dari alur browser dan diputar ulang melalui gate pilot memakai waktu virtual; replay menguji hitungan dan titik penolakan. Bukti ini tidak menguji forwarding runtime, latensi provider, OAuth Google, atau perangkat fisik. Penanda single-use dibuat di direktori sementara dengan ID sintetis.

Local Codex Windows membutuhkan checkout GT2, Node 24 dan dependensi repo, Python 3, Playwright Core untuk tes browser, serta Edge atau Chromium yang sudah terpasang. Seperti tes browser repo lain, set `GT_BROWSER_TOOLS` ke direktori paket Playwright Core bila terpisah dari checkout. Set `GT_ACCEPTANCE_BUNDLE` ke direktori build exact SHA PR #94 yang sesuai manifest. Gunakan `CHROMIUM_PATH` bila memakai browser selain Edge. Jalankan `node tests/layout4-hosted-acceptance-rehearsal.mjs` dari checkout yang memiliki script PR #96. Tidak diperlukan kredensial untuk rehearsal.

Untuk sesi aktual di Windows, Local Codex harus dapat membuka URL privat melalui browser normal dan membuktikan gate sebelum meneruskan request provider. Gunakan akun uji yang sudah diizinkan. Jika prasyarat lulus, pemilik menangani Cloudflare dan Google consent langsung di browser dan membuka perangkat kedua pada sesi yang sama. Bila gate atau identitas belum terbukti, hentikan sebelum OAuth aplikasi dan jangan mengubah Access, OAuth, proxy, atau infrastruktur.

## Hasil replay kuota PR #94

| Profil | Drive | Baca Sheets | Tulis Sheets |
| --- | ---: | ---: | ---: |
| A, penulis dan buka ulang | 64 / 64 | 25 / 48 | 7 / 13 |
| B, pembaca bersih | 14 / 12 | 6 / 16 | 0 / 0 |
| Gabungan | 78 / 76 | 31 / 64 | 7 / 13 |

Oracle fungsi lulus di fixture. Dari tujuh batch tulis sintetis, satu adalah seed dan enam adalah mutasi. Saldo akhir Rp980.490, tabungan Rp80.250, sisa pokok Rp9.550, dan rekonsiliasi Rp0. Replay membatasi profil B pada 12 panggilan Drive dan menolak panggilan berikutnya. PR #94 belum siap untuk sesi aktual dengan plafon ini. Berpindah ke Windows dapat mengatasi jangkauan, sementara jalur baca kandidat tetap membutuhkan 14 Drive pada profil bersih. Jangan mengurangi cek kepemilikan atau integritas untuk mengejar plafon. Tunda consent dan handoff perangkat sampai kandidat dan gate yang sesuai telah dibuktikan. Otorisasi aktual PR #94 tetap tersedia untuk lingkup aslinya.

[Penilaian kapasitas dan kesiapan komersial](GT2_COMMERCIAL_READINESS.md)

### Kandidat penghematan Drive

Pembaca baru memakai kembali identitas Drive yang sudah diverifikasi dengan token Google yang sama untuk membuka file dan memulai replay checkpoint. Pada kedua tahap itu, metadata dan izin workbook tetap diperiksa langsung. Setelah replay, aplikasi memeriksa ulang identitas, metadata, izin, dan head sebelum menyimpan checkpoint. Pemeriksaan histori, unduh arsip, dan penulisan tetap memeriksa akun serta izin langsung. Gate pembaca tetap 12 Drive dan 0 tulis. Gunakan `--candidate --drive-budget` pada rehearsal untuk membuktikan kedua profil masih dalam batas sebelum acceptance aktual.

### Precheck perangkat lokal untuk PR #116

Gunakan Windows atau Local Codex yang bisa membuka `https://gt2-connected-alpha.pages.dev/`. Siapkan Node 24, Python 3, GitHub CLI yang dapat membaca repository, Playwright Core melalui `GT_BROWSER_TOOLS`, dan Edge atau Chromium yang sudah terpasang. Set `CHROMIUM_PATH` jika perlu memilih browser. Siapkan artefak dari merge PR #116 `c9a1a6b72591152b6acd2d73b2d7e0f2ced67c92` menggunakan `npm run build:gt2-hosted-connected`, `GT_ALPHA_ORIGIN=https://gt2-connected-alpha.pages.dev`, dan ID klien publik M1 yang sudah tercatat di [infrastruktur](INFRASTRUCTURE.md). Set `GT_ACCEPTANCE_BUNDLE` ke direktori artefak hasil build, lalu jalankan `node tests/layout4-hosted-local-precheck.mjs` dari checkout yang memiliki runner.

Pemilik menyelesaikan Cloudflare Access pada jendela uji. Runner memeriksa postflight GitHub, manifest lokal, serta byte halaman dan aset yang disajikan melalui akses browser. Jendela uji dipisah dari profil biasa, dan permintaan GIS aplikasi, Drive, serta Sheets diblokir. Keluaran hanya memuat SHA, manifest, jumlah aset, dan hasil readback. Bila byte sudah berubah atau origin gagal dijangkau, hentikan dan ikat ulang kandidat melalui gate yang berlaku.

Siapkan tindakan pemilik dalam satu sesi lokal setelah prasyarat siap:

1. Buka origin privat di perangkat utama dan selesaikan Access untuk precheck. Untuk penerimaan perangkat fisik, buka origin yang sama di perangkat kedua.
2. Catat izin Google baru di Issue #41 yang terikat SHA, manifest, satu akun uji, satu workbook fiktif privat, scope `drive.file`, dan anggaran yang diperiksa pengawas. Bukti fixture PR #116 untuk alur produk adalah A 62 Drive, 25 baca, 7 tulis dan B 12 Drive, 6 baca, 0 tulis. Pertahankan plafon lama 76 Drive, 64 baca dan 13 tulis gabungan, alokasi profil, pacing, serta guard percobaan tunggal. Verifikasi dan aktifkan pengawas transport aktual sebelum pemilik memberi consent Google. Precheck browser di atas hanya mengesahkan Access dan artefak. Replay fixture hanya mengesahkan bentuk trace dan penolakan anggaran.
3. Untuk kapasitas, gunakan persetujuan baru bagi kandidat terisolasi dan workbook fiktif baru. Lampirkan kuota total, batas per sesi OAuth, nomor head, skenario recovery tanpa kirim ulang, dan perkiraan Rp0. Profil kapasitas fixture dan acceptance produk memakai penanda berbeda. Tunggu pengawas Google yang hanya mengizinkan satu workbook dan membatasi seluruh panggilan sebelum membuka consent untuk kapasitas.

## PR #96 dan keputusan kontinuitas sesi

Pemilik mengonfirmasi bahwa transaksi pada PR #94 masih ada setelah reload dan login ulang. Ini bukti persistensi yang diamati pemilik. [Laporan pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/96#issuecomment-7436865205)

PR #96 meminta satu tindakan pengguna untuk menghubungkan ulang. Untuk tab yang telah membuka workbook terverifikasi, GIS menerima `prompt: ''`, sehingga Google dapat menggunakan grant yang masih berlaku dan meminta interaksi hanya bila diperlukan. Login baru dan pemulihan setelah salah akun memakai pemilih akun tanpa consent paksa. Sebelum discovery, akun hasil OAuth dibandingkan dengan hash di sesi tab. Logout menghapus petunjuk dan menutup akses aplikasi. Grant Google tetap dikelola di Google. Reconnect membaca dan memverifikasi ulang jurnal, dengan status pending tetap mengikuti mekanisme yang ada. Reconnect tidak memicu tulis atau retry.

Satu hash identitas pemilik tersimpan di `sessionStorage` sebagai petunjuk UX. Hash ini bukan bukti autentikasi. Aplikasi mengikatnya ke identitas provider yang diverifikasi kembali. Token hanya berada di memori halaman dan hilang saat reload. Menaruh bearer di storage browser, termasuk mengenkripsi token dengan kunci yang dapat diakses origin yang sama, memperluas peluang penyalahgunaan token oleh skrip origin dan mempertahankan kredensial setelah dokumen berakhir. Worker berbasis memori juga tidak memberi jaminan bertahan saat reload. CSP Alpha saat ini melarang worker.

Pemulihan tanpa klik masih menjadi blocker rilis. Bila persyaratan tersebut tetap berlaku, keputusan terkecil yang perlu ditinjau adalah sesi same-origin yang menukar OAuth authorization code di server, menyimpan token di sisi server, dan mengikat sesi browser ke cookie `HttpOnly`, `Secure`, serta validasi sesi dan CSRF. Rancangan perlu review pemisahan akun, batas token dan sesi, revokasi/logout, serta biaya Rp0 yang terbukti. Pilihan jika tetap memakai hosting statis adalah menerima satu klik reconnect setelah reload. Perubahan infrastruktur, OAuth aktual, dan deployment kandidat baru menunggu persetujuan terpisah. [GIS token model](https://developers.google.com/identity/oauth2/web/guides/use-token-model) · [GIS JavaScript API](https://developers.google.com/identity/oauth2/web/reference/js-reference) · [GIS code model](https://developers.google.com/identity/oauth2/web/guides/use-code-model)

### Prototipe sesi HTTPS lokal

Prototipe di [prototypes/gt2-session](../prototypes/gt2-session) menukar kode fiktif yang hanya bisa dipakai sekali, dengan state dan PKCE terikat ke cookie flow browser. Identitas Access berupa konstanta fixture yang dipakai untuk menolak akun OAuth yang berbeda. Cookie sesi host-only memakai ID acak. Server menyimpan hash ID serta refresh token terenkripsi AES-256-GCM yang diikat ke identitas dan kedaluwarsa sesi. Browser mengambil token akses fiktif ke memori setelah reload. Refresh dan logout memerlukan origin dan token CSRF yang cocok. Logout menghapus sesi sebelum hasil refresh atau callback yang tertunda dapat dipakai.

Jalankan tes unit dengan `node --test --test-isolation=none prototypes/gt2-session/session.test.mjs`. Untuk demo lokal, buat sertifikat HTTPS sementara dengan SAN IP `127.0.0.1` dan jalankan `node prototypes/gt2-session/server.mjs <sertifikat> <kunci>`. Tes `browser-smoke.mjs` menerima kedua argumen yang sama serta `GT_BROWSER_TOOLS` jika Playwright Core ada di direktori terpisah. Jangan simpan kunci TLS lokal ke repositori.

Server hanya mendengarkan loopback dan hanya memakai OAuth fixture. Sesi dan kunci enkripsi berada di memori proses, sehingga reload tab mempertahankan sesi dan restart server mengakhirinya. Integrasi produk masih memerlukan verifikasi JWT Access, penyimpanan sesi privat yang konsisten antarinstance, pengelolaan kunci, kebijakan revokasi dan kuota Rp0, serta pengujian dengan lingkup Google aktual yang terpisah.

### Kandidat sesi Hosted Connected

`npm run build:gt2-hosted-session` menghasilkan artefak terpisah dengan Worker pada `/auth/*`. Build memakai origin kanonis dan ID klien publik M1 yang sama dengan build statis. Worker memverifikasi JWT Access dan mencocokkan akun Google sebelum membuat sesi. D1 memegang hash ID sesi dan refresh token terenkripsi. Sesi berakhir setelah 30 menit. Logout menghapus sesi aplikasi dari D1. Grant Google dikelola melalui akun Google. Browser masih mengakses Drive dan Sheets secara langsung dengan token akses di memori.

Prasyarat pada konfigurasi produksi proyek Pages privat yang sudah ada:

1. Tambahkan callback `https://gt2-connected-alpha.pages.dev/auth/callback` pada klien OAuth web M1. Simpan client secret klien tersebut sebagai secret Pages `GT2_GOOGLE_CLIENT_SECRET`.
2. Ikat database D1 khusus sesi pada paket Free sebagai `GT2_AUTH_DB` dan terapkan [skema sesi](../engineering/hosted-auth/schema.sql) pada database tersebut. Skema tidak memuat atau mengubah data finansial.
3. Simpan kunci acak 32 byte dalam bentuk base64url sebagai secret Pages `GT2_AUTH_KEY`. Set `GT2_ACCESS_AUD` dari AUD aplikasi Access yang melindungi hostname kanonis. Pertahankan policy Access dan simpan semua secret hanya di konfigurasi provider.

Mode `session-readiness` memeriksa keberadaan konfigurasi Pages secara baca-saja. Izin baca daftar D1 hanya diagnostik. Mode `session-preflight` mengikat hasil review PR #108 dan manifest kandidat ke PR #104 sebagai rollback. Mode `session-update` memerlukan catatan pemilik untuk satu upload dan menjalankan ulang preflight. Postflight memverifikasi byte statis dan Access, lalu memakai Service Auth pada `/auth/health` untuk memverifikasi JWT, kunci sesi, dan skema D1 secara baca-saja. Jalur OAuth pengguna tetap memerlukan identitas manusia pada JWT Access.

Lakukan pengujian Google setelah postflight dengan akun uji yang diotorisasi. Untuk smoke autentikasi, blokir panggilan Drive dan Sheets dari browser sampai autentikasi, reload, dan logout terbukti. Worker hanya memakai Drive `about` untuk mencocokkan identitas. Pengujian workbook berikutnya memerlukan workbook fiktif dalam lingkup yang telah disetujui.
