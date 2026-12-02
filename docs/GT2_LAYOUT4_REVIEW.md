# GT2 Layout 4 · Penyimpanan sintetis bersegmen

Basis yang diuji `c5aa6aa86363a0998be9cbbabae70a041ebbef9d`. Saat pengerjaan, perubahan delegasi pada PR #46 memajukan `main` ke `ad83a43` dengan perubahan hanya di `AGENTS.md`. Basis kode dan artefak pembanding tetap sama. Implementasi ini berjalan di Node dan mock workbook milik satu akun sintetis. Cakupan feature freeze adalah setup saldo awal, transaksi biasa, biaya transfer, rekening, kategori, pergantian siklus gajian, koreksi/batal, verifikasi dan pemulihan. UI harian yang sudah ada tetap pada jalurnya. Koreksi pembayaran utang, fasilitas bertahap, koreksi historis utang, penyesuaian saldo dan rencana anggaran tersimpan berada di luar irisan Layout 4 ini. [Issue #41](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7346570860) · [Kesiapan Private Beta](GT2_PRIVATE_BETA_READINESS.md)

## Format wire dan alur simpan

ID file, dataset, dan pemilik wajib berawalan `dummy-`. Marker adalah `GT2_NATIVE_LAYOUT4_REVIEW_DUMMY`. Workbook mock mengembalikan binding serta izin pemilik tunggal pada setiap baca. Format untuk fakta, guard, checkpoint, manifest dan batch adalah JSON kanonis dengan kunci terurut, angka struktural safe integer, nominal sebagai string IDR dan hash SHA-256. Ukuran selalu byte UTF-8. [Wire dan batas](../engineering/layout4/wire.ts) · [Mock workbook](../engineering/layout4/mock.ts)

| Bagian | Isi dan batas |
| --- | --- |
| Bootstrap | Versi 0 mengikat genesa dan saldo awal yang divalidasi oleh engine Native. Dua ID akar dan guard 0 ikut terikat. Mutasi selanjutnya berurutan 1–29.999. |
| Jurnal | Satu baris immutable per versi, dengan parent head digest, segmen, intent, snapshot fakta transaksi dan receipt koreksi/batal. Maksimal 20.000 byte per baris. Hash entri juga mengikat file, dataset dan pemilik. |
| Segmen | Maksimal 250 mutasi atau 350.000 byte, yang lebih dulu tercapai. Batas di bawah 0,5 MB memberi ruang bagi bukti dan dua respons rutin. Ukuran segmen menghitung baris kanonis dengan LF. Entri pemicu rotasi menjadi fakta pertama di segmen baru. |
| Manifest | Satu deskriptor immutable per segmen tutup dengan `previous`, urutan, versi pertama, jumlah, byte dan hash segmen. Head mengikat digest manifest terakhir serta deskriptor segmen aktif. Baca rutin mengambil segmen aktif dan deskriptor tutup terakhir. |
| Checkpoint dan guard | Head mengikat versi, hash entri, digest snapshot, root indeks ID, digest manifest, segmen aktif dan kuota arsip. Snapshot maksimal 90.000 byte. Guard unik per versi mengikat versi, hash entri dan hash head. Fakta, guard dan manifest lama disimpan. |
| Arsip | `{layout,binding,setup,proof,checkpoint,records,guards,manifests}`. Bukti head yang diperoleh terpisah diperlukan untuk verifikasi. Simpan diblokir sebelum jurnal menembus alokasi arsip 47 MB ditambah cadangan 1 MB untuk envelope. |

Klien menghitung daftar alamat dari bukti lokal dan intent sebelum baca. Preflight memeriksa binding, head, guard, snapshot, batas segmen, manifest terakhir, bukti indeks dan baris asal bila relevan. Klien menghitung ulang receipt dan proyeksi dari fakta yang terverifikasi. Simpan kemudian mengunci batch persis di checkpoint lokal dengan CAS. Satu batch menerbitkan fakta, guard, checkpoint, sel indeks dan pointer head. Saat rotasi, batch yang sama menutup segmen lama dan menambahkan deskriptor manifest. Baca balik memeriksa head, guard, seluruh segmen aktif baru, fakta yang ditulis dan setiap sel yang ditulis. Batas rutin adalah 1 MB untuk dua **respons** sukses gabungan dan 2 MB untuk batch. Byte permintaan baca dicatat terpisah. [Perencana dan baca balik](../engineering/layout4/journal.ts) · [CAS dan retry](../engineering/layout4/client.ts)

