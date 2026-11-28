# Handover — 28 November 2026

## Keputusan pemilik

- GT 1.x tetap live. Baseline yang dikonfirmasi pemilik adalah v1.3.2 Patch Hapus Utang dan template asli. Gunakan data dummy baru untuk M1. Master dan duplikat 1.x berada di luar lingkup.
- M0 disetujui sebagai dokumentasi audit dan PR #3 sudah di-merge pada `ea072be2a89bd0a96da81a33f9fd48ef804133a9`. Pemilik mengizinkan implementasi POC dummy dalam instruksi M1. Deployment, migrasi produksi serta pengaktifan billing memerlukan persetujuan terpisah. [Review pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/3#issuecomment-7241209111)
- Target Rp0 dan file Google Sheets milik pengguna. Prinsip D02 meliputi satu engine finansial, mutasi internal netral terhadap arus eksternal, biaya aktual sebagai pengeluaran, saldo negatif apa adanya, konflik ID ditolak, serta koreksi berjejak. Rincian rekonsiliasi saldo, utang historis dan kasus tepi masih terbuka.
- Arah visual tetap permukaan solid yang ringkas dengan tampilan terang/gelap dan aksesibilitas. Pemilihan aksen dan lisensi Google Sans masih perlu review. Panduan pengguna in-app wajib dan wishlist tetap terbuka.

## M0 — Sisa audit

Bukti sebelumnya meliputi delapan pemeriksaan baseline dan empat observasi penyimpangan dari fixture Node, inspeksi statis template XLSX arsip dan konfirmasi pemilik. Validasi runtime Google Sheets dan Apps Script, formula hasil konversi, tab runtime, fingerprint deployment, manifest, scopes, trigger, locale, zona waktu, dan konfigurasi sharing masih tertunda. Lampiran ZIP, source legacy, PNG dan `AUDIT_INPUT.md` yang dirujuk tidak tersedia di checkout ini. Audit artefak yang dapat diulang, pemeriksaan sanitasi/hak pakai sebelum impor, dan review serta perluasan scaffold regresi M0 tetap terbuka. Scaffold di `docs/audit/legacy-checks.cjs` memerlukan `Code.gs` dan `Index.html` ber-hash sesuai laporan, sehingga M1 memakai bukti terdokumentasi dan belum menjalankan ulang skrip M0. [Audit](docs/audit/LEGACY_AUDIT.md) · [Regresi dan migrasi](docs/audit/REGRESSION_AND_MIGRATION.md) · [Keputusan D01–D08](docs/audit/DESIGN_AND_DECISIONS.md)

## M1 — Implementasi untuk review

Branch `engineering/m1-technical-poc` berbasis `ea072be`. POC React/TypeScript/Vite dengan lockfile, GIS token model `drive.file`, adapter Drive/Sheets, engine independen dan tiga transaksi dummy ber-ID tetap. Laporan bukti ada di [VERIFIKASI](docs/M1_VERIFIKASI.md). Config Cloudflare sebelumnya terdokumentasi sebagai belum disimpan. Pengujian OAuth dan Sheets aktual, bukti isolasi dua akun, deployment pertama/kedua dan pengecekan billing/kuota di dashboard masih terbuka. Pemilik meninjau PR dan, ketika uji integrasi disetujui, menjalankan checklist dengan akun uji terdaftar. [Infrastruktur](docs/INFRASTRUCTURE.md) · [Panduan M1 dan rollback](docs/M1_POC.md)

Risiko utama ada pada persetujuan dan origin Google, kebijakan akses serta kuota akun aktual, dan batas uji retry ketika file diedit di luar aplikasi. Batch dengan named range mencegah penulisan ganda untuk fixture tetap jika keunikan berlaku. Retry pembuatan dapat memerlukan waktu untuk indeks Drive. Jika percobaan dihentikan sebelum merge, tutup PR. Bila kelak diadopsi, gunakan PR revert atau rollback deployment lab yang terverifikasi sesuai tahapnya. File dummy tetap di Drive pemilik.

## Aturan kontinuitas

Perbarui PROGRESS.csv, CHANGELOG.md dan HANDOVER.md setiap milestone dengan commit, bukti, blocker, keputusan, rollback dan tindakan berikutnya. Pertahankan wishlist dan fitur legacy yang masih berlaku.
