# Visual direction
Reference: Ledger dashboard (user supplied; inspiration, not assets to copy). Original visual-reference.png is in GT2_Handover.zip; attach to repository separately if not present. Compact sidebar desktop, bottom nav mobile; neutral solid surfaces, thin borders, restrained accent, clear metric typography, dense readable tables, selective chart color. No glassmorphism/backdrop blur or decorative gradients. Proposed radius 8–12 px; Google Sans Flex under SIL OFL 1.1; distribution compliance pending. Visual direction approved by owner on 29 November 2026: Sage & Ink / Calm Financial Confidence. Exact component tokens remain candidates until visual and contrast review. Use transform/opacity, reduced-motion, keyboard accessibility, visible focus, contrast, responsive and low-end Android testing. Safe-to-spend prioritized on mobile; quick entry easy to reach. User guide accessible in navigation and contextual help.

## M2.1 — Arah visual dan pengalaman (disetujui 29 November 2026)

**Sage & Ink — Calm Financial Confidence.** Pengguna ingin memahami bahwa penghasilan yang habis untuk kebutuhan bukan otomatis kegagalan; utang harus terlihat sebagai kewajiban dengan rencana realistis, bukan sumber tekanan yang sengaja diperbesar. Ketenangan berdasarkan data, bukan jaminan atau optimisme palsu. Hindari estetika pinjaman, promosi kredit, pesan menghakimi dan warna alarm berlebihan.

Ledger tetap referensi struktur, hierarki angka, kepadatan informasi, tabel dan navigasi. Referensi kombinasi warna tambahan digunakan untuk palet saja, bukan layout, ilustrasi, tipografi serif atau dekorasi botanical. Gunakan permukaan solid, tonal contrast halus, charcoal netral untuk dark mode (bukan hijau lumut), sage/mint sebagai aksen, dusty lilac sebagai warna pendamping. Google Sans Flex kandidat utama; lisensi OFL 1.1 terverifikasi, distribusi dan versi aset harus diperiksa saat implementasi. Pertahankan reduced motion, focus terlihat, label/icon selain warna dan kontras yang terukur.

### Palet kandidat, bukan token final

| Peran | Light | Dark |
| --- | --- | --- |
| Canvas | #F5F6F4 | #141619 |
| Surface | #FFFFFF | #1C1F23 |
| Highlight tint | #E1EBE1 | #293730 |
| Primary/action | #42634F | #B8D4BF |
| Text | #1D2723 | #EDF1EF |
| Chart sage | #ADBFAE | #90B49C |
| Chart secondary | #9894B5 | #A8A2CA |

Brand swatches: sage #B8D4BF, pale mint #E1EBE1, dusty lilac #9894B5, mineral white #F5F6F4, graphite #1C1F23, deep ink #141619. Muted amber, dusty rose dan mineral gray menjadi kandidat semantik. Jangan memakai sage muda sebagai teks kecil di atas putih tanpa uji kontras. Audit pasangan foreground/background termasuk hover, disabled, chart dan focus sebelum lock token. Tidak ada gradient dekoratif atau glassmorphism.

### Prinsip konten dan data

- Tampilkan saldo aktual, termasuk minus; bedakan saldo total, dana teralokasi, saldo bebas, utang dan safe-to-spend. Jangan menyamakan saldo bebas nol dengan saldo kas nol. Transfer pokok tidak menjadi pengeluaran; fee aktual tetap pengeluaran.
- Pengeluaran kebutuhan normal tidak otomatis dianggap kegagalan atau diberi status bahaya. Merah untuk risiko yang memerlukan tindakan, amber untuk perhatian; status juga punya label yang jelas.
- Klaim kebutuhan terpenuhi, dana cicilan tersedia atau aman dibelanjakan hanya jika data dan asumsi mendukung. Jika data tidak lengkap atau dana kurang, tampilkan kondisi nyata, asumsi dan langkah realistis; jangan menjamin utang bisa dibayar. Formula final mengikuti M3/M4, bukan ditentukan oleh mockup.
- Gunakan bahasa Indonesia natural, deskriptif, ringkas dan tidak menghakimi; hindari urgensi palsu. Panduan tetap mudah ditemukan.

## M2.2 — Usulan information architecture (belum disetujui)

Desktop: KEUANGAN — Ringkasan, Transaksi, Rekening; PERENCANAAN — Anggaran, Rencana; ANALISIS — Insight, Laporan. Panduan pengguna dan Pengaturan selalu dapat dijangkau. Mobile: Ringkasan, Transaksi, tombol Catat (quick entry, bukan destination), Rencana, Lainnya. Anggaran, Rekening, Insight dan Laporan tetap mudah dijangkau via Lainnya dan tautan kontekstual. Tablet menyesuaikan lebar; uji tanpa horizontal scroll.

Rencana mengelompokkan tabungan/pockets, dana darurat/cadangan, utang/cicilan, tagihan/recurring, kalender, subscription dan sinking fund. Transaksi menampung pemasukan rutin/nonrutin, pengeluaran, mutasi, split, koreksi, favorit, bulk dan pencarian/filter. Rekening menampung peran rekening, saldo awal, rekonsiliasi. Insight menampung kebocoran, kebiasaan, safe-to-spend, proyeksi dan simulasi. Laporan menampung arus kas, net worth, breakdown, rasio utang dan review periodik serta export. Pengaturan menampung akun, kategori, siklus gajian, tema, konfigurasi dashboard, data, sync, backup, lisensi dan bantuan. Ini pengelompokan usulan, bukan freeze atau penghapusan fitur; semua fungsi legacy dan wishlist tetap terbuka.