Timeout sebelum atau sesudah batch meninggalkan kandidat yang sama dalam CAS. Retry memeriksa hasil yang mungkin sudah diterapkan. Jika workbook masih pada head awal, klien memeriksa ulang bukti dan membandingkan batch byte demi byte sebelum mengirimnya kembali. Penulis yang kalah konflik membekukan simpan pada perangkat itu. Pemulihan memakai arsip dan bukti independen yang sudah diverifikasi. [Tes timeout, konflik dan pemulihan](../tests/layout4/layout4.test.ts)

## Verifikasi terbatas dan kepercayaan

- **ID global.** SHA-256 ID memilih satu dari 4.096 bucket beralamat tetap. Bucket mengandung hingga 32 ID yang diurutkan dan 12 digest saudara membuktikan root. Bukti menunjukkan ID ada atau absen, termasuk ID lama, ID pengganti dan status tidak aktif. Bucket penuh menghentikan simpan. Sel turunan diperbarui di alamat yang sama. Operasi/fakta sumber dan guard tetap immutable. [Indeks ID](../engineering/layout4/identity.ts)
- **Koreksi dan saldo historis.** Tinjauan memberi versi dan hash sumber. Commit membaca baris sumber itu dan membuktikan identitas serta status aktif dari indeks. Snapshot akun/kategori asal tetap di baris immutable. Kategori yang sama dipertahankan pada koreksi, termasuk setelah arsip. Engine yang sama memvalidasi rekening efektif, IDR, tanggal, transfer dan receipt koreksi. Pohon jumlah harian beralamat tetap memakai hingga 23 simpul per seri/tanggal dan menyimpan jumlah, minimum dan maksimum awalan. Update memeriksa saldo akhir historis rekening, jenis rekening dan total, termasuk setelah penghapusan dan penggantian sekaligus. [Aturan finansial](../engineering/layout4/finance.ts) · [Pohon saldo historis](../engineering/layout4/timeline.ts)
- **Pertumbuhan.** Jurnal dan guard tumbuh per mutasi, manifest per segmen, bucket berdasarkan ID unik, dan pohon berdasarkan pasangan seri/tanggal yang dipakai. Snapshot kompak menyimpan pengaturan, registry, total dan root. Riwayat gajian tetap dalam jurnal, sementara snapshot menyimpan aturan aktif dan perubahan berikutnya. Kategori dibatasi 256 dan rekening memakai batas Native 50. Perubahan status rekening menambah ukuran hingga batas snapshot. Baca rutin mengambil maksimal satu segmen aktif, satu deskriptor tutup, satu baris asal opsional dan sel beralamat tetap. Fungsi audit dan pengukuran penyimpanan sengaja melakukan pembacaan menyeluruh.
- **Batas witness.** Bukti dari perangkat atau saluran yang dipercaya merupakan akar kepercayaan. Hash workbook sendiri hanya membuktikan konsistensi. Perangkat baru membutuhkan bukti tersebut. Bukti usang dan konflik membekukan simpan. Perubahan pada segmen lama terdeteksi saat baris tersebut dibaca atau ketika arsip diaudit penuh. Bukti rutin tidak memeriksa semua baris lama, seluruh guard lama atau semua sel cache yang tidak disentuh. Jika arsip dan bukti keduanya versi lama yang cocok, pengguna belum bisa membuktikan bahwa itu versi terbaru. [Pemeriksa arsip](../engineering/layout4/client.ts)

Backup memeriksa ulang seluruh fakta, receipt, guard, rotasi, manifest dan head dengan replay. Restore membangun workbook mock baru dengan binding yang sama dan checkpoint yang dihitung ulang. Cache indeks tidak masuk arsip dan dibangun ulang. Data arsip dan proof diperlakukan sebagai dua berkas logis dengan sumber kepercayaan berbeda. Pemulihan pada batch ini bersifat sintetis. Pergantian akun atau binding memerlukan prosedur dan otorisasi terpisah.

## Pratinjau terminal

```sh
GT_LAYOUT4_PREVIEW=1 npm test -- --disableConsoleIntercept --maxWorkers=1 tests/layout4/layout4.test.ts -t 'rotates atomically'
```

Skenario otomatis membuka workbook mock, mengisi 250 operasi, lalu mencoba koreksi yang memicu rotasi. Jejak uji menunjukkan versi terverifikasi tetap **250** saat timeout sebelum batch. Setelah timeout sesudah batch, retry melakukan baca balik tanpa tulis tambahan dan mengonfirmasi versi **251**, segmen **1**. Verifikasi arsip dan bukti terpisah kemudian membuka versi **252** dengan **249 transaksi aktif** dan selisih **Rp0**. Skenario ini menampilkan perubahan status Layout 4 di terminal. Mode harian yang ada tidak dirutekan ke Layout 4. [Skenario otomatis](../tests/layout4/layout4.test.ts) · [Arah review pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7347227199)

