# GT2 · Product Completion lokal

Kandidat ini adalah fixture loopback `connected-pilot`. Semua nominal dan identitas uji fiktif. PR #73 tetap acuan untuk acceptance Google aktual pada SHA `eb950549da6f3639e7a3ed5baa407fec21f85ab8`. Uji tersebut, dua perangkat fisik, autentikasi, dan pekerjaan forwarding lokal ditunda. [Batas Actual Pilot](GT2_PILOT_ACCEPTANCE_PLAN.md)

## Cakupan kandidat

| Kontrak | Perilaku yang diuji di fixture |
| --- | --- |
| K01–K02 | Saldo awal bertanda dan revisi beralasan pada tanggal yang sama sebelum histori finansial pertama. Catatan prabaseline disimpan per rujukan, di luar saldo, hitungan transaksi, dan arus periode berjalan. Kas dan simpanan terpisah, dengan rekening ber-ID stabil. Arsip memakai saldo hari sebelumnya yang dibuktikan dari checkpoint dan saldo kini Rp0. Posting atau referensi dari transfer yang ditinjau pada hari pengarsipan menunda arsip hingga hari berikutnya, termasuk ketika netonya Rp0. Riwayat tetap ada saat rekening diarsipkan atau dipulihkan. Mutasi lama yang mengubah bukti penutupan ditolak sebelum pending. |
| K03–K05 | Kategori kustom, ikon, warna, pemetaan prospektif, dan reklasifikasi transaksi biasa per catatan dengan alasan. Reklasifikasi menyimpan snapshot lama, menautkan pengganti, dan mengubah laporan tanpa mengubah saldo. Koreksi dan batal tetap berjejak. Nominal diterima kosong tetap mengikuti nominal kirim. Bila terima eksplisit Rp0, pengguna harus meninjau debit teramati. Bukti debit yang positif mengurangi kas sekali dan tampil sebagai arus belum terklasifikasi, tanpa kredit tujuan atau biaya hasil tebakan. Koreksi dan pembatalan memulihkan saldo berdasarkan bukti yang ditautkan. |
| K06–K08 | Rencana gajian dan alokasi manual/preset, rencana terdahulu, cicilan dengan debit tunggal, pembagian susulan, penggantian atau pembatalan tertaut, serta bukti utang prabaseline berpokok awal bruto. Bukti lama mengurangi pokok tersisa tanpa mengubah kas atau biaya periode berjalan. Laporan mencakup periode siklus/kalender/rentang. Perbandingan menggunakan hari berlalu yang sama dan hanya muncul jika dua periode tercakup. Arus yang belum diklasifikasi diberi tanda. |
| Histori dan kapasitas | Cache laporan lengkap maju bersama record yang sudah dikonfirmasi baca balik dan hanya jika digest sebelumnya cocok. Penggantian head, histori parsial atau pemulihan mengikuti verifikasi ulang yang sesuai. Pada ekspor fixture 512, 65 halaman antara meminta proyeksi tanpa pengulangan metadata. Pemeriksaan set metadata tetap penuh di awal dan akhir. Arsip tetap memeriksa head setiap halaman dan memutar ulang semua record, guard sel dan manifest. Jalur proof lama dan kandidat aktual tetap meminta metadata pada setiap baca terkait. |

## Satu sesi lokal

Gunakan SHA kandidat Product Completion yang dicatat pada checkpoint merge di Issue #41. Dari root checkout dengan Node, dependensi yang sudah terpasang, Chromium, dan direktori berisi `playwright-core` serta `@axe-core/playwright`:

```sh
GT_BROWSER_TOOLS=/path/to/browser-tools npm run test:gt2-product
```

Gunakan loopback 5173 yang kosong. Atur `CHROMIUM_PATH` bila Chromium berada di lokasi lain. Perintah menjalankan typecheck, tes Layout 4, build, dan satu rangkaian fixture Chromium. Runner membuka dan menutup preview lokal serta memblokir setiap permintaan di luar origin fixture. [Pilot lokal](GT2_PILOT_LOCAL.md)

### Checklist QC pemilik

Bila meninjau secara manual di sesi lokal yang sama, mulai dengan workbook fixture baru dan gunakan angka fiktif berikut. Periksa kolom hasil sebelum lanjut ke langkah berikutnya.

