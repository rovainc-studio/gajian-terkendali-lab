# GT2 Hosted Connected Alpha

Kandidat sengaja memakai satu origin HTTPS, `https://connected-private.gt2-native-alpha.pages.dev/`, pada proyek Direct Upload yang ada. Branch tetap di bawah wildcard Cloudflare Access. OAuth memakai klien Web M1 dan scope `drive.file`. Perangkat baru mencari file yang dibuat aplikasi setelah masuk ke akun Google yang sama.

## Batas Alpha

Kepemilikan satu akun, izin owner-only, identitas aplikasi dan topologi diperiksa sebelum baca dan sebelum tulis. Saat perangkat belum memiliki checkpoint, aplikasi memutar ulang data dari saldo awal dan memeriksa guard, receipt, riwayat dan saldo. Checkpoint yang sudah tersimpan menolak rollback dan cabang riwayat. Tanpa checkpoint lokal, replay tidak membuktikan bahwa file adalah versi paling mutakhir atau bahwa semua penulis kooperatif. Token tetap di memori. IndexedDB origin menyimpan checkpoint dan batch pending. Tulis yang hasilnya belum pasti diperiksa sebelum pengiriman ulang, dan guard metadata melindungi penerapan batch ganda. Jika transaksi lain menang, aplikasi memuat hasil pemenang dan memberi tahu bahwa entri pending tidak tercatat.

Hosted Alpha memakai batas 512 mutasi per workbook. Jalur proof historis tetap 64 dan pilot aktual lama tetap 12. Fixture Drive dan Sheets menguji mutasi ke-65 serta pagar metadata di 512. Saat head browser masih sama, buka ulang memakai checkpoint tervalidasi. Riwayat lengkap diputar ulang saat bootstrapping atau saat head pada file maju. Kapasitas 512 pada provider aktual dan kinerja buka ulang ketika histori panjang belum terverifikasi. Batas Alpha masih menahan penggunaan komersial yang memerlukan pencatatan tanpa batas rendah. Riwayat dan ekspor tetap tersedia ketika mencapai batas.

Provisioning mencari satu file melalui appProperties. Browser mengunci pembuatan dan menahan pengulangan jika hasil sebelumnya belum pasti. Jika dua perangkat membuat file pada waktu yang sama, Google Drive tidak menyediakan constraint unik untuk appProperties. Daftar yang menemukan dua file memblokir penulisan. Setelah file terbentuk, HP dan laptop membuka workbook masing-masing melalui URL yang sama.

## Satu persetujuan dan satu sesi HTTPS

1. Cocokkan SHA merge dan manifest artefak dari dua build. Review di PR memakai judul `GT2 Hosted Connected independent review pass` dan JSON `reviewedHead`, `reviewedBase`, `candidateManifest`.
2. Periksa apakah origin `https://connected-private.gt2-native-alpha.pages.dev` sudah terdaftar pada M1. Jika belum, persetujuan mencakup penambahan satu origin ini. Gunakan akun uji yang sudah ada. Pertahankan wildcard Access, scope, billing, produksi, Hosted Daily dan Product QC.
3. Catat persetujuan di Issue #41 dan jalankan workflow manual `GT2 Hosted Connected Alpha`. Mode `preflight` memeriksa target Direct Upload, scope Access, versi yang dilindungi dan Rp0. Mode `publish` diikat ke satu percobaan dan satu branch baru. Setelah unggah, gate memeriksa alias, host immutable, hash, header, dan perlindungan Access. Jika gagal, hentikan dan periksa hasil. Pemulihan atau retry deployment membutuhkan otorisasi baru.
4. Setelah postflight lulus, buka URL privat dari Safari HP. Masuk dengan akun uji M1, buat satu workbook fiktif, isi contoh saldo Rp980.000, catat pengeluaran Rp1.000, dan cocokkan saldo Rp979.000 dengan rekonsiliasi Rp0. Tutup, buka kembali URL, dan masuk dengan akun yang sama di browser baru. Pastikan transaksi yang sama tampil sekali dan tidak ada workbook kedua. Browser kedua boleh laptop melalui URL HTTPS normal. Gunakan satu sesi pengujian fiktif, tanpa perubahan izin file.

Format gate persetujuan pada Issue #41. Ganti SHA dan manifest dengan hasil review.

````text
GT2 Hosted Connected Alpha authorization

```json
{
  "project": "gt2-native-alpha",
  "branch": "connected-private",
  "origin": "https://connected-private.gt2-native-alpha.pages.dev",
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
