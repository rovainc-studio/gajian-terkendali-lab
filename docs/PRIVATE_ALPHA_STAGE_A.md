# GT2 v0.4.0 Private Alpha — tahap A

Draft implementasi di atas `main` `9149146`. Untuk demo sintetis lokal, jalankan `npm ci` dan `npm run dev:native`, buka `http://127.0.0.1:5173/native-preview.html`, konfirmasi saldo, dan catat transaksi. **Riwayat** menyediakan **Koreksi** dan **Batalkan** dengan alasan wajib. **Simpanan uji Private Alpha** menyediakan **Simpan contoh** dan **Buka simpanan contoh** setelah reset di tab yang sama. Penyimpanan mock berakhir saat tab ditutup atau halaman dimuat ulang. [Issue #29](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/29)

## Amendment yang diusulkan dan bukti tahap A

Perluasan lingkup sintetis mencakup K05, serialisasi lokal, bukti versi, adapter mock dan latihan pemulihan. Engine menaruh pembatalan dan transaksi pengganti di overlay replay. Fakta sumber asli, ID, kategori, alasan, pencatat sintetis, waktu UTC dan referensi pengganti tetap bisa ditelusuri. Versi usang dan penggantian payload ditolak. Koreksi satu jenis transaksi dapat mengubah tanggal, nominal, rekening, kategori, catatan dan fee. Engine memvalidasi ulang dua tanggal terdampak, saldo dan arus historis serta rekonsiliasi. Pembatalan berulang tidak menambah efek. Pengunci histori tetap berlaku.

- **Arsip versi 1.** Satu dataset dengan genesa dan satu revisi per mutasi yang dikomit. Setiap entri membawa ID operasi, versi sebelumnya/baru, jenis, payload dan checkpoint. Draf UI, tema dan kredensial berada di luar arsip. JSON kanonis mengurutkan key objek dan mempertahankan urutan array. Uang memakai string integer rupiah persis. Tanggal bisnis memakai ISO `YYYY-MM-DD`, dengan waktu operasi UTC terpisah. Metadata `Map` memakai array pasangan ID/nilai dengan urutan commit dan ID unik. Startup menolak format nonkanonis, versi tak dikenal, data audit/metadata yang hilang, konflik ID, maupun state yang gagal replay atau rekonsiliasi.
- **Bukti independen.** Mock menyimpan dokumen dan bukti tepercaya di dua slot terpisah. Bukti mengikat dataset, versi kepala, dan daftar ID/versi serta SHA-256 setiap entri. Pembaca menerima bukti yang sudah dipegang adapter. Ia memeriksa panjang, urutan, kepala dan hash lalu memvalidasi checkpoint dan replay, termasuk receipt yang wajib lahir dari setiap operasi. Pemangkasan yang menghasilkan rantai hash konsisten tetap gagal terhadap kepala tepercaya. Jika pihak yang sama dapat mengganti dokumen dan bukti tepercaya, hash saja tidak membuktikan integritas terhadap pihak tersebut. Bukti di tab lain atau sheet lain milik editor yang sama tidak memenuhi independensi. Mekanisme witness tahan lama masih memerlukan persetujuan dan pembuktian.
- **Simpan, buka, pulihkan.** Mock menerapkan compare-and-set atas head dan prefix revisi, membaca balik sebelum mengembalikan keberhasilan, mengembalikan ulang hasil untuk retry identik, dan menolak penulis bersaing. Ekspor cadangan berupa JSON kanonis dari pembacaan terverifikasi. Jika dokumen hilang atau rusak, pulihkan dari cadangan yang cocok dengan bukti kepala saat ini. Cadangan lebih lama disimpan terpisah untuk review pemulihan dan tidak boleh menimpa kepala terkini. Simulasi tahap A menguji kegagalan sebelum commit, respons hilang setelah commit, dokumen rusak/hilang dan penulis bersaing. Checkpoint lengkap per versi mempermudah review sintetis dan memerlukan evaluasi kapasitas sebelum penyimpanan aktual.

PR ini mengusulkan persetujuan hanya atas bukti tahap A. Native Engine, CurrencyInput dan UI dipakai ulang. Sandbox publik v0.3.2, live v0.2.2 dan GT1.x tetap berada pada deployment sebelumnya. Gate keamanan, audit, fakta kas, penyimpanan, legacy dan migrasi tetap berlaku.

## Hasil uji lokal

Typecheck, build produksi, build sandbox dan 417 tes Vitest lulus. Regresi unit M1/M2 terpisah lulus 56/56. Chromium lulus di 8 kombinasi sandbox ber-CSP, 8 loopback, dan 18 M2. Fixture browser merevisi fee transfer, membatalkan transaksi, lalu membuka kembali mock dengan kas Rp133.500 dan selisih rekonsiliasi Rp0. Build produksi identik byte demi byte dengan basis di 14 file. Kandidat ZIP lokal lulus pemeriksaan 12 file dan checksum. Verifikasi Safari fisik v0.4.0, header aktual, Sheets terhubung dan OAuth aktual berada di gate berikutnya. [Log](PRIVATE_ALPHA_STAGE_A_EVIDENCE.txt) · [Manifest](private-alpha-evidence/gt2-v0.4.0-sandbox.manifest.txt) · [SHA-256 ZIP](private-alpha-evidence/gt2-v0.4.0-sandbox.sha256)

## Tahap B — usulan skema dan kontrak integrasi

Gunakan file **baru**, milik akun pengguna yang diberi izin dan bertanda `GT2_NATIVE_ALPHA_DUMMY`. Reuse scope M1 `drive.file` dan pola pemeriksaan kepemilikan serta penanda dummy dari M1. Periksa file ID yang sudah dipasangkan, pemilik, kemampuan edit, penanda dan versi sebelum tiap mutasi. Akses file hanya membuktikan izin file. Identitas pencatat dan otorisasi alpha memerlukan bukti terpisah. Mock A:F diagnostik tetap khusus M1.

| Tab usulan | Isi dan aturan |
| --- | --- |
| `NativeIdentity` | Marker dummy, versi schema, dataset ID, zona bisnis, dan referensi checkpoint. Kepala yang berada di workbook adalah petunjuk yang harus dibandingkan dengan witness tepercaya. |
| `NativeOperations` | Baris append-only berisi ID operasi, versi sebelumnya/dihasilkan, tipe, aktor terverifikasi, waktu UTC, payload kanonis dan hash checkpoint. ID tetap pada retry. Koreksi menautkan ID asal, target efektif dan pengganti. |
| `NativeFacts` | Fakta ber-ID dan berversi, dikelompokkan menurut tipe dengan kolom dataset, tipe, ID, versi, indeks bagian dan JSON kanonis. Mencakup baseline/revisi, rekening, kategori, fakta transaksi asli, metadata kategori/fee/catatan dan receipt. Checkpoint diturunkan dari fakta dan operasi. Pemecahan JSON dan batas sel/row dipilih setelah pengukuran dummy. |

Tulis tanggal, nominal, ID, catatan dan JSON sebagai teks literal. Usulan `UpdateCells` memakai `userEnteredValue.stringValue` secara eksplisit. Jika pengukuran memakai Values API, gunakan `RAW`. Baca bentuk `userEnteredValue` dan tolak formula atau tipe salah, termasuk saat `formattedValue` tampak sah. Formula-looking notes seperti `=1+1` tetap teks dan tidak dieksekusi. Tes kontrak tahap A hanya memodelkan bentuk sel. [UpdateCells](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/request#UpdateCellsRequest) · [Nilai input RAW](https://developers.google.com/workspace/sheets/api/reference/rest/v4/ValueInputOption)

Satu `batchUpdate` dapat menerapkan kumpulan perubahan secara atomik pada satu request. Pemeriksaan kepala lewat baca lalu tulis tetap memiliki jendela race lintas klien. Browser locks hanya melindungi konteks browser terkait. Tahap B perlu membuktikan CAS atau mekanisme ekuivalen yang menahan fork dan kehilangan update, beserta witness yang tahan lama dan berada di luar kendali editor workbook. Usulan minimal saat bukti belum ada adalah jalur baca/dry-run dummy dan simulasi tulis di mock, dengan jalur tulis aktual tertutup. Infrastruktur tambahan atau pengoperasian witness memerlukan keputusan terpisah dan evaluasi Rp0. [Batch update](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate) · [Kuota Sheets](https://developers.google.com/workspace/sheets/api/limits)

| Verifikasi dummy tahap B | Bukti yang diperlukan |
| --- | --- |
| Akses dan bentuk sel | Dua akun yang diizinkan. Buat file baru dan konfirmasi kepemilikan/marker/schema. Uji account swap, target salah, edit marker, akses dicabut di tengah operasi, angka besar, teks yang menyerupai formula, tanggal dan baca balik raw. |
| Commit dan replay | Uji dua tab dan dua perangkat menulis dari head yang sama, edit manual bersamaan, timeout sebelum/sesudah commit, respons hilang, offline/429, dan kegagalan parsial. Suntik ID sama dengan payload sama/berbeda, versi lompat, kepala lebih lama dan fakta hilang. Verifikasi efek terjadi sekali atau operasi ditahan dengan alasan eksplisit. |
| Kapasitas dan recovery | Ukur ukuran sel, baris, payload, baca/tulis per operasi, p50/p95 saat buka dan simpan, backoff 429, dan kapasitas fixture sintetis. Uji cadangan terverifikasi serta rollback dengan menutup jalur tulis sambil mempertahankan file pengguna. |

## Tahap C — rencana uji terhubung

Setelah tahap B terbukti dan mendapat review, ajukan origin/build alpha terpisah dengan CSP terhubung dan allowlist. Verifikasi kontrol akses situs dan file secara terpisah. Daftar pengguna OAuth Testing mengatur persetujuan OAuth. Otorisasi situs harus diuji sendiri. Jangan simpan token dalam sumber, URL, log, browser storage atau cadangan. Uji buat/buka dummy, setup dan ledger lengkap termasuk transfer, penyesuaian dan koreksi, logout/reload dan buka kembali untuk pemilik yang sama, isolasi akun kedua, dua penulis, recovery dan rekonsiliasi Rp0.

## Go/no-go

- **A** · review uji sintetis, witness terpisah, serialisasi, recovery dan K05. [Hasil uji tahap A](PRIVATE_ALPHA_STAGE_A_EVIDENCE.txt)
- **B** · persetujuan pemilik atas gate dan schema serta izin dummy yang eksplisit. Jalur tulis aktual tertahan sampai witness tahan lama dan mekanisme konflik bisa dibuktikan pada Sheets. Jika salah satu gagal atau asumsi biaya berubah, hentikan tahap tulis dan minta review atas alternatif minimum.
- **C** · review bukti B, lalu izin terpisah untuk origin/OAuth/deployment khusus penguji. Akses data nyata, rilis, legacy dan migrasi tetap memerlukan gate masing-masing.

Rollback sebelum merge dengan menutup draft. Merge dan deployment memerlukan persetujuan pemilik terpisah. Gunakan `[CF-Pages-Skip]` pada pesan merge aktual bila merge kelak disetujui.
