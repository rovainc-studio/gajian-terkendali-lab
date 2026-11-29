# Visual direction
Reference: Ledger dashboard (user supplied; inspiration, not assets to copy). Original visual-reference.png is in GT2_Handover.zip; attach to repository separately if not present. Compact sidebar desktop, bottom nav mobile; neutral solid surfaces, thin borders, restrained accent, clear metric typography, dense readable tables, selective chart color. No glassmorphism/backdrop blur or decorative gradients. Proposed radius 8–12 px; Google Sans Flex subject to license. Visual direction approved by owner on 29 November 2026: Sage & Ink / Calm Financial Confidence. Exact component tokens remain candidates until visual and contrast review. Use transform/opacity, reduced-motion, keyboard accessibility, visible focus, contrast, responsive and low-end Android testing. Safe-to-spend prioritized on mobile; quick entry easy to reach. User guide accessible in navigation and contextual help.

## M2.1 — Arah visual dan pengalaman (disetujui 29 November 2026)

**Sage & Ink — Calm Financial Confidence.** Pengguna ingin memahami bahwa penghasilan yang habis untuk kebutuhan bukan otomatis kegagalan; utang harus terlihat sebagai kewajiban dengan rencana realistis, bukan sumber tekanan yang sengaja diperbesar. Ketenangan berdasarkan data, bukan jaminan atau optimisme palsu. Hindari estetika pinjaman, promosi kredit, pesan menghakimi dan warna alarm berlebihan.

Ledger tetap referensi struktur, hierarki angka, kepadatan informasi, tabel dan navigasi. Referensi kombinasi warna tambahan digunakan untuk palet saja, bukan layout, ilustrasi, tipografi serif atau dekorasi botanical. Gunakan permukaan solid, tonal contrast halus, charcoal netral untuk dark mode (bukan hijau lumut), sage/mint sebagai aksen, dusty lilac sebagai warna pendamping. Google Sans Flex kandidat utama; validasi lisensi dan distribusi font sebelum implementasi. Pertahankan reduced motion, focus terlihat, label/icon selain warna dan kontras yang terukur.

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
