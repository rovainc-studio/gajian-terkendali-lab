# GT2 · Kandidat QC hosted fixture

Mode `hosted-product-qc` memakai fitur finansial yang sudah direview dalam kandidat PR #75. Seluruh saldo, jurnal, checkpoint, dan pending hanya ada di memori tab. Tombol mulai memakai saldo fiktif tetap Rp980.000. Tab baru dan reload mulai dari awal. Aset statis berasal dari origin sendiri dan kebijakan CSP memblokir koneksi aplikasi. Mode ini tidak memiliki transport Google, OAuth, penyimpanan browser, ekspor kit, atau restore workbook. [Kandidat loopback PR #75](GT2_PRODUCT_COMPLETION.md)

## Build dan uji lokal

```sh
npm run typecheck
GT_BROWSER_TOOLS=/path/to/browser-tools npm run test:gt2-hosted-qc
```

Pakai Node yang tertera di `package.json`, dependensi dari lockfile, Chromium, serta `playwright-core` dan `@axe-core/playwright` di direktori browser tools. Uji Chromium membaca langsung artefak dengan header distribusi. Jalankan build ulang dengan `npm run build:gt2-hosted-qc` bila hanya perlu menghasilkan artefak. Direktori hasil `dist-layout4-hosted-product-qc/` terpisah dari build Hosted Daily stabil. Daftar file yang diperbolehkan adalah `index.html`, `404.html`, `_headers`, aset JS/CSS lokal, dan lisensi. Catat SHA Git bersih dan SHA-256 tiap file. Checkpoint Issue #41 mencatat kandidat yang sudah direview.

## Preflight Release Candidate

```sh
npm --silent run prepare:gt2-hosted-rc -- <SHA-lengkap-kandidat>
```

Preflight memerlukan Python 3 dan checkout bersih pada SHA yang dicatat untuk review. Perintah membangun dua keluaran baru di direktori sementara. Validator Hosted Daily memeriksa daftar file, symlink, ukuran, rujukan aset di HTML, header dan indikator transport pada bundle. Laporan JSON mengikat SHA Git, hash manifest dan hash tiap file jika kedua build cocok. Direktori sementara dibersihkan. Untuk QC lokal, hasilkan artefak lewat perintah build biasa dan cocokkan checksum dengan laporan. Pemeriksaan ini berjalan tanpa kredensial, endpoint hosted, atau upload.

## Checklist QC pemilik

QC fisik ditunda. Gunakan urutan ini saat sesi QC kemudian dijadwalkan.

| Pemeriksaan | Hasil yang diharapkan |
| --- | --- |
| Mulai latihan, pakai navigasi Catat dengan papan ketik, lalu periksa layar kecil. | Fokus terlihat dan tak tertutup status, tanpa gulir horizontal. Saldo Rp980.000 dan rekening operasional otomatis terpilih. Setelah simpan terverifikasi, fokus kembali ke nominal. |
| Revisi kas awal ke Rp899.990 sebelum transaksi pertama. Catat pengeluaran Rp400 dengan biaya Rp20. | Saldo Rp979.570, jejak revisi tersedia, dan saldo awal terkunci. |
| Kirim Rp250 dari kas ke simpanan. Masukkan penerimaan Rp251, kemudian ubah ke Rp230 dan biaya tambahan Rp10. | Nilai Rp251 ditolak di formulir. Nilai sah menampilkan debit Rp260, kredit Rp230, dan biaya Rp30. Saldo Rp979.540 dan simpanan Rp80.230. Nominal nol dan jumlah debit di luar batas rupiah ditolak sebelum simpan. |
| Aktifkan simulasi simpan tertunda dan catat pengeluaran Rp100. Periksa ulang sekali. | Angka terakhir tetap tampil saat pending. Setelah verifikasi saldo Rp979.440, hanya berkurang sekali. |
| Atur gajian tanggal 1 dan perkiraan Rp800. Simpan anggaran. Daftarkan utang Rp400, catat debit Rp100, lalu bagi Rp80 pokok dan Rp20 bunga. | Saldo Rp979.340 sebelum dan sesudah pembagian. Sisa pokok Rp320, perbandingan laporan menunjukkan pokok sebelumnya Rp0 dan sekarang Rp80, rekonsiliasi Rp0. |
| Buka tab baru lalu muat ulang tab latihan. | Tab baru memiliki saldo awal sendiri. Reload kembali ke tombol mulai. Tidak ada data dari tab sebelumnya. |

Catat SHA, ukuran layar, langkah, dan hasil. Gunakan rujukan serta tangkapan layar yang seluruhnya fiktif.

## Gate publikasi privat

