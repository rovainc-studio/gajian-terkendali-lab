# GT2 · Pilot sintetis lokal

Pilot menggunakan workbook fixture baru pada proses loopback. Mode `connected-pilot` memakai penanda dan dataset dummy tersendiri. Mode aktual dan proof lama tidak menerima workbook pilot. Gunakan angka dan identitas fiktif saja.

```sh
npm exec vite -- build --config vite.layout4-connected.config.ts --mode connected-pilot
npm exec vite -- preview --config vite.layout4-connected.config.ts --mode connected-pilot
```

Buka `http://localhost:5173`. Pilot memakai provider di memori proses, sehingga menghentikan preview mengakhiri workbook fixture.

## Kit recovery milik pengguna

Simpan identitas workbook dan witness terakhir dari sesi yang terverifikasi di luar workbook dan perangkat aktif. Simpan arsip secara privat dan terpisah dari witness. Pindahkan identitas dan witness terbaru secara privat ke profil baru untuk pairing. Periksa sumber dan versi sebelum memasukkan konfirmasi. Jika bukti hilang, berbeda, meragukan, atau tertinggal, hentikan operasi sampai bukti yang sesuai tersedia. Duplikasi transaksi untuk mengganti hasil yang belum pasti berisiko mencatat dua kali.

Jika workbook sudah berada di versi yang belum memiliki witness terpisah, kit manual berhenti sampai witness tepercaya tersedia. Workbook dan witness yang dipindahkan bersama ke versi lama yang konsisten masih bisa lolos verifikasi. Kit ini membuktikan kecocokan sampai versi yang diberikan. Pengguna menentukan apakah versinya merupakan versi terakhir yang diketahui.

## Histori dan batas kapasitas

Pilot mengikat halaman histori ke bukti head dan manifest berantai. Buka profil atau perbarui sesi mengambil segmen aktif saja. **Baca segmen sebelumnya** memeriksa digest manifest dan isi segmen sebelum menampilkan entri yang lebih lama. Jika checkpoint tab berubah, perbarui sesi sebelum menulis. Jika pembuktian histori gagal, sesi saat itu menahan transaksi dan refresh sampai ditutup. Ekspor arsip tetap memeriksa seluruh histori. Tampilan operasi aktif tetap menghormati koreksi atau pembatalan yang ditemukan pada segmen lebih baru.

Fixture pilot menerima sampai 512 mutasi. Ambang rotasi engine tetap maksimal 250 operasi atau 350.000 byte per segmen. Guard tetap unik dan seluruh metadata guard diperiksa sampai batas pilot. Uji terfokus mengisi 512 versi, berotasi minimal dua kali, memasangkan ulang dan memverifikasi seluruh histori serta arsip dengan selisih Rp0. Uji juga menahan batch 513 sebelum pending, mendeteksi rekaman lama yang diubah, menguji checkpoint usang saat membaca, dan memeriksa plafon respons 1 MB serta batch 2 MB pada fixture. Tiap commit normal dalam uji memakai dua baca Sheets dan satu batch, di luar pemeriksaan izin. Ini batas pilot sintetis. Bukti 10k engine mock yang lama tidak menggantikan pengukuran provider, kuota dan perangkat nyata.

```sh
npm test -- --maxWorkers=1 tests/layout4/sheets-proof.test.ts
GT2_CONNECTED_PILOT_TEST=1 GT_BROWSER_TOOLS=/path/to/browser-tools node tests/layout4-connected-browser.mjs
```

Browser membutuhkan build pilot dan port 5173 yang kosong. Gate hosted, perubahan izin, uji Google aktual, deployment, data nyata, dan migrasi GT1 tetap pada otorisasi terpisah.

## Lingkup finansial minimum

