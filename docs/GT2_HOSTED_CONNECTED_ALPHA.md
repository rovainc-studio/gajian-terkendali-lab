# GT2 Hosted Connected Alpha

Kandidat memakai `https://gt2-connected-alpha.pages.dev/` dari proyek Direct Upload Free terpisah. Rilis pertama menggunakan branch produksi `main` **hanya pada proyek Alpha baru**. Cloudflare Access melindungi hostname utama dan wildcard untuk seluruh path. OAuth memakai klien Web M1 dan scope `drive.file`. Perangkat baru mencari file yang dibuat aplikasi setelah masuk ke akun Google yang sama.

## Batas Alpha

Kepemilikan satu akun, izin owner-only, identitas aplikasi dan topologi diperiksa sebelum baca dan sebelum tulis. Saat perangkat belum memiliki checkpoint, aplikasi memutar ulang data dari saldo awal dan memeriksa guard, receipt, riwayat dan saldo. Checkpoint yang sudah tersimpan menolak rollback dan cabang riwayat. Tanpa checkpoint lokal, replay tidak membuktikan bahwa file adalah versi paling mutakhir atau bahwa semua penulis kooperatif. Token tetap di memori. IndexedDB origin menyimpan checkpoint dan batch pending. Tulis yang hasilnya belum pasti diperiksa sebelum pengiriman ulang, dan guard metadata melindungi penerapan batch ganda. Jika transaksi lain menang, aplikasi memuat hasil pemenang dan memberi tahu bahwa entri pending tidak tercatat.

Hosted Alpha memakai batas 512 mutasi per workbook. Jalur proof historis tetap 64 dan pilot aktual lama tetap 12. Fixture Drive dan Sheets menguji mutasi ke-65 serta pagar metadata di 512. Saat head browser masih sama, buka ulang memakai checkpoint tervalidasi. Riwayat lengkap diputar ulang saat bootstrapping atau saat head pada file maju. Kapasitas 512 pada provider aktual dan kinerja buka ulang ketika histori panjang belum terverifikasi. Batas Alpha masih menahan penggunaan komersial yang memerlukan pencatatan tanpa batas rendah. Riwayat dan ekspor tetap tersedia ketika mencapai batas.

Provisioning mencari satu file melalui appProperties. Browser mengunci pembuatan dan menahan pengulangan jika hasil sebelumnya belum pasti. Jika dua perangkat membuat file pada waktu yang sama, Google Drive tidak menyediakan constraint unik untuk appProperties. Daftar yang menemukan dua file memblokir penulisan. Setelah file terbentuk, HP dan laptop membuka workbook masing-masing melalui URL yang sama.

## Satu persetujuan dan satu sesi HTTPS

1. Cocokkan SHA merge kandidat dan manifest artefak dari dua build atas SHA tersebut. Workflow berjalan dari main dan membangun ulang SHA kandidat yang diotorisasi, sehingga perbaikan gate dapat direview tanpa mengganti artefak kandidat. Review di PR memakai judul `GT2 Hosted Connected independent review pass` dan JSON `reviewedHead`, `reviewedBase`, `candidateManifest`.
2. Pastikan akun Cloudflare yang sama memiliki proyek Direct Upload kosong dengan hostname persis tersebut, branch `main`, serta Access Free pada hostname utama dan wildcard. Gunakan kebijakan penguji dan Service Auth yang sudah tersedia. Pastikan klien Web M1 menyimpan origin persis tersebut sebelum build. Pertahankan OAuth Testing, scope `drive.file`, dan konfigurasi deployment lama.
3. Catat persetujuan di Issue #41 dan jalankan workflow manual `GT2 Hosted Connected Alpha`. Mode `preflight` memeriksa kepemilikan proyek kosong, Access pada hostname utama dan wildcard, Service Auth, deployment lama dan Rp0. Proyek kosong dapat memberi HTTP 522 asli dari Cloudflare setelah Access menerima Service Auth. Respons ini hanya diterima bersama bukti API bahwa proyek kosong dan tantangan Access anonim pada hostname utama serta wildcard. Postflight tetap memerlukan status normal, hash dan header kandidat persis. Mode `publish` diikat ke satu percobaan di proyek baru. Setelah unggah, gate memeriksa deployment aktif, host immutable, hash, header, dan perlindungan Access. Jika gagal, hentikan dan periksa hasil. Pemulihan atau retry deployment membutuhkan otorisasi baru.
4. Setelah postflight lulus, buka URL privat dari Safari HP. Masuk dengan akun uji M1, buat satu workbook fiktif, isi contoh saldo Rp980.000, catat pengeluaran Rp1.000, dan cocokkan saldo Rp979.000 dengan rekonsiliasi Rp0. Tutup, buka kembali URL, dan masuk dengan akun yang sama di browser baru. Pastikan transaksi yang sama tampil sekali dan tidak ada workbook kedua. Browser kedua boleh laptop melalui URL HTTPS normal. Gunakan satu sesi pengujian fiktif, tanpa perubahan izin file.

Format gate persetujuan pada Issue #41. Ganti SHA dan manifest dengan hasil review.

````text
GT2 Hosted Connected Alpha authorization

```json
{
  "project": "gt2-connected-alpha",
  "branch": "main",
  "origin": "https://gt2-connected-alpha.pages.dev",
  "candidate": "<SHA merge>",
  "manifestSha256": "<SHA-256 manifest>",
  "candidatePosts": 1,
  "googleSmokeRuns": 1,
  "scope": "drive.file",
  "data": "fictional",
  "additionalCostIdr": 0
}
```
````
