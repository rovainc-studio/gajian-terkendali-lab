# GT2 · Autentikasi komersial dan pemulihan sesi

Kandidat review berbasis `d5ddd0845563d6800c0afe102fa14262cee9298c`. Rilis privat yang aktif tetap memakai Cloudflare Access lalu Google. Kandidat Hosted Session privat dari PR #108 memakai Access serta mencocokkan email Access dengan akun Drive. Build pelanggan terpisah memakai pesanan bertanda tangan → OAuth Google Code + PKCE dan OIDC → entitlement D1 → discovery workbook atau penyiapan → dashboard. Pembeli yang kembali masuk lagi dengan akun Google yang sama. Browser memulihkan sesi yang masih berlaku tanpa interaksi Google.

Audit meliputi dokumentasi release critical path, final acceptance, arsitektur, prototipe `gt2-session`, skema dan Worker Hosted Auth, serta PR #96 (expiry), #104 (arsip), #108 (sesi), #134 (kontinuitas workbook pada HEAD) dan #135 (warm reconnect). PR #133 dan dokumen Early Access mencatat saran aktivasi dan pilihan operasional. Penelusuran source, histori, dan cabang terkait belum menemukan ledger lisensi, adapter pesanan, atau implementasi refund yang dapat dipakai ulang. Kandidat memakai ulang penyimpanan sesi, lease refresh D1, AES-GCM, verifier RS256, transport workbook dan jalur pending yang sudah ada. Status OAuth Production serta onboarding aktual berasal dari konfirmasi pemilik. [Checkpoint sebelumnya](GT2_RELEASE_CRITICAL_PATH.md) · [Acceptance privat](GT2_HOSTED_CONNECTED_FINAL_ACCEPTANCE.md) · [Rencana pembeli pertama](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/133)

## Batas autentikasi dan data

