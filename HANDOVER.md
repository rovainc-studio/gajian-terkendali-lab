# Handover — 28 November 2026
## Keputusan pengguna
- Produk 1.x sudah live, belum ada pembeli menurut pengguna. Pertahankan 1.x; eksperimen 2.0 terpisah.
- Target Rp0 biaya langganan. Jangan aktifkan billing, membeli domain, atau layanan berbayar tanpa persetujuan.
- Data finansial tetap di Google Sheets masing-masing pengguna; tidak dikumpulkan developer.
- Referensi UI Ledger pilihan pengguna: solid surfaces, compact, data-centric, tanpa glassmorphism; mobile dan desktop dirancang sesuai konteks.
- Google Sans jika lisensi distribusi mengizinkan; dark/light; animasi ringan; panduan pengguna in-app wajib.
- Gunakan akun GitHub/Cloudflare yang sudah ada; tidak perlu akun Google baru.
## Status
PR #1 merged into main at c202d25bb9648c575f52248a12a95efb8c89e45c. GitHub read/write verified. Cloudflare GitHub authorization verified; Pages build settings entered but not saved and no deployment. Google project rovainc-gt-lab, MFA, Sheets and Drive API, External/Testing OAuth, drive.file, web client and three test users verified from console screenshots. See docs/INFRASTRUCTURE.md for exact configuration. No live OAuth, app build, finance data access or migration tested. Legacy v1.3.2 patch is candidate baseline; audit and sanitized import pending. Visual reference PNG not yet in repo.
## Next action
Review infrastructure documentation PR, then owner authorizes engineering. Start with AGENTS.md and docs/ENGINEERING_START.md. Inventory legacy source, prepare test scaffold and build minimal POC on separate branch. Test using new dummy sheets and separate test accounts, never production spreadsheet. M0 still in progress; M1 not started. No billing or public OAuth release authorized.
## Aturan kontinuitas
Setiap milestone: update PROGRESS.csv, CHANGELOG.md, HANDOVER.md; cantumkan commit, hasil tes aktual, blocker, keputusan baru, rollback dan next action. Jangan mengklaim selesai tanpa bukti. Simpan wishlist lengkap, jangan membuang fitur lama tanpa diskusi.
