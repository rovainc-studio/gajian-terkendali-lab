# GT2 · Commercial Release Readiness Report

**17 Desember 2026 · Feature Freeze aktif.** Customer Alpha menjalankan Sprint 04 (`66bbaa3`). Rilis teknis lulus. Pembukaan checkout dan penjualan publik menunggu keputusan owner dan penyelesaian blocker di bawah. [Bukti deployment dan rollback](GT2_RELEASE_CRITICAL_PATH.md#gt2-sprint-04--feature-freeze)

## Perjalanan pembeli dan operasi

| Tahap | Alur yang tersedia | Bukti dan batas |
| --- | --- | --- |
| Penawaran dan pembelian | Pembeli memilih produk digital GT2 di Lynk.id dan memakai email yang juga merupakan akun Google. Receipt Lynk memberi tautan ke Customer Alpha. | Checkout voucher Rp0 dan tautan receipt sudah lulus Early Access. Harga tayang, metode bayar, biaya, dana bersih dan ketentuan untuk penawaran publik menunggu konfirmasi merchant. |
| Verifikasi pembayaran | Webhook bertanda tangan memicu verifikasi Order API. Worker memeriksa referensi, status `PAID`, identitas produk, dan nominal aktual. Jika `block_id` kosong, nama produk persis dari Order API terautentikasi dipakai sesuai kontrak. Jika ID tersedia tetapi berbeda, order ditolak. | Bukti pembayaran idempoten per order. Sentinel teknis Sprint 04 membuktikan endpoint aktif. Bukti order aktual berasal dari Early Access. |
| Lisensi dan distribusi | Notifikasi Lynk terautentikasi pada Gmail merchant dicocokkan dengan payment proof. Apps Script memanggil issuer terlindungi, lalu mengirim kode yang berlaku 24 jam ke email pembeli. Lisensi terikat ke satu order dan email. | Owner menerima email dan mencapai onboarding di iPhone. Kode datang melalui email GT2 karena receipt Lynk tidak mendukung kode dinamis. Cek Spam bila perlu. Fallback manual hanya untuk order terverifikasi, setelah riwayat kirim diperiksa. |
| Google dan penggunaan pertama | Buka Customer Alpha, masukkan kode, pilih akun Google yang sama, lalu siapkan jurnal pribadi di Drive. Sambutan, tur, panduan Catat, FAQ dan pintasan layar utama tersedia. | Identitas yang sesuai dan penolakan akun pembanding sudah dibuktikan. Sprint 03 lulus Safari fisik. Sprint 04 membuktikan penyimpanan dan pemulihan pada Google dummy, serta smoke publik anonim pada deployment aktif. |
| Penggunaan rutin dan dukungan | Catat sekali, tunggu konfirmasi, periksa Riwayat bila status tertunda, serta unduh rekap CSV atau arsip sesuai kebutuhan. Pembeli membalas email aktivasi atau memakai kanal merchant. | Jurnal pribadi menyiapkan buku lanjutan otomatis pada batas buku aktif. CSV mengikuti filter dan histori terverifikasi. Pemulihan mandiri dari file arsip belum tersedia. Tim dukungan meminta referensi order, waktu, perangkat dan pesan yang disamarkan. |
| Refund dan revokasi | Operator mencocokkan order dan mengonfirmasi refund melalui kanal merchant Lynk. Operator berwenang memakai withdrawal terlindungi untuk mencabut entitlement, memastikan hasilnya, lalu mencatat pengembalian dana dan revokasi secara terpisah. | Prosedur operator tersedia. Siklus refund uang aktual belum menjadi bukti penerimaan rilis ini. Pencabutan hak akses aplikasi tidak menghapus file Drive pembeli. |

[Panduan pembeli](GT2_EARLY_ACCESS_BUYER.md) · [Runbook pembayaran dan revokasi](GT2_COMMERCIAL_AUTH_SESSION.md) · [Fulfillment dan fallback](GT2_LYNK_APPS_SCRIPT_FULFILLMENT.md) · [SOP dukungan](owner/CUSTOMER_SUPPORT.md) · [Ketentuan Lynk.id](https://www.lynk.id/terms)

## Privasi dan distribusi data

Jurnal keuangan tetap di Drive pengguna. GT2 memakai izin per file Google `drive.file`; request baca dan tulis yang dibutuhkan aplikasi melalui transport GT2. Data operasional mencakup identitas akun, status sesi, referensi pesanan, payment proof, entitlement, dan status penerbitan. Gmail merchant memproses notifikasi dan email aktivasi. Dukungan menjaga order dan email secara privat serta tidak meminta password, OTP, kode aktivasi, tautan workbook, atau isi jurnal. [Ruang lingkup Google Drive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) · [Kebijakan data pengguna Google API](https://developers.google.com/terms/api-services-user-data-policy)

Sebelum penjualan publik, owner perlu menyetujui identitas pengelola, tujuan pemrosesan, layanan yang terlibat, masa simpan per jenis data, kontak privasi, dan cara pengguna meminta akses atau penghapusan data operator. Cocokkan pemberitahuan dengan konfigurasi aktual dan tinjau kewajiban pelindungan data, informasi transaksi dan penanganan keluhan sebelum publikasi. [UU Pelindungan Data Pribadi](https://peraturan.bpk.go.id/Details/229798/uu-no-27-tahun-2022) · [PP Perdagangan Melalui Sistem Elektronik](https://peraturan.bpk.go.id/Details/126143/pp-no-80-tahun-2019)

## Estimasi biaya dan kapasitas

| Komponen | Estimasi atau batas yang dipakai |
| --- | --- |
| Infrastruktur tambahan | **Rp0** pada cakupan Free dan infrastruktur yang dipakai saat ini. Dashboard preflight menunjukkan 9 dari 100.000 request Workers terpakai hari itu. Kuota akun bersama dan angka snapshot bukan kapasitas yang dijanjikan ke pembeli. |
| Cloudflare D1 dan Durable Objects | D1 Free memberi 5 juta baca dan 100.000 tulis baris per hari. Durable Objects Free memiliki kuota tersendiri, termasuk 100.000 request per hari. Pantau sisa kuota harian dan batas sementara 240 logout per hari. |
| Gmail dan Apps Script | Untuk akun konsumen, kuota yang dipublikasikan adalah 100 penerima email per hari dan 90 menit runtime trigger per hari. Hasil `getRemainingDailyQuota()` yang aktual perlu diperiksa sebelum gelombang penjualan. Satu email aktivasi memakai satu penerima. Resend dan penggunaan akun lain mengurangi jatah tersedia. |
| Lynk.id dan penanganan order | Biaya transaksi, pencairan, pajak yang berlaku, dan biaya refund mengikuti ketentuan merchant dan metode pembayaran. Verifikasi nilai dan pihak yang menanggungnya pada dashboard merchant. Tanpa angka merchant yang cocok, dana bersih dihitung sebagai harga dibayar dikurangi biaya yang dibebankan ke merchant dan penyesuaian refund. Waktu dukungan dan rekonsiliasi manual merupakan biaya operasional. |

[Workers Free](https://developers.cloudflare.com/workers/platform/limits/) · [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) · [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) · [Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas) · [Runbook kuota GT2](owner/INFRASTRUCTURE_DIRECTORY.md)

## Blocker sebelum penjualan publik

| Gate | Bukti penutupan yang diperlukan |
| --- | --- |
| Penawaran dan keputusan peluncuran | Owner menyetujui produk dan harga GT2 yang tampil, cakupan lisensi, kanal bantuan, ekspektasi pengiriman, metode pembayaran serta biaya merchant. Pembukaan checkout publik memerlukan otorisasi tersendiri. |
| Ketentuan pembeli, privasi dan refund | Tautan publik berbahasa Indonesia tersedia sebelum pembayaran. Owner menyetujui prosedur refund, konfirmasi dana, revokasi dan penanganan data. Operator menunjuk penanggung jawab dan memeriksa alur merchant tanpa mengklaim refund uang aktual sudah teruji. |
| Google untuk pembeli umum | Verifikasi Audience dan Branding pada konsol produksi serta tautan homepage dan privasi yang benar. Uji kesiapan pada akun dummy non-operator yang diotorisasi bila bukti konsol dan acceptance sebelumnya belum mencakup kondisi pembeli umum. |
| Akses ke atribusi pihak ketiga | Tautan produksi `/licenses/THIRD-PARTY.txt` saat postflight dialihkan ke Cloudflare Access meski file tersedia di ZIP. Sediakan dan verifikasi jalur atribusi yang dapat diakses pembeli sebelum peluncuran. Perubahan Access atau publikasi memerlukan otorisasi sesuai cakupannya. |
| Kesiapan penanganan volume | Tentukan ukuran gelombang berdasarkan kuota Workers, D1, Durable Objects, MailApp aktual dan kapasitas dukungan. Tetapkan ambang antrean, cara menghentikan promosi, dan operator yang dapat menjalankan fallback. |

## Backlog pascarilis

- Ukur startup, simpan, baca balik, refresh, dan pemulihan pada iPhone serta workbook beberapa ukuran sebelum mengoptimasi. Satu sampel Chrome dengan Google dummy mencatat simpan 4,994 detik dan pemulihan 12,990 detik.
- Pantau latensi antarperiode, dampak chunk JavaScript, penempatan email di Spam, antrean fulfillment, kuota bersama dan batas logout. Tinjau ulang setelah tersedia volume dan bukti kegagalan nyata.
- Kelola perbaikan pascarilis melalui PR terpisah dengan bukti, persetujuan scope dan persetujuan deployment sesuai kebutuhan. [Backlog #137](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/137)
