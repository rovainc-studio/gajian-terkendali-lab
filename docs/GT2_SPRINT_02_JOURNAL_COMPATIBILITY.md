# GT2 Sprint 02 · Gerbang kompatibilitas jurnal

Baseline produksi `a20884a` membaca arsip lama dan menolak arsip yang berisi `Draft.budgetGroup`. Pertahankan baseline itu untuk rilis yang berjalan sekarang. Setelah transaksi Sprint 02 ditulis, gunakan kandidat rollback kompatibel `159b235c7fbf4c4c6c72b80fff2386ce88a68f64`, yang dibangun dari baseline produksi dengan perubahan pada pembacaan jurnal, pelaporan dan koreksi. Kandidat rollback mempertahankan tampilan Catat baseline.

## Bukti pengujian

- Uji lintas tiga checkout membuat arsip lama di baseline, membuka tanpa perubahan byte di Sprint 02, dan menambahkan kategori custom dengan pemetaan eksplisit kosong serta Kebutuhan. Baseline menolak arsip campuran. Rollback kompatibel membuka dan mengekspornya kembali byte-identik, mengoreksi nominal, lalu Sprint 02 membuka ulang hasil koreksi.
- Uji rollover sintetis melalui boundary 1.024 membaca mutasi 1.025 dengan pemetaan kosong. Uji transport volume mencakup pending, retry, sinkronisasi perangkat baru, ekspor arsip dan pemulihan baca-saja. Format CSV tetap untuk rekap. Arsip jurnal menyimpan metadata pemetaan dan bukti replay.
- Koreksi nominal pada kategori yang sama mempertahankan klasifikasi dari transaksi asal. Untuk transaksi lama tanpa metadata eksplisit, laporan merekonstruksi pemetaan pada saat transaksi dicatat. Default baru berlaku untuk transaksi sesudah perubahan. Jumlah kas tetap mengikuti fakta transaksi. Transfer pokok ke tabungan tidak menjadi pengeluaran. Biaya transfer tetap mengikuti aturan existing.

Untuk reproduksi lintas source, gunakan tiga checkout dengan dependensi lockfile terpasang.

```sh
node tests/layout4-category-compatibility.mjs <baseline-a20884a> <sprint-02> <rollback-159b235>
```

## Artefak rollback

Build source `159b235` dengan Node versi release dan konfigurasi komersial Customer Alpha existing. Gunakan salinan artefak aktif `a20884a` yang sudah diverifikasi. Perintah paket di bawah mempertahankan Worker, headers, routes, dan path aset publik yang sama. Ia memvalidasi SHA-256 Worker dan merujuk ulang aset Vite ke nama yang sudah diizinkan. Simpan hasil di folder baru.

```sh
node ops/layout4-delivery/package_category_compat.mjs <build-komersial-rollback> <artefak-aktif-a20884a> <folder-baru>
```

Paket yang diuji lokal punya SHA-256 ZIP `e434cb9aa48642756aab37547da33d816fa1bf75acd07f4cbb5d719bc8a9adc4`. WebKit memuat empat aset dari path existing dan membuka layar aktivasi memakai respons sesi sintetis. Jika rollback ini kelak diotorisasi, cocokkan kembali konfigurasi produksi dan paket terhadap deployment saat itu. Minta pengguna memuat ulang tab agar memakai aset dari versi yang sama. Pertahankan workbook dan D1.

## QC Safari fisik

Gunakan build Hosted Product QC yang berisi jurnal fiktif dalam memori tab, melalui link Wi-Fi privat yang dibagikan owner secara pribadi. [Karakteristik build QC](GT2_HOSTED_PRODUCT_QC.md)

1. Buka di Safari iPhone pada Wi-Fi yang sama. Pilih **Mulai sesi latihan**. Uji tema terang dan gelap.
2. Ketuk **Catat → Keluar → Belanja**. Simpan Rp25.000 dengan Kebutuhan dan buat satu Belanja lagi dengan Tanpa pemetaan.
3. Di **Pengaturan → Kelola → Kategori**, buka Belanja, pilih Keinginan pada **Pemetaan bawaan**, lalu ketuk **Simpan kategori**. Tunggu pesan konfirmasi di baris Belanja. Untuk kategori custom, ketuk **Buat kategori baru**, isi nama yang belum dipakai, lalu ketuk **Simpan kategori baru**. Tunggu konfirmasi dan pastikan kategori baru muncul di **Kategori lain** pada Keluar. Masuk menampilkan kategori pemasukan.
4. Di **Riwayat**, koreksi nominal Belanja pertama menjadi Rp30.000. Periksa di laporan bahwa Rp30.000 tetap dikelompokkan sebagai Kebutuhan dan transaksi kedua tetap tanpa pemetaan. Belanja baru memakai Keinginan.
5. Transfer Rp10.000 dari kas ke dana simpanan tanpa biaya. Periksa bahwa saldo kas total dan pengeluaran tidak berubah karena transfer itu, serta tabungan bertambah Rp10.000. Catat hasil kedua tema, versi iOS dan tangkapan layar sintetis bila ada gangguan.

Buka kembali tab untuk memulai fixture baru. Jangan menggunakan akun, workbook, atau transaksi pelanggan. Hasil Safari fisik menjadi bukti terakhir sebelum release gate bisa dinyatakan lulus.
