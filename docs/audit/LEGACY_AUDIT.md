# M0 — Audit legacy Gajian Terkendali

28 November 2026 · Kajian untuk persetujuan pemilik.

Baseline repository `main` terverifikasi pada `14397bf4b45968c6aebf3dae8dc678930dc4a426` (merge PR #2). Audit membaca AGENTS, README, HANDOVER, PROGRESS, CHANGELOG, dan tujuh dokumen baseline di `docs/`. Source yang diperiksa adalah kandidat patch v1.3.2 dengan provenance dari lampiran. Versi yang berjalan di 1.x dan isi workbook aslinya masih perlu dikonfirmasi.

ZIP lulus uji CRC untuk lima entri. Berkas diperiksa secara lokal. `AUDIT_INPUT.md` menjelaskan provenance dan batas bukti, sementara langkah pemasangan di README patch diperlakukan sebagai materi referensi. Repository audit menyimpan dokumentasi dan skrip pemeriksaan lokal dengan fixture dummy. Persetujuan saat ini mencakup audit dan persiapan engineering.

| Artefak | SHA-256 |
| --- | --- |
| ZIP | `1a8352b129be91c4a16e28eb9b1b9a3574ca281f0a6ad2935401a48f92129aa3` |
| `Code.gs` | `b1f2aade0534ba654195166808ae6264a42bf9fa3110a3e0eeb59f9ddb114f4a` |
| `Index.html` | `1081aa596c980ad47a14c188aa04ed5e4435fd04a910b040fa32d5fe36f3b447` |
| README patch | `a317067987b0219f057e8083ae4aca48d17c83878026f9cb13ff9a49b75f51db` |
| Referensi PNG | `2bb1c5ec981d84b0b03f48c7d2f20f674b2d49dd996e05db2f1c756955410602` |

## Struktur dan dependensi

- `Code.gs` (924 baris) memuat entry point `doGet` dan `onOpen`, operasi baca/tulis, binding workbook, parsing, agregasi, aturan finance, dan pembuatan formula. Layanan runtime yang dipakai ialah HtmlService, SpreadsheetApp, PropertiesService, ScriptApp, Session, Utilities, dan LockService. `getDashboardBundleV11` berbagi hasil pembacaan ledger antarfungsi untuk satu respons.
- `Index.html` menyatukan markup, CSS, ikon SVG inline, dan JavaScript. Alur UI berjalan lewat RPC asinkron `google.script.run`, dengan status dan sequence guard untuk respons dashboard/insight. Format rupiah dan tanggal memakai API browser, dan font Google Sans Flex dimuat dari Google Fonts. Tidak ditemukan package manager, manifest Apps Script, library eksternal JavaScript, konfigurasi deployment, atau suite otomatis dalam lampiran.
- Data dibaca langsung dari Google Sheets menurut nama tab, koordinat, urutan kolom, dan tipe nilai Apps Script. Formula yang ditemukan di source ditulis ke kolom H–J utang. Detail kontrak dan ketidakpastian ada di [Skema dan aturan finansial](SCHEMA_AND_RULES.md).
- Target 2.0 di baseline ialah frontend statis, OAuth frontend dengan `drive.file`, spreadsheet milik pengguna, dan finance engine terpisah dari UI/adapter. Validasi kepemilikan, cakupan per-file, origin, kuota dan kelayakan Rp0 menjadi bukti M1 setelah persetujuan.

## Inventaris dan peta wishlist

| ID | Fitur dan perilaku kandidat | Jejak source | Padanan dan perluasan 2.0 |
| --- | --- | --- | --- |
| F01 | Instalasi salinan pribadi, menu ikat workbook dan tombol buka URL `/exec`, validasi binding proyek | `Code.gs:16–20,893–924` | M1/M6 file milik pengguna, OAuth per-file, onboarding, disconnect. Pertahankan akses ke 1.x dan panduan pembukaan salinan. |
| F02 | Setup tanggal gajian dan baseline, estimasi gaji, saldo awal tujuh rekening bawaan, konfirmasi perubahan, kunci setelah transaksi aktif/budget tersimpan, penanda Setup ditinjau walau Rp0 | `Code.gs:140–234`, `Index.html:128–150` | M3 setup dan siklus gajian. Periode fleksibel dan multi-income masuk wishlist M4/M5. |
| F03 | Rekening tambahan dengan nama unik tanpa beda kapital, saldo awal Rp0, maksimum 50 total, pengaturan saldo lewat Setup | `Code.gs:790–817` | M3 registry rekening stabil. Peran rekening dan rekomendasi M4. Pertahankan referensi lama ketika menambah kemampuan kelola rekening. |
| F04 | Quick entry pemasukan, pengeluaran, transfer, nominal rupiah, tanggal, rekening, kategori tetap, catatan, fee, pilihan cicilan; umpan balik dan ajakan budget sesudah gaji | `Code.gs:8–91`, `Index.html:111–149` | M3 transaksi inti. Kategori/ikon kustom, split, favorit, bulk dan recurring tetap backlog. |
| F05 | Transfer beda rekening, preview debit/kredit/biaya, nominal diterima opsional dan selisih digabung dengan biaya admin | `Code.gs:31–40,247–263`, `Index.html:119,149` | M3 transfer dan biaya. Backfill komponen hanya jika ada bukti terpisah. |
| F06 | Beranda saldo tersedia, keseluruhan aset kas, total tabungan, saldo rekening non-kantong, ringkasan siklus, peringatan baseline/masa depan, refresh, ringkasan kalender minggu/bulan/tahun dan utang aktif | `Code.gs:235–273,832`, `Index.html:55–56,125,502–516` | M2/M3 dashboard responsif; M4 safe-to-spend sebagai metrik terpisah dari saldo kas tersedia. Dashboard kustom tetap backlog. |
| F07 | Riwayat sepuluh baris terakhir menurut urutan ledger, status tercatat/batal, konfirmasi dua klik, pembatalan tanpa hapus dan pencatatan ulang manual | `Code.gs:547–584`, `Index.html:234–271` | M3 koreksi berjejak. Search/filter, edit terkontrol, pagination dan favorit dapat ditambahkan pada tahap berikut. |
| F08 | Budget siklus, fallback alokasi template, manual atau preset 50/30/20, 70/20/10, 60/25/15, estimasi atau gaji tercatat, preview tanpa write, pos belum dipetakan dan sisa anggaran | `Code.gs:275–433`, `Index.html:153–232` | M3 budget dan mapping. M4 rekomendasi dan multi-income, M5 kalender/target yang lebih fleksibel. |
| F09 | Daftar utang aktif/lunas, daftar prioritas jatuh tempo, pokok awal, pembayaran tertaut, status, tanggal mulai, catatan, cicilan bulanan dan estimasi jumlah pembayaran | `Code.gs:435–507,818–825`, `Index.html:274–330` | M3 debt tracking/repayment. Simulasi cicilan sebelum checkout dan kalender kewajiban tetap backlog M5. |
| F10 | Visibilitas utang di dashboard, total yang tampil, rasio seluruh utang aktif termasuk yang disembunyikan, estimasi gaji sebagai fallback dan peringatan rasio parsial/30% | `Code.gs:826–832`, `Index.html:491–507` | M3 parity; perluasan debt-to-income pada reports. Visibilitas tampilan tetap terpisah dari akses ke file. |
| F11 | Hapus salah input dari kartu aktif/lunas dengan konfirmasi, hanya bila ID unik dan bebas referensi aktif maupun batal | `Code.gs:514–542`, `Index.html:303–321` | M3 parity. Pertahankan pemeriksaan lintas status, dan sepakati jejak perubahan 2.0. |
| F12 | Insight mingguan sejak Senin, minggu sebelumnya dengan hari sepadan, grafik harian, kategori dan highlight, indikasi cakupan baseline. Laporan bulanan/tahunan menurut bulan pilihan, serta status cakupan periode | `Code.gs:592–686,860–889`, `Index.html:333–414` | M3/M5 cash flow dan rincian laporan. M4 kebocoran, anomali, perbandingan bulan/proyeksi. Ekspor, net worth penuh, PDF/CSV/Excel masih backlog. |
| F13 | Kantong tabungan berdasarkan rekening, agregat dan saldo per kantong, isi/tarik via transfer, shortcut dari budget dan kategori pengeluaran | `Code.gs:832–858,882–889`, `Index.html:120,149,335–358,520–521` | M3 pockets. M4 cadangan dan M5 goals/dana darurat/sinking funds. Aturan akses cadangan privat memerlukan keputusan. |
| F14 | Panduan awal tiga langkah, status sesuai data, tombol bantuan, system check tab/header/setup/mapping/timezone dan peringatan workbook lama/berisi aktivitas | `Code.gs:694–787`, `Index.html:419–487` | M2/M6 Help Center, pencarian, onboarding ulang, context help, troubleshooting dan demo dummy. |
| F15 | Navigasi mobile, komponen status/toast, format `id-ID`, grafik dan dukungan CSS reduced motion | `Index.html:1–53,110–118,364–410` | M2 parity antarmuka. Tema, tabel desktop, chart interaktif, dashboard kustom, skeleton/swipe dan optimistic UI tetap terbuka. |
| F16 | Endpoint ringkasan bulanan dan budget v0.6 masih ada. UI memakai bundle dan budget v0.7, dengan v0.6 sebagai sumber mapping dan fallback alokasi | `Code.gs:94–135,283–345,380–403` | M3 telusuri konsumen selain UI sebelum menetapkan kontrak kompatibilitas. Pertahankan perilaku yang masih digunakan. |

Seluruh kelompok wishlist tetap terbuka. PWA, antrean offline, sync/retry antardevice, backup/export/restore, otomasi migrasi dan tes, lisensi/aktivasi, demo, lisensi font, feedback/release notes, dan mekanisme lifetime update perlu pembuktian tersendiri. Artefak patch tidak memberi bukti fitur tersebut sudah berjalan pada 1.x. Tab `Jurnal` dan `Rekap Tahunan` terdeteksi oleh diagnostik saja. Fitur workbook di luar kandidat source masih perlu diinventarisasi terhadap template bersih.

## Temuan dan risiko

Prioritas **tinggi** memblokir persetujuan migrasi perilaku terkait. **Sedang** memerlukan mitigasi sebelum fitur bersangkutan digunakan. Temuan kondisional bergantung pada konfigurasi atau data yang belum tersedia.

| ID | Prioritas dan bukti | Dampak dan tindakan yang diusulkan |
| --- | --- | --- |
| A01 | Tinggi, kondisional · `Code.gs:1–6,893–924`; manifest/deployment tidak tersedia | Binding menyimpan ID file dan proyek. Pembatasan akses web app bergantung pada konfigurasi Apps Script. Verifikasi bukti konfigurasi yang disanitasi dan ekspektasi editor/workbook. M1 menguji izin file dan isolasi dua akun dummy. |
| A02 | Tinggi, teramati O01 · `Code.gs:61–71`, `Index.html:118–121,149` | Retry atas ID dengan muatan berbeda mengembalikan sukses duplikat; kehilangan respons lalu berpindah tipe dapat menghasilkan ID baru. Kaitkan ID ke muatan kanonis, tolak konflik dan uji retry lintas refresh serta cancel. |
| A03 | Tinggi, teramati O02 · `Code.gs:247–257,306–319,628–642` | Baris edit manual dengan rekening tak dikenal dapat muncul di budget dan insight, sementara saldo/kalender menolaknya. Validasi satu kali, laporkan baris anomali dan rekonsiliasi seluruh agregat. Ada perbedaan validasi tipe, integer, fee, dan status antar pembaca lama. |
| A04 | Tinggi, statis · `Code.gs:159–168,198–218` | Setup membaca saldo menurut nama, lalu menulis kolom B menurut urutan akun tetap. Jika pengguna menukar baris akun, simpan bisa memindahkan saldo awal ke rekening lain. Deduplikasi nama dan verifikasi urutan/ID sebelum write. |
| A05 | Tinggi, sebagian teramati O04 · `Code.gs:172–223,561–584` | Kunci baseline terbuka bila seluruh transaksi dibatalkan. Konfirmasi saldo awal tidak menyimpan versi/jejak dan pembatalan hanya mengubah status. Putuskan kebijakan koreksi historis, alasan dan timestamp, lalu uji dampak terhadap jejak dan utang. |
| A06 | Tinggi, statis/kondisional · `Code.gs:497–504,453–470,774–777` | Baris utang ditulis sebelum formula. Kegagalan parsial/locale atau beda zona waktu dapat membuat H–J dan UI berbeda. Pembayaran sebelum baseline dapat mengurangi utang bila sejak mulai pencatatan, walau dikecualikan dari saldo. Uji Sheets dummy; bandingkan kedua jalur dan sepakati periode berlakunya. |
| A07 | Tinggi, statis · `Code.gs:55–90,195–223,416–432,514–541,561–583` | Lock mengoordinasikan jalur Apps Script dalam lingkup lock. Edit manual/API, write parsial, dan klien 2.0 dapat berada di luar lingkup. Jangan menjanjikan exactly-once atau concurrency aman dari satu batch; uji konflik, operasi idempoten, partial failure dan pemulihan. |
| A08 | Sedang, statis · `Code.gs:380–431`, `Index.html:171–232` | UI mengganti basis yang tersimpan dengan gaji terkini saat refresh draft. Mengubah preset tanpa menerapkannya dapat menyimpan label yang tidak mencerminkan angka. Perlihatkan basis tersimpan versus basis baru dan uji setelah gaji tambahan/batal. |
| A09 | Sedang, teramati O03 · `Code.gs:618–642` | Satu pengeluaran berbiaya menghasilkan dua komponen dalam `transactionCount` insight mingguan. Definisikan apakah UI akan menampilkan jumlah transaksi atau komponen; total biaya perlu tetap sama. |
| A10 | Sedang, statis · `Code.gs:25–54,149–168,828–830` | Penulisan menetapkan batas integer, beberapa pembaca hanya memeriksa finite, dan agregat belum memeriksa rentang integer aman. Saldo berjalan boleh negatif; nominal utang bisa tertutup oleh batas nol. Tetapkan kebijakan input/aggregate dan signal saldo negatif atau kelebihan cicilan tanpa mengubah transaksi diam-diam. |
| A11 | Sedang, kondisional · `Code.gs:44–46,475–488`, `Index.html:235–250,274–321` | Source memitigasi input formula di catatan/nama dan banyak render dinamis memakai `textContent`. Validasi ulang literal pada impor, Sheets dan ekspor CSV, serta sanitasi catatan/error di log. Google Fonts adalah permintaan eksternal; putuskan fallback, distribusi dan lisensi. |
| A12 | Sedang, statis · `Code.gs:65–69,357–361,514–536,832,886–889` | Baca linear seluruh ledger, beberapa kali pada budget/laporan; ID duplikat atau sheet besar dapat menaikkan latensi dan kuota. Ukur pada fixture skala realistis, periksa duplikasi, pagination dan read amplification sebelum menetapkan SLO. |
| A13 | Sedang, statis · `Code.gs:738–786` | Pemeriksaan instalasi berfokus pada tab/struktur dasar, zona waktu dan hitungan baris. Ia tidak membuktikan validasi data, kecocokan formula, keunikan ID, akses atau kelengkapan workbook. Tambahkan preflight migrasi dengan hasil yang dapat ditinjau pemilik. |
| A14 | Sedang, statis · `Code.gs:803–816,845–857`, `Index.html:339–353` | Nama menjadi pengenal rekening dan pilihan kantong saat ini mengubah klasifikasi saldo berjalan. Mutasi histori nama/pocket butuh identitas stabil dan keputusan tentang laporan historis agar saldo, tabungan serta cadangan tidak dihitung ganda. |

Pemindaian pola terhadap tiga file legacy menemukan 0 kecocokan untuk API key Google, OAuth token, private key, email, URL Sheets langsung, dan assignment field credential umum. Pemeriksaan ini berbatas pola. Binding aktual, sharing dan script properties runtime belum tersedia. Temuan di atas adalah kajian defensif source dan hasil fixture lokal.

## Hasil dan kelanjutan

Skrip lokal menjalankan 12 pemeriksaan dalam Node; 8 pemeriksaan baseline dan 4 observasi penyimpangan menghasilkan keluaran yang diharapkan. Pemeriksaan markup statis mendapatkan 153 ID unik dan semua rujukan literal `$('…')` ditemukan. [Rencana regresi, hasil aktual, dan migrasi](REGRESSION_AND_MIGRATION.md) merinci bukti dan pengujian yang tertunda. [Kajian UI dan keputusan](DESIGN_AND_DECISIONS.md) mencatat hasil telaah visual serta persetujuan yang dibutuhkan. M0 masuk review dan M1 menunggu persetujuan terpisah.