Dashboard usulan: prioritas saldo bebas/safe-to-spend dan kondisi kewajiban sampai pemasukan berikutnya, lalu saldo aktual, income/expense, anggaran dan transaksi terakhir. Beri konteks periode dan asumsi, status sync, akses quick entry, dan kemampuan menyesuaikan dashboard. Review bersama pemilik sebelum wireframe.

M2 hanya desain/dummy prototype sampai ada izin implementasi. Tidak mengubah kontrak engine, OAuth, skema atau data asli. Referensi visual asli belum ditambahkan ke repo; jangan mengganti dengan hasil generasi AI tanpa persetujuan.

### Icon system & third-party asset licenses — owner approved 29 November 2026

- Solar Broken for inactive navigation, Solar Bold Duotone for active navigation; 20 px desktop, 24 px mobile as candidate sizes, keep accessible hit areas and text labels. Bundle only used SVGs locally; avoid runtime CDN dependency. Use consistent semantic icons and theme tokens. No package selected or installed yet.
- Solar artwork by 480 Design is CC BY 4.0: commercial use and adaptation permitted with appropriate credit, source/license links, and indication of modifications; preserve supplied notices and do not impose restrictions on the licensed artwork. This does not require open-sourcing unrelated proprietary GT code. If using a wrapper library, verify its code license separately. Sources: https://icon-sets.iconify.design/solar/ ; https://solar-icons.dev/docs/v1/community/license ; https://creativecommons.org/licenses/by/4.0/ .
- Google Sans Flex official release is SIL OFL 1.1; commercial embedding/bundling permitted subject to OFL. Retain copyright and license text in distributed assets, do not sell font by itself, preserve OFL for font software and respect trademark rules. Sources: https://github.com/google/fonts/blob/main/ofl/googlesansflex/OFL.txt ; https://github.com/googlefonts/googlesans-flex/blob/main/TRADEMARKS.txt . Use only verified release artifacts; exact version and provenance to be recorded during implementation.
- Add user-accessible Tentang aplikasi > Lisensi & Atribusi plus bundled third-party notices in shipped application, not just private repo docs. Record actual asset sources, versions, license terms, modifications and credits. Audit all dependencies, chart libraries, fonts and icon assets before adoption; no paid asset/license purchase or unverified commercial-use asset without approval. This is a license selection decision, not proof of implementation compliance.

## M2.3 — Dashboard & app shell / working proposal, 29 November 2026

Reopened owner-supplied Ledger reference. Preserve compact sidebar, topbar with search/account controls, four compact KPI cards, paired spending/category charts, recent transaction list and goal/planning panels. Adapt information hierarchy and replace stock/integration promo areas with useful navigation/context. No asset copying, botanical decoration or translucent background. Desktop follows this grid; tablet collapses sidebar as needed; mobile stacks safe-to-spend and status first, other KPI cards and charts in readable grids/lists; bottom nav retains quick entry. Search, period picker, sync state, privacy toggle, accessible tooltips and account/file context are interaction candidates, not implemented features.

Illustrative dummy scenario, NOT formula approval: opening cash Rp0 + external income Rp5,000,000 - external expense Rp3,500,000 = total cash Rp1,500,000. Of remaining cash, Rp800,000 reserved for remaining essentials, Rp500,000 for next installment, Rp200,000 allocated to savings; allocations are disjoint, sum Rp1,500,000; free cash Rp0 and illustrative safe-to-spend Rp0/day over 20 days. Own-account transfer Rp200,000 to savings remains internal (no external expense). Example category totals Rp2,100,000 essentials, Rp1,050,000 household bills, Rp350,000 discretionary = Rp3,500,000. Example copy: "Dana kebutuhan dan cicilan yang tercatat sudah dialokasikan. Tunda pengeluaran tambahan." Only show that statement if actual data supports it. When obligations exceed funds, expose actual shortfall, affected obligation and next action; never suppress risk. Historical charts/transactions are mock display data, not a complete fixture or evidence of engine correctness.

Quick entry proposal: persistent Catat action on desktop/mobile, default recent category/account where appropriate (editable), type Expense/Income/Transfer, amount-first, account/category, date, optional note, clear validation, explicit save; transfers require distinct source/destination and optional actual fee. Show pending/synced/error state honestly; avoid optimistic success without persistence. Preserve draft on recoverable errors; prevent duplicate retry via stable ID per engine rules. M2 dummy prototype only; no real writes or auth changes. Existing M1 proof retained.

Prototype review: verify density vs Ledger, light/dark contrast, typography/labels, mobile 360px readability, tap targets, keyboard/focus/reduced motion, ordinary expense neutral and actual risk visible. Actual font/icon asset versions and licenses to be checked at implementation. IA remains a working proposal; review together with dashboard rather than separate approval for every detail. User prefers assistant handle routine documentation merges once approved; app code/deployment, data migrations, security and billing require separate explicit approval. No automatic merge or build triggered by this documentation update.
