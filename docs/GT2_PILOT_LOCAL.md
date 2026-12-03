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