## Benchmark dan kuota

```sh
GT_LAYOUT4_BENCH=1 node --expose-gc node_modules/vitest/vitest.mjs run --disableConsoleIntercept --maxWorkers=1 tests/layout4/capacity.test.ts
```

Benchmark melakukan 10.000 commit lewat jalur kandidat, termasuk pembacaan awal, CAS, batch mock, dan verifikasi baca balik. Oracle BigInt menghitung tiap saldo dan arus kas secara independen dari engine Layout 4. Jam dijadwalkan untuk 5, 10, dan 20 mutasi per hari. p50/p95 menggunakan nearest rank. Latensi virtual menambah 80–200 ms per baca dan 110–230 ms per tulis dengan offset deterministik. Ia dijumlahkan ke wall time lokal per sampel. Simulasi ini tidak menambahkan biaya transport JSON HTTP, backoff ketika tanpa 429, atau waktu autentikasi penyedia.

Node 24.22.3, satu worker, 3.330/3.340/3.330 commit pada skenario 5/10/20 per hari, 39 rotasi dan 40 segmen akhir. Urutan commit dan pengambilan sampel selesai sekitar 55,04 detik. Setiap commit memenuhi batas 2 baca + 1 tulis mock, respons gabungan ≤1 MB, batch ≤2 MB dan selisih Rp0. Kolom byte di bawah adalah maksimum dari sampel skenario. Waktu dalam milidetik.

| Skenario | n | Lokal p50 / p95 | Simulasi p50 / p95 | Baca / tulis | Respons / batch (byte) | Permintaan baca (byte) / alamat |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Buka 1k | 30 | 1,56 / 1,97 | 141,50 / 201,69 | 1 / 0 | 294.534 / 0 | 175 / 255 |
| Simpan 1k | 40 | 6,75 / 9,55 | 456,79 / 576,71 | 2 / 1 | 625.731 / 30.944 | 5.204 / 930 |
| Buka 5k | 30 | 1,56 / 1,85 | 141,57 / 201,52 | 1 / 0 | 296.507 / 0 | 178 / 255 |
| Simpan 5k | 40 | 6,76 / 10,49 | 456,34 / 576,89 | 2 / 1 | 629.781 / 32.101 | 5.186 / 898 |
| Buka 10k | 30 | 1,58 / 2,16 | 141,70 / 201,63 | 1 / 0 | 296.392 / 0 | 179 / 255 |
| Simpan 10k | 40 | 7,06 / 8,67 | 457,10 / 577,57 | 2 / 1 | 628.153 / 30.155 | 4.981 / 898 |
| Commit pemicu rotasi | 39 | 4,26 / 12,73 | 495,68 / 518,13 | 2 / 1 | 334.776 / 22.458 | 3.416 / 513 |
| Tinjau fakta lama | 113 | 2,33 / 4,00 | 282,16 / 383,19 | 2 / 0 | 581.181 / 0 | 594 / 529 |
| Simpan koreksi fakta lama | 56 | 5,84 / 8,98 | 455,51 / 576,82 | 2 / 1 | 613.356 / 27.640 | 3.693 / 827 |
| Simpan batal fakta lama | 57 | 6,13 / 10,78 | 455,46 / 577,59 | 2 / 1 | 625.731 / 33.177 | 5.215 / 930 |

Tinjauan lama diukur terpisah dari simpan. Alur lengkap tinjau lalu simpan pada hasil ini memakai empat baca mock. Simpan menerima referensi yang sudah ditinjau dan memverifikasi ulang baris asal serta status aktif. Tes boundary juga memicu rotasi karena byte dengan baris UTF-8 panjang dan transaksi K05 yang menyeberangi segmen. Jumlah alamat mencakup seluruh sel bukti dan jangkar mock yang diminta, termasuk pengulangan untuk baca balik.

| Mutasi | Sel turunan | Cache sel beralamat (byte) | Fakta / guard / manifest (byte) | Snapshot (byte) | Heap / RSS setelah sampel (MiB) |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1.000 | 6.509 | 762.100 | 959.898 / 164.055 / 646 | 5.121 | 70,0 / 169,5 |
| 5.000 | 18.712 | 2.690.680 | 4.862.311 / 824.055 / 4.126 | 5.179 | 157,6 / 291,7 |
| 10.000 | 24.317 | 4.160.696 | 9.749.063 / 1.649.056 / 8.486 | 5.189 | 134,3 / 295,1 |

