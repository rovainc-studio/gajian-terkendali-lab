# Playbook gangguan GT2

Mulai dari satu laporan. Catat waktu WIB, gejala, dan apakah ada kasus lain. Simpan referensi lengkap di catatan merchant privat. Untuk gangguan banyak pembeli, dugaan kebocoran, atau transaksi dengan hasil tidak pasti, hentikan percobaan yang dapat mengubah keadaan dan hubungi operator teknis.

## Pembayaran berhasil, email aktivasi belum diterima

- **Gejala dan lokasi.** Lynk menunjukkan pembayaran berhasil, tetapi pelanggan belum melihat email. Lihat detail pesanan dan **Webhook History** di Lynk, **Eksekusi** Apps Script, Gmail merchant **Terkirim**, dan proof D1 bila perlu.
- **Diagnosis.** Cocokkan satu TRX, penerima terverifikasi, proof, status issuance dan hak akses. `awaiting-proof` berarti issuer belum menemukan proof. `held` berarti penerbitan ditahan dan perlu pemeriksaan. `reserved` berarti percobaan kirim dicatat, tetapi hasil perlu dibuktikan. Periksa jendela trigger, cutoff, dan kuota.
- **Tindakan aman.** Minta pelanggan cek Spam. Jika order masih layak diproses otomatis, periksa hasil eksekusi berikutnya. Pakai [pemulihan kode](ACTIVATION_RECOVERY.md) bila alur otomatis tertahan.
- **Berhenti dan eskalasi.** Tahan penerbitan bila proof tidak ada, penerima berbeda, status terminal, atau hasil kirim belum jelas. Eskalasi proof ke operator/Lynk dan pengiriman ke operator merchant. Pengiriman otomatis dan jalur manual pertama **teruji aktual**.

## Email masuk spam

- **Gejala dan lokasi.** Pesan tampak di **Spam** akun pembeli. Pada Gmail merchant, lihat **Terkirim** untuk order itu.
- **Diagnosis.** Cocokkan waktu, penerima dan nama pengirim **Gajian Terkendali**. Gunakan tautan resmi Customer Alpha dari panduan pembeli. Jika Terkirim ada tetapi lokasi pesan pembeli belum diketahui, periksa bounce bila ada dan jangan mengasumsikan pesan masuk inbox.
- **Tindakan aman.** Jika pesan sah, minta pembeli tandai **Bukan spam** dan gunakan kode yang masih berlaku.
- **Berhenti dan eskalasi.** Bila tautan atau pengirim menyimpang, hentikan dan eskalasi sebagai dugaan phishing. Bila berulang pada banyak pembeli, laporkan waktu dan pola ke operator merchant. Spam pernah terjadi **aktual**. Preview merchant lulus SPF, DKIM, dan DMARC. Jaminan masuk inbox pembeli **belum tersedia**.

## Kode kedaluwarsa atau tidak valid

- **Gejala dan lokasi.** Aplikasi menolak kode atau waktu kedaluwarsa WIB pada email sudah lewat. Lihat email pembeli, halaman aktivasi Customer Alpha, detail order, serta D1 melalui operator.
- **Diagnosis.** Periksa origin, apakah kode tersalin utuh, email checkout, expiry serta status issuance dan entitlement. Jika order sudah terikat, pelanggan mencoba login dengan akun yang sama.
- **Tindakan aman.** Bila kode masih berlaku, salin ulang dari email resmi. Untuk kode kedaluwarsa yang belum terikat, gunakan langkah `resend` pada [pemulihan kode](ACTIVATION_RECOVERY.md).
- **Berhenti dan eskalasi.** Stop bila proof kosong, order terminal, penerima berbeda, SQL tidak memberi konfirmasi atau hasil pengiriman tidak jelas. Operator menangani resend. Perilaku expiry dan idempotensi resend **teruji fixture**.

## Akun Google tidak sesuai

- **Gejala dan lokasi.** Aktivasi ditolak setelah pemilihan akun, atau jurnal lama tidak ditemukan. Periksa pemilih akun Google pada Customer Alpha dan email order yang diperiksa merchant.
- **Diagnosis.** Minta pelanggan memastikan sendiri alamat yang ditampilkan di pemilih akun. Untuk pelanggan lama, gunakan akun pembelian yang sudah terikat. Email kontak baru tidak menggantikan identitas Google yang terikat.
- **Tindakan aman.** Pilih akun yang cocok di **Lanjutkan dengan Google**, **Pilih akun Google**, atau **Hubungkan ulang Google**, sesuai yang tampil.
- **Berhenti dan eskalasi.** Bila akses akun Google lama hilang, arahkan ke pemulihan akun Google. Bila akun sudah cocok dan tetap ditolak, eskalasi ke operator dengan waktu dan pesan error. Jangan buat jurnal baru untuk menggantikan jurnal lama. Pengikatan akun **teruji aktual**. Pemindahan entitlement antar akun **belum tersedia**.

## Trigger Apps Script gagal atau tidak berjalan

