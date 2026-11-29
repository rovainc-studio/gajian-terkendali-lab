# M3.0 — Audit legacy dan persiapan Core Finance

29 November 2026 · Untuk review pemilik · Basis lab v0.2.2, `a5de1271c582d5d7e3ee5c45c0e28d6ae8adb728` (PR #13).

Baseline GT 1.x yang dikonfirmasi pemilik adalah **v1.3.2 Patch Hapus Utang** dengan template asli. M0 diterima sebagai dokumentasi. Paritas runtime dan kesiapan migrasi masih terbuka. M3.0 mencakup audit repositori, kontrak usulan, dan kriteria penerimaan. Pekerjaan atas workbook dibatasi pada validasi dummy di tahap berikutnya setelah persetujuan. Deployment GT 1.x, master, dan duplikat aktif berada di luar lingkup. [Audit M0](LEGACY_AUDIT.md) · [Keputusan pemilik D01–D02](DESIGN_AND_DECISIONS.md#owner-review--28-november-2026)

## Inventaris paritas F01–F16

Status berikut membandingkan perilaku kandidat yang dicatat M0 dengan kode dan bukti lab yang tersedia. **Parsial** berarti ada fondasi POC/demo, **belum** berarti perilaku inti belum tersedia, dan **terbuka** berarti cakupan kompatibilitas belum diketahui. Setiap baris masih membutuhkan bukti penerimaan terhadap baseline dummy. Sumber perilaku legacy dan referensi baris ada di [inventaris M0](LEGACY_AUDIT.md#inventaris-dan-peta-wishlist).

| ID | Perilaku GT 1.x yang harus dipertahankan | Status lab dan jalur penerimaan |
| --- | --- | --- |
| F01 | Salinan pribadi, binding workbook/proyek, menu buka aplikasi dan pemulihan akses. | Parsial. M1 membuktikan kepemilikan dan isolasi per-file untuk POC. M3.6 menguji jalur opt-in dummy dan akses kembali ke 1.x; onboarding lengkap di M6. R07–R09. |
| F02 | Hari gajian, baseline, estimasi gaji, saldo awal tujuh rekening, konfirmasi/kunci setup, setup selesai walau Rp0. | Belum. M3.1 untuk baseline dan saldo, M3.4 untuk siklus dan estimasi, M3.5 untuk status bantuan. R01. |
| F03 | Tambah rekening, nama unik tanpa beda kapital, saldo awal Rp0, batas legacy 50 rekening dan kelola saldo lewat Setup. | Belum. M1 punya dua nama tetap. M3.1 menjamin identitas stabil, benturan nama dan kebijakan batas. R01. |
| F04 | Quick entry pemasukan/pengeluaran/transfer, tanggal, rekening, kategori, catatan, fee, cicilan tertaut dan ajakan budget sesudah gaji. | Parsial. Catat demo tersedia dengan kategori ringkas; M3.2 menghubungkan ledger, kategori granular/kustom dan pencarian. M3.4 menutup ajakan budget dan cicilan. R02–R05. |
| F05 | Transfer beda rekening, preview debit/kredit/biaya, nominal diterima opsional, biaya gabungan pada histori. | Parsial. Engine M1 menerima pokok dan fee; M3.2 melengkapi preview dan nominal diterima; M3.6 membuktikan impor biaya gabungan. R02/R09. |
| F06 | Kas total, tabungan, kas tersedia, saldo per rekening, ringkasan siklus/kalender, refresh, utang aktif dan peringatan data di luar cakupan. | Parsial. Dashboard M2 demo dan grafik; M3.1/M3.4 menyediakan dasar saldo/siklus, M3.5 membuktikan seluruh tampilan dengan data hasil engine dan cakupan periode. R02/R06. |
| F07 | Sepuluh catatan terakhir menurut urutan ledger, status, konfirmasi pembatalan dan riwayat utuh, koreksi dengan pencatatan ulang. | Parsial. Daftar dan cari teks demo tersedia; M3.2 melengkapi urutan riwayat terbaru dan dropdown, M3.3 menangani pembatalan serta koreksi tertaut. R03. |
| F08 | Budget per siklus, fallback lama, manual/preset 50/30/20, 70/20/10, 60/25/15, basis gaji aktual/estimasi, preview dan sisa termasuk pos belum terpetakan. | Belum. Alokasi dashboard masih tetap. M3.4 menyediakan budget dan fallback; M3.6 memverifikasi mapping historis. R04. |
| F09 | Utang aktif/lunas, urutan jatuh tempo, pembayaran tertaut, catatan, cicilan bulanan, estimasi jumlah pembayaran. | Belum. M3.4 menguji kewajiban, pembayaran, pembatalan dan estimasi. R05. |
| F10 | Visibilitas utang di dashboard; rasio mencakup utang aktif tersembunyi, fallback estimasi gaji, rasio parsial dan ambang 30%. | Belum. M3.4 menghitung rasio dan M3.5 membuktikan tampilannya. R05. |
| F11 | Hapus utang salah input dari kartu aktif/lunas setelah konfirmasi, dengan ID unik dan tanpa referensi pada status apa pun. | Belum. M3.4 menguji kasus bebas referensi, batal, ID ganda dan balapan hapus/bayar. R05. |
| F12 | Minggu kalender mulai Senin, pembanding hari sepadan, grafik, kategori/highlight, pilihan bulan dan ringkasan tahun, status cakupan. | Parsial. Grafik demo belum membuktikan laporan historis. M3.5 menyelesaikan laporan inti; ekspor dan laporan lanjutan ada di backlog. R06. |
| F13 | Kantong berbasis rekening, saldo per kantong, isi/tarik lewat transfer dan shortcut dari budget/kategori. | Parsial. Satu rekening demo berlabel tabungan. M3.1 menetapkan klasifikasi, M3.2 membuktikan mutasi, dan M3.5 menutup shortcut serta pelaporan. R02/R06. |
| F14 | Panduan awal tiga langkah, status berdasarkan data, bantuan, pemeriksaan tab/header/setup/mapping/timezone dan peringatan workbook lama. | Parsial. Panduan M2 dan diagnostik M1 tersedia. M3.5 menguji status setup dan bantuan; M3.6 preflight struktur; bantuan lanjutan di M6. R01/R07/R09. |
| F15 | Navigasi mobile, status/toast, format id-ID, grafik, reduced motion. | Parsial. Fondasi dan bukti Chromium v0.2.2 tersedia; M3.5 menguji alur core dan mempertahankan perilaku input, aksesibilitas dan layout. R07. |
| F16 | Endpoint bulanan/budget v0.6, bundle/budget v0.7, mapping dan fallback v0.6. | Terbuka. M3.0 belum menemukan bukti tentang konsumen eksternal; M3.4 menguji fallback/mapping; M3.6 mencatat inventaris konsumen dan keputusan kompatibilitas. R04/R09. |

[Bukti M1](../M1_VERIFIKASI.md) · [Bukti v0.2.2](../V0_2_2_VERIFIKASI.md) · [Matriks R01–R10](REGRESSION_AND_MIGRATION.md#matriks-regresi-yang-direncanakan)

## Artefak dan sisa audit M0

Pencarian mencakup checkout `origin/main`, path pada riwayat Git yang tersedia, dan direktori lampiran di workspace. Bukti historis di repositori dapat ditinjau dalam bentuk dokumentasi. Hash referensi mengidentifikasi byte yang diaudit pada M0 dan perlu dihitung ulang ketika berkas tersedia.

| Artefak | Tersedia atau terverifikasi di M3.0 | Bukti yang diperlukan |
| --- | --- | --- |
| ZIP v1.3.2, `Code.gs`, `Index.html`, README patch, PNG, `AUDIT_INPUT.md` | Berkas absen. M0 mencatat CRC ZIP dan lima SHA-256 (ZIP, kedua source, README, PNG). | Pemilik menyediakan artefak yang aman dibagikan beserta provenance. Cocokkan SHA-256 per berkas dengan tabel M0. Catat hash serta hubungan ke sumber asli jika sanitasi mengubah byte; tinjau sanitasi dan hak pakai (D08). |
| Template asli / `TEMPLATE_BERSIH_Gajian_Terkendali_v1.1.xlsx` | Berkas absen. Review PR #3 mendokumentasikan inspeksi statis template arsip paket v1.3.1, termasuk skema dan data kosong; kesetaraan runtime dengan patch v1.3.2 masih terbuka. | Template bersih yang disanitasi, hash dan versi/provenance. Bandingkan struktur XLSX dengan hasil konversi Google Sheets dan tab opsional pada workbook dummy baru. |
| Manifest `appsscript.json` dan konfigurasi runtime | Absen; M0 juga tidak menemukannya di lampiran. | Ekspor manifest yang disanitasi dan catatan pemilik tentang runtime, scope, trigger, mode eksekusi, sharing serta fingerprint/versi rilis. Gunakan konfigurasi dummy untuk pembuktian; metadata rilis hanya dari bukti yang disediakan pemilik. |
| Scaffold dan fixture legacy | `legacy-checks.cjs` tersedia dengan mock dalam memori dan tanggal tetap. Sintaks skrip lulus `node --check`; eksekusi T01–T08/O01–O04 terblokir tanpa kedua file sumber. | Putar ulang fixture pada source yang cocok dengan hash/provenance. T01–T08 adalah baseline; O01–O04 mendokumentasikan deviasi legacy dan menjadi pembanding untuk perbaikan yang disetujui. Lengkapi dataset dummy dan keluaran harapan R01–R10. |
| Fixture POC/demo modern | `src/finance/dummy.ts`, `src/m2/demo.ts` dan mock `tests/` tersedia. | Gunakan untuk regresi lab. Pembandingan paritas memerlukan input berformat legacy dan oracle rekonsiliasi independen. |

[Hash referensi M0](LEGACY_AUDIT.md#m0--audit-legacy-gajian-terkendali) · [Review template](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/3#issuecomment-7241076543) · [Scaffold](legacy-checks.cjs)

| Audit terbuka | Pembuktian pada artefak bersih/workbook dummy baru |
| --- | --- |
| Struktur dan konversi tab | Rekam tab inti `DATA MOBILE v0.2`, `SETUP GAJIAN v0.5`, `BUDGET GAJIAN v0.6`, `UTANG v0.7`; tab per siklus, rekening tambahan, kantong dan buka aplikasi; serta `Jurnal`, `Rekap Tahunan` dan tab lain. Bandingkan header/urutan, jenis sel, kolom K–L opsional, tab tersembunyi, validasi, proteksi, named range, filter dan tab yang tercipta saat runtime. Dokumentasikan dampak tab historis sebelum menentukan pemetaan. |
| Formula | Inventaris formula XLSX dan hasil konversi. Cocokkan UTANG H–J (`SUMIFS`, `MAX`, `IF`, `TODAY()`) dengan engine per ID utang: pokok, belum mulai/prabaseline, pembayaran hari ini/masa depan, batal, lebih bayar dan perubahan hari. Catat parse error, pemisah argumen, range, nilai efektif, dan efek gagal parsial saat pembuatan formula. |
| Locale dan timezone | Rekam locale, format IDR, separator, tipe Date/serial/string ISO, zona workbook dan Apps Script, serta konfigurasi kalkulasi. Bandingkan tanggal bisnis pada batas tengah malam, pergantian bulan/tahun, Februari dan akhir siklus; siapkan kasus beda zona untuk mendeteksi drift. `Asia/Jakarta` di mock M0 masih asumsi pembanding. |
| Runtime Google Sheets/Apps Script | Periksa bukti manifest, scope, trigger, binding dan sharing D01. Di dummy yang disetujui, uji pembacaan range dan kalkulasi formula, jalur UI/RPC, setup/tab runtime, data invalid, lock dua klien, edit manual, respons putus serta retry. Catat versi, lingkungan, input dummy, hasil dan selisih. |
| Konsumen dan kapasitas | Inventaris pemakaian endpoint lama dan formula lintas tab dari artefak/bukti pemilik. Ukur jumlah pembacaan, latensi dan kuota pada fixture dummy berukuran representatif sebelum menetapkan batas dukungan. |

[Skema dan aturan sumber](SCHEMA_AND_RULES.md) · [Risiko A01–A14](LEGACY_AUDIT.md#temuan-dan-risiko) · [Rencana bukti M0](REGRESSION_AND_MIGRATION.md)

## Gap Finance Engine M1 → M3

| Area | Kemampuan dan batas saat ini | Gap yang harus ditutup |
| --- | --- | --- |
| Uang, rekening, saldo | Parser enam kolom, dua rekening bernama tetap, saldo awal nol. Agregat integer aman; saldo negatif tetap bertanda; pokok transfer netral dan fee dihitung sekali. `cash` adalah pemasukan − pengeluaran. | Registry ber-ID stabil dan saldo awal bertanggal. Pisahkan aset kas, rekening reguler/kantong, arus per periode dan rencana alokasi. Uji jumlah debit/kredit serta rentang angka per operasi/agregat. |
| Validasi dan kelayakan | Parser M1 memvalidasi bentuk dan nilai dan menolak ID transaksi ganda. Tanggal, kategori dan catatan hanya ada pada model demo, di luar parser. | Kontrak kanonis lintas laporan untuk tanggal, status, rekening, kategori, referensi dan anomali. Bedakan data batal, prabaseline, masa depan dan rusak. Simpan histori mentah untuk rekonsiliasi. |
| Identitas dan keandalan | Format ID khusus M1, isi/posisi tiga baris dummy. Adapter memeriksa header dan baca balik; retry identik dan konflik payload diuji pada POC. Named range dipakai sebagai penanda unik pada batch dummy. Demo menyimpan data per tab. | Identitas baru/migrasi, idempotensi, pembatalan, koreksi, konflik edit manual dan pemulihan kegagalan parsial. Bukti dua klien pada dataset yang dapat berubah; batch dummy sendiri hanya membuktikan lingkup POC. |
| Transaksi dan kategori | Tiga jenis, biaya, rekening asal/tujuan. Demo menyediakan kategori tetap dan pencarian teks. | Nominal diterima dan preview mutasi, registry kategori granular/kustom, tautan cicilan, pencarian plus dropdown, riwayat status dan jejak koreksi. |
| Periode, budget, utang, laporan | `summarize` tidak memakai periode. Demo mengelompokkan baris berdasarkan tanggal di UI, memakai alokasi tetap, dan menghitung rincian kategori dari model demo. | Siklus gajian, snapshot sampai tanggal, budget dan fallback, konsistensi laporan harian/minggu/bulan/tahun, rasio serta status/jatuh tempo utang dari ledger yang sama. |
| Akses dan migrasi | Adapter POC dibatasi file bertanda milik pengguna dan tab dummy `A:F`; gate M1 menerima akses per-file serta persistensi dummy. | Preflight baca saja untuk varian workbook legacy dan dry-run deterministik; pemetaan, snapshot, bukti rekonsiliasi, dan latihan rollback. Jalur diagnostik POC tetap menjadi regresi. |

[Engine M1](../../src/finance/ledger.ts) · [Adapter M1](../../src/google/sheets.ts) · [Fixture/demo](../../src/m2/demo.ts) · [Tes engine](../../tests/ledger.test.ts) · [Tes adapter](../../tests/sheets.test.ts)

## Kontrak dan keputusan pemilik

D02 sudah menyetujui satu engine dan validasi konsisten, ID stabil dengan konflik eksplisit, transfer netral terhadap arus eksternal, fee aktual sebagai pengeluaran, count satu per transaksi, saldo negatif apa adanya, dan koreksi berjejak. Tabel ini merinci keputusan yang masih diperlukan. Setiap persetujuan mencatat opsi, contoh hasil, tahap yang terdampak dan referensi review pemilik. [Prinsip D02](DESIGN_AND_DECISIONS.md#d02--approved-financial-principles)

| ID | Usulan kontrak | Keputusan yang diminta | Gate |
| --- | --- | --- | --- |
| K01 | Gunakan rupiah integer aman. Saldo rekening = saldo awal + mutasi efektif sejak baseline. Kas total = jumlah saldo rekening = saldo awal total + pemasukan eksternal − pengeluaran termasuk biaya. Tabungan adalah bagian dari kas; kas tersedia legacy = kas total − tabungan. Alokasi dan target tabungan memengaruhi rencana, dengan efek kas hanya dari peristiwa nyata. | Sahkan definisi/label, batas rupiah, aturan pembulatan dan kapan rekonsiliasi saldo terpisah boleh dipakai. Bila disetujui, laporkan delta rekonsiliasi secara eksplisit di persamaan kas dan histori. | M3.1 |
| K02 | Baseline berlaku dari awal tanggal bisnis. Simpan tanggal efektif dan waktu pencatatan terpisah. Gunakan ID rekening stabil dan pemetaan nama historis; tandai rekening ditutup dan pertahankan referensi. | Tetapkan zona bisnis, perlakuan tanggal lama/tanggal mendatang, batas rekening, kebijakan klasifikasi kantong historis, dan aturan koreksi baseline/saldo awal, termasuk ketika semua transaksi batal. | M3.1 |
| K03 | Pertahankan granularitas kategori legacy pemasukan/pengeluaran dan tambahkan kategori kustom dengan ID stabil, aturan pengarsipan dan mapping budget. Transfer punya kategori internal. | Sahkan daftar awal, pengelompokan, aturan benturan nama dan dampak rename/arsip di laporan historis; putuskan penanganan kategori lama belum terpetakan. | M3.2 |
| K04 | Transfer baru mencatat nominal dikirim, diterima dan fee aktual. Contoh legacy debit Rp1.020 / kredit Rp950 menyisakan Rp70 beban gabungan. Pertahankan pokok tersimpan dan biaya gabungan historis; tampilkan komponen yang tidak bisa diketahui dari sumber. | Sahkan cara menampilkan selisih dan fee, pembatasan nominal diterima, kategori biaya dan fee historis. | M3.2 |
| K05 | Operasi bertarget ID stabil. Retry identik mengembalikan hasil operasi yang sama; muatan berbeda konflik. Pembatalan menjaga baris asal dan mencatat status, alasan, waktu serta identitas operasi. Koreksi menautkan rekaman lama dan pengganti, dengan satu efek finansial akhir. | Sahkan data yang dicatat untuk jejak, otoritas koreksi, aturan perubahan periode dan replay/race. Tetapkan perlakuan terhadap ID ganda, referensi putus, status asing dan baris rusak, termasuk syarat pemblokiran atau pengecualian eksplisit. | M3.3, diterapkan di M3.6 |
| K06 | Siklus `[mulai, akhirEksklusif)`, hari 29–31 dijepit ke akhir bulan. Pertahankan basis gaji aktual/estimasi, manual/preset, mapping dan fallback v0.6. Alokasi mengikuti basis tersimpan; perubahan gaji memicu perbandingan dan review basis. | Sahkan fallback gaji, perilaku gaji tambahan/batal, rebase budget (manual atau otomatis), aturan pembulatan preset, serta pemetaan fee dan kategori belum terpetakan. | M3.4 |
| K07 | Pokok cicilan mengurangi kewajiban; fee hanya memengaruhi kas/pengeluaran. Rasio mencakup utang aktif tersembunyi; gunakan gaji aktual positif atau estimasi positif, status parsial untuk cicilan belum diketahui, ambang mentah >30%. Hapus hanya bila ID tepat satu dan tidak dirujuk, termasuk oleh transaksi batal. | Sahkan pembayaran sebelum baseline, lebih bayar, jatuh tempo dan prioritas, rasio tanpa penyebut, serta jejak penghapusan. Untuk histori prabaseline, sepakati cara menjaga sisa utang tanpa memasukkan kembali arus yang sudah tercermin di saldo awal. | M3.4 |
| K08 | Gunakan definisi periode eksplisit; bandingkan minggu kalender dengan durasi sepadan dan tampilkan cakupan parsial/kosong. Pembatalan dan koreksi memutakhirkan semua agregat terdampak. | Sahkan definisi hitungan/pengelompokan fee di laporan, tanggal efektif koreksi ketika periode berubah dan cara memperlihatkan laporan historis yang direvisi. | M3.5 |
| K09 | Impor opt-in dari snapshot, pemetaan deterministik, diff per agregat, daftar pengecualian dan jejak baris. Sumber tetap utuh; rancangan cutover menggunakan target terpisah milik pengguna. | D01/D03/D08. Sahkan sumber yang didukung, status konsumen F16, penyimpanan histori anomali/backup, perubahan semantik yang diterima, cakupan editor bersama dan impor sekali/berulang. Persetujuan eksekusi produksi merupakan gate terpisah. | M3.6 |

## Urutan implementasi dan kriteria penerimaan

Urutan di bawah adalah usulan review. Sebelum memulai implementasi, pemilik meninjau kontrak tahap terkait, bukti baseline yang relevan, dan ekspektasi fixture dummy. Tahap berikutnya mencatat input, keluaran yang diharapkan, keluaran aktual, selisih dan persetujuan. Rujukan R01–R10 mengarah ke [matriks regresi M0](REGRESSION_AND_MIGRATION.md#matriks-regresi-yang-direncanakan).

### M3.1 — Rekening, baseline dan saldo awal

- **Dependensi.** K01–K02 dan bukti struktur Setup/rekening/kantong dari M0.
- Dengan fixture nol, baseline dianggap ditinjau setelah konfirmasi. Dengan fixture positif dan negatif, saldo awal masuk tepat sekali dan perhitungan mempertahankan angka negatif serta menolak overflow yang terdeteksi.
- Ubah urutan dan nama rekening dummy tanpa menggeser saldo atau memutus referensi. Duplikat beda kapital, batas legacy dan percobaan perubahan baseline setelah histori tercatat menghasilkan perilaku sesuai kontrak, termasuk saat seluruh transaksi batal.
- Rekonsiliasi saldo per rekening, kas total, subtotal kantong dan kas tersedia dengan hitungan independen. R01–R02/R06.

### M3.2 — Transaksi, kategori, pencarian dan filter

- **Dependensi.** M3.1 dan K03–K04. Pakai kategori legacy lengkap sebagai fixture mapping.
- Catat ketiga jenis transaksi dengan tanggal, rekening, kategori dan catatan. Uji kategori kustom baru, rename/arsip, serta pilihan kategori berdasarkan jenis. Riwayat menunjukkan kategori dan rekening yang terarsip sesuai kontrak.
- Transfer ke rekening sendiri ditolak. Uji preview debit/kredit/fee termasuk nominal diterima berbeda. Pokok netral pada kas konsolidasi, fee hanya tercatat sekali, dan transfer kantong mengubah saldo rekening yang tepat. Uji skenario sama untuk histori biaya gabungan.
- Cari teks dan gabungkan dropdown jenis, rekening, kategori, serta periode. Setelah M3.3, sertakan dropdown status dan buktikan baris batal masih dapat ditemukan. Uji kombinasi filter, reset, hasil kosong, urutan stabil, riwayat sepuluh entri terbaru dan konsistensi desktop/mobile. R02–R03/R06.

### M3.3 — Pembatalan dan koreksi berjejak

- **Dependensi.** M3.2 dan K05; verifikasi ulang proyeksi budget, utang dan laporan setelah M3.4–M3.5.
- Dua pembatalan atas ID yang sama, retry setelah respons hilang dan dua klien menghasilkan satu efek akhir; baris asal, status dan referensinya bisa ditelusuri setelah reload. ID operasi sama dengan payload berbeda dilaporkan sebagai konflik.
- Koreksi nominal, kategori, rekening dan tanggal menautkan nilai sebelum/sesudah. Koreksi lintas periode menghitung ulang periode asal dan tujuan. Uji kegagalan sebelum/sesudah simpan dan balapan koreksi dengan pembatalan sambil membuktikan pemulihan tanpa efek parsial tersembunyi.
- Bandingkan hasil baca balik dengan perhitungan ulang independen untuk saldo rekening/kas/kantong, arus masuk/keluar, fee, total/count, budget per siklus, utang/rasio dan semua laporan terkait. Kasus mencakup batal gaji, transfer kantong dan cicilan. R02–R06.

### M3.4 — Siklus gajian, anggaran dan utang

- **Dependensi.** M3.3, K06–K07, bukti formula H–J dan tipe tanggal dari M0.
- Uji hari 1/29/30/31, Februari biasa/kabisat, pergantian tahun, serta tepat di awal/akhir siklus. Budget manual dan tiga preset cocok dengan oracle integer; periksa sisa pembulatan, basis estimasi/gaji aktual, gaji tambahan/batal, fallback v0.6, kategori terpetakan/belum terpetakan dan preview tanpa write. Rekonsiliasi kas sebelum/sesudah perubahan alokasi.
- Uji daftar aktif/lunas, prioritas jatuh tempo, pokok, cicilan, estimasi pembayaran, visibilitas, utang tersembunyi dalam rasio, rasio parsial, tanpa penyebut, tepat 30% dan di atasnya. Pembatalan/koreksi cicilan memulihkan kewajiban sesuai kontrak; fee tidak mengurangi pokok.
- Hapus utang aktif/lunas yang bebas referensi setelah konfirmasi. Tolak hapus untuk ID ganda, referensi aktif/batal dan konflik hapus/bayar. Bandingkan formula, ledger dan hasil engine di dummy. R01/R04–R05.

### M3.5 — Ringkasan, laporan kalender dan panduan

- **Dependensi.** M3.1–M3.4 dan K08.
- Buktikan kas total, rekening, tabungan, saldo tersedia, alokasi, arus, siklus dan utang aktif menggunakan fixture yang menampilkan nilai berbeda untuk setiap metrik. Isi/tarik kantong dan shortcut dari budget/kategori mengikuti mutasi yang sama.
- Uji minggu Senin, hari pembanding sepadan, bulan pilihan, tahun, kategori/highlight, baseline parsial, cakupan kosong, tanggal mendatang, serta pemutakhiran setelah batal/koreksi. Angka, count dan breakdown sama dengan hasil engine sesuai tanggal efektif.
- Uji status panduan, setup Rp0, refresh, dan bantuan kontekstual. Pertahankan design system v0.2.2, `CurrencyInput`, format id-ID, navigasi keyboard, terang/gelap dan reduced motion. R06–R07.

### M3.6 — Dry-run migrasi, rekonsiliasi dan paket bukti

- **Dependensi.** M3.1–M3.5, keputusan K09 dan akses ke artefak/fixture yang disetujui. Audit runtime M0 yang memengaruhi pemetaan harus terbukti atau dicatat sebagai blocker penerimaan.
- Dry-run baca saja memberikan hasil identik untuk snapshot dan versi mapping yang sama. Preflight memberi fingerprint dan inventaris tab/header, ID ganda, tipe tanggal, status, nominal, rekening/kategori asing, formula, tautan putus, kolom opsional dan konsumen F16. Snapshot yang berubah membatalkan hasil preview; error atau pembatalan dry-run tidak menimbulkan write.
- Tunjukkan jejak sumber → hasil per ID/baris, termasuk baris batal, prabaseline, invalid dan tab tambahan. Cocokkan jumlah baris/ID per status, nominal dan fee, saldo awal/per rekening/kas total, transfer, arus, kantong, budget per siklus, utang dan agregat periode. Kriteria lulus adalah Rp0 selisih tanpa penjelasan, nol ID hilang/ganda tanpa resolusi dan seluruh linkage tertelusur. Setiap selisih legacy dicatat dengan keputusan pemilik.
- Buktikan matriks F01–F16 dengan bukti per fitur, termasuk pembukaan salinan yang benar, penolakan binding/file yang keliru dan pemulihan akses pada dummy. Catat hasil penelusuran konsumen F16 serta padanan atau keputusan kompatibilitasnya. Jalankan regresi POC dan latihan rollback dummy yang mendokumentasikan snapshot, cara kembali dan cara merekonsiliasi transaksi setelah simulasi cutover. R07–R10. Migrasi nyata memerlukan review dan persetujuan tersendiri.

## Backlog UI

Pertahankan permukaan solid Sage & Ink, tema terang/gelap/sistem, panduan dan `CurrencyInput` v0.2.2, termasuk cursor, paste IDR, keyboard numerik dan validasi rupiah. Animated sun/moon quick theme toggle tetap backlog dengan dukungan reduced motion. Lanjutkan investigasi overflow tanggal pada Safari iOS fisik memakai checklist v0.2.2 dan rekam perangkat, orientasi, bilah Safari serta keyboard/picker. Bukti geometri WebKitGTK di Linux belum mereproduksi kasus iPhone pemilik. [Wishlist](../WISHLIST.md) · [Checklist iPhone](../V0_2_2_VERIFIKASI.md#checklist-safari-di-iphone-fisik)

## Status review

Typecheck, build dan 56 tes otomatis lab lulus pada basis v0.2.2 dengan perubahan dokumentasi M3.0. Pemeriksaan sintaks scaffold, cakupan ID/tahap, tautan lokal, format PROGRESS.csv dan whitespace diff lulus. Review M3.0 dapat dilakukan dengan dokumen ini. Penutupan audit M0 dan penerimaan migrasi menunggu artefak, pengujian dummy, fixture lengkap dan persetujuan kontrak. Sebelum merge, pemilik dapat menutup PR. Jika dokumen yang sudah di-merge perlu dipulihkan, gunakan PR revert dokumentasi dengan persetujuan pemilik. Gunakan `[CF-Pages-Skip]` pada pesan merge aktual bila pemilik menyetujui merge dokumentasi. [Aturan deployment lab](../INFRASTRUCTURE.md#cost-quota-and-build-checkpoint--29-november-2026)
