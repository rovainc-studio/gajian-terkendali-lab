# GT2 Native Sandbox v0.3.1

Vertical slice sintetis Issue #26, berbasis `main` `dfc8978`. [Usulan perluasan gate](audit/M3_1_TECHNICAL_CONTRACT.md#usulan-perluasan-lingkup-rekening-native-v031-untuk-review) · [Issue #26](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/26)

## Coba di preview lokal

Jalankan `npm ci`, lalu `npm run dev:native`. Buka `http://127.0.0.1:5173/native-preview.html`. Untuk skenario sintetis yang dimulai hari sebelumnya, pilih tanggal saldo awal sebelum hari bisnis sekarang saat setup. Setelah konfirmasi, buka **Rekening → Tambah rekening**. Tambahkan contoh operasional atau tabungan dengan saldo Rp0. **Kelola** membuka ubah nama dan visibilitas. Buka **Rekening disembunyikan** untuk melihat saldo, histori dan tindakan tampilkan kembali. Rekening tersembunyi juga diberi label di Catat.

Dengan baseline hari ini, tambahkan rekening sewaktu setup atau tunggu tanggal kalender berikutnya di Asia/Jakarta. Tanggal baseline yang sudah terkonfirmasi tetap, dan tanggal efektif pembukaan tidak dapat dimundurkan dari UI.

## Hasil pengujian

| Lingkup | Hasil |
| --- | --- |
| Typecheck, Vitest dan build | Lulus, 400 tes di 12 file. Lima tes controller baru meliputi batas tengah malam Jakarta, nama kosong/ganda, versi usang, batas 50/51 termasuk tersembunyi, audit saat ubah nama/visibilitas, Rp0, dan transfer terlarang sebelum pembukaan. |
| Fixture kas awal | Rp100.000 operasional + Rp20.000 tabungan, pemasukan Rp50.000, pengeluaran Rp30.000, transfer Rp40.000 + biaya Rp2.000. Hasil operasional Rp78.000, tabungan Rp60.000, total Rp138.000, pemasukan Rp50.000, pengeluaran Rp32.000, selisih rekonsiliasi Rp0. |
| Rekening baru | Browser membuka dua jenis rekening Rp0, memeriksa pilihan asal/tujuan berdasarkan tanggal, lalu mentransfer Rp10.000 + biaya Rp1.000 ke rekening baru setelah penyesuaian lama −Rp3.000. Rekening baru Rp10.000, kas Rp134.000, pengeluaran Rp33.000 dan selisih Rp0. Ubah nama mempertahankan ID serta referensi transfer dan sembunyi/tampilkan kembali mempertahankan saldo serta jumlah akun aktif. |
| Browser dan isolasi | Chromium 156 lulus masing-masing delapan kombinasi viewport/tema di preview loopback dan artefak sandbox ber-CSP. Regresi M2 lulus 18 kombinasi. Pemeriksaan mencatat nol request nonlokal dan akses penyimpanan. CSP sandbox memblokir `fetch`. Ke-14 berkas produksi identik byte demi byte dengan basis. |

[Log pengujian](native-sandbox-031-evidence.txt)

## File, risiko dan rollback

- `src/native-preview/` menambah form, daftar visibilitas, pilihan rekening sesuai tanggal dan controller yang memakai API engine yang sudah tersedia. `sandbox/index.html` dan skrip paket memakai versi v0.3.1. `tests/native-preview*` memuat pengujian unit dan browser. Engine, OAuth, Google Sheets, infrastruktur dan artefak produksi tidak berubah.
- Pembuatan pada hari baseline tertahan oleh invariant engine. Gate kelengkapan audit masih memblokir penyimpanan persisten. Overlap tanggal Safari fisik ditunda. Header dan hash aktual Cloudflare masih memerlukan verifikasi terpisah. Hasil dokumentasi build hanya berasal dari pengujian lokal.
- Rollback sebelum merge dengan menutup draft PR. Jika kelak digabung, gunakan PR revert dengan izin pemilik. Publikasi build, merge dan deployment tetap memerlukan persetujuan tersendiri.