- **Gejala dan lokasi.** Eksekusi gagal, beberapa jadwal terlewat, atau antrean tidak bergerak. Buka proyek merchant → **Pemicu**, **Eksekusi**, dan bila perlu **Setelan Project** di layar privat.
- **Diagnosis.** Periksa satu trigger `gt2FulfillNewOrders` pada `Head` setiap 10 menit, akun pemilik, serta error atau peringatan terbaru. Nilai `GT2_FULFILLMENT_ENABLED` dan cutoff menentukan kelayakan. Dari Editor, `gt2CheckGmailReadOnly`, `gt2CheckMailQuota`, dan `gt2ProbeIssuer` membedakan Gmail, kuota, dan issuer tanpa pengiriman.
- **Tindakan aman.** Untuk kendala sementara tunggu jadwal berikutnya. Gunakan [pemulihan trigger](RECOVERY_AND_ROLLBACK.md#memulihkan-trigger) untuk trigger yang hilang atau consent yang dicabut. Jalankan fallback hanya setelah bukti per order lengkap.
- **Berhenti dan eskalasi.** Jika ada trigger ganda, akun pemilik salah, atau eksekusi aktif dan hasilnya tidak pasti, hentikan tindakan manual dan hubungi operator. Jadwal dan probe **teruji aktual**. Latihan berhenti dan pulih end-to-end pada konfigurasi produksi terakhir **belum diuji dalam sprint ini**.

## Kuota Google habis

- **Gejala dan lokasi.** Apps Script mencatat batas runtime/URL Fetch atau MailApp menunjukkan nol penerima. Kasus simpan/login dapat menampilkan error Google lain. Lihat **Eksekusi** dan `gt2CheckMailQuota` atau **APIs & Services** di Google Cloud untuk Drive/Sheets.
- **Diagnosis.** Identifikasi layanan dan jendela yang terkena. Nol penerima MailApp dapat membuat trigger berhenti tanpa error. HTTP 403/429 perlu pesan/provider yang sesuai sebelum disimpulkan sebagai kuota.
- **Tindakan aman.** Tunggu jendela reset provider dan cek kembali. Pertahankan transaksi pending dan jangan melakukan retry beruntun. Setelah pulih, cek order yang sudah melampaui jendela otomatis 24 jam dan gunakan fallback terverifikasi jika dibutuhkan.
- **Berhenti dan eskalasi.** Jangan memindahkan pengiriman ke akun lain atau memilih paket berbayar sebagai langkah darurat. Eskalasi kuota berulang atau order berumur panjang ke operator. Pemeriksaan sisa MailApp **teruji aktual**. Skenario menghabiskan kuota produksi secara sengaja **belum diuji**. [Referensi kuota](INFRASTRUCTURE_DIRECTORY.md#kuota-dan-biaya)

## Kredensial atau service token bermasalah

- **Gejala dan lokasi.** `gt2ProbeIssuer` gagal, issuer memberi 401/403, atau verifikasi Order API berhenti. Lihat **Eksekusi**, Properti Skrip privat, Cloudflare Access → **Service Tokens**, binding/secret Pages Production dan riwayat Lynk.
- **Diagnosis.** Cek layanan yang menjawab, masa berlaku token dan cakupan path, serta keberadaan nama properti. Probe memerlukan dua lapis autentikasi. Kode status saja belum membuktikan sisi yang menolak. Pisahkan token Access/issuer dari kredensial Order API dan Merchant Key webhook.
- **Tindakan aman.** Simpan hanya status, waktu, dan nama komponen. Bila konfigurasi perlu diperbaiki, serahkan pemulihan pasangan kredensial existing ke operator berwenang. Untuk dugaan bocor segera libatkan owner dan ikuti [kontainmen](RECOVERY_AND_ROLLBACK.md#menjeda-pengiriman-otomatis).
- **Berhenti dan eskalasi.** Jangan berbagi nilai secret, menguji dengan mengendurkan Access, atau merotasi tanpa otorisasi terpisah. Probe **teruji aktual**. Pemulihan dari pencabutan token pada konfigurasi pascarilis **belum diuji dalam sprint ini**.

## Webhook gagal atau payment proof belum ada

- **Gejala dan lokasi.** Webhook History menampilkan gagal atau `ignored`, atau order `PAID` belum punya proof di D1. Periksa order merchant yang sama, URL tersimpan, event `payment.received`, dan deployment/kuota Cloudflare.
- **Diagnosis.** HTTP 200 saja belum cukup. Cocokkan `result: verified` bila terlihat dan periksa D1 dengan kueri baca-saja. Operator memeriksa API status, produk, nominal dan pencocokan referensi. Jika 429/503 muncul, catat apakah beberapa order terdampak dan cek kapasitas Cloudflare serta binding.
- **Tindakan aman.** Setelah penyebab ditangani dan order memenuhi kontrak, gunakan **Webhook History → Resend** untuk event asli yang sama bila tombol tersedia. Cek kembali proof tepat satu kali. Bila pilihan Resend tidak tersedia, minta Lynk mengirim ulang delivery resmi bertanda tangan.
- **Berhenti dan eskalasi.** Bila proof tetap kosong atau identitas, nominal, atau signature belum dapat diverifikasi, tahan penerbitan. Jangan membuat proof lewat SQL atau memakai **Test URL** sebagai pembayaran. Jalur webhook asli **teruji aktual**. Ketersediaan resend live bergantung pada riwayat merchant. [Kontrak webhook](../GT2_LYNK_WEBHOOK_CONTRACT.md)

## Sinkronisasi transaksi gagal

- **Gejala dan lokasi.** **Simpan tertunda**, saldo belum berubah, atau jaringan terputus saat menyimpan. Lihat status di GT2 dan **Riwayat** pada tab asal.
- **Diagnosis.** Catat waktu dan apakah koneksi atau sesi terputus. Pending berarti status commit belum jelas. Cek Riwayat setelah aplikasi selesai memeriksa, tanpa mengirim ulang transaksi lewat formulir **Catat**.
- **Tindakan aman.** Biarkan tab dan data browser tetap ada. Pulihkan koneksi, pilih **Periksa ulang simpan** bila tersedia dan tunggu hasil. Jika sesi minta disambungkan, gunakan akun yang sama. Lanjutkan setelah status dan Riwayat jelas.
- **Berhenti dan eskalasi.** Jika masih pending, konflik, atau hasil berbeda antar perangkat, hentikan pencatatan terkait dan laporkan pesan error yang disamarkan. Jangan edit sel, hapus data browser, atau impor arsip untuk mengejar status. Mekanisme baca balik **teruji fixture**. [Panduan pemulihan simpan](../GT2_MVP_USER_GUIDE.md)

## Google Sheets tidak dapat diakses

- **Gejala dan lokasi.** Workbook lama tidak muncul, Drive minta akses, atau GT2 menolak akses. Pelanggan memeriksa Drive dengan akun yang biasa dipakai. Jika masih muncul di GT2, temukan **Pengaturan → Penyimpanan pribadi → Buka penyimpanan data**.
- **Diagnosis.** Bedakan salah akun, izin Google, gangguan provider, dan jurnal yang tidak ditemukan. Workbook harus tetap milik akun pembeli dan privat. D1 berisi data operasional, bukan isi jurnal.
- **Tindakan aman.** Gunakan **Hubungkan ulang Google** satu kali dengan akun yang sesuai. Jika izin dicabut, ikuti prompt Google resmi pada aplikasi. Pelanggan sendiri memeriksa keberadaan file di Drive tanpa membuka akses ke pihak lain.
- **Berhenti dan eskalasi.** Jika file hilang, ada beberapa hasil, kepemilikan berubah atau data berbeda, jangan buat jurnal pengganti dan jangan ubah izin atau sel. Libatkan operator untuk panduan baca-saja dan dukungan Google jika perlu. Jalur onboarding dan workbook privat **teruji aktual**. Restore mandiri dari arsip **belum tersedia**. [Panduan pembeli](../GT2_EARLY_ACCESS_BUYER.md)

## Deployment bermasalah

- **Gejala dan lokasi.** Aplikasi gagal untuk beberapa pengguna atau deployment aktif berbeda dari yang disetujui. Lihat **Deployments** Customer Alpha, status Cloudflare dan log relevan.
- **Diagnosis.** Catat ID/commit aktif, perubahan terakhir, binding **Production**, dan waktu gejala. Periksa apakah masalah berasal dari kuota, Access, Lynk atau Google sebelum memilih rollback.
- **Tindakan aman.** Ikuti [pemulihan dan rollback](RECOVERY_AND_ROLLBACK.md). Untuk masalah yang terbatas pada email, evaluasi jeda fulfillment dan fallback manual lebih dulu.
- **Berhenti dan eskalasi.** Bila predecessor, binding, atau kompatibilitas data tidak dapat dipastikan, tahan rollback dan hubungi operator rilis. Target rollback sudah diverifikasi tersedia. Rollback dari versi aktif ke baseline lama **tidak dijalankan pada sprint ini**.

## Langganan ChatGPT atau Codex berakhir

- **Gejala dan lokasi.** Chat/agen penyusun tidak tersedia. Buka repo GitHub, direktori dashboard dan akun penyedia milik owner.
- **Diagnosis.** Periksa apakah deployment, trigger, pembayaran dan email tetap berjalan melalui [pemeriksaan harian](DAILY_OPERATIONS.md). Apps Script menjalankan fulfillment dengan identitas merchant.
- **Tindakan aman.** Gunakan [serah terima maintenance](MAINTENANCE_HANDOVER.md) dan paket bukti tersanitasi untuk developer atau AI lain.
- **Berhenti dan eskalasi.** Jika akses akun owner hilang, pulihkan akun lewat provider. Bila langkah membutuhkan secret atau perubahan produksi, libatkan operator berwenang. Trigger tanpa tindakan Codex **teruji aktual**. Serah terima lengkap ke developer baru **belum diuji dalam sprint ini**.
