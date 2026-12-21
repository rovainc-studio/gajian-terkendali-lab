# Pemeriksaan harian GT2

Lakukan pemeriksaan singkat dari akun owner dan akun Google merchant yang biasa dipakai. Langkah di bawah cukup untuk hari biasa dan tidak memerlukan checkout uji.

| Urutan | Di mana | Normal | Jika berbeda |
| --- | --- | --- | --- |
| 1 | Cloudflare → Workers & Pages → `gt2-customer-alpha` → Deployments | Production menunjuk ke versi yang disetujui. Cocokkan laporan Sprint 05 `454fe4e7` / `598246d` dengan [checkpoint](../GT2_RELEASE_CRITICAL_PATH.md) dan bukti aktual. | Catat ID dan waktu deployment, lalu buka [pemulihan](RECOVERY_AND_ROLLBACK.md). |
| 2 | Apps Script → **GT2 Fulfillment — Merchant** → **Pemicu** dan **Eksekusi** | Satu pemicu `gt2FulfillNewOrders` tiap 10 menit. Eksekusi terakhir selesai dan tidak ada pola error atau peringatan antrean. Jadwal bisa bergeser. | Periksa beberapa eksekusi terakhir dan buka [playbook](INCIDENT_PLAYBOOK.md#trigger-apps-script-gagal-atau-tidak-berjalan). |
| 3 | Lynk merchant → detail pesanan dan **Webhook History** | Pesanan yang dilaporkan pelanggan muncul dengan referensi yang sama dan status yang sesuai. Untuk `payment.received`, jika body terlihat, `result: verified` menandakan verifikasi. | Cocokkan satu order terlebih dulu. HTTP 200 atau email notifikasi saja belum membuktikan payment proof D1. |
| 4 | Gmail merchant → Inbox, Spam, dan Terkirim | Notifikasi merchant dan rekam kirim sesuai order yang sedang ditangani. Hari tanpa order bisa tidak punya email aktivasi. | Jika notifikasi asli masuk Spam, cek sumber dan order. Pencarian otomatis tidak menyertakan Spam secara default. Untuk keluhan satu order, ikuti [pemulihan kode](ACTIVATION_RECOVERY.md). |
| 5 | Cloudflare usage dan Apps Script **Eksekusi** | Tidak ada indikasi batas layanan atau error berulang. | Untuk dugaan kuota MailApp, pilih `gt2CheckMailQuota` di editor merchant dan klik **Run/Jalankan**. Baca angka di log eksekusi. Fungsi ini hanya memeriksa kuota. |

Status **Selesai** pada Apps Script menunjukkan eksekusinya berakhir. Fungsi bisa berhenti dini karena kuota, konfigurasi, atau karena belum ada order yang siap. Untuk kasus pelanggan, telusuri bukti order dan Terkirim secara terpisah. Cek Spam akun pembeli tetap penting walaupun pesan terlihat di Terkirim merchant.

Catat WIB, komponen, status, kategori keluhan, tindakan, dan waktu cek berikutnya. Simpan referensi order lengkap hanya di catatan merchant privat. Untuk catatan tim atau GitHub, gunakan nomor kasus internal dan pesan yang sudah disamarkan.

**Bukti:** eksekusi terjadwal, pengiriman acceptance, dan pemeriksaan sisa kuota MailApp teruji aktual. Pemantauan di panduan ini dilakukan manual. [Bukti rollout](../GT2_LYNK_APPS_SCRIPT_FULFILLMENT.md) · [Batas dan lokasi dashboard](INFRASTRUCTURE_DIRECTORY.md)