| Langkah | Hasil yang diharapkan |
| --- | --- |
| Buka profil utama berukuran ponsel dan profil kedua berukuran desktop. Aktifkan fixture dan pasangkan profil kedua memakai identitas serta bukti head yang disalin dari sumber tepercaya. | Saldo awal Rp980.000 terdiri dari kas operasional Rp900.000 dan simpanan Rp80.000. Selisih Rp0. Fokus papan ketik terlihat dan setiap tautan bagian menuju judul yang sesuai. |
| Revisi kas awal ke Rp899.990 dengan alasan fiktif. Catat pengeluaran Rp550 bertanggal 31 Oktober 2026 dengan rujukan tersendiri. | Saldo total Rp979.990 setelah revisi dan tetap sama setelah histori ditambahkan. Jejak revisi memuat sebelum, sesudah, dan alasan. Histori lama mengunci saldo awal. Mengulang rujukan yang sama gagal sebelum tulis. |
| Isi hari gajian 1 dan perkiraan Rp800. Catat pengeluaran Rp400 pada 1 Desember dari kas operasional dengan biaya Rp20. Simpan rencana anggaran. Lalu petakan ulang hanya transaksi Rp400 ke Keinginan dengan alasan. | Saldo Rp979.570. Pemetaan Keinginan Rp400 pada laporan. Biaya Rp20 tetap terpisah dan transaksi baru mengikuti pemetaan kategori yang berlaku saat dicatat. |
| Daftarkan utang lama dengan pokok awal Rp500 dan tanggal mulai 10 Oktober. Tambahkan bukti bayar 25 Oktober dengan debit Rp100 dan komponen Rp70 pokok, Rp20 bunga, Rp10 admin. | Sisa pokok Rp430. Saldo dan biaya periode berjalan tetap sama. Histori memperlihatkan debit serta komponen terdokumentasi. |
| Catat cicilan aktual fiktif Rp100 pada 1 Desember. Alokasikan pokok Rp80, bunga Rp15, dan admin Rp5. Koreksi debit menjadi Rp95 dengan bunga Rp10. Batalkan pengganti dengan alasan. | Saldo bergerak Rp979.470, tetap saat pembagian, menjadi Rp979.475 setelah koreksi, lalu kembali Rp979.570. Sisa pokok kembali ke Rp430. Jejak koreksi dan pembatalan tetap terlihat. |
| Simulasikan satu simpan tertunda dan periksa ulang. Coba mengirim dari checkpoint lama di profil kedua lalu perbarui. Periksa laporan dan ekspor arsip plus bukti. | Perubahan yang sudah diterapkan muncul sekali. Profil lama tidak bisa menimpa bukti terbaru. Laporan akhir dan verifikasi kit offline menunjukkan selisih Rp0. Uji ini hanya meninjau kit, tanpa restore. |

Untuk pemeriksaan manual opsional setelah perintah selesai, mulai preview lokal dengan `npm exec vite -- preview --config vite.layout4-connected.config.ts --mode connected-pilot`. Buka alamat loopback yang dicetak dan hentikan preview setelah sesi. Catat SHA, langkah, hasil, dan pesan yang terlihat saat terjadi penyimpangan. Gunakan tangkapan tanpa identitas akun, kredensial, atau data keuangan nyata.

## Batas kontrak dan gate berikutnya

- Revisi saldo awal mengikuti lock engine setelah histori finansial pertama. Perubahan tanggal atau penyajian kembali saldo awal setelah lock perlu aturan tersendiri. Fakta prabaseline hanya memakai rekening yang dikenal di saldo awal. Rujukan harus unik di workbook, termasuk bukti utang lama. Histori lama tampil terpisah dari angka laporan sejak baseline.
- Reklasifikasi per transaksi mencakup kategori pemasukan atau pengeluaran dan pemetaan pokok pengeluaran. Biaya menjaga snapshot admin yang tercatat. Remap massal, remap komponen biaya gabungan, atau rekonstruksi kategori sumber yang tidak diketahui memerlukan ketentuan lebih lanjut.
- Kas, pokok dan biaya pembayaran berjalan dapat ditinjau ulang lewat penggantian atau pembatalan. Untuk utang lama, gunakan pokok bruto dan bukti dengan pembagian terkonfirmasi sebelum pembayaran berjalan pertama. Histori dengan pembagian belum diketahui atau hanya memiliki saldo sisa memerlukan aturan bukti dan koreksi historis lebih lanjut. Anomali pokok historis di atas pokok awal tetap terlihat dan tidak melahirkan debit kas baru. Produk cicilan majemuk, jadwal lanjutan, dan aturan akhir rasio atau budget utang tetap terbuka.
- Simpan rutin tetap membutuhkan set metadata terverifikasi. Pemeriksaan ini belum diperingan. Bukti 512 fixture dan 10k mock belum membuktikan latensi, kuota, maupun batas provider aktual.
- SHA paket Actual Pilot PR #73 tetap `eb950549da6f3639e7a3ed5baa407fec21f85ab8`. Persetujuan, oracle, batas mutasi, dan rancangan dua perangkatnya terikat ke kandidat itu. Versi Product Completion yang lebih baru hanya siap untuk QC fixture. Jika hendak menilai calon acceptance aktual dari pekerjaan baru, review kembali cakupan, isolasi, batas panggilan dan oracle pada SHA persis, lalu peroleh otorisasi terpisah. [Paket acceptance PR #73](GT2_PILOT_ACCEPTANCE_PLAN.md)

Financial intelligence tambahan dan migrasi GT1 tetap backlog. Biaya tambahan Rp0. Seluruh pekerjaan Product Completion berjalan tanpa aktivitas Google, perubahan OAuth, jaringan lokal dua perangkat, deployment, data nyata, atau restore.
