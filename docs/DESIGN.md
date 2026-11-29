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

## M2.4–M2.7 — Feedback, responsive, motion, and implementation gate (29 November 2026)

Owner confirms launch-first priority and soft-colored error/process/success feedback. Dark mode needs improvement, but additional aesthetic exploration must not block a usable, readable, consistent release. Keep wishlist intact; defer polish, not correctness, accessibility, privacy, data integrity or release prerequisites. IA and dashboard are working specifications subject to implementation review rather than pixel-perfect freeze.

### State and feedback contract

| State | Trigger | UI and recovery |
| --- | --- | --- |
| Idle | Ready for input | Clear primary action |
| Validation | Missing/invalid input or same-account transfer | Inline message, focus first invalid field, no request |
| Loading | Initial data fetch | Skeleton or progress with accessible label, no fabricated zero data |
| Saving | Submit accepted, request in flight | Show processing, disable duplicate submit; retain stable ID and draft |
| Synced success | Confirmed successful persistence | Soft sage check/notification; refresh actual data |
| Pending / offline | Local persistence verified but remote save not confirmed, only when durable local queue exists | Distinguish local vs synced; honest status, retry when supported; do not promise offline storage before implementation |
| Recoverable error | Network/timeout/rate limit | Retain draft; retry same ID; unknown outcome must be reconciled before declaring failure or retrying |
| Auth expired/denied | Missing/expired access or declined consent | Explain reauthorization, preserve permitted draft, no scope escalation |
| Conflict | Same ID different payload or mismatched integrity | Do not overwrite silently; show action to resolve |
| Empty | Confirmed empty result | Explain next step; not an error |
| Destructive action | User initiates removal/correction | Clear confirmation and audit/correction rules; never simulate a live deletion |

M2 uses labeled mock scenarios for unimplemented features; actual M1 flows retain real status handling. Never show success before the corresponding persistence acknowledgment. Do not claim queue/retry/reconciliation complete before built/tested. Errors stay visible until resolved/dismissed, actionable recovery and keyboard focus; status announcements via appropriate aria-live/status/alert. No private financial payload, credentials or raw API dumps in logs/toasts. Normal expenses neutral; real shortfall and overdue risks clearly marked with icon and text.

Candidate status color pairs (background / foreground):
- Processing: light #E5EFEF / #365B67; dark #253039 / #A9CDD9.
- Success: light #E1EBE1 / #355643; dark #26352E / #B8D4BF.
- Pending/attention: light #F5EBDD / #79521E; dark #393126 / #E4C79D.
- Error: light #F3E3E3 / #943F48; dark #39292E / #E7B0B5.
Validate contrast in actual rendered UI (WCAG AA target), including borders, focus, disabled and chart states. These are starting tokens, not a claim of completed contrast testing.

### Reusable foundations and scope

Shared theme tokens, buttons, inputs/selects, cards, dialogs/drawers, tabs, table/list, chips, chart wrappers, skeleton, toast/inline feedback, empty/error, confirmation and navigation. Use minimal CSS transform/opacity motion (roughly 150–250 ms), reduce/disable nonessential motion with prefers-reduced-motion. Ensure keyboard, readable font sizes, touch targets at least 44px, mobile width 360px without page overflow, tablet and desktop; compact Ledger-inspired layout, neutral dark canvas. Theme follows system initially and explicit preference persists. Avoid unnecessary dependencies and expensive effects; use local verified assets and license notices. No additional third-party analytics.

**M2 acceptance**: functional responsive dummy shell, navigation, dashboard mock, quick-entry UI with input validation and deterministically testable feedback scenarios, demo clearly marked, in-app help shell, light/dark themes, real M1 diagnostic path retained and regression-tested. Provide screenshots at mobile/tablet/desktop for both themes, keyboard/reduced-motion checks, actual test/typecheck/build results, dependency/license inventory, known limitations and rollback. Keep real financial calculations, OAuth scopes, Google Sheets contracts and legacy unchanged. Do not implement production finance engine, offline sync, new data schema, licensing/payment, real customer data or launch during M2. Do not ship nonfunctional buttons presented as available live features.

Owner prefers launch over endless visual revision: stop polishing after acceptance criteria, record optional improvements in backlog and proceed to M3; public launch only after data correctness, migration/legacy parity, security, OAuth/reliability, licensing, onboarding and release gates. No feature freeze or removal of mandatory legacy features. Proposed version for M2 lab is v0.2.0 (confirm at implementation); PR only, no merge/deploy without owner approval. Owner can start Codex implementation explicitly using this spec after reviewing it.

## M2 responsive functional gate and branding backlog — owner direction, 29 November 2026

