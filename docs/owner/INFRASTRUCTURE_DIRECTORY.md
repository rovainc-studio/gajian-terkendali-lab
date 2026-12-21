# Direktori infrastruktur GT2

Bookmark dashboard di browser owner. Buka akun yang sudah dipakai mengelola layanan. Identitas akun, nilai konfigurasi privat, dan akses pemulihan akun disimpan di tempat privat owner.

| Layanan | Lokasi dan yang dicari |
| --- | --- |
| Aplikasi pembeli | [Customer Alpha](https://gt2-customer-alpha.pages.dev/) untuk checkout Lynk yang sudah memiliki aktivasi. Cek [baseline Sprint 05](../GT2_RELEASE_CRITICAL_PATH.md) serta [inventaris](LINKS.md). |
| Pages dan Worker | [Cloudflare Dashboard](https://dash.cloudflare.com/) → Workers & Pages → `gt2-customer-alpha` → Deployments dan Settings → Bindings/Variables and Secrets, environment Production. Worker pembatas internal bernama `gt2-customer-admission`, dengan binding `GT2_ADMISSION` ke kelas `CustomerAdmission`. |
| D1 pelanggan | Cloudflare → D1 → database yang persis dipetakan oleh binding `GT2_AUTH_DB` pada Production Pages → Console untuk pemeriksaan baca-saja. Tabel operator `gt2_lynk_payments`, `gt2_lynk_issuance`, dan `gt2_orders`. |
| Cloudflare Access | [Zero Trust](https://one.dash.cloudflare.com/) → Access → Applications. Lihat **GT2 Customer Alpha - Production** dan proteksi alias/operator/private alpha. Untuk token mesin, cari **Service Tokens**. Token issuer berlaku pada path persis `/auth/lynk/fulfillment` bersama autentikasi aplikasi. |
| Lynk merchant | [Lynk.id](https://lynk.id/) → dashboard merchant → detail pesanan, **Webhook History**, **Settings → Integrations → Webhook**. Endpoint pembayaran `https://gt2-customer-alpha.pages.dev/auth/lynk/webhook`. |
| Gmail merchant | [Gmail](https://mail.google.com/) di akun merchant. Cari **Sales notification** dari `notification@lynk.id` dan periksa **Terkirim** untuk pengiriman aktivasi. |
| Apps Script | [Apps Script](https://script.google.com/home) → **GT2 Fulfillment — Merchant** → Editor, **Pemicu**, **Eksekusi**, **Setelan Project** → **Properti Skrip**. Akses properti hanya saat diperlukan melalui layar privat. |
| Google OAuth, Drive dan Sheets | [Google Cloud Console](https://console.cloud.google.com/) → proyek OAuth GT2 existing → Google Auth Platform atau APIs & Services → Google Drive API / Google Sheets API → Metrics/Quotas. Workbook pelanggan berada di [Drive](https://drive.google.com/) milik pelanggan dan akses diberikan melalui akun Google yang sesuai. |
| Kode dan histori | [Repository GT2](https://github.com/rovainc-studio/gajian-terkendali-lab) → `main`, [PR #136](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/136) dan [Issue #137](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/137). |

## Fungsi dan konfigurasi yang perlu dikenali

| Fungsi Apps Script | Kegunaan |
| --- | --- |
| `gt2FulfillNewOrders` | Satu trigger setiap 10 menit. Bisa memproses order dan mengirim email. |
| `gt2CheckMailQuota` | Membaca sisa penerima MailApp, tanpa pengiriman. |
| `gt2CheckGmailReadOnly` | Mengecek akses pencarian Gmail, tanpa memproses order. |
| `gt2ProbeIssuer` | Mengecek koneksi dan autentikasi ke issuer tanpa membaca email atau menulis D1. |
| `gt2FulfillAcceptance` | Fungsi acceptance satu order yang sudah diselesaikan. `GT2_ACCEPTANCE_ORDER_ID` tetap nonaktif untuk operasi harian. |
| `gt2SendOwnerSmoke` | Preview template yang benar-benar mengirim satu email uji ke owner. Gunakan hanya untuk uji yang diotorisasi. |

- Apps Script menyimpan `GT2_FULFILLMENT_ENABLED`, `GT2_FULFILLMENT_CUTOFF_MS`, `GT2_FULFILLMENT_TOKEN`, `GT2_ACCESS_CLIENT_ID`, dan `GT2_ACCESS_CLIENT_SECRET` di Properti Skrip privat. Pages tenant pelanggan punya pasangan `GT2_FULFILLMENT_TOKEN` dan konfigurasi merchant/cutoff sendiri. Cutoff Apps Script harus sama dengan atau lebih baru daripada cutoff Worker. [Runbook fulfillment](../GT2_LYNK_APPS_SCRIPT_FULFILLMENT.md) · [Source Apps Script](../../engineering/lynk-fulfillment-apps-script/Code.gs)
- Konfigurasi server Pages mencakup `GT2_LYNK_API_KEY`, `GT2_LYNK_MERCHANT_KEY`, `GT2_LYNK_BLOCK_ID`, `GT2_AUTH_KEY`, `GT2_ORDER_KEY` dan `GT2_GOOGLE_CLIENT_SECRET`. API Key, Merchant Key, Order Key, token issuer, dan kredensial Cloudflare Access dipakai untuk tugas yang berbeda. [Kontrak webhook](../GT2_LYNK_WEBHOOK_CONTRACT.md) · [Runbook komersial](../GT2_COMMERCIAL_AUTH_SESSION.md)
- Operator kode memakai [lynk-receipt.ts](../../engineering/hosted-auth/lynk-receipt.ts) dengan Node 24 dan akses privat ke penyimpanan operator existing. Skrip [hosted_session_rollback.py](../../ops/layout4-delivery/hosted_session_rollback.py) berada di jalur Hosted Connected privat. Pemulihan Customer Alpha mengikuti [runbook pemulihan pelanggan](RECOVERY_AND_ROLLBACK.md).

## Kuota dan biaya

| Batas | Yang perlu diperiksa |
| --- | --- |
| MailApp / Apps Script Gmail konsumen | 100 penerima per hari, 90 menit runtime trigger per hari, 20.000 URL Fetch per hari, dan enam menit per eksekusi. Kuota harian per pengguna berlaku dalam jendela Google; pakai `gt2CheckMailQuota` untuk melihat sisa penerima saat ini. [Kuota Apps Script](https://developers.google.com/apps-script/guides/services/quotas) |
| Google Drive / Sheets | Kuota API terpisah dari MailApp. Lihat grafik, error quota dan jendela reset terkait di konsol Google Cloud proyek OAuth existing. [Sheets API](https://developers.google.com/workspace/sheets/api/limits) · [Drive API](https://developers.google.com/workspace/drive/api/guides/limits) |
| Workers / Pages Free | 100.000 permintaan runtime per hari untuk akun bersama, reset pukul 07.00 WIB. Batas logout GT2 yang diterima owner sementara adalah 240 per hari. D1 dan Durable Objects memiliki kuota sendiri. Baca pemakaian di dashboard Cloudflare, bukan dari angka acceptance historis. [Pages Functions](https://developers.cloudflare.com/pages/functions/pricing/) · [D1](https://developers.cloudflare.com/d1/platform/pricing/) · [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) |

Target tambahan Rp0. Baseline pelanggan memakai jalur publik persis yang terotorisasi tanpa kursi Access pembeli. Kuota bersama Cloudflare dapat berdampak pada proyek privat. Proteksi alias dan rute operator tetap berlaku sesuai baseline. [Checkpoint Early Access](../GT2_RELEASE_CRITICAL_PATH.md#gt2-early-access--baseline-operasional)
