# Inventaris tautan GT2

Rujukan untuk Sprint 05 Paket A+B. Alamat yang tercatat dalam repo tidak menjamin layanan sedang tersedia. Tidak ada login, pengiriman order atau pemeriksaan akun privat dalam audit ini.

| Tujuan | Alamat dan navigasi | Dasar verifikasi |
| --- | --- | --- |
| Aplikasi pelanggan | [GT2 Customer Alpha](https://gt2-customer-alpha.pages.dev/) | [Panduan pelanggan](../GT2_EARLY_ACCESS_BUYER.md) dan [checkpoint](../GT2_RELEASE_CRITICAL_PATH.md) |
| Merchant | [Lynk](https://lynk.id/) → dashboard → pesanan, Webhook History | [Direktori](INFRASTRUCTURE_DIRECTORY.md) |
| Pages | [Cloudflare](https://dash.cloudflare.com/) → Workers & Pages → gt2-customer-alpha → Deployments | Direktori dan runbook rollback |
| D1 | [Cloudflare](https://dash.cloudflare.com/) → Storage & databases → D1 → database dari binding GT2_AUTH_DB | Direktori dan SOP pemulihan |
| Zero Trust | [Cloudflare One](https://one.dash.cloudflare.com/) → Access → Applications → GT2 Customer Alpha - Production | Direktori |
| Fulfillment | [Apps Script](https://script.google.com/home) → GT2 Fulfillment — Merchant → Editor, Pemicu atau Eksekusi | [Runbook](../GT2_LYNK_APPS_SCRIPT_FULFILLMENT.md) dan direktori |
| OAuth | [Google Cloud](https://console.cloud.google.com/) → proyek GT2 → Google Auth Platform → Clients, Audience, Branding | Direktori |
| Gmail | [Gmail](https://mail.google.com/) → akun merchant → Inbox, Spam, Terkirim | [Operasi harian](DAILY_OPERATIONS.md) |
| Kode dan rilis | [Repository](https://github.com/rovainc-studio/gajian-terkendali-lab) → main → [PR #146](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/146) | Repo dan PR terbaca. Merge c12bb0c, aplikasi 598246d |
| Bantuan | Balas email aktivasi atau hubungi merchant di kanal pembelian | [SOP dukungan](CUSTOMER_SUPPORT.md) dan panduan pelanggan |

Pemeriksaan HTTP HEAD anonim dari lingkungan audit mendapat 200 untuk dash.cloudflare.com dan 302 untuk console.cloud.google.com. URL lainnya selain GitHub tidak memberi respons origin yang dapat dinilai dari jaringan ini. Proxy menolak koneksi ke aplikasi. Ini tidak membuktikan gangguan pelanggan.

## Alamat yang belum terverifikasi

1. **Etalase dan checkout langsung** — owner membuka profil Lynk dan produk GT2, memeriksa status publik, nama, harga dan ketentuan. Salin URL publik dari tombol bagikan. Jangan mengaktifkan checkout untuk pemeriksaan.
2. **Informasi publik, kebijakan privasi dan syarat penggunaan GT2** — periksa Google Auth Platform → Branding → App domain dan penawaran merchant. Cocokkan versi yang telah disetujui owner. Draf komersial dan ketentuan platform Lynk tidak menggantikan kebijakan GT2.
3. **Dashboard khusus akun** — ID akun Pages/D1/Zero Trust, project Apps Script beserta pemicu dan eksekusi, proyek OAuth dan sesi Gmail merchant belum diverifikasi. Gunakan pintu utama dan navigasi di atas. Simpan bookmark privat tanpa parameter sesi.

Sebelum menerbitkan panduan pelanggan, uji halaman publik dalam browser tanpa login dan perbarui kedua HTML serta tabel ini. Catat tanggal, pemeriksa dan hasil. Jangan menempelkan URL admin ke dokumen pelanggan.

## Audit serah terima

README dan HANDOVER sekarang mengarahkan ke checkpoint Sprint 05. Catatan Sprint 04 dipertahankan sebagai bukti historis. Direktori owner, checklist harian, rollback dan maintenance memakai referensi baru. SOP pemulihan, dukungan dan insiden tetap menjadi rujukan detail. Checklist peluncuran dan laporan komersial memisahkan keputusan penjualan dari merge. Panduan pembeli merujuk ke HTML publik terpisah.

Kedua HTML dibuka lokal di WebKitGTK tanpa backend. Chromium terkelola memblokir navigasi file langsung sehingga pemeriksaan responsif memakai isi HTML yang dimuat luring pada lebar 320, 390 dan 1280 piksel. Kedua tema, logo tertanam, jangkar dan batas lebar lulus. Tautan keluar panduan pelanggan hanya aplikasi resmi.
