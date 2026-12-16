# Serah terima maintenance GT2

Panduan ini tetap bisa dipakai dari GitHub dan dashboard penyedia ketika chat atau langganan ChatGPT/Codex berakhir. Fulfillment berjalan dari trigger proyek Apps Script merchant.

## Siapkan serah terima

1. Simpan bookmark [repository](https://github.com/rovainc-studio/gajian-terkendali-lab), [Issue #137](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/137), dan dashboard di [direktori](INFRASTRUCTURE_DIRECTORY.md). Owner dapat menyimpan salinan Markdown atau ZIP repo untuk dibaca offline. Simpan catatan akses akun di tempat privat owner yang terpisah.
2. Catat secara terpisah versi repo `main`, commit aplikasi yang aktif di Pages, ID deployment, target rollback, akun pemilik trigger dan status eksekusi. Saat handover, baca ulang nilai aktual dari dashboard dan bandingkan dengan [baseline penutupan PR #136](../GT2_RELEASE_CRITICAL_PATH.md#gt2-early-access--baseline-operasional).
3. Minta penerus membaca [AGENTS.md](../../AGENTS.md), [HANDOVER.md](../../HANDOVER.md), [kontrak komersial](../GT2_COMMERCIAL_AUTH_SESSION.md), dan [runbook fulfillment](../GT2_LYNK_APPS_SCRIPT_FULFILLMENT.md). Berikan nomor kasus, waktu WIB, status/HTTP, komponen, serta tindakan terakhir yang sudah dilakukan. Gunakan data sintetis atau disamarkan di GitHub dan chat AI.
4. Owner menentukan akses minimum yang diperlukan. Jika developer belum punya akses ke merchant, D1 atau Apps Script, mulai dengan bukti baca-saja dari owner. Jalankan akses operator dari akun dan penyimpanan privat yang sah. Jangan pindah atau cetak secret untuk mempercepat handover.
5. Untuk pekerjaan repo, gunakan branch dan satu PR per lingkup. Awali commit dan pesan merge aktual dengan `[CF-Pages-Skip]` sesuai kebijakan repo. Catat bukti review atas head yang diperiksa. Perubahan production, akses, rollback, dan data tetap mengikuti otorisasi terpisah. [Aturan repo](../../AGENTS.md) · [Dokumentasi skip build](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/)

## Brief singkat untuk penerus

> Saya mengelola GT2 Early Access di rovainc-studio/gajian-terkendali-lab. Baca docs/owner/README.md dan AGENTS.md, lalu cek Issue #137 serta baseline PR #136. Tugas saat ini [tugas]. Gejala dan waktu [gejala, WIB]. Bukti yang boleh dibagikan [hasil tersanitasi]. Mulai dengan pemeriksaan baca-saja. Gunakan data dummy untuk verifikasi di luar operasi pelanggan. Perubahan produk atau production mengikuti lingkup dan otorisasi owner.

## Status dan langkah berikutnya

- Sprint 01 mencakup owner kit dan SOP P0. Review PR dokumentasi adalah langkah berikutnya.
- P1 mencatat category mapping, penyederhanaan input, sync UX, Catat di navbar, welcome screen, guided tour, homescreen guide, FAQ, dan rekap CSV. Pengukuran Google pada iPhone serta penempatan email pembeli tetap dicatat di backlog.
- P2 mencatat visual polish. Marketing kit berjalan sebagai jalur paralel dengan lingkup sendiri.
- Mulai Sprint 02 setelah Sprint 01 selesai direview. Simpan status dan referensi keputusan di [Issue #137](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/137).

Serah terima ke operator lain tersedia sebagai prosedur. Sprint dokumentasi ini tidak menjalankan latihan alih akun, rotasi secret, atau perubahan produksi.