- Sesi absolut 1.800 detik. Cookie host-only dengan prefix `__Host-`, atribut HttpOnly, Secure, SameSite=Lax dan expiry tetap. D1 memeriksa expiry dan status entitlement melalui primary. Logout menghapus sesi dan membersihkan cookie. Permintaan Google yang sudah berjalan saat logout atau refund dapat selesai, sedangkan permintaan selanjutnya ditolak.
- Callback memerlukan cookie alur, state satu kali, PKCE S256, nonce OIDC dan Google JWKS. Worker memverifikasi RS256, issuer, audience Client ID, expiry, waktu terbit, email terverifikasi, dan `at_hash` jika hadir. Identitas jangka panjang berupa hash Google `sub`. Aktivasi pertama memerlukan alamat Gmail atau Workspace yang diverifikasi Google dan sama dengan alamat bertanda tangan pada pesanan. Untuk akun Google dengan email pihak ketiga, penerbit pesanan membutuhkan mekanisme pembuktian kepemilikan email sebelum dukungan akun jenis itu dapat ditambahkan. [Google OIDC](https://developers.google.com/identity/openid-connect/openid-connect) · [Konfigurasi OpenID Google](https://accounts.google.com/.well-known/openid-configuration)
- Scope data tetap `drive.file`, dengan `openid email` untuk membuktikan identitas. Worker mencocokkan email grant Drive, mempertahankan hash permission ID untuk discovery, dan memakai Google project serta Client ID yang sama untuk kompatibilitas appProperties dan metadata PROJECT. OAuth token tersimpan terenkripsi dalam D1, tanpa token di respons browser atau penyimpanan browser. CSRF terikat sesi untuk logout dan proxy. POST browser juga memerlukan Origin yang persis sama. Proxy membatasi metode serta endpoint Drive dan Sheets, menolak redirect, dan menyaring body error upstream.
- D1 menyimpan sesi, status pesanan, dan hash penanda percobaan pembuatan workbook. Data finansial lewat proxy secara sementara dan tersimpan di workbook pengguna. Idempotensi transaksi tetap memakai guard, pending dan verifikasi baca balik Google. Penanda D1 bersifat atomik lintas sesi komersial untuk tujuan workbook yang sama. Bila permintaan create kehilangan ACK, cari workbook dengan akun yang sama. Penanda dipertahankan sampai operator dapat membuktikan hasilnya. Jangan menghapus penanda berdasarkan satu hasil pencarian kosong. Pagar D1 mencakup klien komersial yang memakai database yang sama.
- Origin pelanggan tidak memakai JWT Access dan tidak menambah seat. Admin dan lingkungan privat tetap memakai Access pada proyek yang terpisah. Tidak ada route admin pelanggan. Endpoint withdrawal memakai bukti bertanda tangan dari adapter server. Nonaktifkan log request/payload, tracing OAuth, dan perekaman query callback di proyek pelanggan. Kode aplikasi tidak mencetak token, kode aktivasi, cookie, ID workbook, maupun error body Google. Jalur callback dan proxy menetapkan `no-store` dan `no-referrer`.

## Kontrak adapter order source

Adapter produksi harus memverifikasi tanda tangan atau API order provider yang dipilih, status pembayaran, produk GT2 dan alamat pembeli sebelum menerbitkan kode. Imbangkan event refund/revocation dengan sumber provider dan simpan pengiriman sampai Worker mengembalikan 2xx. Integrasi production order source masih terbuka. Tes yang ada menandatangani fixture dengan kunci acak lokal dan tidak memanggil payment provider.

Format kode `v1.<payload UTF-8 JSON base64url>.<HMAC-SHA256 base64url>`. MAC mencakup persis `v1.<payload>`. Gunakan kunci acak 32 byte khusus GT2 yang tersedia hanya untuk adapter dan Worker. Payload memuat `product: "gt2"`, ID `order` stabil dan unik di sumber yang dipilih, serta `exp` dalam detik Unix, maksimal 24 jam ke depan. Sertakan `purpose: "activate"` dan `email` untuk kode lunas yang disampaikan secara privat. Pembeli memasukkan kode sebelum OAuth. Pakai `purpose: "withdraw"` dan `status: "refunded"` atau `"revoked"` untuk POST JSON `{"receipt":"<kode>"}` ke `/auth/order-withdrawal`. Gunakan namespace order yang stabil jika adapter menggabungkan lebih dari satu sumber. Simpan receipt di luar URL dan log.

Aktivasi mengikat order ke satu Google `sub` secara atomik. Replay subject yang sama tidak menghasilkan lisensi tambahan. Subject lain mendapatkan penolakan. Withdraw membuat tombstone bahkan saat aktivasi belum terjadi. Status terminal tetap terminal saat event atau kode lama diulang. Bila Worker berhenti sesudah bind dan sebelum cookie diterbitkan, pembeli dapat masuk dengan akun Google yang sama tanpa mengulang pembelian. Jika kode kedaluwarsa sebelum bind, adapter dapat menerbitkan ulang sesudah memeriksa status order. Refund satu order tidak mencabut order lain yang sah milik akun tersebut.

## Konfigurasi provider setelah otorisasi pemilik

1. Konfirmasi sumber order production, mekanisme delivery/private receipt, dan refund/revocation yang bisa diverifikasi. Sambungkan adapter ke kontrak di atas dan uji ulang status lunas serta terminal dengan environment provider yang diotorisasi.
2. Setujui satu proyek Pages Free terpisah, satu hostname apex bawaan `pages.dev` untuk pelanggan dan D1 Free khusus kandidat. Aktifkan perilaku fail closed untuk Pages Functions jika batas Functions dicapai. Tetapkan hanya `/auth/*` pada Advanced Mode Worker menggunakan `_routes.json` hasil build. Pertahankan semua kebijakan Access privat dan admin. Verifikasi alias preview/immutable tidak melayani auth selain origin pelanggan yang dipatok. [Pages Functions pricing](https://developers.cloudflare.com/pages/functions/pricing/) · [Pages Advanced Mode](https://developers.cloudflare.com/pages/functions/advanced-mode/)
3. Jalankan skema `engineering/hosted-auth/schema.sql` pada D1 pelanggan. Ikat sebagai `GT2_AUTH_DB`. Simpan `GT2_AUTH_KEY` (AES-GCM acak 32 byte base64url), `GT2_ORDER_KEY` (HMAC acak 32 byte base64url yang berbeda), dan `GT2_GOOGLE_CLIENT_SECRET` sebagai secret. Jangan pakai D1 privat untuk pelanggan.
4. Jika Google mengizinkan hostname yang disetujui, tambahkan URI HTTPS exact `https://<hostname-pelanggan>/auth/callback` ke Web Client ID Production yang aktif. Periksa consent untuk `openid email` dan `drive.file`. Build dengan `GT2_CUSTOMER_ORIGIN` dan `GT_ALPHA_GOOGLE_CLIENT_ID` pada `npm run build:gt2-hosted-commercial`. Artefak berada di `dist-layout4-hosted-commercial`. Jalur privat memakai perintah build dan artefak sendiri. Jangan mengganti ke OAuth project baru untuk melewati batas konsol.
5. Dengan izin rilis terpisah, verifikasi OAuth Code di hostname pelanggan, discovery baca-saja pada workbook fiktif yang sudah dikenal proyek aktif, pembaruan sesi, freeze penggunaan lewat refund dan penolakan origin alternatif. Catat metrik kuota dan CPU provider serta bandingkan jumlah seat Access sebelum dan sesudah. Bukti onboarding aktual yang sudah diterima tetap dipakai.

## Rollback

Sebelum deployment, tutup draft untuk membatalkan kandidat. Sesudah deployment yang diotorisasi, hentikan penerbitan kode baru, pertahankan pengiriman refund, lalu rollback **proyek pelanggan** ke artefak komersial kompatibel yang tervalidasi. Pada rilis pertama tanpa predecessor, terbitkan halaman pemeliharaan pada proyek pelanggan dengan otorisasi terpisah. Pertahankan ledger D1, tombstone refund, penanda workbook dan semua file Drive. Hapus sesi sementara melalui pembersihan D1 yang diotorisasi bila perlu logout massal. Jika workbook penerus pernah ditulis, gunakan build pemulihan yang dapat membaca rantainya sesuai PR #134. Jangan memindahkan pelanggan ke hostname Access privat sebagai fallback.

## Kapasitas dan biaya

Dokumentasi resmi Cloudflare diperiksa 13 Desember 2026 dari sumber publik Cloudflare Docs. Workers Free dan Pages Functions berbagi 100.000 request/hari dengan reset UTC dan 10 ms CPU per request. Aset statis dilayani di luar `/auth/*`. D1 Free menyediakan 5 juta baris dibaca dan 100.000 baris ditulis per hari, 500 MB per DB, 5 GB total dan 50 query per pemanggilan Worker. Indeks dapat ikut menambah hitungan baris tulis. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [Pages pricing](https://developers.cloudflare.com/pages/functions/pricing/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) · [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)

Metadata OpenID resmi Google dan schema Discovery Drive serta Sheets dapat diakses. Halaman Google Developers untuk kebijakan dan kuota mengembalikan proxy HTTP 403 di runner. Gunakan angka dokumentasi yang sebelumnya dicatat di repo sebagai referensi sementara. Sheets 300 baca dan 300 tulis per menit per proyek, serta 60 masing-masing per pengguna/proyek. Drive Standard Tier 1 juta unit per menit per proyek dan 325.000 per pengguna/proyek. Drive mengukur unit menurut jenis operasi. Bukti provider sebelumnya mencatat tidak ada billing Google aktif pada lab dan OAuth Production dikonfirmasi pemilik. Konfirmasi kuota, ketentuan biaya dan persetujuan identitas pada project yang akan melayani pelanggan sebelum rilis. [OAuth production readiness](https://developers.google.com/identity/protocols/oauth2/production-readiness) · [Drive limits](https://developers.google.com/workspace/drive/api/guides/limits) · [Sheets limits](https://developers.google.com/workspace/sheets/api/limits) · [Bukti historis repo](INFRASTRUCTURE.md)

### Hitungan sintetis per alur

Worker komersial hasil build, Chromium HTTPS lokal, SQLite dan fixture Google. Kolom D1 mengukur pernyataan SQL dan baris tabel yang benar-benar berubah pada fixture. Pengukuran baris yang ditagihkan, latensi provider, dan CPU Workers memerlukan observasi aktual.

| Alur | Functions | D1 SELECT | D1 mutasi SQL | Baris tabel berubah | Drive | Sheets baca | Sheets tulis |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Aktivasi dan workbook baru, termasuk dua pengaturan awal | 48 | 87 | 8 | 5 | 30 | 10 | 3 |
| Satu transaksi normal | 7 | 14 | 0 | 0 | 4 | 2 | 1 |
| Refresh atau membuka tab baru saat sesi valid | 10 | 20 | 0 | 0 | 7 | 2 | 0 |
| Logout | 2 | 3 | 2 | 1 | 0 | 0 | 0 |
| Login kembali dan discovery workbook yang sama | 14 | 25 | 6 | 3 | 8 | 2 | 0 |

Alur login memanggil satu exchange OAuth dan mungkin satu pembacaan JWKS saat cache kosong. Refresh halaman dan pembukaan tab di trace ini memakai token terenkripsi yang masih valid sehingga exchange dan refresh token sama-sama nol. Tes grant pendek memicu refresh satu kali, dengan dua mutasi untuk lease/publish dan satu cek entitlement tambahan.

### Estimasi teoretis per hari

Asumsi per pengguna aktif adalah satu login kembali, satu refresh atau buka tab baru, lima transaksi seperti fixture dan satu logout. Totalnya 61 Functions, 118 SELECT, 8 mutasi SQL, 35 panggilan Drive, serta 14 baca dan 5 tulis Sheets. Anggaran D1 sebesar 300 baris baca dan 30 baris tulis per pengguna/hari memberi ruang untuk beberapa baris per query, indeks, pembersihan dan refresh. Ukuran workbook, histori panjang, banyak sesi, retry, akun baru, lalu lintas anonim, dan penggunaan proyek lain menambah beban. Tabel ini memodelkan volume harian, sedangkan kuota Google berlaku juga per menit.

| DAU | Functions | D1 baris baca/tulis, anggaran | Drive request | Sheets baca/tulis |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 6.100 | 30.000 / 3.000 | 3.500 | 1.400 / 500 |
| 500 | 30.500 | 150.000 / 15.000 | 17.500 | 7.000 / 2.500 |
| 1.000 | 61.000 | 300.000 / 30.000 | 35.000 | 14.000 / 5.000 |

Pada skenario ini batas Functions tercapai sekitar 1.639 DAU jika semua kuota akun tersedia. Pada 1.000 DAU tersisa 39.000 Functions per hari sebelum beban akun lainnya. Sheets dapat menjadi pembatas pertama saat traffic menumpuk di menit yang sama. Ukur CPU untuk payload terbesar, burst Sheets, operasi/index D1, serta headroom kuota gabungan sebelum menetapkan batas pembeli. Target Rp0 di tabel bersifat teoretis. Uji kandidat mencatat nol penggunaan provider aktual dan nol transaksi pembelian aktual. Biaya pemrosesan pembayaran belum bisa dihitung sampai sumber pesanan dipilih.

## Verifikasi lokal

```sh
npm run typecheck
npm test -- --exclude prototypes/gt2-session/session.test.mjs --testTimeout=30000 --maxWorkers=4
node --test prototypes/gt2-session/session.test.mjs
npm run build:layout4-review
python3 -B -m unittest discover -s ops/layout4-delivery -p 'test_*.py'
GT2_CUSTOMER_ORIGIN=https://gt2-commercial-fixture.pages.dev \
  GT_ALPHA_GOOGLE_CLIENT_ID=12345-fixture.apps.googleusercontent.com npm run build:gt2-hosted-commercial
GT_BROWSER_TOOLS=/path/to/playwright-package-root node tests/layout4-commercial-browser.mjs
```

Tes Chromium memerlukan Playwright Core, Chromium dan OpenSSL. Origin fixture dipetakan ke listener HTTPS loopback dan navigasi consent Google dicegat. Vitest mencakup signature Google, state/nonce/PKCE, expiry, isolasi, refresh gagal/berhasil, revocation, dan pemulihan sesudah bind. Prototipe sesi menggunakan runner Node sendiri. Timeout Vitest dinaikkan untuk runtime pengujian. Regresi Connected Pilot dan Hosted Product QC dijalankan menggunakan Chromium lokal.
