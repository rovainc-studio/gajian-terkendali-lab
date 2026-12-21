# Serah terima maintenance GT2

Panduan ini tetap bisa dipakai dari GitHub dan dashboard penyedia ketika chat atau langganan ChatGPT/Codex berakhir. Fulfillment berjalan dari trigger proyek Apps Script merchant.

## Siapkan serah terima

1. Simpan bookmark [repository](https://github.com/rovainc-studio/gajian-terkendali-lab), [Issue #137](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/137), dan dashboard di [direktori](INFRASTRUCTURE_DIRECTORY.md). Owner dapat menyimpan salinan Markdown atau ZIP repo untuk dibaca offline. Simpan catatan akses akun di tempat privat owner yang terpisah.
2. Catat secara terpisah versi repo `main`, commit aplikasi yang aktif di Pages, ID deployment, target rollback, akun pemilik trigger dan status eksekusi. Saat handover, baca ulang nilai aktual dari dashboard dan bandingkan dengan [checkpoint Sprint 05](../GT2_RELEASE_CRITICAL_PATH.md).
3. Minta penerus membaca [AGENTS.md](../../AGENTS.md), [HANDOVER.md](../../HANDOVER.md), [kontrak komersial](../GT2_COMMERCIAL_AUTH_SESSION.md), dan [runbook fulfillment](../GT2_LYNK_APPS_SCRIPT_FULFILLMENT.md). Berikan nomor kasus, waktu WIB, status/HTTP, komponen, serta tindakan terakhir yang sudah dilakukan. Gunakan data sintetis atau disamarkan di GitHub dan chat AI.
4. Owner menentukan akses minimum yang diperlukan. Jika developer belum punya akses ke merchant, D1 atau Apps Script, mulai dengan bukti baca-saja dari owner. Jalankan akses operator dari akun dan penyimpanan privat yang sah. Jangan pindah atau cetak secret untuk mempercepat handover.
5. Untuk pekerjaan repo, gunakan branch dan satu PR per lingkup. Awali commit dan pesan merge aktual dengan `[CF-Pages-Skip]` sesuai kebijakan repo. Catat bukti review atas head yang diperiksa. Perubahan production, akses, rollback, dan data tetap mengikuti otorisasi terpisah. [Aturan repo](../../AGENTS.md) · [Dokumentasi skip build](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/)

## Brief singkat untuk penerus

> Saya mengelola GT2 Early Access di rovainc-studio/gajian-terkendali-lab. Baca docs/owner/README.md dan AGENTS.md, lalu cek Issue #137 serta integrasi PR #146 dan bukti deployment. Tugas saat ini [tugas]. Gejala dan waktu [gejala, WIB]. Bukti yang boleh dibagikan [hasil tersanitasi]. Mulai dengan pemeriksaan baca-saja. Gunakan data dummy untuk verifikasi di luar operasi pelanggan. Perubahan produk atau production mengikuti lingkup dan otorisasi owner.

## Latihan tanpa AI

1. Simpan salinan privat repo, bukti rilis, ZIP, manifest dan [Owner Hub](../../GT2-OWNER-HUB.html) di dua lokasi. Pisahkan pemulihan akun dari dokumen. Pastikan owner dapat membuka kembali arsip.
2. Dengan akun masing-masing, penerus menunjukkan deployment, versi sebelumnya, pemicu, kuota dan kanal eskalasi. Simulasikan order tanpa bukti pembayaran dan kasus terikat tanpa mengirim email atau menulis data.
3. Di salinan lokal dengan Node 24 jalankan `npm ci` lalu `npx vitest run tests/layout4/category-mapping.test.ts`. Bandingkan dengan hasil terakhir. Rekam tanggal, penanggung jawab, akses yang kurang, dan bukti tersamarkan.
4. Ulangi setelah pergantian operator atau perubahan jalur rilis. Tinjau [tautan belum lengkap](LINKS.md) setiap kali rilis.

Serah terima ke operator lain tersedia sebagai prosedur. Sprint dokumentasi ini tidak menjalankan latihan alih akun, rotasi secret, atau perubahan produksi.