Heap/RSS tertinggi dalam sampel tiap 250 commit adalah 188,2/336,2 MiB untuk proses benchmark, termasuk oracle dan runner. Angka tersebut merupakan sampel, bukan high-water mark sistem. Workbook mock menyimpan cache sel saat ini. Arsip final **13.345.922 byte**, ekspor plus audit penuh **36,48 detik lokal**, dan replay untuk restore **36,29 detik lokal**. Restore memulihkan versi 10.000, 9.811 transaksi aktif, dan selisih Rp0. Ekspor satu envelope penuh dan replay offline dihitung terpisah dari batas rutin. Total run mencatat 20.318 baca dan 10.000 tulis, termasuk pairing, 90 buka, 113 tinjauan dan satu ekspor. Jumlah respons **3,43 GB** untuk keseluruhan run, sehingga pembacaan ulang segmen aktif masih menimbulkan biaya bandwidth meski ukuran tiap baca terbatas.

Pada jalur sukses mock, 5/10/20 mutasi per hari memakai 10/20/40 baca dan 5/10/20 tulis sebelum buka atau tinjauan tambahan. Dua puluh simpan beruntun menghabiskan 40 baca akun. Tujuh akun pada pola itu memakai 280 baca proyek, dan akun kedelapan dapat menyentuh batas. Tes kuota memodelkan bucket waktu dan 429 pada baca balik. Klien mempertahankan pending dan menggunakan jadwal jeda sampai menit berikutnya dengan jitter deterministik pada simulasi. Retry memeriksa ulang hasil sebelum menulis. Dokumen Sheets mencantumkan batas 60 baca dan 60 tulis per pengguna/proyek per menit, 300 untuk masing-masing kelas per proyek, rekomendasi payload hingga 2 MB dan batch atomik. Verifikasi kuota proyek, tier dan biaya aktual tetap terbuka. [Batas Sheets](https://developers.google.com/workspace/sheets/api/limits) · [Metadata Sheets](https://developers.google.com/workspace/sheets/api/guides/metadata#metadata_storage_limits) · [Benchmark](../tests/layout4/capacity.test.ts)

## Gate berikutnya dan rollback

Hasil request di atas adalah envelope mock dengan alamat yang sudah ditentukan klien. Pemetaan ke sel fisik Sheets belum dibuktikan. Alamat pohon saldo bersifat sparse dan tidak layak langsung dipetakan ke grid penuh untuk seluruh rentang tanggal serta semua rekening. Otorisasi berikutnya perlu membatasi pekerjaan pada pemetaan padat yang tetap terautentikasi, bukti guard/CAS atomik di transport dummy yang disetujui, dan pengukuran ulang biaya byte/kuota termasuk preflight pemilik. Jangan menukar bukti indeks dengan lookup tanpa autentikasi atau melonggarkan batas ketika kapasitas sel tidak cukup.

Witness komersial, penyimpanan checkpoint perangkat yang tahan crash, penyelesaian konflik setelah pairing, backup lintas perangkat dan pengukuran di perangkat nyata masih terbuka. Gate #40 untuk Access apex/alias, aset langsung, header/hash dan Analytics, Safari fisik, akun kedua, pairing/konflik fisik serta provenance/migrasi legacy tetap berlaku. Batch ini tidak memasukkan Layout 4 ke entry app atau transport Google. Rollback cukup menutup draft atau revert commit. Buku, artefak build dan deployment sebelumnya tetap di jalurnya.

## Bukti regresi

- `npm run typecheck` lulus. `npm test -- --maxWorkers=3` lulus 578 tes dalam 30 berkas. Satu benchmark opt-in dilewati pada perintah reguler dan lulus pada eksekusi terpisah. Pratinjau rotasi juga lulus dengan jejak di atas.
- Chromium 156 menjalankan mode harian, fixture GT2, kandidat Connected lokal, dan kandidat HTTPS dengan origin/Google tiruan. Keempat rangkaian lulus, termasuk axe WCAG 2.1 A/AA, gate origin/CSP, pending yang dimuat ulang, retry/readback dan isolasi layout 2. Batch ini tidak mengubah UI sehingga tidak ada screenshot baru.
- Lima build dibandingkan byte demi byte dengan `c5aa6aa` memakai konfigurasi dan ID OAuth dummy yang sama. `dist` (14 berkas), `dist-sandbox` (12), `dist-alpha` (12), `dist-v050-connected` (10) dan `dist-v050-https` (12) seluruhnya identik. WebKit/Safari fisik dan runtime hosted aktual masih menjadi gate di luar bukti ini.
