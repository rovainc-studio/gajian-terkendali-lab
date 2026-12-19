# GT2 · Acceptance satu pembeli baru

Gunakan Customer Alpha pada deployment `3eb98a39` dengan build `66bbaa3`. Targetnya satu pembeli, satu pesanan dan satu sesi pemulihan pada perangkat yang sama. Owner menetapkan peserta dan keputusan peluncuran. Operator mengumpulkan bukti merchant. Pembeli menjalankan langkah yang sama dengan pemakaian biasa. [Checklist keputusan](GT2_FINAL_LAUNCH_CHECKLIST.md) · [Bukti yang sudah tersedia](GT2_COMMERCIAL_RELEASE_READINESS.md)

## Sebelum mulai

- Pilih satu peserta tanpa entitlement GT2, di luar akun operator dan daftar penguji OAuth. Gunakan Gmail atau Google Workspace terverifikasi yang bisa diakses peserta dan punya alamat yang sama persis dengan email checkout. Gunakan browser normal dengan akun yang benar agar sesi dapat diperiksa lagi setelah kedaluwarsa.
- Operator mengonfirmasi penawaran dan tautan ketentuan yang sudah disetujui, cara membatasi akses ke satu undangan, status trigger pada **Eksekusi**, dan sisa kuota melalui dashboard existing. Pakai catatan yang masih berlaku. Jika sisa MailApp belum diketahui, operator dapat menjalankan fungsi baca-saja `gt2CheckMailQuota` dari akun merchant existing. Checkout publik tetap tertutup dan mode acceptance Apps Script tetap nonaktif.
- Pakai satu order sah pembeli baru yang tersedia jika alur otomatis dan pengiriman untuk order itu masih bisa dibuktikan. Jika belum ada, acceptance menjadi bagian dari satu pembelian nyata lewat jalur undangan yang sudah tersedia setelah keputusan owner. Jangan membuat checkout khusus uji atau mengulang voucher yang sudah lulus. Jika jalur undangan tidak tersedia, tahan acceptance sampai ada jalur yang bisa dibatasi. Kode complimentary dan fixture tidak membuktikan jalur pembelian.
- Serah terima dokumentasi ini berhenti sebelum transaksi produksi. Bukti teknis dapat dikumpulkan operator dari akun yang sudah berwenang melalui akses baca-saja. Pemenuhan pesanan yang sah berjalan melalui otomasi existing.

## Satu alur

1. **Pesanan dan bukti bayar.** Pembeli mengikuti undangan untuk satu unit GT2 dan memastikan email serta total di Lynk. Operator mencocokkan detail merchant **PAID**, produk, nominal setelah diskon, dan alamat dari order tersebut. Cek **Webhook History** untuk referensi yang sama. Jika body tersedia, gunakan `result: verified` sebagai petunjuk dan konfirmasi satu payment proof untuk order itu melalui D1 baca-saja. HTTP 200 sendiri belum cukup.
2. **Pengiriman.** Tunggu trigger normal dan minta pembeli cek Inbox dan Spam. Pengiriman diperiksa kira-kira setiap 10 menit. Jika email belum diterima setelah dua jadwal normal, buka kasus dan periksa notifikasi, proof, penerbitan dan **Terkirim**. Untuk hasil `reserved` atau belum pasti, tahan resend. Lulus jika ada satu penerbitan dan satu email aktivasi di Terkirim untuk order yang sama serta email diterima peserta. [Pemulihan kode](owner/ACTIVATION_RECOVERY.md)
3. **Aktivasi dan pengikatan.** Peserta membuka [Customer Alpha](https://gt2-customer-alpha.pages.dev/) dari email atau receipt Lynk, memasukkan kode yang masih berlaku, lalu memilih **Lanjutkan dengan Google** dengan email checkout. Selesaikan consent Google dan setup pertama dengan data fiktif milik peserta. Lulus jika Ringkasan tampil tanpa Cloudflare Access, jurnal dibuat sekali dan hanya dimiliki peserta di Drive, dan operator melihat satu entitlement `paid` terikat untuk order yang sama. Cukup cek Ringkasan dan jurnal dari akun peserta. Bukti sebelumnya sudah mencakup penolakan akun pembanding, simpan transaksi dan pintasan. [Panduan pembeli](GT2_EARLY_ACCESS_BUYER.md)
4. **Pemulihan setelah sesi habis.** Catat WIB saat aktivasi selesai. Biarkan sesi habis secara alami dan buka kembali URL kanonis pada browser yang sama lewat muat ulang. Sesi aplikasi pada build ini berlaku 30 menit sejak diterbitkan. Jangan logout, membersihkan cookie, mengubah jam perangkat, atau mencabut izin untuk mempercepat. Setelah layar masuk tampil, pilih **Lanjutkan dengan Google** atau **Hubungkan ulang Google** sesuai layar, dengan akun yang sama dan tanpa mengisi kode baru. Selesaikan consent bila muncul. Lulus jika Ringkasan menunjukkan jurnal dan saldo awal yang sama tanpa Cloudflare Access atau onboarding baru. Bila belum kembali, catat langkah dan pesan yang disamarkan, lalu hentikan sebelum membuat jurnal lain. [Durasi sesi pada source](../engineering/hosted-auth/security.ts) · [Callback dan cek entitlement](../engineering/hosted-auth/customer-worker.ts)

## Bukti minimum operator

Gunakan detail merchant, riwayat webhook, Terkirim, laporan pembeli dan pembacaan D1 pada database Production yang dipetakan oleh `GT2_AUTH_DB`. Operator dapat memakai bagian baca-saja pada [runbook pembayaran](GT2_LYNK_WEBHOOK_CONTRACT.md#acceptance-satu-pesanan-berbayar) untuk menghitung `ORDER_HASH` secara privat. Langkah tulis dan setup historis di runbook tersebut bukan bagian acceptance ini.

```sql
SELECT
  (SELECT count(*) FROM gt2_lynk_payments WHERE id = 'ORDER_HASH') AS proof_count,
  (SELECT count(*) FROM gt2_lynk_issuance WHERE id = 'ORDER_HASH') AS issuance_count,
  (SELECT count(*) FROM gt2_orders WHERE id = 'ORDER_HASH') AS order_count,
  (SELECT count(*) FROM gt2_orders WHERE id = 'ORDER_HASH'
    AND status = 'paid' AND identity IS NOT NULL AND identity <> '') AS bound_paid_count;
```

Setelah aktivasi, harapkan empat hitungan masing-masing `1`. Simpan referensi order lengkap dan rekonsiliasi alamat hanya di catatan merchant privat. Untuk rekam keputusan, cukup pakai nomor kasus, waktu WIB, perangkat/browser, empat hitungan, jumlah email, hasil aktivasi, hasil pemulihan, serta nama operator. Kode, isi jurnal dan tautan workbook tetap privat.

Jika hasil tidak jelas, tahan undangan berikutnya, catat tahap terakhir yang terbukti, dan selesaikan kasus lewat [SOP dukungan](owner/CUSTOMER_SUPPORT.md). Jika fallback manual diperlukan untuk membantu pembeli, tandai bahwa pengiriman otomatis belum lulus. Lanjutkan dari bagian yang belum terbukti saat akar masalah sudah ditangani. Jangan meminta pembeli membeli ulang untuk verifikasi.
