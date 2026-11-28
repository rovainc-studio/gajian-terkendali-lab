# Handover — 28 November 2026
## Keputusan pengguna
- Produk 1.x sudah live, belum ada pembeli menurut pengguna. Pertahankan 1.x; eksperimen 2.0 terpisah.
- Target Rp0 biaya langganan. Jangan aktifkan billing, membeli domain, atau layanan berbayar tanpa persetujuan.
- Data finansial tetap di Google Sheets masing-masing pengguna; tidak dikumpulkan developer.
- Referensi UI Ledger pilihan pengguna: solid surfaces, compact, data-centric, tanpa glassmorphism; mobile dan desktop dirancang sesuai konteks.
- Google Sans jika lisensi distribusi mengizinkan; dark/light; animasi ringan; panduan pengguna in-app wajib.
- Gunakan akun GitHub/Cloudflare yang sudah ada; tidak perlu akun Google baru.
## Status
Organization rovainc-studio dan private repository gajian-terkendali-lab tersedia. Akses baca README dan tulis branch docs/gt2-foundation terverifikasi; commit awal dokumentasi 23b1764826291b0100414d5c8a4ecf7b93185593. Main belum diubah. Belum ada implementasi, deploy, OAuth live, pengujian aplikasi atau migrasi data. Baseline kandidat v1.3.2 patch; arsip asli tetap utuh. Audit fungsi lengkap dan pemindaian rahasia belum dilakukan.
## Next action
Review PR dokumentasi, inventarisasi source lama dan test fixture anonim, lalu buat proof of concept menggunakan spreadsheet uji baru dan dua akun Google berbeda setelah persetujuan. Jangan menyentuh spreadsheet produksi.
## Aturan kontinuitas
Setiap milestone: update PROGRESS.csv, CHANGELOG.md, HANDOVER.md; cantumkan commit, hasil tes aktual, blocker, keputusan baru, rollback dan next action. Jangan mengklaim selesai tanpa bukti. Simpan wishlist lengkap, jangan membuang fitur lama tanpa diskusi.
