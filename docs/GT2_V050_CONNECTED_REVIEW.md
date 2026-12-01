# GT2 v0.5.0 · Anggaran, cicilan dan persiapan Sheets

Dokumen ini merekam paket PR #38 yang sudah disetujui untuk dummy. [Implementasi Connected dan langkah uji terbaru](GT2_V050_CONNECTED_DUMMY.md)

Basis `78286a6`. PR #37 sudah menyatu ke main dengan ruang lingkup pratinjau lokal sintetis. Buka `http://127.0.0.1:5179/v050.html` setelah menjalankan `npm ci` dan `npm run dev:v050` dengan Node 24.

| Tampilan | Bukti browser |
| --- | --- |
| Rencana manual · 390 × 844 | [Konfirmasi defisit](v050-incremental-evidence/mobile-defisit.webp) |
| Rencana manual · 1440 × 1000 | [Konfirmasi defisit, tema gelap](v050-incremental-evidence/desktop-defisit.webp) |
| Utang · 390 × 844 | [Debit tercatat, jadwal menunggu pembagian](v050-incremental-evidence/mobile-cicilan-menunggu.webp) |
| Utang · 1440 × 1000 | [Nominal terjadwal dan nominal terkonfirmasi](v050-incremental-evidence/desktop-jadwal.webp) |

## Yang bisa dicoba

- **Rencana manual.** Total, sisa basis atau defisit terlihat sebelum konfirmasi dan setelah penyimpanan. Jika defisit, konfirmasi eksplisit baru berlaku untuk draf tersebut. Mengubah basis atau alokasi membatalkan konfirmasi. Versi rencana dan perubahan estimasi dipertahankan saat replay. Anggaran tidak menambah atau mengurangi kas.
- **Jadwal cicilan.** Debit aktual segera mengubah kas satu kali. Jadwal menunggu bukti pembagian dan dapat berubah menjadi sebagian atau terpenuhi saat pembagian dikonfirmasi. Koreksi pembagian dan perubahan tautan menghitung ulang jadwal tanpa posting kedua. Bukti sebelum saldo awal hanya berkontribusi ketika ditautkan secara eksplisit. Pembatalan transaksi biasa tetap melalui K05. Pembatalan atau penggantian debit pokok utang memerlukan aturan terpisah.
- **Penyimpanan.** Aksi UI lokal direplay dari intent Native dan K06–K07 dalam tab. Jalur persiapan layout 3 memakai workbook sintetis dalam memori dan store checkpoint terpisah untuk tes. Uji IndexedDB mempertahankan pending saat profil uji memuat ulang. Workbook dalam tes dibuat kembali dari fixture yang sama sebelum retry. Perubahan UI tetap hilang ketika halaman dimuat ulang.

## Satu paket keputusan pemilik sebelum uji tulis Sheets

| Bagian | Usulan yang diuji di mock |
| --- | --- |
| Anggaran | Preset 50/30/20, 60/25/15 dan 70/20/10 membulatkan porsi Kebutuhan + Cicilan dan Keinginan ke bawah. Seluruh sisa rupiah masuk Tabungan, mengikuti aturan legacy yang tercatat. Contoh 60/25/15 untuk Rp7 menghasilkan Rp4 + Rp1 + Rp2. Rencana manual defisit memerlukan pengakuan yang tercatat pada versi tersebut. Legacy menolak defisit, jadi perilaku mock ini memerlukan persetujuan. |
| Cicilan dan rasio | Jadwal hanya menerima pokok + bunga terkonfirmasi yang ditautkan ke tanggal jadwal yang sah. Administrasi dan denda tetap biaya kas. Debit tanpa alokasi dan nominal jadwal yang belum tersedia menghasilkan status menunggu atau sebagian jika ada bukti lain. Kebutuhan + Cicilan masih menampilkan seluruh debit beralokasi terkonfirmasi sebagai realisasi anggaran percobaan. Rasio tetap menghitung utang aktif tersembunyi, memakai gaji aktual atau estimasi, dan menunda peringatan jika cakupan sebagian. Satu pencairan utuh per utang di mock. Kebijakan pencairan bertahap dan perubahan fakta debit menunggu persetujuan tersendiri. |
| Schema dan izin | Gunakan **file dummy baru**, marker `GT2_NATIVE_V050_REVIEW_DUMMY` di Drive dan `NativeIdentity`, layout 3 format `sha256-typed-intent-v1`, tiga tab Native yang sama, dan batas 64 versi. Layout 2 tetap memakai adapter dan kontraknya sekarang. Pemeriksa draft membaca layout 2 dengan decoder lama, menandai status tanpa witness atau memeriksa witness yang diberikan. Jalur commit layout 3 menolak marker/layout 2. Salin, migrasi, OAuth/config, dan tulis aktual memerlukan otorisasi eksplisit. |

