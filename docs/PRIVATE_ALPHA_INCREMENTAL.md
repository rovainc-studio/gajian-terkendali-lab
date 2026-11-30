# GT2 Private Alpha — usulan penyimpanan incremental

Basis `7b9516f`. Satu paket untuk review layout 2 dan batas kepercayaan owner-only. Layout 1 tetap fixture. Implementasi layout 2 hanya terhubung ke workbook dan checkpoint mock. [Arahan Issue #29](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/29#issuecomment-7287190707)

## Layout native-only dan commit

| Tab | Isi |
| --- | --- |
| `NativeIdentity` / 1 | A1:B8. Marker `GT2_NATIVE_ALPHA_DUMMY`, layout 2, ID dataset, zona Asia/Jakarta, format `sha256-intent-v1`, versi dan digest kepala. |
| `NativeOperations` / 2 | A:E. `version,operationId,previousDigest,digest,chunks`. Versi 0 adalah genesa. Digest SHA-256 mengikat layout, dataset, versi, digest sebelumnya, ID dan muatan mutasi. |
| `NativeFacts` / 3 | A:C. `version,ordinal,intent`. Genesa menyimpan kategori awal. Setiap mutasi berikutnya menyimpan satu intent kanonis, dengan fakta asli, kategori historis, rupiah integer, stamp aktor dan waktu, serta alasan dan receipt K05. |

Gunakan hanya `userEnteredValue.stringValue`. Validasi binding file/dataset dan kepemilikan dummy, tiga tab, head, guard, sel mentah, ID unik, urutan versi dan hash. Replay memvalidasi K01–K05 dan rekonsiliasi dengan engine. Indeks jumlah harian menguji overflow pada setiap posting, termasuk transaksi mundur, tanpa memindai seluruh prefix untuk setiap posting. Replay K05 tetap memakai engine penuh di setiap operasi audit. Workload yang didominasi koreksi masih dapat bertumbuh lebih dari linear. Penyimpanan tumbuh bersama ukuran mutasi. Checkpoint finansial per revisi dan snapshot turunan tidak disimpan.

Rencana satu `batchUpdate` berisi dua append, update dua sel head dan create guard. Guard permanen memakai ID positif `versi+1`, key `g`, level spreadsheet dan visibility `PROJECT`. Satu guard memakai satu karakter metadata, termasuk genesa. Guard tidak dihapus atau didaur ulang. Google mendokumentasikan kuota 30.000 karakter tingkat spreadsheet serta batch atomik. Pengujian Sheets aktual masih diperlukan untuk memastikan konkurensi, batas praktis dan readback. Pengeditan oleh pihak yang memiliki akses bisa mengganti head, fakta atau guard. Metadata proyek lain juga dapat memakai ID atau kuota yang sama. [Metadata Google](https://developers.google.com/workspace/sheets/api/guides/metadata) · [Batch update](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate)

## Batas kepercayaan dan pemulihan yang diusulkan

- Untuk alpha terbatas, percayai pemilik workbook dan Google. Satu pemilik yang diotorisasi, tanpa editor atau edit manual fakta, dan satu sesi penulis aktif. Dua klien tetap diuji berlomba. Skop token M1 dan deployment tidak berubah.
- Checkpoint perangkat hanya menyimpan ID file/dataset, versi dan digest. Pending hanya menambah ID operasi, versi dan digest. Mock mensimulasikan buka ulang adapter dengan store yang sama. Durabilitas lintas reload menjadi bagian rancangan untuk origin alpha terpisah. Browser sandbox tidak memakai store. Perangkat baru berstatus `unverified-first-open` dengan mutasi diblokir sampai proof diterima dari perangkat atau sumber yang telah diverifikasi. Pairing mencocokkan proof dengan prefix workbook. Sumber proof dan prosedur transfer harus diautentikasi saat penerapan.
- Jika workbook maju, prefix harus cocok dengan checkpoint sebelum checkpoint dinaikkan. Workbook yang mundur atau bercabang membekukan mutasi. Perangkat tanpa proof, proof yang tertinggal, atau workbook dan checkpoint yang sama-sama dipulihkan dapat melewatkan histori yang belum pernah dipastikan. Ini mencakup rollback tidak sengaja maupun sufiks yang ditulis ulang dan dihash ulang setelah prefix yang diketahui. Checkpoint perangkat dan backup pemilik berada di bawah otoritas yang sama. Gate witness independen tahan lama tetap berlaku tanpa amendemen eksplisit dan tetap menjadi gate rilis yang lebih luas.
- Jika respons hilang, baca ulang versi/digest/ID persis. Jika belum terlihat, simpan pending dan tahan perubahan lain. Jangan memakai kandidat baru atau mengirim ulang otomatis. Retry eksplisit hanya dapat memakai intent yang sama. Jika payload hilang setelah reload, pertahankan status tidak pasti. Jika kepala yang berkonflik ditemukan, tinjau dan konfirmasi digest yang dibaca sebelum melanjutkan. Backup kanonis ekspor dari kepala yang sudah diterima. Recovery memvalidasi backup terhadap proof terbaru yang diperoleh terpisah dan hanya merekonstruksi fixture terisolasi. Pemasangan ulang ke ID workbook baru memerlukan review binding terpisah.

## Bukti dan kuota

```sh
npm test -- tests/native-incremental
GT_INCREMENTAL_BENCH=1 npm test -- tests/native-incremental/capacity.test.ts --reporter=verbose
```

Batas mock ialah 30.000 guard termasuk genesa, 40.000 baris fakta, 20.000 unit UTF-16 per bagian sel, 32 MB arsip dan 2 MB per batch. File khusus native-only menjadi asumsi anggaran metadata. Batas efektif dapat lebih rendah karena ukuran muatan, guard yang sudah ada, atau kapasitas API. Satu commit menggunakan satu batch dan dua pembacaan penuh pada mock untuk preflight dan readback. Untuk estimasi awal, jika memakai urutan preflight layout 1, keduanya berarti 2 GET Drive, 4 GET Sheets, dan 1 batch Sheets. Google mencantumkan 60 baca dan 60 tulis per pengguna per proyek per menit, serta 300 masing-masing per proyek. Target 1.000 mutasi adalah ukuran histori. Kuota, pagination, backoff 429, waktu jaringan dan waktu ponsel masih perlu uji runtime. [Kuota Sheets](https://developers.google.com/workspace/sheets/api/limits)

Node 24.22.3. Dua belas pengulangan per ukuran. Fixture terdiri dari satu konfirmasi baseline dan posting pemasukan, pengeluaran, serta transfer berbiaya pada 28 tanggal. Genesa di luar hitungan mutasi. Uji oracle terpisah mencakup histori kategori dan K05. Angka baca adalah JSON workbook mock. Angka tulis adalah JSON batch terakhir. Waktu commit mencakup preflight, replay kandidat, batch mock, dan readback.

| Mutasi | Arsip (byte) | Baca (byte) | Batch (byte) | Karakter guard | Buka p50/p95 (ms) | Commit p50/p95 (ms) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 70.798 | 122.313 | 1.824 | 101 | 20 / 22 | 50 / 94 |
| 1.000 | 681.899 | 1.178.018 | 1.831 | 1.001 | 168 / 227 | 434 / 617 |
| 10.000 | 6.819.900 | 11.789.023 | 1.838 | 10.001 | 1.819 / 2.114 | 4.707 / 4.919 |

Ukuran arsip per mutasi stabil pada fixture. Batch tetap kecil saat histori tumbuh. Pada 10.000 mutasi, pembacaan penuh sekitar 11,8 MB. Pengujian ini mendukung target 1.000 mutasi lokal. Kapasitas produksi dan kinerja lintas perangkat belum terbukti.

Vitest 482/482 termasuk 25 tes incremental. Regresi M1/M2 56/56. Chromium lulus M2 18/18, sandbox ber-CSP 8/8 dan loopback 8/8. Typecheck serta kedua build lulus. Ke-14 file produksi dan ke-12 file sandbox identik byte demi byte terhadap `7b9516f`. Kedua build sandbox memunculkan peringatan resolusi font yang sama. Aset font tersedia dan diuji di sandbox.

## Satu keputusan owner

Tinjau dan putuskan bersama **layout 2 dan pengecualian batas kepercayaan owner-only untuk alpha terbatas**. Setelah izin uji dummy terpisah, pasangkan satu file disposable yang sudah ditandai, owner dan dataset yang benar. Uji sel literal serta dua perangkat dengan head sama, rekam kode respons dan baca balik keempat efek batch, termasuk saat timeout atau guard hilang. Uji perangkat baru, bukti transfer, backup dan rollback file. Catat kuota dan p50/p95 aktual. Aktivasi tulis, perubahan OAuth/origin, migrasi, merge dan deployment memiliki gate terpisah. Menutup draft membatalkan usulan.
