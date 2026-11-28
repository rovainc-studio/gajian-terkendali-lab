# Handover — 28 November 2026

## Keputusan pemilik

- GT 1.x tetap live. Baseline yang dikonfirmasi pemilik adalah v1.3.2 Patch Hapus Utang dan template asli. Gunakan data dummy baru untuk M1. Master dan duplikat 1.x berada di luar lingkup.
- M0 disetujui sebagai dokumentasi audit dan PR #3 sudah di-merge pada `ea072be2a89bd0a96da81a33f9fd48ef804133a9`. Pemilik mengizinkan implementasi POC dummy dalam instruksi M1. Deployment, migrasi produksi serta pengaktifan billing memerlukan persetujuan terpisah. [Review pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/3#issuecomment-7241209111)
- Target Rp0 dan file Google Sheets milik pengguna. Prinsip D02 meliputi satu engine finansial, mutasi internal netral terhadap arus eksternal, biaya aktual sebagai pengeluaran, saldo negatif apa adanya, konflik ID ditolak, serta koreksi berjejak. Rincian rekonsiliasi saldo, utang historis dan kasus tepi masih terbuka.
- Arah visual tetap permukaan solid yang ringkas dengan tampilan terang/gelap dan aksesibilitas. Pemilihan aksen dan lisensi Google Sans masih perlu review. Panduan pengguna in-app wajib dan wishlist tetap terbuka.

## M0 — Sisa audit

Bukti sebelumnya meliputi delapan pemeriksaan baseline dan empat observasi penyimpangan dari fixture Node, inspeksi statis template XLSX arsip dan konfirmasi pemilik. Validasi runtime Google Sheets dan Apps Script, formula hasil konversi, tab runtime, fingerprint deployment, manifest, scopes, trigger, locale, zona waktu, dan konfigurasi sharing masih tertunda. Lampiran ZIP, source legacy, PNG dan `AUDIT_INPUT.md` yang dirujuk tidak tersedia di checkout ini. Audit artefak yang dapat diulang, pemeriksaan sanitasi/hak pakai sebelum impor, dan review serta perluasan scaffold regresi M0 tetap terbuka. Scaffold di `docs/audit/legacy-checks.cjs` memerlukan `Code.gs` dan `Index.html` ber-hash sesuai laporan, sehingga M1 memakai bukti terdokumentasi dan belum menjalankan ulang skrip M0. [Audit](docs/audit/LEGACY_AUDIT.md) · [Regresi dan migrasi](docs/audit/REGRESSION_AND_MIGRATION.md) · [Keputusan D01–D08](docs/audit/DESIGN_AND_DECISIONS.md)

## M1 — v0.1.0 live, v0.1.1 untuk review

Pemilik mengizinkan deployment pertama v0.1.0 dari merge PR #4, commit `219f82629b82bf589ffff31d9ae9cd0bf378d792`, ke lab Pages. Bukti yang dicatat pemilik mencakup build dan halaman aktif, consent per-file, baca-tulis dan retry File A dengan tiga transaksi, serta penolakan akses silang A/B di aplikasi dan Google Sheets. File A tetap dapat dibuka via ID setelah disconnect, reload dan reotorisasi. File B sudah dibuat. Total dan isi File B saat dibuka sebagai B masih perlu dikonfirmasi. [Bukti deployment dan uji akun](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/4#issuecomment-7242251914) · [Bukti reconnect](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/4#issuecomment-7242276286)

Patch v0.1.1 di `engineering/m1-v0.1.1-persistence` menerima ID maupun tautan HTTPS Google Sheets dan menampilkan versi dari manifest. Input URL diproses lokal dan hanya ID dipakai untuk membuka file. Uji regresi membaca fixture v0.1.0 via kedua format dan mengulang penulisan tanpa perubahan data. Clean install, typecheck, build, dan 53 tes otomatis lulus. [Bukti M1](docs/M1_VERIFIKASI.md)

Penerimaan M1 masih menunggu deployment kedua yang diotorisasi dan pembandingan data asli A/B sebelum dan sesudah update, pemeriksaan Owner/Restricted, denied consent, expiry alami, konfirmasi pencabutan remote, penulisan serentak dua tab, penyimpanan nilai saat konflik, serta periksa preview branch, plan Free, billing dan kuota aktual. Consent masih memerlukan tautan privasi dan ketentuan sebelum rilis publik. M2 tetap belum dimulai. [Checklist pemilik](docs/M1_POC.md#checklist-deployment-kedua-dan-persistence)

Rollback sebelum merge cukup dengan menutup PR patch. Jika kelak diperlukan setelah deployment v0.1.1, pemilik dapat memilih deployment lab v0.1.0 pada `219f826` di Pages. File dummy tetap di Drive pemilik.

## Aturan kontinuitas

Perbarui PROGRESS.csv, CHANGELOG.md dan HANDOVER.md setiap milestone dengan commit, bukti, blocker, keputusan, rollback dan tindakan berikutnya. Pertahankan wishlist dan fitur legacy yang masih berlaku.
