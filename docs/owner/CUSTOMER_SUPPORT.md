# SOP dukungan pelanggan GT2

Pakai balasan email aktivasi atau kanal privat merchant di Lynk. Minta hanya referensi order, waktu kejadian, perangkat/browser, dan pesan kesalahan yang telah dikaburkan. Jangan minta kode aktivasi, password, OTP, tautan spreadsheet, tangkapan layar transaksi, atau isi jurnal.

1. Buat nomor kasus di catatan merchant privat. Cocokkan referensi dan alamat melalui detail order Lynk, terutama jika pembeli menghubungi dari alamat berbeda.
2. Bedakan keluhan aktivasi, login, dan simpan data. Cek [playbook gejala](INCIDENT_PLAYBOOK.md) sebelum menjanjikan pengiriman, aktivasi, atau pemulihan.
3. Untuk order yang perlu ditindak, ikuti [pemulihan kode](ACTIVATION_RECOVERY.md). Jika banyak pembeli terpengaruh, hubungi operator rilis lebih dulu.
4. Tutup kasus saat hasil yang relevan jelas. Contohnya email ditemukan, akun yang cocok berhasil masuk, atau status transaksi sudah terverifikasi. Bila masih menunggu provider, beri pembaruan status dan waktu cek berikutnya sesuai kasus.

## Operasi untuk lima pembeli pertama

- Sebelum membuka slot, operator mengecek rekonsiliasi kasus terakhir, status trigger, sisa kuota dan siapa yang menangani balasan. Mulai dari satu undangan. Catat jumlah slot yang sudah terpakai, termasuk peserta acceptance dengan pesanan nyata. [Pemeriksaan harian](DAILY_OPERATIONS.md) · [Keputusan owner](../GT2_FINAL_LAUNCH_CHECKLIST.md)
- Jika dua jadwal normal berlalu tanpa email, telusuri satu order dari detail `PAID` dan **Webhook History** ke payment proof, issuance, **Terkirim**, dan konfirmasi pembeli. Bila status `reserved` atau hasil kirim belum pasti, rekonsiliasi sebelum resend. Tahan undangan berikutnya jika kanal aktivasi sedang gagal, ada risiko pengiriman ganda atau salah penerima, atau kuota tak cukup.
- Bila sesi habis, arahkan pembeli untuk masuk kembali dari Customer Alpha dengan akun yang sama dan cek Ringkasan. Jika onboarding tampil untuk jurnal existing, minta pembeli berhenti sebelum membuat jurnal lagi dan eskalasikan ke operator.
- Refund mengikuti ketentuan merchant dan diverifikasi dari detail pesanan. Operator berwenang menangani withdrawal melalui runbook. Catat konfirmasi dana dan revokasi sebagai hasil terpisah. File Drive tetap milik pembeli. [Runbook pencabutan](../GT2_COMMERCIAL_AUTH_SESSION.md#penerbitan-dan-pencabutan-kode)

## Template jawaban

Ganti teks dalam kurung siku. Kirim template sesuai hasil pemeriksaan kasus.

### Pembayaran berhasil, kode belum diterima

> Halo, kami sedang mencocokkan pesanan [referensi tersamarkan] dengan catatan pembayaran dan pengiriman GT2. Mohon cek Inbox dan Spam di email yang dipakai saat checkout. Kami akan memberi kabar lagi pada [waktu WIB]. Mohon simpan kode aktivasi dan OTP untuk Anda sendiri.

### Email masuk Spam

> Halo, jika email aktivasi yang Anda temukan berasal dari Gajian Terkendali dan mengarah ke gt2-customer-alpha.pages.dev, pilih **Bukan spam**. Gunakan kode dari email itu bila masih berlaku. Bila pengirim atau tautannya berbeda, beri tahu kami sebelum membukanya.

### Kode kedaluwarsa atau tidak valid

> Halo, pastikan kode disalin utuh dari email aktivasi dan GT2 dibuka di gt2-customer-alpha.pages.dev. Jika waktu berlaku sudah lewat, kami akan memeriksa apakah kode bisa diterbitkan ulang untuk email pesanan. Bila sebelumnya sudah berhasil mengaktifkan, coba masuk lagi dengan akun Google yang sama.

### Akun Google tidak sesuai

> Halo, pada pemilih akun Google, pilih akun dengan alamat yang persis sama dengan email pesanan. Jika Anda tidak bisa masuk ke akun tersebut atau pesan kesalahan tetap muncul, balas dengan waktu percobaan, perangkat, dan pesan kesalahan tanpa menyertakan password, OTP, atau kode aktivasi.

### Pengiriman tertunda atau hasilnya belum pasti

> Halo, pengiriman aktivasi untuk [referensi tersamarkan] masih kami periksa. Kami akan mencocokkan riwayat kirim sebelum melakukan pengiriman ulang. Anda tidak perlu membeli ulang. Kami akan memberi kabar lagi pada [waktu WIB].

### Simpan atau sinkronisasi tertunda

> Halo, biarkan tab GT2 yang digunakan tetap terbuka. Setelah koneksi kembali, pilih **Periksa ulang simpan** jika tombolnya tersedia, lalu cek Riwayat. Tunggu statusnya jelas sebelum mencatat transaksi yang sama. Bila status tetap tertunda, beri tahu waktu, perangkat dan pesan yang muncul tanpa mengirim isi jurnal.

### Jurnal Google Sheets belum ditemukan

> Halo, pilih akun Google yang dipakai saat menyiapkan jurnal dan gunakan **Hubungkan ulang Google** bila diminta. Jika GT2 masih belum menemukan jurnal, hentikan penyiapan jurnal baru dan beri tahu pesan yang muncul. Spreadsheet tetap berada di Drive Anda.
