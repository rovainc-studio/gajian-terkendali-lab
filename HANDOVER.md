# Handover — 28 November 2026
## Keputusan pengguna
- Produk 1.x sudah live, belum ada pembeli menurut pengguna. Pertahankan 1.x; eksperimen 2.0 terpisah.
- Target Rp0 biaya langganan. Jangan aktifkan billing, membeli domain, atau layanan berbayar tanpa persetujuan.
- Data finansial tetap di Google Sheets masing-masing pengguna; tidak dikumpulkan developer.
- Referensi UI Ledger pilihan pengguna: solid surfaces, compact, data-centric, tanpa glassmorphism; mobile dan desktop dirancang sesuai konteks.
- Google Sans jika lisensi distribusi mengizinkan; dark/light; animasi ringan; panduan pengguna in-app wajib.
- Gunakan akun GitHub/Cloudflare yang sudah ada; tidak perlu akun Google baru.
## Status M0

Main terverifikasi pada `14397bf4b45968c6aebf3dae8dc678930dc4a426` (merge PR #2). Bukti infrastruktur tetap tercatat di [INFRASTRUCTURE.md](docs/INFRASTRUCTURE.md). Pengisian formulir Cloudflare sebelumnya belum disimpan. Audit disiapkan dalam branch `docs/m0-legacy-audit` untuk pull request ke main. Commit laporan dan skrip pemeriksaan ialah `fa378b3e2921dfc304ca20e018ed4b8b9dcb4b4b`.

[Audit M0](docs/audit/LEGACY_AUDIT.md) mencakup kandidat patch v1.3.2 dan PNG dari ZIP. Delapan pengujian baseline lokal lulus dan empat observasi penyimpangan dikonfirmasi dengan mock dummy. Tidak ada bukti uji Apps Script/Sheets live, OAuth, build, deployment atau migrasi. Versi produksi, manifest/izin dan struktur workbook aktual menunggu bukti yang disanitasi. M0 dalam review dan M1 belum dimulai.

## Tindakan berikutnya

Tinjau [keputusan D01–D08](docs/audit/DESIGN_AND_DECISIONS.md) dan [rencana regresi/migrasi](docs/audit/REGRESSION_AND_MIGRATION.md). Prioritas review adalah konfirmasi baseline live/template dummy dan pilihan aturan finansial pada agregasi yang berbeda. Pemilik memberi persetujuan terpisah sebelum implementasi POC dummy, pengujian OAuth atau konfigurasi deployment. Batas kerja tetap Rp0, scope Google minimum, file milik pengguna dan tanpa penyimpanan finansial terpusat.

Rollback M0 cukup dengan menutup PR bila paket audit tidak akan diadopsi. Audit hanya menambah catatan dan alat pengujian lokal; produksi dan spreadsheet 1.x berada di luar lingkup perubahan.

## Aturan kontinuitas
Setiap milestone: update PROGRESS.csv, CHANGELOG.md, HANDOVER.md; cantumkan commit, hasil tes aktual, blocker, keputusan baru, rollback dan next action. Jangan mengklaim selesai tanpa bukti. Simpan wishlist lengkap, jangan membuang fitur lama tanpa diskusi.
