# GT2 · Kandidat QC hosted fixture

Mode `hosted-product-qc` menayangkan jurnal latihan statis. Kandidat MVP ada pada merge PR #80, sementara PR #77 menjadi versi pemulihan. Seluruh saldo, jurnal, checkpoint, dan pending hanya ada di memori tab. Tombol mulai memakai saldo fiktif tetap Rp980.000. Tab baru dan reload mulai dari awal. Aset statis berasal dari origin sendiri dan kebijakan CSP memblokir koneksi aplikasi. Mode ini tidak memiliki transport Google, OAuth, penyimpanan browser, ekspor kit, atau restore workbook. [Kandidat loopback PR #75](GT2_PRODUCT_COMPLETION.md)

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

Jalankan `GT2 Hosted Product QC` secara manual dari `main`. Isi `reviewed_sha` dengan SHA merge workflow yang aktif. Worktree build terpisah membangun ulang kedua versi dari SHA yang dipatok.

| Peran | Sumber | SHA Git | SHA-256 manifest |
| --- | --- | --- | --- |
| Kandidat | PR #80 | `8261bd56b333dc1945585968a9ec5e1c291804ec` | `dee9186830fa96ae4c3daa74a7ff4ef173da28e19a1dfffc0d61fe030b7f0d8a` |
| Pemulihan | PR #77 | `830b410677a1ee2d3c48ea70adc4eb7f0f999a42` | `1f17ef7ee50100b95e8ea4c226c2d4f0ff50bf9790cae82c4dcba66bab41d252` |

1. Jalankan mode `preflight` dengan GitHub Secrets Hosted Daily yang sudah ada. Bila metadata Access belum lengkap, gunakan ID komentar `access_window` yang masih berlaku, dengan format [jendela kredensial Hosted Daily](GT2_LAYOUT4_HOSTED_DAILY.md). Gate memeriksa bukti Free plan dan GitHub Usage blocked dalam jendela yang berlaku, serta jendela token yang cukup untuk upload dan pemulihan. Kapasitas Direct Upload akun tetap dicatat tidak diketahui.
2. Pastikan preflight membuktikan bahwa alias [Product QC](https://product-qc-private.gt2-native-alpha.pages.dev/) menunjuk tepat ke deployment sebelumnya `a2f25d7b-8a6f-44d0-8eb4-8ed059d0409e` dari PR #77. Gate memeriksa identitas branch, byte, header, serta Access anonim dan Service Auth pada alias dan hostname immutable sebelumnya. Aset kandidat diuji untuk proteksi anonim pada alias dan probe hostname wildcard. Produksi, Hosted Daily, dan preview Layout 4 sebelumnya juga dicek.
3. Untuk mode `publish`, isi `workflow_pr` dan `workflow_review` dengan PR perubahan gate dan ID komentar bukti review. Judul komentar adalah `GT2 Hosted Product QC independent review pass` diikuti blok JSON berisi `reviewedHead`, `reviewedBase`, `candidateManifest`, `previousDeployment`, dan `rollbackManifest`. Gate mengikat catatan review yang berlaku ke dua parent merge, kedua manifest, dan versi yang akan digantikan.
4. Minta persetujuan pemilik untuk satu unggahan kandidat dan paling banyak satu unggahan pemulihan khusus cabang ini. Pemilik mencatat judul `GT2 Hosted Product QC versioned authorization` dan blok JSON berikut di Issue #41. Gunakan ID komentar itu sebagai `authorization`. Otorisasi PR #77 telah dipakai. [Catatan publikasi PR #77](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7402082074)

```json
{
  "project": "gt2-native-alpha",
  "branch": "product-qc-private",
  "sourcePR": 80,
  "candidate": "8261bd56b333dc1945585968a9ec5e1c291804ec",
  "manifestSha256": "dee9186830fa96ae4c3daa74a7ff4ef173da28e19a1dfffc0d61fe030b7f0d8a",
  "previousDeployment": "a2f25d7b-8a6f-44d0-8eb4-8ed059d0409e",
  "rollbackCommit": "830b410677a1ee2d3c48ea70adc4eb7f0f999a42",
  "rollbackManifest": "1f17ef7ee50100b95e8ea4c226c2d4f0ff50bf9790cae82c4dcba66bab41d252",
  "candidatePosts": 1,
  "rollbackPosts": 1,
  "removeFailedCandidate": true
}
```

### Jika verifikasi setelah unggahan gagal

Gate memulihkan preview dengan mengunggah ulang artefak PR #77 pada branch `product-qc-private`. Mekanisme pemulihan ini menghasilkan ID preview baru yang menyajikan byte versi sebelumnya. Cloudflare menyediakan fitur rollback bawaan untuk deployment produksi, sedangkan alias preview mengikuti unggahan terbaru pada branch. [Rollback Pages](https://developers.cloudflare.com/pages/configuration/rollbacks/) · [Alias preview](https://developers.cloudflare.com/pages/configuration/preview-deployments/)

Jika PR #77 masih memegang alias, gate memverifikasinya tanpa POST pemulihan. Jika kandidat memegang alias tetapi gagal diverifikasi, gate memeriksa kembali identitasnya dan salinan PR #77 sebelum mengunggah pemulihan. Pembersihan memakai `force=false` dan hanya dapat menyasar ID kandidat gagal yang cocok dengan run, branch, dan SHA, tanpa alias tersisa, setelah alias pemulihan serta hostname immutable lolos verifikasi hash, header dan Access. Deployment asal PR #77 tetap menjadi acuan. Gate berhenti saat hasil POST atau pemegang alias meragukan. Periksa log dan keadaan Cloudflare sebelum tindakan berikutnya.