### Isi dan pengaman layout usulan

- **NativeIdentity** berisi marker, layout, dataset, zona tanggal bisnis, format dan head. **NativeOperations** menyimpan versi, ID, digest sebelumnya, digest, dan jumlah fakta. **NativeFacts** menyimpan satu JSON kanonis sebagai teks literal per versi, maksimal 20.000 unit UTF-16 per sel. SHA-256 mengikat file, dataset, marker, layout, versi, digest sebelumnya, dan intent. Batasnya versi 0–63.
- Genesa dan saldo awal memakai intent yang divalidasi decoder Native yang ada. Setelah itu, intent membawa ID operasi, aktor, waktu UTC, alasan, versi yang diharapkan, serta perintah bertipe. Perintah mencakup perubahan hari gajian dan estimasi, rencana dan konfirmasi defisit, registrasi/visibilitas utang, pencairan, bukti lama, pembayaran, revisi alokasi, dan perubahan tautan jadwal. Transaksi, rekening, kategori dan koreksi Native menggunakan perintah engine yang sama. Rupiah berupa string integer. Snapshot kategori dan biaya diterima hanya jika sesuai hasil engine. Receipt K05 dan alokasi dihitung ulang dan dicocokkan persis terhadap receipt yang disegel.
- Batch mock memodelkan append operasi, append fakta, ubah head dan pembuatan guard metadata deterministik dalam satu langkah. Pengikatan file dan kepemilikan diperiksa ulang. Pending disimpan dengan CAS sebelum mengirim batch. Setelah timeout, retry memerlukan ID, versi, dan digest yang sama. Checkpoint maju hanya setelah baca balik yang cocok atau review konflik eksplisit.
- Backup hanya dibuka terhadap checkpoint dari sumber terpisah. Guard menolak penulis bersamaan, sedangkan witness independen diperlukan untuk mendeteksi histori diputar mundur. Sebelum integrasi nyata, sambungan harus memakai lagi pemeriksaan Drive owner-only dan pembatasan sharing yang berlaku, validasi topologi asli, serta CAS IndexedDB dan pembacaan persis. Draft hanya memiliki transport mock. Tidak ada jalur HTTP mutasi layout 3 atau pilihan untuk mengaktifkannya.

## Bukti dan batas

- Typecheck, 530 unit test, dan 7 tes pengemas Alpha lulus. Uji Chromium dan axe lulus pada ponsel 390 × 844, tablet 820 × 1180, dan desktop 1440 × 1000 dalam dua tema. Regresi M2, Native, Sandbox dan Connected dengan Google tiruan lulus. Build produksi, Sandbox dan Connected Alpha identik byte per byte terhadap `78286a6`.
- Empat kondisi yang diuji untuk layout 3 adalah retry timeout sebelum dan sesudah commit, konflik penulis, literal/receipt rusak, serta rollback backup atau workbook. Pengujian browser checkpoint memakai profil terpisah. Aplikasi lokal biasa tetap tanpa IndexedDB dan koneksi eksternal.
- Uji fisik Safari, Access/header/hash hosted, isolasi akun kedua, dan konflik/pairing dua perangkat fisik dari PR #35 tetap terbuka. Gabungkan dalam satu sesi setelah izin tahap berikutnya. Biaya Rp0 dan seluruh gate data nyata, keamanan, audit, migrasi, merge, dan deployment tetap berlaku. [Arahan pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/36#issuecomment-7315049169) · [Aturan legacy](audit/SCHEMA_AND_RULES.md)