Responsive is mandatory functionality, not a cosmetic breakpoint pass. Test at representative CSS viewport widths 320, 360, 390, 430, 768, 1024, 1280, 1440 and 1920 px; tablet portrait/landscape and narrow desktop windows. Use content-driven breakpoints, not device-specific hacks. HP layout reflows into compact cards/lists and bottom navigation; tablet adapts columns/sidebar; desktop retains Ledger-inspired layout. All implemented features remain reachable and usable at all sizes, even if moved into a More menu or contextual controls. Do not remove capabilities to fit. No unintended page-level horizontal overflow, clipped financial amounts, inaccessible actions, overlapped content, clipped charts, or hidden form controls. Wide data tables may use explicitly scoped scrolling or a readable list/detail alternative without losing information or actions. Respect safe-area insets, virtual keyboard, dynamic viewport height, scroll/focus, readable text and touch targets; avoid hover-only interaction. Resizing/rotation must preserve active view and unsaved form input. Test long names, large/negative rupiah amounts, empty/loading/error/pending/success states, keyboard and reduced motion in both themes. Verify navigation, quick entry validation, feedback, help and existing M1 diagnostic flow at representative sizes; include screenshots plus interaction-test results, not screenshots alone. Simulated browser viewport tests are distinct from owner tests on physical Android/iOS/tablet; record gaps honestly. Treat broken layout/function as gate blockers; subjective visual polish may remain backlog.

Branding backlog: product name, tagline, logo/wordmark, icon/manifest identity, landing page and launch copy to be reviewed later before commercial release. Continue using Gajian Terkendali 2.0 / GT Lab as working name; no rename, new brand or domain purchase now. Keep identity configurable where practical so later branding does not require rewriting app logic. Launch-first remains the priority; no change to mandatory finance, security, privacy or release gates.

## M2.8 — Implementasi v0.2.0

Shell memakai grid mobile-first. Lebar konten memungkinkan kartu dan grafik berpasangan pada 44rem dan sidebar masuk pada 62rem. Navigasi bawah, daftar transaksi dan drawer mempertahankan akses pada HP. Desktop memakai sidebar, topbar pencarian dan aksi Catat. Tema memisahkan token permukaan, teks, grafik dan feedback. Dialog native menangani modal, Escape dan fokus. Tampilan pendek memakai scroll internal dan inset aman.

Dashboard dan quick entry memakai Finance Engine M1 dengan metadata demo lokal. Perhitungan Rp0 per hari pada fixture awal berasal dari kas Rp1.500.000 dikurangi alokasi Rp1.500.000. Pengaturan menampilkan lisensi yang ikut di `dist/licenses/`. Menu M2 mencakup Ringkasan, Transaksi, Rekening, Rencana, Panduan dan Pengaturan; IA Anggaran, Insight dan Laporan masih tercatat dalam proposal. [Bukti pengujian dan batas](M2_VERIFIKASI.md)

## M2.9 — v0.2.1 Contrast-led Minimalism (bounded refinement, 29 November 2026)

Owner approves the proposed top-ten refinement direction with hierarchy first, restrained 60–30–10 composition and more perceptible motion. Reference images are guidance for hierarchy, contrast, transaction readability, and chart treatment, not layouts/assets to copy. Preserve Ledger-inspired responsive shell, Calm Financial Confidence, Google Sans Flex, Solar icons, and Sage & Ink identity. Do not reopen M2 architecture or expand scope. One bounded refinement sprint, then M3 core migration preparation.

### Visual hierarchy and color
- 60–30–10 is a compositional heuristic, not an exact pixel-area quota: neutral ivory/off-white or ink/near-black base, white/graphite surfaces, selective sage/mint primary accent. Candidate light base #F7F6F2, surface #FFFFFF, action #347A58, ink #19221E; dark base #111214, surface #202226, accent #A9DFC1, ink #F4F5F6. Refine hues/saturation/lightness independently by theme for legibility and contrast; do not enforce all hexes everywhere.
- Functional lilac/clay/amber/rose/blue may appear where meaningful (transfer, expense, chart distinction, state); keep each view restrained. Normal expenses are not risk errors. Use icon/text/sign as well as color. Prefer typography, weight, alignment, spacing, and differentiated surface sizes over decorating every card. Preserve compact information density; one strong focal point, secondary metrics, coherent chart/list rhythm. No ornamental glassmorphism, neon or forced gradients. Validate actual contrast to WCAG AA targets including action text, badges, chart labels, focus and status states.
- Improve metric wording and contextual help using only actual demo data: Total saldo rekening is the sum of tracked account balances including savings; income/expense are external flows including actual fees as applicable; transfer principal is neutral; safe-to-spend is a demo estimate with stated 20-day assumption. Display period/scope honestly: current aggregate covers all demo session rows; do not relabel it as current-cycle total unless it really filters. Separate account holdings from planned allocations, do not invent savings amounts or double-count reserves. Show shortfalls accurately; zero free-to-spend alone does not mean failure. Full savings/allocation model and period engine remain M3/M4.
- Mobile transaction list: readable date grouping, distinct type chips (income sage, ordinary expense muted clay, transfer lilac or mineral), category separate from type, direction/amount, source/destination and actual fee accessible. Keep desktop table and tablet adaptable; do not hide fields merely for appearance. Quick entry: amount-first hierarchy, clear type selector, account/category/date, optional note, accessible save, focus and feedback. Preserve draft/validation/retry/conflict behavior. No new financial features. Charts: real demo series, scale/labels/legend/selection and touch detail; no fabricated trend, arbitrary financial health score or chart smoothing that changes data.

