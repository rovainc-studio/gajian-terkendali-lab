# GT2 Layout 4 · Penyimpanan sintetis bersegmen

Draft PR #47 memakai basis `main` `ad83a4329b9c37c73c7c1c46037530570036a2b7`. Verifikasi di bawah menguji implementasi melalui `ca4f79b` terhadap basis tersebut. Layout 4 berjalan di Node dan mock workbook milik satu akun sintetis. Cakupan feature freeze adalah setup saldo awal, transaksi biasa, biaya transfer, rekening, kategori, pergantian siklus gajian, koreksi/batal, verifikasi dan pemulihan. UI harian yang sudah ada memakai jalur sebelumnya. Koreksi pembayaran utang, fasilitas bertahap, koreksi historis utang, penyesuaian saldo dan rencana anggaran tersimpan berada di luar irisan ini. [Draft PR #47](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/47) · [Lingkup Issue #41](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7346570860) · [Delegasi Autopilot](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7347454716)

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

Buka saldo dan tinjau transaksi memeriksa ulang revisi perangkat setelah pembacaan. Jika tab lain telah memulai simpan, pembacaan dibatalkan agar layar tidak menerima hasil lama ketika status save belum pasti. Tinjauan lama membaca indeks sekali dan menggunakan bukti tersebut untuk memvalidasi hash baris asal pada pembacaan kedua, yang kembali memeriksa head dan guard. Sebelum publikasi atomik, mock memeriksa versi, hash induk, nomor segmen, ukuran entri dan ambang rotasi. [Pengujian konkurensi dan jurnal](../tests/layout4/layout4.test.ts)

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

Node 24.22.3, satu worker, 3.330/3.340/3.330 commit pada skenario 5/10/20 per hari, 39 rotasi dan 40 segmen akhir. Urutan commit dan pengambilan sampel selesai dalam 64,08 detik. Seluruh benchmark termasuk audit dan pemulihan lulus dalam 146,69 detik. Setiap commit memenuhi batas 2 baca + 1 tulis mock, respons gabungan ≤1 MB, batch ≤2 MB dan selisih Rp0. Kolom byte di bawah adalah maksimum dari sampel skenario. Waktu dalam milidetik.

| Skenario | n | Lokal p50 / p95 | Simulasi p50 / p95 | Baca / tulis | Respons / batch (byte) | Permintaan baca (byte) / alamat |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Buka 1k | 30 | 1,47 / 1,62 | 141,42 / 201,46 | 1 / 0 | 294.534 / 0 | 175 / 255 |
| Simpan 1k | 40 | 7,19 / 11,57 | 456,67 / 577,41 | 2 / 1 | 625.731 / 30.944 | 5.204 / 930 |
| Buka 5k | 30 | 1,68 / 2,39 | 141,63 / 201,74 | 1 / 0 | 296.507 / 0 | 178 / 255 |
| Simpan 5k | 40 | 7,98 / 10,36 | 458,35 / 577,69 | 2 / 1 | 629.781 / 32.101 | 5.186 / 898 |
| Buka 10k | 30 | 1,75 / 2,19 | 141,80 / 201,75 | 1 / 0 | 296.392 / 0 | 179 / 255 |
| Simpan 10k | 40 | 8,44 / 17,82 | 458,59 / 578,96 | 2 / 1 | 628.153 / 30.155 | 4.981 / 898 |
| Commit pemicu rotasi | 39 | 5,00 / 8,88 | 496,44 / 518,88 | 2 / 1 | 334.776 / 22.458 | 3.416 / 513 |
| Tinjau fakta lama | 113 | 2,61 / 4,85 | 282,23 / 383,14 | 2 / 0 | 579.761 / 0 | 480 / 516 |
| Simpan koreksi fakta lama | 56 | 7,57 / 15,68 | 456,43 / 580,92 | 2 / 1 | 613.356 / 27.640 | 3.693 / 827 |
| Simpan batal fakta lama | 57 | 7,08 / 11,83 | 456,25 / 577,57 | 2 / 1 | 625.731 / 33.177 | 5.215 / 930 |

Tinjauan lama diukur terpisah dari simpan. Alur lengkap tinjau lalu simpan pada hasil ini memakai empat baca mock. Simpan menerima referensi yang sudah ditinjau dan memverifikasi ulang baris asal serta status aktif. Tes boundary juga memicu rotasi karena byte dengan baris UTF-8 panjang dan transaksi K05 yang menyeberangi segmen. Jumlah alamat mencakup seluruh sel bukti dan jangkar mock yang diminta, termasuk pengulangan untuk baca balik.

| Mutasi | Sel turunan | Cache sel beralamat (byte) | Fakta / guard / manifest (byte) | Snapshot (byte) | Heap / RSS setelah sampel (MiB) |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1.000 | 6.509 | 762.100 | 959.898 / 164.055 / 646 | 5.121 | 80,7 / 177,2 |
| 5.000 | 18.712 | 2.690.680 | 4.862.311 / 824.055 / 4.126 | 5.179 | 106,0 / 267,9 |
| 10.000 | 24.317 | 4.160.696 | 9.749.063 / 1.649.056 / 8.486 | 5.189 | 110,2 / 283,1 |