- **K01–K02.** Pilih tanggal, nama rekening operasional/simpanan, dan saldo awal bertanda ketika membuat workbook. Pengelolaan rekening memakai ID tetap. Penyesuaian beralasan mengubah kas tanpa masuk pemasukan atau pengeluaran biasa.
- **K03–K05.** Transaksi memakai kategori dengan snapshot historis. Kategori custom dapat dipetakan ke anggaran untuk transaksi berikutnya. Transfer dapat mengisi nominal diterima positif yang lebih kecil dari nominal kirim. Selisih dan biaya tambahan dihitung sekali. Koreksi dan pembatalan tetap memakai jejak transaksi yang tertaut dan alasan.
- **K06.** Tetapkan hari gajian, estimasi, dan rencana alokasi manual atau preset untuk siklus berjalan. UI menghitung gaji aktual atau fallback estimasi dari histori yang sudah diverifikasi. Engine memeriksa aritmetika dan versi rencana. Dasar pendapatan di dalam intent langsung tetap deklarasi perencanaan; bukti saldo berasal dari transaksi yang diverifikasi. Alokasi tersimpan tidak mengubah saldo. Perubahan pendapatan meminta tinjauan manual. Rencana lama tetap ada di arsip operasi.
- **K07.** Pendaftaran utang dan jatuh tempo dasar tidak menambah kas. Pencairan terpisah memerlukan pokok bruto sama dengan dana diterima plus biaya dipotong. Pembayaran menurunkan kas sekali dan boleh menunggu pembagian. Konfirmasi pokok, bunga, admin dan denda harus cocok dengan debit asli serta sisa pokok. Konfirmasi mengubah klasifikasi tanpa debit kedua.
- **K08.** Verifikasi seluruh segmen untuk laporan periode dan anggaran. Pilih siklus berjalan, bulan kalender, atau rentang tanggal. Laporan memisahkan pemasukan, pencairan, biaya, pokok, dana belum terklasifikasi, simpanan dan penyesuaian. Periode di luar cakupan atau histori parsial tidak ditampilkan sebagai nol.

Batas pilot meliputi 32 utang, 64 pembayaran tanpa pembagian, dan 24 siklus anggaran tersimpan. Jadwal cicilan majemuk, koreksi transaksi utang, analisis rasio cicilan, transfer terkonfirmasi dengan penerimaan Rp0, perbandingan periode, pemetaan ulang historis dan histori prabaseline tetap terbuka. Migrasi GT1 ditunda. Fixture dan lulusnya acceptance terdahulu belum mengotorisasi pilot dengan data pengguna.

```sh
npm test -- --maxWorkers=1 tests/layout4/pilot-finance.test.ts
```

## Pemeriksaan kit offline

Unduh identitas, witness terpisah, dan arsip dari head terverifikasi yang sama. Dari halaman awal pilot, buka **Periksa kit recovery secara offline**, pilih ketiga berkas, lalu jalankan pemeriksaan. Hasil cocok menunjukkan versi dan rekonsiliasi dari arsip. Identitas file/dataset dicocokkan ke binding witness. Topologi sheet dan status owner-only masih diperiksa saat pairing. Pemeriksaan lokal tidak menghubungi workbook, membuka sesi, atau mengimpor arsip. Mengganti berkas menghapus hasil lama. [Gate verifikasi aktual](GT2_PILOT_ACCEPTANCE_PLAN.md)

Uji kapasitas campuran terpisah mengisi 512 mutasi dengan pemasukan, pengeluaran, transfer dengan selisih/biaya, variasi tanggal dan catatan Unicode. Koreksi dan pembatalan transfer bersumber dari segmen yang sudah ditutup. Setiap simpan terverifikasi memakai dua baca Sheets dan satu batch; respons fisik baca gabungan maksimum yang diizinkan pengujian 1 MB dan batch 2 MB. Pairing, halaman histori dan replay arsip cocok dengan oracle saldo per rekening dan selisih Rp0. Perubahan audit transfer dibatasi ke pilot; jalur audit lama mempertahankan kontraknya. [Tes kapasitas campuran](../tests/layout4/pilot-capacity.test.ts)