### Motion is a deliverable, not optional decoration
- Provide perceptible, purposeful navigation transitions, button press/active selection feedback (~120–180 ms), drawer enter/exit (~250 ms), bar/chart transitions when real values change (~300–350 ms), and numeric transitions toward exact confirmed display values (up to ~500 ms). Process indicator/skeleton, confirmed success check/toast, and persistent actionable error feedback must be distinct. Use lightweight CSS/SVG or minimal React logic; avoid additional runtime dependencies unless necessary and separately approved/licensed. Preserve reduced-motion preference: immediately render final states and disable nonessential animations; no flashing or excessive motion.
- Motion must not delay persistence, artificially extend loading, leak masked amounts, announce every intermediate counter value to assistive technology, shift layout/focus, restart on every render, interfere with scroll/keyboard/touch, or signal success before confirmed local readback. No remote storage claims for demo. Handle interruption/rapid updates; final displayed numbers always match the canonical result. Existing M1 diagnostics and data contracts unchanged.

### Acceptance and stopping rule
One PR for lab v0.2.1; no finance engine, OAuth scope, Sheets schema, legacy, paid infrastructure or actual migration changes. Re-run existing 56-test baseline plus appropriate UI tests; preserve 53 M1 regressions. Re-run responsive matrix 320/360/390/430/768/1024/1280/1440/1920 in both themes with real interaction, no overflow, safe-area, short viewport, keyboard, large/negative nominal, privacy toggle, and draft through rotation. Test motion in normal and reduced-motion modes, including final value correctness, interrupted transitions and no masked-value exposure; provide screenshots in both themes on HP/tablet/desktop and short video or deterministic browser test evidence of actual animations. Include honest device/browser gaps, build/typecheck, notices, rollback and docs/progress. Visual QC once against this brief; fix functional/accessibility issues, defer subjective fine tuning. Code merge/deployment still requires explicit owner approval. M2 v0.2.0 gate remains accepted; public release gates unchanged.

### Implementasi dan bukti

Estimasi harian menjadi fokus pada permukaan ink, diikuti saldo rekening dan arus eksternal. Tabel dan daftar memakai chip jenis yang konsisten. Grafik mempertahankan seri demo dan mendukung pemilihan dengan sentuh atau keyboard. Penyimpanan lokal berlangsung langsung dan sukses mengikuti hasil baca balik. Motion dan reduced motion diverifikasi di Chromium. [Detail implementasi, screenshot, dan hasil uji](M2_9_VERIFIKASI.md)

## v0.2.2 — Catat dan Safari iPhone

Kolom nominal dan biaya memakai `CurrencyInput` di atas komponen `Input` bersama. Tampilan mengelompokkan digit dengan titik dan memakai keyboard numerik. Komponen meneruskan digit tanpa separator atau string kosong ke draf. Teks yang ambigu tetap bisa dikoreksi dan memicu validasi form. Validasi transaksi menerapkan integer rupiah aman dengan nominal lebih dari nol serta biaya opsional. Komponen yang sama dapat dipakai untuk saldo awal, anggaran, utang, dan tabungan, dengan aturan validasi masing-masing.

Kontrol tanggal tetap memakai picker native. Kolom grid dapat menyusut di bawah ukuran intrinsik kontrol. Batas ukuran tanggal mencakup padding dan border. Sheet mengikuti tinggi serta offset Visual Viewport, dengan scroll internal ke kontrol fokus saat ruang menyusut dan padding safe area tetap aktif. [Temuan, cakupan uji, dan checklist iPhone](V0_2_2_VERIFIKASI.md)