Heap/RSS tertinggi dalam sampel tiap 250 commit adalah 176,4/326,2 MiB untuk proses benchmark, termasuk oracle dan runner. Angka tersebut mewakili puncak yang tercatat pada titik sampel. Workbook mock menyimpan cache sel saat ini. Arsip final **13.345.922 byte**, ekspor plus audit penuh **41,23 detik lokal**, dan replay pemulihan **40,95 detik lokal**. Pemulihan membuka versi 10.000 dengan 9.811 transaksi aktif dan selisih Rp0. Ekspor satu envelope penuh dan replay offline dihitung terpisah dari batas rutin. Total run mencatat 20.318 baca dan 10.000 tulis, termasuk pairing, 90 buka, 113 tinjauan dan satu ekspor. Jumlah respons **3,43 GB** untuk keseluruhan run, sehingga pembacaan ulang segmen aktif masih menimbulkan biaya bandwidth meski ukuran tiap baca terbatas.

Pada jalur sukses mock, 5/10/20 mutasi per hari memakai 10/20/40 baca dan 5/10/20 tulis sebelum buka atau tinjauan tambahan. Dua puluh simpan beruntun menghabiskan 40 baca akun. Tujuh akun pada pola itu memakai 280 baca proyek, dan akun kedelapan dapat menyentuh batas. Tes kuota memodelkan bucket waktu dan 429 pada baca balik. Klien mempertahankan pending dan menggunakan jadwal jeda sampai menit berikutnya dengan jitter deterministik pada simulasi. Retry memeriksa ulang hasil sebelum menulis. Dokumen Sheets mencantumkan batas 60 baca dan 60 tulis per pengguna/proyek per menit, 300 untuk masing-masing kelas per proyek, rekomendasi payload hingga 2 MB dan batch atomik. Verifikasi kuota proyek, tier dan biaya aktual tetap terbuka. [Batas Sheets](https://developers.google.com/workspace/sheets/api/limits) · [Metadata Sheets](https://developers.google.com/workspace/sheets/api/guides/metadata#metadata_storage_limits) · [Benchmark](../tests/layout4/capacity.test.ts)

## Gate berikutnya dan rollback

Hasil request di atas adalah envelope mock dengan alamat yang sudah ditentukan klien. Pemetaan ke sel fisik Sheets belum dibuktikan. Alamat pohon saldo bersifat sparse dan tidak layak langsung dipetakan ke grid penuh untuk seluruh rentang tanggal serta semua rekening. Otorisasi berikutnya perlu membatasi pekerjaan pada pemetaan padat yang tetap terautentikasi, bukti guard/CAS atomik di transport dummy yang disetujui, dan pengukuran ulang biaya byte/kuota termasuk preflight pemilik. Jangan menukar bukti indeks dengan lookup tanpa autentikasi atau melonggarkan batas ketika kapasitas sel tidak cukup.

Witness komersial, penyimpanan checkpoint perangkat yang tahan crash, penyelesaian konflik setelah pairing, backup lintas perangkat dan pengukuran di perangkat nyata masih terbuka. Gate #40 untuk Access apex/alias, aset langsung, header/hash dan Analytics, Safari fisik, akun kedua, pairing/konflik fisik serta provenance/migrasi legacy tetap berlaku. Batch ini tidak memasukkan Layout 4 ke entry app atau transport Google. Rollback cukup menutup draft atau revert commit. Buku, artefak build dan deployment sebelumnya tetap di jalurnya.

Draft menunggu review independen. Publikasi privat memerlukan kandidat sintetis yang bisa ditinjau di browser, verifikasi Access dan artefak, akses Cloudflare yang sudah diotorisasi, kuota Free yang masih tersedia, serta ID deployment rollback yang dapat diverifikasi. Kandidat Node saat ini ditinjau lewat terminal. Lingkungan kerja ini belum menyediakan akses Cloudflare yang terverifikasi. [Syarat deployment privat](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7347454716)

## Bukti regresi

- `npm run typecheck` lulus. `npm test -- --maxWorkers=3` lulus 580 tes dalam 30 berkas. Satu benchmark opt-in lulus secara terpisah. Kelima belas tes Layout 4 juga lulus di `TZ=America/Los_Angeles`. Pratinjau rotasi lulus dengan jejak di atas.
- Chromium 156.0.8078.79 meluluskan enam rangkaian. Lab M1/M2 mencakup 18 kombinasi viewport dan tema. Native Sandbox mencakup 8 kombinasi serta cek header dan CSP. GT2 harian dan fixture inti memeriksa responsivitas, keyboard dan axe WCAG A/AA. Connected lokal dan HTTPS tiruan memeriksa origin/CSP, pending yang dimuat ulang, retry/readback serta isolasi layout 2. Bukti visual untuk perubahan penyimpanan disajikan melalui jejak terminal. [Lab](../tests/m2-browser.mjs) · [Native](../tests/native-preview-browser.mjs) · [GT2 harian](../tests/v050-daily-browser.mjs) · [GT2 inti](../tests/v060-core-browser.mjs) · [Connected](../tests/v050-connected-browser.mjs)
- Lima build dibandingkan byte demi byte dengan `ad83a43` memakai konfigurasi dan ID OAuth dummy yang sama. `dist` (14 berkas), `dist-sandbox` (12), `dist-alpha` (12), `dist-v050-connected` (10) dan `dist-v050-https` (12) seluruhnya identik. Build sandbox dan Connected pada basis maupun draft melaporkan fallback resolusi URL font ke runtime. Berkas font persis sama di kelima pasangan output. WebKit/Safari fisik dan runtime hosted aktual masih menjadi gate di luar bukti ini.
