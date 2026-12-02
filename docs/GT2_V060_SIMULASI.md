# GT2 v0.6.0 · Simulasi beli dan rencana harian

Batch lanjutan Issue #41 memakai basis main `d40e049`. Pratinjau berjalan di `http://127.0.0.1:5179/v050.html` dengan `npm run dev:v050` dan data sintetis. [Arahan pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7342943849)

## Tampilan

| Perangkat | Tema terang | Tema gelap |
| --- | --- | --- |
| Ponsel | [Rencana dan simulasi beli](v060-simulasi-evidence/ponsel-rencana-terang.webp) · [Laporan](v060-simulasi-evidence/ponsel-laporan-terang.webp) · [Ringkasan](v060-simulasi-evidence/ponsel-ringkasan-terang.webp) | [Rencana dan simulasi beli](v060-simulasi-evidence/ponsel-rencana-gelap.webp) · [Laporan](v060-simulasi-evidence/ponsel-laporan-gelap.webp) · [Ringkasan](v060-simulasi-evidence/ponsel-ringkasan-gelap.webp) |
| Desktop | [Rencana dan simulasi beli](v060-simulasi-evidence/desktop-rencana-terang.webp) · [Laporan](v060-simulasi-evidence/desktop-laporan-terang.webp) · [Ringkasan](v060-simulasi-evidence/desktop-ringkasan-terang.webp) | [Rencana dan simulasi beli](v060-simulasi-evidence/desktop-rencana-gelap.webp) · [Laporan](v060-simulasi-evidence/desktop-laporan-gelap.webp) · [Ringkasan](v060-simulasi-evidence/desktop-ringkasan-gelap.webp) |

![Simulasi pembelian dengan defisit pada desktop](v060-simulasi-evidence/desktop-rencana-terang.webp)

## Hasil

- **Rencana** memisahkan Rp3.697.500 saldo operasional aktual, Rp300.000 sisa cicilan sebelum gajian, cadangan tabungan pilihan, dan asumsi Rp50.000 belanja lain per hari. Dalam 23 hari, proyeksi awal Rp2.247.500 menjadi defisit Rp52.500 setelah biaya pembelian Rp2.300.000. Nilai hipotetis hanya hidup dalam memori tab.
- **Kewajiban** dihitung dari nominal jadwal dikurangi pokok dan bunga terkonfirmasi yang tertaut. Administrasi dan denda termasuk biaya. Pokok Rp0 tetap menyisakan kewajiban bila jadwal belum terpenuhi. Tunggakan masuk proyeksi dan jadwal utang tersembunyi tampil anonim. Transfer meragukan, nominal, alokasi atau hubungan jadwal yang relevan belum pasti menahan proyeksi. Jika seluruh jadwal berada sebelum gajian, sisa pokok yang melampaui jadwal juga menahan hasil.
- **Laporan** merangkum banyaknya hari dengan pengeluaran dan rata-rata rupiah bulat per hari tercakup. Cakupan sebagian dan klasifikasi yang tertunda tetap terlihat. Baris Riwayat dari suatu kategori memperlihatkan kontribusi dan total yang sedang ditampilkan. Contohnya, Biaya Admin Rp2.500 ditelusuri ke transfer tabungan Rp800.000 dengan kontribusi kategori Rp2.500. Filter Riwayat dapat mempersempit pilihan. Koreksi dan pembatalan memakai ulang data laporan yang sudah diperbarui.
- **Ringkasan dan anggaran** membedakan sisa alokasi dari jumlah terpakai serta memberi label nominal yang belum dipetakan atau diklasifikasikan. Ponsel mendapat akses Laporan langsung dari navigasi utama dan Utang dari Lainnya. Catat dari kategori terakhir tersedia di bagian atas Ringkasan dan memakai preset transaksi yang sudah berlaku.

## Aturan simulasi yang disetujui

Proyeksi memakai hari kalender Asia/Jakarta, dengan hari ini termasuk dan hari gajian dikecualikan. Saldo operasional aktual dikurangi sisa kewajiban diketahui, cadangan tabungan opsional, dan asumsi belanja lain dikalikan jumlah hari. Saldo tabungan dan pemasukan mendatang dikecualikan. Setoran neto yang sudah tercatat mengurangi sisa target, dan pengeluaran yang sudah tercatat tercermin pada saldo aktual. Cadangan pilihan ditahan saat basis anggaran berubah dan masih perlu dikonfirmasi. Pembagian rupiah harian dibulatkan ke bawah, termasuk pada saldo negatif.

Simulasi pembelian mengurangi proyeksi yang sama satu kali dengan harga tunai hari ini termasuk seluruh biaya. Hasil Rp0, defisit, atau saldo positif berlaku dalam skenario yang ditampilkan. Simulasi dan CSV hanya tersedia di pratinjau sintetis lokal. [Persetujuan simulasi](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/42#issuecomment-7342932965)

## Usulan kontrak lanjutan

| Bidang | Usulan untuk persetujuan terpisah |
| --- | --- |
| Pembatalan atau penggantian debit utang | Gunakan ID operasi stabil dan referensi versi pembayaran aktif. Tinjau rekening, tanggal, debit aktual, alokasi dan tautan jadwal sebelum menerapkan perubahan. Pembatalan mengeluarkan debit dari arus kas sambil mempertahankan jejak dan alasan. Penggantian membukukan satu debit pengganti dan mencocokkan rincian tepat ke nominal baru atau menandainya belum teralokasi. Hitung ulang pokok, jadwal yang kehilangan atau mendapat tautan, rasio, dan semua periode laporan yang terdampak. Pertahankan bukti prabaseline sebagai bukti historis tanpa efek kas. Publikasikan hanya setelah replay, CAS, witness, deduplikasi retry dan rekonsiliasi lulus. |
| Pencairan bertahap | Setiap tahap memiliki identitas stabil, referensi utang, tanggal, rekening, bruto, neto aktual, dan biaya potong. Uji bruto sama dengan neto ditambah biaya, dan jumlah bruto tahap aktif paling besar pokok terdaftar. Rekonsiliasi tiap tahap dan agregat lintas periode. Konfirmasi aturan tahap batal/pengganti dan hubungan antara saldo pokok dengan tahap yang belum cair sebelum merancang penyimpanan. |
| Rencana tambahan | Prioritaskan kalender dari jadwal yang sudah ada dan tujuan tabungan siklus dari setoran neto. Recurring dan langganan membutuhkan tanggal efektif, aturan lewati atau hentikan, dan cara mencocokkan kejadian aktual agar kewajiban tidak dihitung dua kali. Pocket memerlukan keputusan tentang kepemilikan saldo dan reservasi. Siklus fleksibel memerlukan aturan batas inklusif, periode transisi dan pemeliharaan histori. |

Kontrak lanjutan belum menjadi intent tulis. Mode Connected memakai bentuk penyimpanan dan validator yang berlaku. Gate komersial untuk kapasitas, witness, pemulihan, provenance dan migrasi tetap terbuka. Bukti Access/aset/analytics/header/hash hosted, akun kedua, Safari fisik dan pasangan perangkat masih diperlukan untuk tahap berikutnya. [Bukti hosted pemilik dari PR #40](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/40#issuecomment-7339322237)

## Verifikasi dan rollback

Catatan pengujian membedakan hasil dari Playwright/Chromium, aksesibilitas, Google tiruan, dan batas bukti perangkat. Pratinjau dapat dihentikan secara lokal dan draft dapat ditutup sebelum merge. [Bukti otomatis](v060-simulasi-evidence/verification.txt)
