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

Lynk.id menjadi sumber pesanan GT2. Worker komersial menerima POST JSON ke `/auth/lynk/webhook`. `test_event` tanpa signature mengembalikan 200 tanpa membaca atau menulis D1, termasuk sebelum Merchant Key tersedia. Untuk event pembayaran, Worker memverifikasi `X-Lynk-Signature` dengan SHA-256 atas gabungan representasi desimal `grandTotal`, `refId`, `message_id`, dan Merchant Key. `payment.expired` yang valid diabaikan. Lynk.id tidak mendokumentasikan timestamp bertanda tangan. Gunakan referensi order stabil sebagai kunci idempotensi lintas delivery dan simpan buktinya selama order dapat dipakai. [Webhook Postman Lynk.id](https://documenter.getpostman.com/view/43601478/2sBXc8o3kn) · [Open API Lynk.id](https://api.lynk.id/docs/)

Sebelum menyimpan bukti baru, Worker membaca `GET /v1/orders/{order_id}` dengan API Key merchant. Order harus `PAID`, berdenominasi IDR, memenuhi harga minimum setelah voucher, dan berisi satu unit produk digital GT2 tanpa varian. Cocokkan `items[].block_id` dari API dengan block ID yang dikonfigurasi. Cocokkan `totals.customerPay` dari webhook dengan `grand_total` dari API. `totals.grandTotal` webhook adalah nominal penerimaan penjual untuk signature. Pesanan produk lain diabaikan. Bila Lynk.id mencatat kegagalan, periksa konfigurasi atau status order lalu gunakan **Webhook History → Resend**. Bukti pembayaran hanya menyimpan hash referensi `lynk.<order_id>` di D1 pelanggan.

Event, email, dan produk dari isi webhook berada di luar cakupan signature. Open API mendokumentasikan produk dan pembayaran melalui respons Order, tanpa email pembeli. Operator membaca email dari detail pesanan yang sama dalam dashboard merchant, menerbitkan kode secara lokal, dan berbagi kode secara privat kepada alamat itu. Worker mensyaratkan bukti pembayaran D1 saat memulai aktivasi dan ketika mengikat order ke akun Google. Cocokkan Gmail atau Workspace pembeli sesuai batas autentikasi di atas. [Open API Lynk.id](https://api.lynk.id/docs/)

Dokumentasi hanya mendukung webhook `payment.received` dan `payment.expired`. Refund atau revokasi yang terkonfirmasi di dashboard diproses oleh operator melalui endpoint withdrawal GT2. Jadwalkan pemeriksaan operasional sesuai kebutuhan bisnis karena webhook tersebut tidak mengotomatiskan pencabutan. Bukti lama dan pengiriman ulang tidak membuka tombstone. [Open API Lynk.id](https://api.lynk.id/docs/)

Format kode `v1.<payload UTF-8 JSON base64url>.<HMAC-SHA256 base64url>`. MAC mencakup persis `v1.<payload>`. Gunakan kunci acak 32 byte khusus GT2 yang tersedia hanya untuk adapter dan Worker. Payload memuat `product: "gt2"`, ID `order` stabil dan unik di sumber yang dipilih, serta `exp` dalam detik Unix, maksimal 24 jam ke depan. Sertakan `purpose: "activate"` dan `email` untuk kode lunas yang disampaikan secara privat. Pembeli memasukkan kode sebelum OAuth. Pakai `purpose: "withdraw"` dan `status: "refunded"` atau `"revoked"` untuk POST JSON `{"receipt":"<kode>"}` ke `/auth/order-withdrawal`. Gunakan namespace order yang stabil jika adapter menggabungkan lebih dari satu sumber. Simpan receipt di luar URL dan log.

Aktivasi mengikat order ke satu Google `sub` secara atomik. Replay subject yang sama tidak menghasilkan lisensi tambahan. Subject lain mendapatkan penolakan. Withdraw membuat tombstone bahkan saat aktivasi belum terjadi. Status terminal tetap terminal saat event atau kode lama diulang. Bila Worker berhenti sesudah bind dan sebelum cookie diterbitkan, pembeli dapat masuk dengan akun Google yang sama tanpa mengulang pembelian. Jika kode kedaluwarsa sebelum bind, adapter dapat menerbitkan ulang sesudah memeriksa status order. Refund satu order tidak mencabut order lain yang sah milik akun tersebut.

## Konfigurasi provider setelah otorisasi pemilik

1. Setelah mendapat otorisasi provider, tentukan satu blok produk digital GT2 tanpa varian serta minimum rupiah yang diterima setelah voucher. Ambil block ID melalui `GET /v1/blocks` dan cocokkan dengan halaman produk. Buat API Key merchant di **Settings → Integrations → API Keys**. Pastikan owner dapat melihat alamat pembeli dan status refund dalam detail pesanan. Konfirmasi biaya payment provider sebelum transaksi. [Open API Lynk.id](https://api.lynk.id/docs/)
2. Siapkan proyek Pages Free dan D1 Free khusus pelanggan dengan hostname bawaan `pages.dev`, Functions fail closed, dan routing `/auth/*` dari artefak komersial. Jalankan skema `engineering/hosted-auth/schema.sql` pada D1 pelanggan, termasuk tabel baru `gt2_lynk_payments`. Ikat D1 sebagai `GT2_AUTH_DB`. Tetapkan runtime variable `GT2_LYNK_BLOCK_ID` dan `GT2_LYNK_MIN_IDR`. Simpan `GT2_LYNK_API_KEY`, `GT2_AUTH_KEY` (AES-GCM acak 32 byte base64url), `GT2_ORDER_KEY` (HMAC acak 32 byte base64url yang berbeda), dan `GT2_GOOGLE_CLIENT_SECRET` sebagai secret server. Gunakan deployment terpisah dari proyek privat dan admin. [Pages Functions pricing](https://developers.cloudflare.com/pages/functions/pricing/) · [Pages Advanced Mode](https://developers.cloudflare.com/pages/functions/advanced-mode/)
3. Tambahkan redirect HTTPS persis `https://<hostname-pelanggan>/auth/callback` pada Web Client ID Production yang sama, jika diizinkan Google. Periksa consent `openid email` dan `drive.file`. Build dengan `GT2_CUSTOMER_ORIGIN` dan `GT_ALPHA_GOOGLE_CLIENT_ID` memakai `npm run build:gt2-hosted-commercial`. Dengan izin deployment terpisah, gunakan artefak `dist-layout4-hosted-commercial`. Verifikasi origin pelanggan serta penolakan auth pada alias preview dan immutable.
4. Pada **Settings → Integrations → Webhook**, isi `https://<hostname-pelanggan>/auth/lynk/webhook`, klik **Test URL**, lalu **Save URL** setelah status 200. Salin **Merchant Key** ke secret runtime `GT2_LYNK_MERCHANT_KEY` dan terapkan binding pada deployment pelanggan yang diotorisasi. Verifikasi delivery di **Webhook History**. Jika provider memakai satu URL untuk toko, koordinasikan penggunaan URL sebelum mengganti callback yang sudah dipakai. [Webhook Postman Lynk.id](https://documenter.getpostman.com/view/43601478/2sBXc8o3kn) · [Open API Lynk.id](https://api.lynk.id/docs/)
5. Dengan otorisasi smoke test aktual dan transaksi bila diperlukan, verifikasi satu order GT2 lunas, respons webhook 200, Resend tanpa bukti tambahan, penolakan produk yang berbeda dan kecocokan email checkout dengan Gmail atau Workspace. Kirim kode lewat prosedur di bawah. Verifikasi OAuth, discovery baca-saja pada workbook fiktif yang sudah dikenal, serta penolakan sesi setelah withdrawal. Catat kuota dan CPU, biaya payment provider, dan jumlah seat Access sebelum serta sesudah. Bukti onboarding aktual yang sudah diterima tetap dipakai.

### Preflight untuk perbaikan review #6318737858

1. Siapkan Worker internal `gt2-customer-admission` dengan konfigurasi `engineering/hosted-auth/wrangler.admission.jsonc` setelah mendapat otorisasi deployment terpisah. Gunakan migrasi SQLite Durable Object `CustomerAdmission`. Konfigurasi menetapkan `workers_dev: false` dan `preview_urls: false`. Pertahankan Worker tanpa rute publik dan tanpa log payload.
2. Pada proyek Pages khusus pelanggan, buka **Settings → Bindings → Add → Durable Object** di environment **Production**. Ikat namespace kelas `CustomerAdmission` dari Worker tersebut sebagai `GT2_ADMISSION`. Verifikasi namespace terpisah dari proyek privat, D1 pelanggan tersedia, dan Functions tetap **Fail closed**. Bindings tidak diperlukan di alias Preview karena origin tersebut ditolak.
3. Sebelum upload pelanggan, verifikasi bahwa perimeter dan pembagian kuota melindungi deployment privat. Bila tetap memakai satu akun dan hostname `pages.dev`, gate aplikasi membatasi pekerjaan di D1 dan Google, sementara request publik yang ditolak Worker tetap memakai kuota Pages tingkat akun. Zone WAF Free dapat membatasi sebelum Worker hanya pada zone yang dikelola owner, dan akun ini tidak mengelola zone `pages.dev`. Workers Rate Limiting bersifat lokal per lokasi Cloudflare. Turnstile perlu token dari frontend dan verifikasi server, sehingga perubahan ini memakai binding DO yang didukung Pages dan tidak mengubah UI. Untuk uji terisolasi, verifikasi kontrol ingress yang efektif pada semua jalur pelanggan atau siapkan akun Cloudflare Free terpisah yang diotorisasi untuk mengisolasi kuota. Jangan menganggap proyek dan database terpisah di akun yang sama sebagai isolasi kuota. [Bindings Pages](https://developers.cloudflare.com/pages/functions/bindings/) · [WAF rate limiting](https://developers.cloudflare.com/waf/rate-limiting-rules/) · [Workers Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) · [Cloudflare Access untuk Pages](https://developers.cloudflare.com/pages/platform/known-issues/)
4. Setelah kandidat diotorisasi dan diunggah, periksa binding dengan batas kecil di lingkungan uji, status `429` saat batas tercapai, kegagalan tertutup `503` saat binding tidak tersedia di lingkungan uji, serta prefix IPv6 dan sumber `CF-Connecting-IP` aktual. Ukur CPU Worker Free pada callback, batch/range terbesar, dan pemulihan rantai yang disetujui. Buktikan discovery baca-saja pada workbook fiktif legacy dengan OAuth Client ID yang sama. Probe webhook tanpa signature tetap mengembalikan `test` dan tidak bergantung pada DO atau D1.

### Otorisasi workbook di Worker

Worker membatasi pencarian Drive ke tiga penanda aplikasi GT2 dan akun aktif. Sebelum membaca atau menulis spreadsheet, Worker memakai grant aktif untuk memeriksa metadata Drive dan izin lengkap termasuk akses yang dipublikasikan. Pemilik tunggal harus cocok dengan hash permission ID yang disimpan saat login, dan root harus membawa penanda Hosted yang diturunkan dari identitas itu. File shared drive, file yang dibagikan, file lain yang kebetulan tercakup `drive.file` dan spreadsheet dari akun lain ditolak. Control harus berakar pada marker reserve/attempt dan anchor aktif pada root. Volume harus terhubung pada metadata PROJECT control dengan rantai ordinal dan predecessor yang sesuai. Fase attempt mengizinkan penemuan ulang control atau volume yang unik setelah ACK hilang. Volume yang belum aktif hanya boleh ditulis dengan bentuk seed; setelah pointer aktif data volume diakses melalui ID yang terikat.

Permintaan Drive create hanya menerima tiga nama, MIME dan kumpulan appProperties Hosted yang tepat, lalu mengecek kondisi pembuatan pada Google sebelum claim D1. Mask field, rentang, tipe operasi, sel teks, marker bootstrap dan metadata Sheets dibatasi pada kontrak Layout 4. Operasi yang ditolak dari bentuk request berhenti sebelum Google. Penolakan kepemilikan atau hubungan dapat memerlukan probe metadata baca-saja dan tidak menjalankan operasi data yang diminta. Bukti hanya dibagikan di dalam satu request. Tidak ada cache authorization lintas request atau salinan data finansial di D1. Pemeriksaan lintas Drive dan Sheets bersifat per request. Perubahan izin eksternal yang bertepatan dengan permintaan yang sudah berjalan tetap mengikuti konsistensi provider. [Drive appProperties dan kepemilikan](https://developers.google.com/workspace/drive/api/reference/rest/v3/files) · [PROJECT developer metadata](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.developerMetadata#DeveloperMetadataVisibility)

### Penerbitan dan pencabutan kode

- Setelah **Webhook History → Detail** menunjukkan respons `{"result":"verified"}`, periksa referensi, status lunas, produk dan email di detail order yang sama pada dashboard Lynk.id. Jalankan `node engineering/hosted-auth/lynk-receipt.ts activate` dengan Node 24 di terminal privat dan `GT2_ORDER_KEY` terpasang melalui mekanisme secret lokal. Masukkan referensi dan alamat dari dashboard. Kode berlaku satu jam. Sampaikan kode hanya ke alamat pembeli yang diperiksa. Untuk menerbitkan ulang, periksa lagi status order dan email.
- Setelah refund atau revokasi dikonfirmasi, jalankan `node engineering/hosted-auth/lynk-receipt.ts withdraw` untuk referensi yang sama. Kirim kode withdrawal dari mesin operator ke endpoint komersial menggunakan HTTPS, body JSON dengan field `receipt`, dan `Content-Type: application/json`. Pastikan HTTP 200 sebelum menutup catatan refund. Pada kegagalan, periksa konfigurasi dan ulangi delivery. Rahasiakan keluaran CLI dan body request. Bersihkan variabel secret dari sesi terminal setelah selesai.

Contoh pengiriman withdrawal di PowerShell setelah diotorisasi. Masukkan kode dari CLI ketika diminta.

```powershell
$customerOrigin = 'https://<hostname-pelanggan>'
$receipt = Read-Host 'Kode withdrawal' -MaskInput
try {
  Invoke-RestMethod -Method Post -MaximumRedirection 0 -Uri "$customerOrigin/auth/order-withdrawal" `
    -ContentType 'application/json' -Body (@{ receipt = $receipt } | ConvertTo-Json -Compress)
} finally {
  Remove-Variable receipt
}
```

## Rollback

Sebelum deployment, tutup draft untuk membatalkan kandidat. Sesudah deployment yang diotorisasi, hentikan penerbitan kode baru, pertahankan pengiriman refund, lalu rollback **proyek pelanggan** ke artefak komersial kompatibel yang tervalidasi. Pada rilis pertama tanpa predecessor, terbitkan halaman pemeliharaan pada proyek pelanggan dengan otorisasi terpisah. Pertahankan ledger D1, tombstone refund, penanda workbook dan semua file Drive. Hapus sesi sementara melalui pembersihan D1 yang diotorisasi bila perlu logout massal. Jika workbook penerus pernah ditulis, gunakan build pemulihan yang dapat membaca rantainya sesuai PR #134. Jangan memindahkan pelanggan ke hostname Access privat sebagai fallback.

## Kapasitas dan biaya

Dokumentasi resmi Cloudflare diperiksa 13 Desember 2026 dari sumber publik Cloudflare Docs. Workers Free dan Pages Functions berbagi 100.000 request/hari dengan reset UTC dan 10 ms CPU per request. Aset statis dilayani di luar `/auth/*`. D1 Free menyediakan 5 juta baris dibaca dan 100.000 baris ditulis per hari, 500 MB per DB, 5 GB total dan 50 query per pemanggilan Worker. Indeks dapat ikut menambah hitungan baris tulis. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [Pages pricing](https://developers.cloudflare.com/pages/functions/pricing/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) · [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)

Metadata OpenID resmi Google dan schema Discovery Drive serta Sheets dapat diakses. Halaman Google Developers untuk kebijakan dan kuota mengembalikan proxy HTTP 403 di runner. Gunakan angka dokumentasi yang sebelumnya dicatat di repo sebagai referensi sementara. Sheets 300 baca dan 300 tulis per menit per proyek, serta 60 masing-masing per pengguna/proyek. Drive Standard Tier 1 juta unit per menit per proyek dan 325.000 per pengguna/proyek. Drive mengukur unit menurut jenis operasi. Bukti provider sebelumnya mencatat tidak ada billing Google aktif pada lab dan OAuth Production dikonfirmasi pemilik. Konfirmasi kuota, ketentuan biaya dan persetujuan identitas pada project yang akan melayani pelanggan sebelum rilis. [OAuth production readiness](https://developers.google.com/identity/protocols/oauth2/production-readiness) · [Drive limits](https://developers.google.com/workspace/drive/api/guides/limits) · [Sheets limits](https://developers.google.com/workspace/sheets/api/limits) · [Bukti historis repo](INFRASTRUCTURE.md)

### Hitungan sintetis per alur pada baseline Cloud

Worker komersial hasil build, Chromium HTTPS lokal, SQLite dan fixture Google. Kolom D1 mengukur pernyataan SQL dan baris tabel yang benar-benar berubah pada fixture. Pengukuran baris yang ditagihkan, latensi provider, dan CPU Workers memerlukan observasi aktual.

| Alur | Functions | D1 SELECT | D1 mutasi SQL | Baris tabel berubah | Drive | Sheets baca | Sheets tulis |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Aktivasi dan workbook baru, termasuk dua pengaturan awal | 48 | 87 | 8 | 5 | 30 | 10 | 3 |
| Satu transaksi normal | 7 | 14 | 0 | 0 | 4 | 2 | 1 |
| Refresh atau membuka tab baru saat sesi valid | 10 | 20 | 0 | 0 | 7 | 2 | 0 |
| Logout | 2 | 3 | 2 | 1 | 0 | 0 | 0 |
| Login kembali dan discovery workbook yang sama | 14 | 25 | 6 | 3 | 8 | 2 | 0 |

Alur login memanggil satu exchange OAuth dan mungkin satu pembacaan JWKS saat cache kosong. Refresh halaman dan pembukaan tab di trace ini memakai token terenkripsi yang masih valid sehingga exchange dan refresh token sama-sama nol. Tes grant pendek memicu refresh satu kali, dengan dua mutasi untuk lease/publish dan satu cek entitlement tambahan.

### Estimasi teoretis per hari pada baseline Cloud

Asumsi per pengguna aktif adalah satu login kembali, satu refresh atau buka tab baru, lima transaksi seperti fixture dan satu logout. Totalnya 61 Functions, 118 SELECT, 8 mutasi SQL, 35 panggilan Drive, serta 14 baca dan 5 tulis Sheets. Anggaran D1 sebesar 300 baris baca dan 30 baris tulis per pengguna/hari memberi ruang untuk beberapa baris per query, indeks, pembersihan dan refresh. Ukuran workbook, histori panjang, banyak sesi, retry, akun baru, lalu lintas anonim, dan penggunaan proyek lain menambah beban. Tabel ini memodelkan volume harian, sedangkan kuota Google berlaku juga per menit.

| DAU | Functions | D1 baris baca/tulis, anggaran | Drive request | Sheets baca/tulis |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 6.100 | 30.000 / 3.000 | 3.500 | 1.400 / 500 |
| 500 | 30.500 | 150.000 / 15.000 | 17.500 | 7.000 / 2.500 |
| 1.000 | 61.000 | 300.000 / 30.000 | 35.000 | 14.000 / 5.000 |

Pada skenario ini batas Functions tercapai sekitar 1.639 DAU jika semua kuota akun tersedia. Pada 1.000 DAU tersisa 39.000 Functions per hari sebelum beban akun lainnya. Sheets dapat menjadi pembatas pertama saat traffic menumpuk di menit yang sama. Ukur CPU untuk payload terbesar, burst Sheets, operasi/index D1, serta headroom kuota gabungan sebelum menetapkan batas pembeli. Target Rp0 di tabel bersifat teoretis. Uji kandidat mencatat nol penggunaan provider aktual dan nol transaksi pembelian aktual. Konfirmasi tarif pemrosesan transaksi pada akun Lynk.id owner sebelum smoke test berbayar.

### Anggaran perbaikan P1

Gate login mematok 6 per menit per alamat IPv4 atau prefiks IPv6 /64, 24 per menit lintas sumber dan 1.500 per hari UTC. Nilai sumber diubah menjadi tag HMAC dan dihapus melalui pembersihan counter kedaluwarsa. Proxy memakai Google `sub` yang telah di-hash, dengan batas 360 per menit per identitas, 420 per menit lintas identitas, dan 20.000 per hari UTC. Semua isolate memakai satu instance DO. Setiap admission memakai satu pemanggilan DO. Penghitung ditulis dalam transaksi SQLite sebelum pekerjaan D1/Google dan kegagalan binding menghentikan request. Sintaks yang ditolak oleh proxy tidak menjangkau Google, dan permintaan yang gagal admission tidak sampai ke mutasi D1 atau refresh OAuth. Percobaan yang ditolak masih memakai kuota invocation.

Untuk trace baseline 61 Functions per DAU, hitung 54 proxy dan satu login per DAU. Tambahan satu cek sesi/entitlement per proxy memberi estimasi 172 SELECT dan 8 mutasi D1 per DAU. Perkiraan konservatif untuk alur root adalah sampai 107 panggilan Drive dan 33 baca Sheets, dengan 5 tulis Sheets per DAU. Angka Drive memberi ruang untuk validasi izin dan identitas setiap target. Angka Sheets mencakup satu probe topologi per operasi data grid. Rollover dan recovery rantai menambah probe anchor dan metadata secara terpisah.

| DAU | Pages Functions | Pemanggilan DO yang lolos | D1 SELECT / mutasi SQL | Drive ≤ | Sheets baca ≤ / tulis |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 6.100 | 5.500 | 17.200 / 800 | 10.700 | 3.300 / 500 |
| 300 | 18.300 | 16.500 | 51.600 / 2.400 | 32.100 | 9.900 / 1.500 |
| 370 | 22.570 | 20.350 | 63.640 / 2.960 | 39.590 | 12.210 / 1.850 |

Tabel memodelkan permintaan rutin. Batas proxy sekitar 370 DAU pada pola ini sebelum retry, rollover, atau lonjakan. Pada batas gabungan 21.500 admission per hari, tiga perubahan counter per admission dan satu penghapusan counter subjek memberi anggaran sekitar 86.000 baris tulis SQLite DO, ditambah carryover pendek di batas tengah malam. Hitungan ini memakai tabel `WITHOUT ROWID` tanpa indeks tambahan. DO Free memiliki batas request, durasi dan operasi penyimpanan sendiri. Kuota Workers/Pages, D1 dan DO juga harus menyisakan ruang untuk layanan lain pada akun bersama. Ukur baris yang ditagihkan dan CPU di runtime Cloudflare sebelum menetapkan kapasitas. [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) · [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)

## Review keamanan lokal PR #136

Review dimulai dari head Cloud `669d701` terhadap base `d5ddd08`. Pemeriksaan sumber mencakup Google Code + PKCE/OIDC, batas sesi dan CSRF, refresh dan penolakan setelah withdrawal, batas rute proxy Google, serta pemisahan artefak pelanggan dan privat. Pada adapter, wrapper provider tidak meneruskan body error atau secret. URL API tetap dan lookup berhenti sebelum jaringan bila signature gagal. Field pembayaran dan produk yang dipakai berasal dari API merchant. Email berasal dari detail order yang diperiksa operator karena signature webhook hanya mengikat tiga field dan API Order tidak memuat email. Aktivasi Lynk.id memerlukan bukti D1, dan revokasi tetap terminal meski pembayaran dikirim ulang.

Node 24.23.0 menjalankan typecheck dan 21 tes terfokus pada adapter, sesi pelanggan, Hosted Auth dan kompatibilitas OAuth. Build komersial lulus. Smoke sintetis pada Worker hasil build membuktikan bahwa Test URL bekerja tanpa D1 atau cookie, alias ditolak, dan konfigurasi Lynk.id berada di Worker. `npm audit --omit=dev` melaporkan nol advisory paket produksi. Bukti suite dari Cloud tetap tercatat di PR. Review lokal mencakup kode dan fixture, sedangkan batas rilis tetap mencakup verifikasi binding Pages/D1, perilaku akun Lynk.id aktual, control plane Google, biaya dan kuota aktual, serta review independen sebelum merge.

## Verifikasi lokal

Perbaikan dua P1 pada [review #6318737858](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/136#pullrequestreview-6318737858) diverifikasi dengan Node 24.23.0. Typecheck, 36 tes pada 8 file dan build komersial lulus. Fixture mencakup root legacy, onboarding asli melalui adapter Hosted, pemulihan control/volume, penolakan target dan batch asing, quota berbasis SQLite lintas isolate, dan kegagalan binding sebelum mutasi D1 atau panggilan Google. Smoke offline menjalankan Worker hasil build untuk membuktikan status 503 saat binding tidak ada, 429 sebelum D1, probe Lynk.id dan penolakan alias. Semua hasil tersebut sintetis. Pengukuran aktual, binding DO, kontrol ingress dan persetujuan review ulang masih diperlukan.

```sh
npm run typecheck
npm test -- --maxWorkers=2 tests/layout4/customer-protection.test.ts tests/layout4/customer-auth.test.ts tests/layout4/lynk-auth.test.ts tests/layout4/hosted-auth.test.ts tests/layout4/oauth-production-compatibility.test.ts tests/layout4/journal-hosted-bootstrap.test.ts tests/layout4/journal-hosted-volume-storage.test.ts tests/layout4/journal-handoff-control.test.ts
GT2_CUSTOMER_ORIGIN=https://gt2-commercial-fixture.pages.dev \
  GT_ALPHA_GOOGLE_CLIENT_ID=12345-fixture.apps.googleusercontent.com npm run build:gt2-hosted-commercial
node tests/layout4-commercial-worker-smoke.mjs
```

Perintah terfokus untuk perubahan Lynk.id

```sh
npm run typecheck
npm test -- --maxWorkers=2 tests/layout4/lynk-auth.test.ts tests/layout4/customer-auth.test.ts tests/layout4/hosted-auth.test.ts tests/layout4/oauth-production-compatibility.test.ts
npm audit --omit=dev
```

Perintah kandidat Cloud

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