1. Tinjau artefak pada SHA persis dan minta otorisasi terpisah untuk satu target QC privat terisolasi dengan biaya tambahan Rp0. Jangan memakai alias Hosted Daily stabil, GT1, atau jalur acceptance Google.
2. Setelah diotorisasi, verifikasi bahwa kebijakan akses privat yang disetujui mencakup halaman utama, jalur langsung aset, hostname rilis, dan fallback. Jika target terisolasi atau cakupan akses tersebut belum dapat dibuktikan, tahan upload. Konfigurasi Access, billing, atau kredensial berada di luar batch persiapan.
3. Pada pelaksanaan yang disetujui, unggah hanya artefak tervalidasi ke target terisolasi. Bandingkan hash serta header, buktikan penolakan tanpa autentikasi untuk halaman dan aset, lalu lakukan QC pemilik. Jika gagal, hentikan akses kandidat terisolasi sesuai izin yang diberikan.

## Keputusan terbuka

Aturan untuk utang prabaseline tanpa pembagian terkonfirmasi, revisi baseline setelah lock, pemetaan biaya gabungan, cicilan majemuk, serta rasio utang masih terbuka. Routine REST masih memverifikasi metadata guard penuh untuk mendeteksi anomali. Pengurangan metadata saat ekspor fixture tidak digeneralisasi ke simpan rutin. Kapasitas 512 fixture dan 10k mock belum membuktikan perilaku provider aktual. Kandidat Actual Pilot PR #73 tetap `eb950549da6f3639e7a3ed5baa407fec21f85ab8` dengan gate tersendiri. [Acceptance aktual](GT2_PILOT_ACCEPTANCE_PLAN.md)

## Workflow GitHub Actions Hosted Product QC

`GT2 Hosted Product QC` berjalan melalui dispatch manual dari `main`. Isi `reviewed_sha` dengan SHA merge workflow yang sedang aktif. Kandidat tetap berasal dari PR #77 pada `830b410677a1ee2d3c48ea70adc4eb7f0f999a42` dan manifest `1f17ef7ee50100b95e8ea4c226c2d4f0ff50bf9790cae82c4dcba66bab41d252`. Job build menggunakan checkout terpisah dan validator artefak statis. Job preflight dan publish memakai empat GitHub Secrets yang sudah dipakai oleh Hosted Daily.

Target khusus adalah preview `product-qc-private` di proyek Direct Upload `gt2-native-alpha` dengan calon alias `https://product-qc-private.gt2-native-alpha.pages.dev/`. Mode `preflight` hanya membaca Cloudflare. Gate memeriksa bahwa alias dan cabang QC masih kosong, produksi dan preview terdahulu cocok dengan acuan, dan permintaan anonim untuk halaman, aset langsung, lisensi serta fallback pada alias dan probe wildcard diarahkan ke Access. Service Auth diperiksa pada preview yang tersedia. Setelah publikasi, pemeriksaan byte, header, dan Access dijalankan pada alias serta hostname immutable aktual.

Mode `publish` mengulang preflight, mengikat review independen workflow ke SHA merge dan membatasi percobaan pada satu POST kandidat serta paling banyak satu POST penarikan. Catatan review pada PR workflow menggunakan judul `GT2 Hosted Product QC independent review pass` dan blok JSON berisi `reviewedHead`, `reviewedBase`, `candidateManifest`, dan `withdrawalManifest`. Hash penarikan dicetak oleh job verify. Isi `workflow_pr` dan `workflow_review` dengan nomor PR dan ID komentar review tersebut.

Otorisasi satu unggahan dalam [checkpoint PR #77](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7398357427) belum dipakai. Gate juga memerlukan cakupan yang eksplisit untuk tindakan penarikan pada target QC jika verifikasi gagal. Catatan otorisasi di Issue #41 memakai judul `GT2 Hosted Product QC authorization` diikuti blok JSON berikut. Gunakan ID komentar itu sebagai input `authorization`.

```json
{
  "project": "gt2-native-alpha",
  "branch": "product-qc-private",
  "sourcePR": 77,
  "candidate": "830b410677a1ee2d3c48ea70adc4eb7f0f999a42",
  "manifestSha256": "1f17ef7ee50100b95e8ea4c226c2d4f0ff50bf9790cae82c4dcba66bab41d252",
  "candidatePosts": 1,
  "withdrawalPosts": 1
}
```

Jika API Access tidak mengembalikan masa berlaku yang terikat ke secret aktif, gunakan bukti `expiresAt` berzona untuk token Access yang sama dan format [jendela kredensial Hosted Daily](GT2_LAYOUT4_HOSTED_DAILY.md) tanpa mengungkap nilai kredensial. Isi ID komentar bukti sebagai `access_window`. Batas biaya mengikuti gate statis Free plan dan GitHub Usage blocked dengan kapasitas Direct Upload akun dicatat tidak diketahui. Penolakan provider atau hasil unggahan yang belum pasti memerlukan pemeriksaan sebelum percobaan lain. [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) · [Harga aset statis](https://developers.cloudflare.com/pages/functions/pricing/)
