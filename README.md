# Gajian Terkendali 2.0 Lab
Rovainc Studio · Sprint 05 Paket A+B · aplikasi `598246d` · integrasi `c12bb0c` (PR #146)

**Untuk owner** — Unduh [Owner Hub](GT2-OWNER-HUB.html) lewat Download raw file, simpan privat dan buka di browser. Panduan inti tersedia luring. Baca [bukti dan batas baseline](docs/GT2_RELEASE_CRITICAL_PATH.md), [inventaris tautan](docs/owner/LINKS.md) dan [runbook](docs/owner/README.md).

**Untuk pembeli** — Gunakan hanya [Panduan cepat](GT2-CUSTOMER-QUICK-START.html). Tautan legal masih menunggu verifikasi. Jangan membagikan akses repo atau Owner Hub kepada pembeli.

## Riwayat pengembangan lab

Produk 1.x tetap live; 2.0 adalah jalur eksperimen terpisah. Target: sekali bayar, biaya langganan infrastruktur Rp0, data finansial milik pengguna, update terpusat. Issue #41 membekukan penambahan wishlist selama persiapan Private Beta.

Mulai dari [HANDOVER.md](HANDOVER.md), lalu [roadmap](docs/ROADMAP.md) dan [arsitektur](docs/ARCHITECTURE.md). PROGRESS.csv dapat diimpor ke Google Sheets.

Infrastructure setup: [INFRASTRUCTURE.md](docs/INFRASTRUCTURE.md). Engineering handover: [AGENTS.md](AGENTS.md) and [ENGINEERING_START.md](docs/ENGINEERING_START.md). Status deployment lab tercatat di bukti M1.

POC M1 dan checklist uji dua akun ada di [panduan M1](docs/M1_POC.md). [Hasil verifikasi](docs/M1_VERIFIKASI.md) mencatat pengujian lokal dan uji live yang masih terbuka.

Jalankan `npm ci` lalu `npm run dev` untuk membuka ruang demo. Diagnostik M1 tersedia melalui menu dan URL `/?diagnostik=m1`. [Panduan M2](docs/USER_GUIDE.md) · [Verifikasi v0.2.2](docs/V0_2_2_VERIFIKASI.md) · [Screenshot v0.2.1](docs/M2_9_VERIFIKASI.md#screenshot-dan-qc)

Pratinjau sintetis GT2 v0.5.0 berjalan terpisah dengan `npm run dev:v050`. [Tampilan dan panduan review](docs/GT2_V050_REVIEW.md)

Connected v0.5.0 memakai entry opt-in di origin M1 lokal. [Satu urutan uji Google Sheets dummy](docs/GT2_V050_CONNECTED_DUMMY.md)

Mode harian sintetis tersedia melalui `npm run dev:v050` di `http://127.0.0.1:5179/v050.html?harian=1`. [Cakupan, bukti dan kriteria Private Beta](docs/GT2_PRIVATE_BETA_READINESS.md)

Kandidat MVP terbaru mencakup jurnal latihan privat dan build Connected untuk latihan provider. [Panduan pengguna](docs/GT2_MVP_USER_GUIDE.md) · [Satu sesi acceptance](docs/GT2_MVP_ACCEPTANCE.md)
