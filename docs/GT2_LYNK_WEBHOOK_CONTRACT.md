# GT2 — Lynk.id Webhook Integration Contract

**Tanggal:** 13 Desember 2026  
**Project:** Gajian Terkendali 2.0  
**Repository:** rovainc-studio/gajian-terkendali-lab  
**Related PR:** #136  
**Status:** Owner acceptance dikunci — verifikasi live Lynk tertunda

## 01. Objective

Mengintegrasikan pembayaran Lynk.id dengan sistem lisensi GT2 untuk mendukung aktivasi pelanggan secara mandiri, tanpa registrasi manual Cloudflare Zero Trust, OTP Cloudflare, atau deployment oleh pelanggan.

Pelanggan tetap menggunakan akun Google dan Google Sheets masing-masing.

## 02. Official Reference

Lynk Webhook Documentation:

https://documenter.getpostman.com/view/43601478/2sBXc8o3kn

Referensi telah diperiksa berdasarkan teks dokumentasi dan enam screenshot yang diberikan owner pada 13 Desember 2026.

[Spesifikasi resmi Lynk.id OpenAPI](https://api.lynk.id/openapi.yaml) diperiksa untuk skema `PaymentReceivedWebhook`, `OrderResponse`, dan prosedur **Settings → Integrations → Webhook**. Setelah **Test URL** sukses dan URL disimpan, workflow resmi menyediakan **Merchant Key → Copy**. **Regenerate** langsung mengganti kunci aktif. Gunakan secret Production yang sudah ada untuk pengujian berikutnya.

[Koleksi Lynk Webhook yang dirujuk CS](https://documenter.getpostman.com/view/3211564/2sB2cVf2Kp) menyediakan contoh `payment.received` tanpa `totals.customerPay`. Koleksi ini dikonfirmasi melalui [FAQ webhook Lynk.id](https://www.lynk.id/faq/detail/6908cd80402bd9e753aa85e0-4149-956987938).

## 03. Webhook Contract

| Parameter | Specification |
|---|---|
| HTTP Method | POST |
| Content-Type | application/json |
| Authentication header | X-Lynk-Signature |
| Authentication secret | Merchant Key |
| Hash algorithm | SHA-256 |
| Payment event | payment.received |
| Success response | HTTP 200 |

Signature construction:

SHA256(amount + refId + message_id + merchantKey)

Amount pada signature merujuk pada totals.grandTotal.

Merchant Key wajib disimpan sebagai encrypted environment secret dan tidak boleh ditampilkan kepada pelanggan.

## 04. Payload Mapping

| Field | Purpose |
|---|---|
| event | Event type |
| data.message_action | Transaction action |
| data.message_code | Transaction status code |
| data.message_id | Message identifier |
| data.message_data.refId | Payment reference |
| data.message_data.createdAt | Transaction timestamp |
| data.message_data.customer.email | Customer email |
| data.message_data.items[].uuid | Product identifier |
| data.message_data.items[].price | Product price |
| data.message_data.items[].qty | Product quantity |
| data.message_data.totals.grandTotal | Net seller proceeds |
| data.message_data.totals.totalPrice | Item price total |
| data.message_data.totals.discount | Discount |
| data.message_data.voucherCode | Applied voucher |
| data.message_data.voucherQuantity | Remaining voucher quantity |

## 05. Integration Findings

### F01 — Cloudflare Access incompatibility

Lynk.id Test URL menghasilkan HTTP 302 karena endpoint GT2 masih berada di belakang Cloudflare Access.

Dokumentasi resmi hanya menunjukkan X-Lynk-Signature sebagai authentication header.

Dukungan custom HTTP headers untuk Cloudflare Service Auth belum terdokumentasi.

Status: Awaiting Lynk.id support confirmation.

### F02 — Customer email availability

Webhook menyediakan customer.email.

Namun, email tidak termasuk dalam komponen signature yang didokumentasikan.

Email dari payload tidak boleh langsung dianggap sebagai identitas pembeli yang telah terverifikasi.

Automatic license delivery membutuhkan sumber identitas pembeli yang tepercaya.

### F03 — Payload compatibility

Contoh resmi yang dirujuk CS memuat `totals.grandTotal` tanpa `totals.customerPay`, sedangkan OpenAPI mencantumkan keduanya. Adapter menerima kedua bentuk. Order API tetap menjadi sumber status `PAID`, mata uang IDR, `total` setelah voucher, `grand_total` pembeli, dan `items[].block_id`. `customerPay`, bila ada, harus berupa integer rupiah nonnegatif yang cocok dengan `grand_total` dari API. `grandTotal` webhook mewakili penerimaan bersih penjual dan dipakai untuk signature. UUID produk webhook tidak dipakai untuk mencocokkan block ID. [Koleksi Postman Lynk yang dirujuk CS](https://documenter.getpostman.com/view/3211564/2sB2cVf2Kp) · [Skema OpenAPI](https://api.lynk.id/openapi.yaml)

### F04 — Transaksi voucher 100%

Dua notifikasi penjualan merchant dari Lynk.id pada 14 Desember 2026, pukul 13.44 dan 16.18 WIB, masing-masing mencatat satu item **Gajian Terkendali 2.0 — Early Access**, harga katalog Rp49.000, potongan Rp49.000, dan total Rp0. Notifikasi tidak memuat pengenal produk stabil yang dapat dicocokkan oleh Worker. Rekonsiliasi sebelumnya pada satu checkout voucher mencatat `payment.received` dengan `customerPay=0` dan Order API berstatus `PAID` dengan `total=0` serta `grand_total=0`, tanpa field voucher atau diskon. D1 saat itu mencatat nol payment proof. Respons Order API untuk kedua notifikasi belum dapat diperiksa ulang di workspace Cloud.

Aturan penerbitan pada kandidat sekarang menggunakan nominal asli dari Order API dan menerima order terverifikasi berstatus `PAID` dengan total Rp0. Bukti D1 tetap berupa hash referensi. Issuer memakai kontrak yang sama untuk semua order Lynk yang terverifikasi.

### F05 — Rekonsiliasi Block ID dan blocker identitas pesanan

Pada pemeriksaan sebelumnya, Product API `GET /v1/blocks/0wqnyr3qyeox` mengonfirmasi blok GT2 dan harga katalog Rp49.000. Order API pada pesanan voucher mengembalikan nama dan harga yang sesuai, dengan `items[0].block_id: null`. Product API membuktikan identitas blok katalog, sementara identitas item pada pesanan tersebut masih belum terbukti. UUID, judul, dan harga di webhook berada di luar cakupan signature.

Investigasi tiga GET terautentikasi pada 14 Desember 2026 selesai. Product API mengonfirmasi blok `0wqnyr3qyeox`. Kedua order cocok dengan TRX ID di dashboard, berstatus `PAID`, dan memiliki satu item digital seharga Rp49.000 dengan total Rp0. Keduanya mengembalikan `block_id: null` dan `variant: null`, tanpa pengenal alternatif yang menghubungkan item ke blok katalog. Kedua order tetap tertahan sambil menunggu bukti dari Lynk. [Bukti tersanitasi di PR #136](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/136#issuecomment-7705863202)

### Fallback merchant Early Access

1. Cocokkan TRX ID dashboard dengan respons Order API merchant. Periksa status `PAID`, satu item digital IDR tanpa varian, nominal asli, email pembeli dari order yang sama, dan status refund atau revokasi. Buka bukti merchant yang menautkan **order dan item yang sama** ke blok GT2. Tautan katalog di detail transaksi, ekspor merchant dengan ID stabil, atau konfirmasi resmi Lynk dapat digunakan. Jika hubungan itu belum terbukti, tahan order. Judul, harga, tampilan voucher, dan UUID webhook saja tidak cukup.
2. Simpan sumber, tanggal, operator dan bukti dalam catatan internal merchant. Hitung SHA-256 berkas bukti tersanitasi. Jalankan `node --experimental-strip-types engineering/hosted-auth/lynk-receipt.ts attest-product` di terminal privat. Masukkan referensi order, block ID dari bukti, hash bukti, dan tiga nominal Order API `items[0].price total grand_total`. Untuk contoh voucher penuh nilainya `49000 0 0`. Mode tersebut menghasilkan SQL untuk tabel atestasi Customer Alpha. Akses tulis D1 existing menjadi batas kepercayaan operator. SQL hanya menyimpan hash order, block ID, hash bukti, tiga nominal dan batas 24 jam. Tidak ada endpoint operator baru atau bukti pembayaran yang dibuat pada tahap ini.
3. Gunakan delivery asli atau **Webhook History → Resend** bila tersedia. Worker memeriksa signature Lynk dan Order API terkini sebelum menerima atestasi. Atestasi hanya dipakai bila item tunggal mengembalikan `block_id: null` secara eksplisit. Order dengan block ID lain tetap ditolak. Referensi, blok, tiga nominal dan masa berlaku harus cocok. Atestasi saja tidak membuka issuer. Jika delivery asli direspons 200 dan Lynk tidak menyediakan Resend, minta Lynk mengirim ulang delivery bertanda tangan. Jangan merekonstruksi signature.
4. Setelah bukti pembayaran dicatat oleh webhook, gunakan issuer existing. Deduplikasi, pengikatan penerima, dan penolakan order yang sudah diklaim atau dicabut tetap berlaku. Jika D1 tidak mengembalikan bukti, jangan menerbitkan key. Jika atestasi keliru sebelum terbentuk bukti pembayaran, operator dapat membuatnya kedaluwarsa. Jika bukti pembayaran sudah terbentuk, gunakan prosedur withdrawal existing.

**Rilis dan rollback.** Siapkan bookmark Time Travel D1 Customer Alpha dan verifikasi rollback pada fixture. Terapkan satu kali `engineering/hosted-auth/lynk-product-attestation-schema.sql` sebelum deploy Customer Alpha. Skema bersifat aditif. Untuk rollback kode, kembalikan deployment sebelumnya dengan secret yang masih aktif dan biarkan tabel baru tetap ada. Rollback kode tidak memundurkan order produksi. Restore D1 produksi bukan bagian rollback ini. Fallback memakai bucket `lynk-ingress` existing dan paling banyak satu percobaan SQL tambahan pada item dengan block ID kosong. Batas logout Early Access 240/hari tetap menjadi technical debt.

## 06. Target Architecture

Lynk.id Payment
→ GT2 Webhook
→ Signature Verification
→ Independent Order Verification
→ Product and Payment Validation
→ Idempotent Payment Proof
→ License Issuance
→ License Delivery
→ Google OAuth
→ Customer Google Sheets
→ GT2 Dashboard

Cloudflare Access digunakan untuk lingkungan internal dan closed pilot.

Pelanggan komersial menggunakan autentikasi GT2 sendiri tanpa mengonsumsi seat Zero Trust.

## 07. Infrastructure Configuration

Customer application:

https://gt2-customer-alpha.pages.dev

Webhook endpoint:

https://gt2-customer-alpha.pages.dev/auth/lynk/webhook

Production configuration:

| Variable | Type |
|---|---|
| GT2_LYNK_API_KEY | Secret |
| GT2_LYNK_MERCHANT_KEY | Secret |
| GT2_LYNK_BLOCK_ID | Variable |
| GT2_AUTH_KEY | Secret |
| GT2_ORDER_KEY | Secret |
| GT2_GOOGLE_CLIENT_SECRET | Secret |
| GT2_AUTH_DB | D1 binding |
| GT2_ADMISSION | Durable Object binding |

Secret values must never appear in documentation, source code, screenshots, or logs.

## 08. Security Requirements

- Verify Lynk signature before processing payment events.
- Independently verify merchant order through Lynk Open API.
- Validate product, currency, quantity, and payment amount.
- Prevent duplicate entitlement issuance and replay.
- Preserve revoked and refunded entitlement states.
- Verify buyer identity before binding a commercial license.
- Protect shared Cloudflare Free-tier quotas.
- Preserve isolation between customer Google accounts.
- Never expose Google OAuth tokens or merchant secrets.

## 09. Release Acceptance

### Phase A — Owner acceptance

- [x] Complimentary Owner Key dan review independen selesai.
- [x] Deployment Production `ac180fa4` dari aplikasi `3491d58`, dengan `fetch_redirect_error` dan email owner terverifikasi di snapshot.
- [x] Owner mengonfirmasi OAuth aktual, discovery workbook fiktif, akses dashboard, pemulihan sesi setelah refresh dan membuka kembali tab, serta logout dan login kembali tanpa kode. [Bukti acceptance yang dikunci](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/136#issuecomment-7673267650)

### Phase B — Lynk integration

- [ ] Webhook ingress architecture approved.
- [ ] Public traffic and shared quota safeguards verified.
- [x] Field inti adapter dicocokkan dengan OpenAPI dan diverifikasi dengan fixture sintetis.
- [x] Lynk Test URL mengembalikan HTTP 200 pada route uji terpisah. Acceptance dikunci pada `53d9b3c79fc82880e9a07d89411a9f684d6df810`. [Bukti PR #136](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/136#issuecomment-7689592831)
- [ ] Webhook History confirms delivery.
- [ ] Actual signed payment verified.
- [ ] Duplicate delivery does not duplicate entitlement.
- [ ] Trusted customer email binding verified.
- [ ] License delivery mechanism verified.
- [ ] Refund and revocation procedure verified.

### Phase C — Commercial release

- [ ] Customer access without Cloudflare OTP.
- [ ] Customer access without additional Zero Trust seat.
- [ ] Customer activation without owner registration.
- [ ] Free-tier capacity verified.
- [ ] Rollback procedure verified.
- [ ] Owner approves public release.

## 10. Architecture Decision

1. **Test URL closed pilot.** CS Lynk menyatakan Test URL mengirim envelope Postman dengan dummy signature dan tanpa entri Webhook History. Acceptance live pada route `/auth/lynk/test-url` lulus sekali pada deployment `e3a133c3`, lalu Access dipulihkan, pengaturan uji dihapus, dan Production kembali ke `cefeff16`. Uji fixture membuktikan nol Order API dan nol pembacaan atau perubahan D1. Gunakan bukti yang sudah dikunci untuk acceptance berikutnya. [Contoh Postman](https://documenter.getpostman.com/view/3211564/2sB2cVf2Kp) · [Bukti PR #136](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/136#issuecomment-7689592831)

   **URL untuk pembayaran.** Saat ingress pembayaran diotorisasi, simpan `https://gt2-customer-alpha.pages.dev/auth/lynk/webhook`. Handler ini tetap memverifikasi SHA-256 dan Order API untuk event pembayaran. OpenAPI menggambarkan probe `test_event` tanpa signature, sementara CS mengonfirmasi simulasi dashboard menggunakan dummy signature dengan bentuk Postman. Jika UI Lynk mengikat keberhasilan tes ke URL yang persis sama dengan URL yang akan disimpan, tahan penyimpanan. Skenario itu memerlukan satu jendela acknowledgment terpisah yang menonaktifkan seluruh pemrosesan pembayaran pada URL tersebut, lalu memulihkan handler pembayaran sebelum menerima event nyata. [OpenAPI Lynk](https://api.lynk.id/openapi.yaml) · [Contoh Postman](https://documenter.getpostman.com/view/3211564/2sB2cVf2Kp)
2. **Pembeli tanpa registrasi Access.** Gunakan [rencana akses pembeli](#akses-pembeli-tanpa-otp-cloudflare-access) untuk manifest aset, pola workbook yang diperlukan, batas kuota, dan rollback. Rencana menggunakan origin apex yang sama dan mempertahankan withdrawal, alias serta private alpha di balik Access. Belum ada override pembeli yang diterapkan.
3. **Kapasitas sebelum exposure.** Lane `lynk-ingress` memakai SQLite DO yang sama, dengan anggaran terpisah 12 event pembayaran bertanda tangan per menit dan 120 per hari UTC, sebelum bukti D1 atau panggilan Lynk. Pesan 429/503 perlu **Resend** dari dashboard setelah kapasitas pulih karena Lynk tidak otomatis mengulang pengiriman gagal. Batas ini melindungi lookup dan mutasi, sementara invocation Pages publik tetap dihitung sebelum gate aplikasi. Untuk membuka akses pembeli, evaluasi juga abuse dengan cookie flow/sesi buatan pada `/auth/state`, callback dan logout sebelum D1. Gate rilis tetap membutuhkan kontrol edge atau isolasi kuota yang terverifikasi. Topologi Pages Free di akun bersama tanpa zone sendiri belum dapat menjamin kuota privat. [Dampak kuota dan opsi Rp0](GT2_COMMERCIAL_AUTH_SESSION.md#kelayakan-ingress-dan-isolasi-kuota)
4. **Pengiriman kode manual tanpa biaya tambahan.** Payment proof di D1 membuat order layak diproses operator. Operator mencocokkan referensi, status lunas, dan email dari detail pesanan merchant, lalu mengikuti [prosedur penerbitan dan pengiriman ulang](GT2_COMMERCIAL_AUTH_SESSION.md#penerbitan-dan-pencabutan-kode). D1 menahan satu expiry aktif per order dan mengikatnya ke tag email yang sama. Email dari webhook berada di luar signature dan Order API saat ini tidak menyediakan alamat pembeli tepercaya untuk otomasi. [Skema Order API dan receipt Lynk.id](https://api.lynk.id/openapi.yaml)

### Ingress pembayaran permanen

**Status 14 Desember 2026.** Snapshot aktif Customer Alpha `1d0c9215` sudah memuat handler pembayaran. Aplikasi Access `GT2 Customer Alpha - Production` memakai tujuan apex `gt2-customer-alpha.pages.dev`, kebijakan allowlist existing, dan nol override. URL pembayaran di Lynk sudah tersimpan menurut owner. Pengecualian exact-path sebelumnya berhasil dibuka dan dipulihkan. Usulan ini menyiapkan satu perubahan Access setelah persetujuan owner. Tidak diperlukan deployment atau perubahan aplikasi untuk menerapkannya.

#### Perubahan konfigurasi

Ambil konfigurasi terkini aplikasi Access apex dan simpan salinan bidang yang dapat ditulis untuk rollback. Pastikan hostname, tipe aplikasi, ID kebijakan, dan nol override cocok dengan baseline. Pada `destinations` aplikasi yang sama, tambahkan satu elemen berikut pada `overrides` milik tujuan apex. Pertahankan semua tujuan, kebijakan dan pengaturan lain dari hasil GET.

```json
{
  "behavior": "public",
  "path_pattern": "/auth/lynk/webhook"
}
```

Izin yang diperlukan hanya edit aplikasi Access pada akun shadramul. Gunakan **Manage public paths** bila tersedia. Jika menu tetap tidak tampil, gunakan metode yang sudah berhasil diuji, yaitu baca konfigurasi dan lakukan `PUT /accounts/{account_id}/access/apps/{app_id}` pada aplikasi existing. Gunakan referensi ID kebijakan existing. Simpan perbedaan konfigurasi sebelum menerapkan. Jangan tambahkan wildcard, aplikasi Bypass terpisah, atau perubahan pada alias maupun private alpha. [Cloudflare Access public path overrides](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/) · [API konfigurasi Access](https://developers.cloudflare.com/api/zero-trust/access/applications/methods/update/)

Override Access berlaku untuk path, tanpa filter metode HTTP. Worker tetap menerima hanya `POST` pada path tersebut. Signature SHA-256 dan Order API tetap wajib untuk event pembayaran. Pertahankan `GT2_LYNK_BLOCK_ID=0wqnyr3qyeox`, admission, deduplikasi dan fail closed. Mode simulasi tetap nonaktif. `test_event` tanpa signature tetap merupakan respons tanpa efek samping pada handler existing, tanpa bukti pembayaran atau entitlement. [Kontrak webhook Lynk](https://api.lynk.id/openapi.yaml)

#### Verifikasi setelah persetujuan

1. Baca ulang aplikasi Access. Pastikan tepat satu override pada apex. Cocokkan bidang lain, referensi kebijakan, deployment aktif, binding, dan konfigurasi minimum dengan kondisi sebelum perubahan.
2. Dari sesi tanpa Access dan tanpa mengikuti redirect, periksa `GET /auth/lynk/webhook` mengembalikan `404` dari Worker. Satu POST berbentuk `payment.received` tanpa signature boleh dipakai untuk membuktikan penolakan `403` sebelum D1 dan Order API, tanpa data pesanan. Verifikasi `/`, `/auth/state`, `/auth/lynk/test-url`, trailing slash dan subpath webhook, alias branch atau deployment, serta private alpha tetap di belakang Access. Jangan jalankan Test URL atau checkout untuk pemeriksaan perimeter ini.
3. Biarkan provider memakai URL `/auth/lynk/webhook` yang tersimpan. Pencatatan payment proof atau entitlement hanya boleh diklaim setelah event pembayaran nyata memenuhi semua gate. Siapkan live tail tersanitasi untuk periode pemantauan yang disepakati jika diperlukan. Catat path, waktu dan status HTTP saja. Riwayat Pages Functions tidak tersimpan otomatis. [Log Cloudflare Pages](https://developers.cloudflare.com/pages/functions/debugging-and-logging/)

#### Kuota dan batas operasional Free

- Pages Functions dan Workers memakai kuota akun bersama **100.000 invocation per hari**, reset **00.00 UTC (07.00 WIB)**. Batas CPU Workers Free **10 ms per invocation**. Pada hostname bawaan `pages.dev` ini, akun tidak mempunyai zone sendiri untuk memasang rate limit sebelum invocation. Request yang mencapai Worker tetap memakai kuota walau metode ditolak, body salah, signature invalid, atau admission mengembalikan `429/503`. Fail closed menghentikan pemrosesan saat kapasitas habis, sementara aplikasi privat yang memakai akun sama juga dapat terdampak. [Pages Functions Free](https://developers.cloudflare.com/pages/functions/pricing/) · [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [Kelayakan isolasi kuota](GT2_COMMERCIAL_AUTH_SESSION.md#kelayakan-ingress-dan-isolasi-kuota)
- Lane `lynk-ingress` membatasi penerimaan event pembayaran bertanda tangan menjadi **12 per menit dan 120 per hari UTC** sebelum bukti D1 dan lookup merchant. Anggaran maksimal per hari adalah 120 lookup bukti, 120 panggilan Order API dan 120 percobaan insert proof. Replay yang sudah memiliki proof memakai admission dan lookup D1, lalu selesai tanpa Order API dan insert baru. Batas ini tidak membatasi invocation Pages atau percobaan yang ditolak oleh DO. [Durable Objects Free](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- Sebelum membuka, catat penggunaan harian Workers/Pages dan sisa kapasitas untuk private alpha. Pantau tren invocation, `429/503`, kegagalan delivery dan kesehatan proyek privat. Jika lonjakan mengancam sisa kuota atau proteksi perimeter berubah, jalankan rollback Access. Webhook gagal perlu **Resend** terkontrol dari Lynk setelah kapasitas pulih dan path kembali tersedia dengan persetujuan. Anggaran ini tidak menjamin ketersediaan komersial atau cadangan kuota proyek privat. Jika owner memerlukan isolasi kuota sebagai syarat, konfigurasi permanen ini belum memenuhi syarat tersebut. [Kontrak webhook Lynk](https://api.lynk.id/openapi.yaml)

#### Rollback Access

Hapus hanya rule `public` dengan pola `/auth/lynk/webhook` dari tujuan apex pada aplikasi yang sama. Gunakan salinan awal jika konfigurasi lain masih sama. Jika ada perubahan paralel, baca ulang dan hapus tepat rule milik perubahan ini agar aturan lain tetap utuh. Konfirmasi nol override seperti baseline, allowlist sama, dan request anonim ke webhook kembali mendapat redirect Access. Periksa root, alias, dan private alpha lagi. Rollback ingress ini tidak mengubah deployment, URL Lynk atau catatan D1. `cefeff16` tetap menjadi target rollback Pages terpisah jika ternyata ada masalah aplikasi. Catat kegagalan delivery selama path ditutup dan verifikasi setiap referensi sebelum Resend setelah pembukaan berikutnya.

### Akses pembeli tanpa OTP Cloudflare Access

**Status 14 Desember 2026.** Uji pada deployment Production `1d0c9215` (`51a54ce`) menemukan dua wildcard workbook melewatkan subpath lain ke Worker. Worker menolak keduanya dengan HTTP 400. Ke-14 override pembeli telah dihapus, webhook dipertahankan, dan seat terbaca 4/50 setelah rollback. [Bukti PR #136](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/136#issuecomment-7696238427)

Manifest berikut berasal dari build lokal kandidat perbaikan, dan belum berlaku pada deployment Production tersebut. Setelah review dan otorisasi deployment, perbarui Worker admission existing terlebih dahulu agar mengenali `session-ingress`, tanpa migrasi namespace. Verifikasi lane existing, lalu deploy kandidat Customer Alpha. Cocokkan nama aset dengan artefak aktif sebelum menambahkan override ke tujuan apex `gt2-customer-alpha.pages.dev` di aplikasi **GT2 Customer Alpha - Production**. Aset dan rute pembeli yang cocok tidak memerlukan sesi atau seat Access. Google OAuth tetap mengautentikasi pembeli, lalu GT2 memverifikasi entitlement sebelum data workbook tersedia.

| Pola Access yang ditambahkan | Kebutuhan aplikasi |
| --- | --- |
| `/` | Halaman pelanggan dan tujuan redirect selesai OAuth. |
| `/assets/index-B2OjNhDH.js` | JavaScript awal. |
| `/assets/index-BbdcvHdc.css` | CSS awal. |
| `/assets/hosted-app-V-lKoMQR.js` | Modul dashboard yang dimuat setelah sesi siap. |
| `/assets/hosted-app-BIeE7YUs.css` | CSS modul dashboard. |
| `/auth/state` | `GET` untuk status dan pemulihan sesi. |
| `/auth/start` | `POST` untuk aktivasi dan mulai Google OAuth. |
| `/auth/callback` | `GET` dari Google, termasuk query `code` dan `state`. |
| `/auth/logout` | `POST` untuk logout. |
| `/auth/google` | `GET` dan `POST` untuk operasi workbook yang sudah diizinkan Worker. Target Drive atau Sheets dibawa melalui header `X-GT2-Google-Target` yang dikodekan dari path dan query relatif. |

Gunakan `behavior: "public"` untuk 10 path persis di atas dan pertahankan override webhook persis seperti sekarang. Access tidak menyaring HTTP method atau query. Worker menggunakan validator yang sama untuk path Google, metode, parameter dan operasi. Rute lama `/auth/google/…` tetap kompatibel di balik Access dan tidak mendapat override. `/auth/order-withdrawal`, `/auth/lynk/test-url`, rute operator, dokumen internal, alias branch atau deployment, dan private alpha tetap di balik Access. Aset statis di luar manifest tidak diperlukan untuk bootstrap. [Pola public path Cloudflare](https://developers.cloudflare.com/api/zero-trust/access/applications/methods/update/) · [Aturan path dan query Access](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/)

**Batas data.** Halaman dan aset adalah shell statis tanpa data finansial. Aktivasi paid memerlukan signature receipt yang valid, bukti Lynk, dan email Google terverifikasi yang cocok. Callback memeriksa flow, state, dan identitas sebelum menerbitkan sesi untuk grant aktif. Akses Google memerlukan sesi, CSRF yang benar, entitlement aktif dan otorisasi workbook root/control/volume untuk identitas pemilik. Worker memeriksa ulang entitlement sebelum meneruskan operasi. Owner Key tetap melalui grant terpisah. Bukti ini berasal dari pemeriksaan kode dan acceptance existing. Browser tanpa Access belum menjalani acceptance pada konfigurasi usulan.

**Batas kuota.** `start` memakai admission sebelum D1 dengan batas 24/menit, 1.500/hari dan 6/menit per subjek IP. Proxy membatasi 420/menit dan 20.000/hari sebelum D1, lalu 360/menit per identitas setelah sesi dan grant aktif. Batas `lynk-ingress` tetap 12/menit dan 120/hari. `session-ingress` menambah batas gabungan 144/menit dan 9.000/hari untuk `state`, `logout`, dan `callback` yang membawa cookie dengan format valid. Admission berjalan sebelum lookup sesi atau konsumsi flow. Permintaan `state` dan `logout` tanpa cookie sesi selesai tanpa D1; callback tanpa cookie sesi maupun flow ditolak tanpa D1. Jika binding tidak tersedia, state/logout yang memerlukan D1 mengembalikan `503` dan callback menggunakan redirect retry existing. Seluruh invocation tetap berbagi kuota Free 100.000/hari UTC dengan private alpha, termasuk penolakan dan traffic tanpa cookie. DO dan D1 memiliki batas sendiri. Hostname `pages.dev` existing tidak menyediakan rate limit yang bisa dikonfigurasi owner sebelum invocation atau cadangan kuota untuk private alpha. Persetujuan risiko untuk webhook tidak mencakup pembukaan akses pembeli. [Admission GT2](../engineering/hosted-auth/admission-worker.ts) · [Kuota Pages](https://developers.cloudflare.com/pages/functions/pricing/) · [Kuota D1](https://developers.cloudflare.com/d1/platform/pricing/)

**Penerapan dan rollback setelah otorisasi terpisah.** Simpan snapshot aplikasi Access yang hanya memiliki override webhook. Ambil baseline penggunaan Workers/Pages, D1 dan DO. Baca ulang daftar override sesudah perubahan. Periksa root dan empat aset tanpa OTP, state anonim tanpa data, serta proxy tanpa grant yang ditolak. Cek `/auth/google/`, kedua subpath di temuan perimeter, withdrawal, test URL, alias dan private alpha tetap mendapat redirect Access. Setelah itu, lakukan acceptance terbatas dengan grant yang memang layak tanpa checkout baru, cek pemulihan sesi, lalu baca ulang jumlah seat. Bila perimeter atau proteksi data gagal, hapus hanya 10 tambahan pembeli dan pertahankan `/auth/lynk/webhook` plus kebijakan existing. Verifikasi root dan rute pembeli kembali di belakang Access, webhook tetap mencapai Worker, serta alias dan private alpha terlindungi. Rollback Access tidak mengubah deployment atau menghapus data. Bila perlu rollback kode, tutup override pembeli terlebih dahulu dan pertahankan Worker admission baru yang kompatibel dengan lane lama.

### Acceptance satu pesanan berbayar

1. **Siapkan jendela dan pembeli.** Gunakan pembeli yang sudah berada di allowlist pilot dan memiliki Gmail atau Workspace terverifikasi yang sama dengan email checkout. Gunakan satu unit produk digital GT2 yang sesuai `GT2_LYNK_BLOCK_ID`, tanpa varian. Runbook ini memakai pembayaran harga penuh Rp49.000 sebagai kontrol. Periksa kondisi Free dan kapasitas akun bersama di dashboard. Pilih snapshot kandidat dari HEAD draft PR #136 yang memuat `53d9b3c`, dengan lane `lynk-ingress` existing, `fetch_redirect_error`, binding Production, dan mode Test URL nonaktif. Simpan deployment rollback `cefeff16-93c1-4241-81ed-4b32911e7ab5` serta URL webhook yang sedang tersimpan di Lynk sebelum perubahan.
2. **Pastikan URL pembayaran tersimpan.** Pada Lynk **Settings → Integrations → Webhook**, owner sudah mengonfirmasi `https://gt2-customer-alpha.pages.dev/auth/lynk/webhook` berhasil disimpan. Baca kembali nilai tersimpan bila perlu. Gunakan acceptance Test URL yang telah dikunci pada path uji; URL yang disimpan tetap path pembayaran. [FAQ webhook Lynk](https://www.lynk.id/faq/detail/6b07d7eabb6b62a3f276dd15-4770-959212994) · [Contoh Postman](https://documenter.getpostman.com/view/3211564/2sB2cVf2Kp)
3. **Buka ingress hanya setelah persetujuan.** Di akun Cloudflare shadramul buka **Zero Trust → Access controls → Applications → GT2 Customer Alpha - Production → Edit → Destinations → Manage public paths**. Tambahkan satu public path `/auth/lynk/webhook` untuk apex. Pertahankan allowlist dan periksa root, `/auth/state`, `/auth/lynk/test-url`, trailing slash, subpath, alias deployment, dan proyek privat masih berhenti di Access. Pertahankan batas lane serta anggaran waktu yang disetujui. [Cakupan path Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/)
4. **Bayar sekali dan cocokkan bukti.** Periksa detail order merchant dan Webhook History untuk referensi yang sama, event `payment.received`, dan HTTP 200. HTTP 200 saja belum cukup karena event yang diabaikan juga bisa mengembalikannya. Jika History menampilkan body respons, periksa `result: verified`. Bukti D1 hanya tercatat setelah Order API mengonfirmasi `PAID`, IDR, block dan kuantitas benar, serta nominal pembeli sesuai kontrak. Gunakan hanya `SELECT` pada Database Console D1 Customer Alpha. Hitung `id` di terminal privat sebagai base64url SHA-256 dari `gt2-order:lynk.` diikuti `order_id` yang persis sama dengan `refId`. Pada SQL berikut ganti `ORDER_HASH` dengan hash 43 karakter tersebut. Sebelum menerbitkan Activation Key, harapkan `proof_count=1`, `order_count=0`, `paid_count=0`. Bila tombol **Resend** tersedia, ulangi pengiriman event yang sama sekali dan pastikan ketiga hitungan tetap sama. Bila tidak tersedia, tandai pengiriman ulang live belum diuji. [FAQ webhook dan Order API Lynk](https://www.lynk.id/faq/detail/6b07d7eabb6b62a3f276dd15-4770-959212994)

   ```sql
   SELECT
     (SELECT count(*) FROM gt2_lynk_payments WHERE id = 'ORDER_HASH') AS proof_count,
     (SELECT count(*) FROM gt2_orders WHERE id = 'ORDER_HASH') AS order_count,
     (SELECT count(*) FROM gt2_orders WHERE id = 'ORDER_HASH' AND status = 'paid') AS paid_count;
   ```

5. **Terbitkan dan aktifkan.** Setelah bukti lolos, ikuti [prosedur issuer operator](GT2_COMMERCIAL_AUTH_SESSION.md#penerbitan-dan-pencabutan-kode) dengan `GT2_ORDER_KEY` Production dari penyimpanan lokal existing. Masukkan referensi dan email dari detail order merchant yang sama, lalu gunakan nilai `confirmation` dari kueri issuer di D1. Setelah pengiriman diotorisasi, kirim kode privat yang berlaku satu jam. Pembeli masuk melalui Access pilot yang sudah disetujui, memasukkan kode, lalu memilih akun Google dengan email yang sama. D1 harus menunjukkan `proof_count=1`, `order_count=1`, `paid_count=1`; status `paid` harus berasal dari aktivasi tersebut. Catat hitungan dan hasil saja, tanpa data pembeli atau isi key.

   Di PowerShell privat dari checkout lokal yang ada, load key hanya selama proses issuer. Gunakan Node.js 24 yang sudah terpasang untuk pilot.

   ```powershell
   $gt2KeyFile = Join-Path $env:LOCALAPPDATA 'GT2\owner-pilot-3491d58\order-key.dpapi'
   $gt2SecureKey = ConvertTo-SecureString (Get-Content -Raw -LiteralPath $gt2KeyFile).Trim()
   $gt2KeyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($gt2SecureKey)
   try {
     $env:GT2_ORDER_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($gt2KeyPointer)
     & '..\gt2-local-tools\node-v24.23.0-win-x64\node.exe' '.\engineering\hosted-auth\lynk-receipt.ts' activate
   } finally {
     Remove-Item Env:GT2_ORDER_KEY -ErrorAction SilentlyContinue
     [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($gt2KeyPointer)
   }
   ```

6. **Tutup jendela.** Hapus pengecualian path Access, verifikasi perlindungannya, dan pulihkan konfigurasi webhook merchant sebelumnya. Hentikan penerbitan kode jika bukti, penyimpanan URL, atau aktivasi gagal. Rollback Customer Alpha ke `cefeff16` bila diperlukan sesuai persetujuan dan pertahankan D1, grant, serta tombstone. Pembukaan permanen dan akses pembeli umum berada di luar acceptance ini.

### Backlog UX

- Ukur latensi callback, pemeriksaan sesi dan discovery secara terpisah. Layar tunggu menunjukkan kerja yang sedang berjalan; optimasi waktu login masih terbuka.
- Dialog reconnect sementara saat refresh ditangani kandidat dengan layar loading sampai hasil pemulihan sesi dan discovery tersedia. Konfirmasi kembali pada smoke kandidat, tanpa mengulang acceptance Owner Key baseline.
- Siapkan favicon, ikon PWA dan ikon home screen sebagai perubahan terpisah.

## 11. Evidence Classification

**Documented:** Official Lynk webhook contract and payload fields.

**Implemented:** Handler webhook, verifikasi order dan entitlement. Kandidat lokal menambahkan admission webhook tanpa perubahan schema.

**Synthetic verification:** `test_event` tanpa efek samping, pembayaran dan aktivasi sintetis, penolakan/limit sebelum lookup, replay lintas isolate, dan withdrawal terminal. Fixture khusus memakai struktur respons Order API aktual dengan nilai sintetis. Order Rp49.000, Rp39.000, Rp25.000, dan Rp0 dengan block cocok masing-masing menghasilkan satu payment proof, satu catatan penerbitan, dan satu entitlement setelah aktivasi. Resend dengan `message_id` berbeda memakai bukti yang sama tanpa lookup Order API kedua. Voucher Rp0 dengan `block_id: null` tanpa bukti alternatif tidak menghasilkan proof atau activation key.

**Live observation:** Lynk Test URL mula-mula mendapat HTTP 302 dari Access. Dalam percobaan dengan pengecualian exact path, Lynk dan Pages mencatat HTTP 400. Webhook History kosong sehingga penyebab field yang gagal belum diketahui. Access sudah dipulihkan. Probe `test_event` di OpenAPI terpisah dari contoh `payment.received`. Handler menerima probe JSON tanpa signature sebelum membaca nominal atau mengakses D1 dan Order API. Tipe media yang berbeda, JSON rusak, atau probe bertanda tangan tanpa field pembayaran dapat menghasilkan HTTP 400 pada fixture, tanpa membuktikan penyebab respons live. [Bukti live PR #136](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/136#issuecomment-7674499513) · [Skema OpenAPI](https://api.lynk.id/openapi.yaml)

Pada siklus diagnostik kandidat `4897933`, log yang bertepatan dengan satu klik **Test URL** mencatat POST `application/json`, signature hadir dan lolos verifikasi, JSON valid, event `payment.received`, lalu HTTP 503 setelah envelope pembayaran lolos. Langkah downstream yang gagal belum dikonfirmasi. Probe sintetis unsigned `test_event` mengembalikan HTTP 200. Bentuk event live yang tercatat berbeda dari probe yang dijelaskan OpenAPI; jangan menjadikan `payment.received` sebagai probe tanpa verifikasi. Fixture lokal menyalin seluruh struktur contoh Postman, menyintetiskan nilai identitas dan referensi, serta memverifikasi bahwa nominal penjual Rp72.000 dipakai untuk signature, terpisah dari Rp75.000 di Order API sintetis.

**Pending live verification:** Payment proof aktual untuk pesanan dengan Block ID yang cocok, dukungan pesanan aktual dengan Block ID kosong setelah identitasnya terbukti, kecocokan email pembeli, refund/revocation operasional, serta akses pembeli tanpa Cloudflare Access. Alur refund tetap memakai withdrawal operator sampai kontrak event refund dikonfirmasi.
