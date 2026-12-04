# GT2 · Design Integration

Kandidat menerapkan Sage & Ink v0.5.0 pada jurnal Layout 4. Ringkasan memakai kartu saldo hijau, daftar saldo per rekening dan transaksi terbaru. Rel navigasi desktop menjadi navigasi bawah di ponsel. Catat membuka formulir dari Ringkasan atau navigasi. Riwayat mengelompokkan tanggal, menyaring jenis transaksi yang sudah dimuat, dan membuka detail serta tindakan dalam lembar bawah di ponsel. Panduan, ekspor, dan pemulihan sesi tersedia di Pengaturan. Label filter dan isi laporan mengikuti data yang sudah diverifikasi. [Brief pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7406911379)

## Perbandingan visual

| Layar | Tema terang | Tema gelap |
| --- | --- | --- |
| iPhone 390 px | [v0.5.0 dan kandidat](assets/gt2-design-mobile-light.webp) | [v0.5.0 dan kandidat](assets/gt2-design-mobile-dark.webp) |
| Desktop 1440 px | [v0.5.0 dan kandidat](assets/gt2-design-desktop-light.webp) | [v0.5.0 dan kandidat](assets/gt2-design-desktop-dark.webp) |

Referensi v0.5.0 berada di kiri dan build Hosted Product QC di kanan. Keduanya memakai data fiktif dari fixture masing-masing. Tipografi kandidat menggunakan keluarga system-ui. Kartu dan daftar menampilkan angka yang tersedia dari Layout 4. [Review dan galeri v0.5.0](GT2_V050_REVIEW.md)

## Pemeriksaan iPhone yang masih terbuka

- Uji browser mengetik `1000000` melalui tombol dan melalui input teks. Form menampilkan `1.000.000`. Kasus tambahan memeriksa caret, paste, validasi dan payload rupiah kanonis.
- Uji browser memeriksa `Jatuh tempo` dan `Tanggal mulai utang lama` sebelum dan sesudah pengisian pada 320, 375, 390, 430, 768, dan 1440 px. Kontrol tanggal tetap native. Uji ini memeriksa ukuran dan containment field. Pemilih native Safari dan papan ketik fisik masuk checklist satu sesi pemilik.
- Latihan Connected dua perangkat memeriksa oracle head 12, pembacaan ulang ACK dan perangkat B tanpa tulis melalui fixture Drive/Sheets. Fitur yang dibatasi ke fixture tetap tercatat di panduan. [Cakupan Connected](GT2_MVP_USER_GUIDE.md#cakupan-connected) · [Satu sesi QC dan acceptance](GT2_MVP_ACCEPTANCE.md)

## Identitas kandidat dan rilis

Gunakan SHA merge PR ini untuk kedua build. Cocokkan hasil dua build kandidat Hosted dengan manifest yang dicatat pada PR dan gunakan artefak PR #80 untuk pemulihan. Sesi Google aktual memakai build loopback yang membawa SHA yang sama dan otorisasi satu sesi tersendiri. [Runbook rilis privat](GT2_HOSTED_PRODUCT_QC.md#workflow-github-actions-hosted-product-qc)
