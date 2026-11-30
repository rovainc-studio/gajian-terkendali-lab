# GT2 v0.4.0 Private Alpha — tahap B

Basis `bc5cefd`. Tahap B menyediakan adapter baca-saja, perencana batch dan simulasi dua perangkat untuk skema dummy. Aplikasi tidak mengimpor adapter. Transport menerima sesi M1 `drive.file` dan fungsi fetch yang disuntikkan secara eksplisit. Ia hanya mengirim GET dan tidak memanggil M1 `open`, yang dapat membuat tab. Tes memakai transport palsu tanpa jaringan. [Otorisasi Issue #29](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/29#issuecomment-7286747768)

## Kontrak dummy untuk review

Preflight menolak file selain ID yang sudah dipasangkan, Shared Drive, MIME non-Sheets, file di tempat sampah, pemilik yang berbeda, atau sesi tanpa `canEdit`. Drive harus memuat `appProperties.gt2Native=GT2_NATIVE_ALPHA_DUMMY` dan `gt2Dataset=<datasetId>`. Setelah validasi Drive, periksa topologi, lalu baca grid dan metadata dalam satu GET Sheets. Ketiga tab wajib persis seperti di bawah. Tab M1, tab legacy dan tab tambahan ditolak. Validasi Drive dan pembacaan Sheets adalah request terpisah sehingga hasil preflight hanya berlaku untuk pembacaan tersebut.

| Tab / sheet ID | Grid dan sel literal |
| --- | --- |
| `NativeIdentity` / 1 | A1:B6. Header `key,value`, lalu `marker`, `layout=1`, `archiveSchema=1`, `datasetId`, dan `businessZone=Asia/Jakarta`. |
| `NativeOperations` / 2 | A1:F129. `version,previous,operationId,kind,hash,chunks`. Genesa memakai `-` sebagai versi sebelumnya. |
| `NativeFacts` / 3 | A1:C1025. `version,ordinal,revisionJson`. Satu revisi kanonis tahap A dibagi menjadi bagian ordinal mulai 0. Revisi membawa fakta, payload, receipt audit dan checkpoint engine. |

Tulis melalui `userEnteredValue.stringValue`. Baca tipe sel mentah dan validasi kembali arsip dengan engine tahap A. Tolak formula, nilai efektif, baris berlubang, data tanpa operasi, guard hilang atau berubah, dan head yang berbeda dari witness. Skema checkpoint per revisi dipilih untuk pembuktian dummy. Pertumbuhan kuadratiknya perlu dievaluasi sebelum skema persisten disetujui.

## Guard, konflik dan recovery

Untuk versi logis `v`, perencana menyertakan dua `appendCells` dan satu `createDeveloperMetadata` dalam **satu** `batchUpdate`. Guard berada di level spreadsheet, memakai ID positif `v+1`, visibility `PROJECT`, dan memuat layout, dataset, versi, ID operasi, serta hash revisi. Genesa memakai ID 1. Google mendokumentasikan keunikan ID per spreadsheet, penolakan ID ganda dan penerapan atomik subrequest. Simulasi menguji hipotesis bahwa dua penulis pada versi yang sama hanya bisa menghasilkan satu commit saat guard utuh. Perilaku konkuren server, bentuk readback dan error sebenarnya masih perlu dibuktikan pada dummy. [Developer metadata](https://developers.google.com/workspace/sheets/api/guides/metadata) · [Batch update](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate)

- **Guard bisa dihapus atau diubah.** Simulasi membuktikan batch lama bisa menambah baris setelah ID guard dihapus. Guard juga bisa bentrok dengan metadata proyek lain yang tidak terlihat dari sesi M1. `PROJECT` mengatur visibilitas API. Baris dan metadata masih berada dalam workbook yang sama. Pemangkasan yang konsisten tetap lolos jika pembaca diberi witness lama. [Visibility dan ID](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.developerMetadata)
- **Witness independen wajib tersedia dan tahan lama.** Usulan minimum menyimpan ID file/dataset, versi, ID operasi dan hash saja di bawah otoritas yang kredensialnya terpisah dari akses editor workbook. Registrasikan file dan kepala awal secara independen. Sebelum pengiriman, otoritas harus memastikan kepala masih sama, mereservasi satu kandidat dan merekam proof pending secara durabel. Setelah readback cocok persis, otoritas memajukan kepala dengan compare-and-set. Dokumen dan witness tidak berkomit atomik lintas penyimpanan. Tahap B hanya menerima proof dari pemanggil. Otoritas, autentikasi proof, durabilitas dan izin operasional masih terbuka.
- **Jika commit ambigu, bekukan dataset.** Baca ulang dengan proof accepted dan pending yang sudah disimpan. `candidate_on_sheet` mengidentifikasi kandidat dan masih memerlukan pengesahan witness. `previous` hanya melaporkan keadaan saat dibaca. Request yang timeout mungkin masih berjalan. Jangan lepas reservasi, ganti kandidat atau kirim ulang otomatis. Jika runtime kelak mendukung retry yang diizinkan, pakai payload dan ID yang sama setelah verifikasi. Jika kedua proof gagal, hentikan mutasi. `verifyBackup` hanya memvalidasi cadangan tepat terhadap proof accepted dan tidak menimpa workbook.
- **Pilihan Rp0 untuk review pemilik.** Witness di media terpisah di bawah kendali kustodian independen dapat diuji dengan satu penulis dan penyerahan proof manual. Opsi ini memerlukan persetujuan, pemulihan media dan aturan untuk mendeteksi salinan witness yang mundur. Ia belum membuktikan sinkronisasi multi-perangkat. Layanan witness yang sudah ada hanya layak jika pemilik bisa menunjukkan otoritas, CAS durabel, akses dan kuota Rp0. Belum ada layanan yang disetujui. Sampai trust boundary terbukti, pertahankan baca/dry-run dan pengujian lokal.

## Bukti dan cara menjalankan

```sh
npm test -- tests/native-sheets
GT_ALPHA_BENCH=1 npm test -- tests/native-sheets/adapter.test.ts
```

Batas dummy ialah 128 versi termasuk genesa, 1.024 baris bagian fakta, 20.000 unit UTF-16 per bagian, 2 MB per batch, 8 MB arsip dan 16 MB respons. Guard juga dibatasi 30.000 unit UTF-16 untuk key dan value tingkat spreadsheet. Dokumentasi Google menghitung 30.000 karakter per spreadsheet, serta kuota Sheets 60 baca dan 60 tulis per menit per pengguna per proyek dan 300 masing-masing per proyek. Satu pembukaan memakai 1 GET Drive dan 2 GET Sheets. Satu batch simulasi memuat 3 subrequest. HTTP 429 menahan pembacaan. Uji runtime kelak harus mengukur quota/backoff tanpa polling agresif. [Kuota Sheets](https://developers.google.com/workspace/sheets/api/limits) · [Kapasitas metadata](https://developers.google.com/workspace/sheets/api/guides/metadata#metadata_storage_limits)

Pada Node 24.22.3, 457 tes Vitest lulus, termasuk 40 untuk adapter/harness. Regresi M1/M2 terpisah lulus 56/56. Typecheck dan kedua build lulus. Perbandingan dengan build basis menemukan 14 file produksi dan 12 file sandbox identik byte demi byte. Build sandbox mengeluarkan peringatan font yang juga muncul pada basis. Aset font disertakan oleh build sandbox dan dilayani saat regresi.

20 pengulangan per titik, angka waktu dalam ms. Kolom commit mengukur rencana, penerapan mock dan readback dalam satu proses Node. Waktu Sheets, Drive, OAuth, jaringan dan ponsel belum diukur.

| Transaksi | Arsip (byte) | Batch terakhir (byte) | Baris fakta | Unit metadata | Buka p50/p95 | Commit mock p50/p95 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 72.761 | 10.335 | 12 | 1.637 | 16 / 20 | 42 / 80 |
| 50 | 657.661 | 26.031 | 55 | 7.077 | 134 / 149 | 332 / 456 |
| 100 | 2.124.552 | 45.499 | 155 | 13.881 | 417 / 504 | 1.012 / 1.206 |

Chromium 156 lulus M2 18/18, sandbox ber-CSP 8/8 dan preview loopback 8/8. Sandbox diuji dengan header persis sesuai kontrak, 404 statis, blokir fetch, dan pemeriksaan isolasi. Loopback juga memverifikasi gate opt-in dan URL produksi yang mempertahankan shell M2.

## Uji dummy aktual setelah izin terpisah

1. Pemilik menyetujui satu file dummy baru, skema, akun/proyek M1 yang sama dan batas mutasi pengujian. Pastikan file telah diberi akses ke proyek M1 untuk scope `drive.file`. Pasangkan ID file serta dataset, buat ketiga grid dengan header eksak, lalu seed genesa/baseline sintetis dan simpan proof awal di luar workbook. Jalankan preflight dari dua sesi akun pemilik di perangkat berbeda. Ulangi dengan akun tanpa kepemilikan dan marker/versi salah.
2. Dari head yang sama, siapkan dua paket dengan payload berbeda. Dalam sesi terotorisasi, kirim kedua batch hampir bersamaan dan rekam kode HTTP, urutan serta readback raw. Verifikasi hanya satu paket menambah satu operasi, seluruh baris fakta dan satu guard. Uji ulang duplikat identik dan berbeda, penulis usang, respons hilang, akses dicabut dan 429. Gunakan hanya fixture sintetis, termasuk sel mirip formula dan nominal miliaran. Hapus/ubah guard hanya pada salinan dummy sekali pakai dan tunjukkan kondisi penghentian.
3. Putuskan akses witness segera setelah batch, cocokkan proof pending terhadap readback, dan validasi backup terhadap head accepted. Catat p50/p95 dan kuota aktual. Ajukan hasil dan keputusan witness sebelum menyambungkan jalur tulis atau masuk tahap C.

Persetujuan tahap B ini mencakup review persiapan. Uji Sheets/OAuth aktual, aktivasi tulis persisten, origin alpha, data nyata, migrasi, merge dan deployment tetap memerlukan gate yang berlaku. Rollback draft dengan menutup PR. [Kontrak tahap A](PRIVATE_ALPHA_STAGE_A.md)
