# GT2 Hosted Connected Alpha

Kandidat memakai `https://gt2-connected-alpha.pages.dev/` dari proyek Direct Upload Free terpisah. Rilis pertama menggunakan branch produksi `main` **hanya pada proyek Alpha baru**. Cloudflare Access melindungi hostname utama dan wildcard untuk seluruh path. OAuth memakai klien Web M1 dan scope `drive.file`. Perangkat baru mencari file yang dibuat aplikasi setelah masuk ke akun Google yang sama.

## Batas Alpha

Kepemilikan satu akun, izin owner-only, identitas aplikasi dan topologi diperiksa sebelum baca dan sebelum tulis. Saat perangkat belum memiliki checkpoint, aplikasi memutar ulang data dari saldo awal dan memeriksa guard, receipt, riwayat dan saldo. Checkpoint yang sudah tersimpan menolak rollback dan cabang riwayat. Tanpa checkpoint lokal, replay tidak membuktikan bahwa file adalah versi paling mutakhir atau bahwa semua penulis kooperatif. Token tetap di memori. IndexedDB origin menyimpan checkpoint dan batch pending. Tulis yang hasilnya belum pasti diperiksa sebelum pengiriman ulang, dan guard metadata melindungi penerapan batch ganda. Jika transaksi lain menang, aplikasi memuat hasil pemenang dan memberi tahu bahwa entri pending tidak tercatat.

Hosted Alpha memakai batas **1.024 mutasi** per workbook. Jalur proof historis tetap 64 dan pilot aktual lama tetap 12. PR #125 membuktikan baca, tulis, dan ekspor pada head 1.024 melalui acceptance Google dengan workbook fiktif. PR #124 tetap bisa membaca dan mengekspor head 1.024 saat menjadi rollback, dengan plafon tulis 512. Saat checkpoint masih cocok, buka ulang memakai jalur pendek. Perangkat baru atau head yang maju memerlukan replay riwayat. Riwayat dan ekspor tetap tersedia ketika batas tercapai. [Bukti Early Access](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7644827247)

Provisioning mencari satu file melalui appProperties. Browser mengunci pembuatan dan menahan pengulangan jika hasil sebelumnya belum pasti. Jika dua perangkat membuat file pada waktu yang sama, Google Drive tidak menyediakan constraint unik untuk appProperties. Daftar yang menemukan dua file memblokir penulisan. Setelah file terbentuk, HP dan laptop membuka workbook masing-masing melalui URL yang sama.

## Pemulihan saat jurnal lama tidak bisa dibuka

Gunakan akun Google pemilik jurnal lalu pilih **Hubungkan ulang Google**. Jika masalah berulang, buka **Lihat file jurnal di Google Drive** untuk memastikan file asli masih tersedia. Biarkan file, tab, baris, dan kolom apa adanya. Sampaikan kode yang tampil kepada tim GT2 melalui kanal privat. Kode cukup untuk melaporkan jenis kegagalan tanpa mengirim tautan spreadsheet, isi jurnal, atau token.

Pada QC iPhone #01, pesan dari build PR #125–#126 belum mengidentifikasi pemeriksaan yang gagal. Kedua PR mempertahankan format Hosted yang sama. Workbook yang sudah selesai disiapkan memiliki satu tab `GRID` bernama `GT2 Layout 4 dummy`, 20.979 baris dan 8 kolom. Aplikasi membaca `sheetId` tab, termasuk nilai `0`, dan mencocokkannya pada setiap respons rentang. Guard `PROJECT` tingkat spreadsheet tetap harus unik dan berjumlah `head + 1`. Setiap rentang yang diminta tetap harus muncul satu kali, termasuk rentang kosong, dengan posisi yang tepat.

Drive mencari file berdasarkan pemilik akun dan ketiga penanda aplikasi yang cocok persis. File profil uji lain tidak ikut terpilih. File dengan penanda Hosted yang sama bisa ditemukan walaupun pembuatan tab belum selesai. Fixture mereproduksi keadaan itu dan membuktikan login sekarang berhenti sebelum membaca jurnal atau menyiapkan file baru. Kode `GT2-TAB-*`, `GT2-SIZE-*`, `GT2-GUARD-*`, dan `GT2-RANGE-*` membantu membedakan kasus tersebut dari kegagalan respons baca. Penyebab pada workbook iPhone masih memerlukan bukti dari respons sesi yang gagal.

### Memeriksa kode GT2-TAB-NAMA

Pada PR #128, laporan QC Safari untuk satu akun menunjukkan `GT2-TAB-NAMA`. Kode itu memastikan ID workbook, jumlah tab, dan ID tab sudah melewati pemeriksaan sebelum nama tab ditolak. Kode itu sendiri belum membuktikan ukuran grid, keberadaan metadata, atau penyebab perubahan nama.

Setelah GT2 memverifikasi kepemilikan workbook, **Detail bantuan workbook** memperlihatkan nama dan ukuran tab yang terlihat, serta ringkasan guard metadata bila tersedia. Pemeriksaan tambahan memakai satu permintaan Sheets baca-saja yang meminta struktur dan metadata, tanpa data sel. Format metadata yang terlihat tidak membuktikan head atau integritas jurnal. Jika metadata tidak terlihat, hasil hanya berlaku untuk akun dan aplikasi yang sedang mengakses. Tautan ke file asli ada di panel yang sama. Untuk dukungan, cukup bagikan kode dan ringkasan struktur secara privat. Jangan sertakan data transaksi atau token.

## Masuk, penyiapan, dan pemulihan sesi

**Lanjutkan dengan Google** memakai ulang izin per file. Akun yang sudah memiliki jurnal langsung membukanya setelah verifikasi. Pada penyiapan pertama, pilih hari gajian, estimasi gaji, pembagian anggaran, dan saldo awal. **Mulai Mengatur Keuangan** mengonfirmasi pembuatan satu spreadsheet dan menyimpan jadwal serta anggaran sebagai mutasi lama yang sudah didukung. Jika koneksi terputus setelah spreadsheet terbentuk, hubungkan ulang lalu periksa jadwal dan anggaran di **Rencana**. Periksa hasil tersimpan sebelum mengulangi perubahan.

Google Identity Services memakai token dalam memori. Setelah refresh, tombol **Hubungkan ulang Google** meminta token dengan prompt kosong dan petunjuk akun dari tab yang sama. Safari atau Google dapat tetap meminta interaksi. Hash akun sebelumnya memblokir pemuatan riwayat akun lain. Di **Pengaturan → Akun**, **Logout** membersihkan sesi dan petunjuk akun di tab. Jurnal tersimpan tetap berada di Drive pemilik.

Login satu kolom menggunakan token spacing bersama Ringkasan, Riwayat, Catat, Rencana, Utang, Pengaturan, dan panel bawah. Peringatan data fiktif ditampilkan saat onboarding. Tombol **Siklus gajian** membuka Rencana.

Build statis melanjutkan reconnect satu klik setelah refresh. GIS Token Client membutuhkan pemicu interaksi pengguna untuk meminta token baru. Petunjuk akun yang tersimpan di tab mengurangi pilihan akun berulang. Otorisasi Drive tetap diperlukan untuk membuka workbook. [Model token Google Identity Services](https://developers.google.com/identity/oauth2/web/guides/use-token-model)

Untuk verifikasi kandidat, jalankan `GT_BROWSER_TOOLS=/path/ke/browser-tools GT_SCREENSHOTS=/path/ke/screenshot node tests/layout4-hosted-refinement-browser.mjs` setelah build Hosted. Chromium memakai OAuth, Drive, dan Sheets fixture, mencakup 375, 390, 430, 768, dan 1.440 px, serta memeriksa bahwa login ulang dan onboarding menghasilkan satu workbook. Pengujian iPhone Safari aktual dilakukan terpisah.

## Satu persetujuan dan satu sesi HTTPS

1. Cocokkan SHA merge kandidat dan manifest artefak dari dua build atas SHA tersebut. Workflow berjalan dari main dan membangun ulang SHA kandidat yang diotorisasi, sehingga perbaikan gate dapat direview tanpa mengganti artefak kandidat. Review di PR memakai judul `GT2 Hosted Connected independent review pass` dan JSON `reviewedHead`, `reviewedBase`, `candidateManifest`.
2. Pastikan akun Cloudflare yang sama memiliki proyek Direct Upload kosong dengan hostname persis tersebut, branch `main`, serta Access Free pada hostname utama dan wildcard. Gunakan kebijakan penguji dan Service Auth yang sudah tersedia. Pastikan klien Web M1 menyimpan origin persis tersebut sebelum build. Pertahankan OAuth Testing, scope `drive.file`, dan konfigurasi deployment lama.
3. Catat persetujuan di Issue #41 dan jalankan workflow manual `GT2 Hosted Connected Alpha`. Mode `preflight` memeriksa kepemilikan proyek kosong, Access pada hostname utama dan wildcard, Service Auth, deployment lama dan Rp0. Proyek kosong dapat memberi HTTP 522 asli dari Cloudflare setelah Access menerima Service Auth. Respons ini hanya diterima bersama bukti API bahwa proyek kosong dan tantangan Access anonim pada hostname utama serta wildcard. Postflight tetap memerlukan status normal, hash dan header kandidat persis. Mode `publish` diikat ke satu percobaan di proyek baru. Setelah unggah, gate memeriksa deployment aktif, host immutable, hash, header, dan perlindungan Access. Jika gagal, hentikan dan periksa hasil. Pemulihan atau retry deployment membutuhkan otorisasi baru.
4. Setelah postflight lulus, buka URL privat dari Safari HP. Masuk dengan akun uji M1, buat satu workbook fiktif, isi contoh saldo Rp980.000, catat pengeluaran Rp1.000, dan cocokkan saldo Rp979.000 dengan rekonsiliasi Rp0. Tutup, buka kembali URL, dan masuk dengan akun yang sama di browser baru. Pastikan transaksi yang sama tampil sekali dan tidak ada workbook kedua. Browser kedua boleh laptop melalui URL HTTPS normal. Gunakan satu sesi pengujian fiktif, tanpa perubahan izin file.

Format gate persetujuan pada Issue #41. Ganti SHA dan manifest dengan hasil review.

````text
GT2 Hosted Connected Alpha authorization

```json
{
  "project": "gt2-connected-alpha",
  "branch": "main",
  "origin": "https://gt2-connected-alpha.pages.dev",
  "candidate": "<SHA merge>",
  "manifestSha256": "<SHA-256 manifest>",
  "candidatePosts": 1,
  "googleSmokeRuns": 1,
  "scope": "drive.file",
  "data": "fictional",
  "additionalCostIdr": 0
}
```
````


## Update privat PR #92

Issue #41 komentar [7431540141](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7431540141) mengotorisasi satu unggahan kandidat `e5945d1d177ac06ba6b55a34cc75d03ff0b68507` dengan manifest `e15fc2a758403f95508de242b8f000068a7452f95edc3062ac45327e7197bf49`. Proyek, branch, URL, Access, OAuth, dan biaya Rp0 tetap sama.

1. Jalankan `update-preflight`. Gate memerlukan satu deployment pendahulu aktif `8110d0d9-a7ec-4e1a-8af9-a5c9aa22429a` dan memeriksa byte serta header pada hostname utama dan hostname immutable.
2. Gunakan catatan JSON dengan heading `GT2 Hosted Connected Alpha update authorization`, format rilis di atas, `googleSmokeRuns: 0`, `previousDeployment: "8110d0d9-a7ec-4e1a-8af9-a5c9aa22429a"` dan `previousManifestSha256: "17447775a6dd5cc6af55b75f6305623f113a3a97ff2f413915eea7e965f1d699"`. Jalankan mode `update` satu kali. Otorisasi publikasi pertama tidak berlaku untuk mode ini.
3. Postflight memverifikasi byte, header dan Access kandidat, deployment aktif yang baru, serta pendahulu pada hostname immutable. Jika gagal, periksa posisi aktif tanpa upload ulang atau rollback. Gunakan hanya workbook fiktif untuk pengujian selanjutnya. Build lama tidak dapat memutar ulang intent baru PR #92.


## Persiapan update privat PR #94

PR #94, SHA `dd3f5d4e3fcd596165327096fe15f295166127dc`, memakai manifest `45d87fe671d10bef717acee40c7005d8a82d665b9d59ce3b83b1a5c5f6b4ab87`. Gate update sekarang mengikat kandidat ini dan deployment aktif PR #92 `50db98ee-5291-422e-95ab-80c5802964a3`, manifest `e15fc2a758403f95508de242b8f000068a7452f95edc3062ac45327e7197bf49`. Deployment PR #89 dan PR #92 harus tetap tercatat. Otorisasi PR #92 telah digunakan.

Jalankan `update-preflight` dari main untuk memeriksa build ganda, Access, seluruh byte dan header pendahulu, dan Rp0. Jika pemilik memberi otorisasi publikasi tersendiri, catat satu upload dengan format `GT2 Hosted Connected Alpha update authorization` serta nilai kandidat dan pendahulu di atas. Mode `update` tetap read-only terhadap artefak lama dan memeriksa Access, byte, header, dan status aktif kandidat setelah upload. URL, kredensial, dan konfigurasi layanan tetap sama.

## Persiapan update privat PR #96

Kandidat reconnect satu klik memakai SHA merge `d531a2ca11dddf79a32f987d640bdf426d914a2f` dan manifest `1b537f220f720bcb4f4e5d1347c58c05349e608eeaa4d946cf5d8adf496119ac`. Pendahulu aktif adalah PR #94, deployment `dc59129f-c739-48c3-bd37-a25890307bc5`, manifest `45d87fe671d10bef717acee40c7005d8a82d665b9d59ce3b83b1a5c5f6b4ab87`. Gate mempertahankan PR #89, #92, dan #94. Gate membaca hingga lima deployment untuk mendeteksi entri ekstra saat satu kandidat membuat inventaris sah menjadi empat.

Jalankan `update-preflight` dari main untuk build ganda dan pemeriksaan read-only yang sama. Job `Update Hosted Connected Alpha PR 96` hanya berlaku untuk percobaan pertama setelah otorisasi publikasi baru dengan SHA, manifest, dan ID pendahulu tersebut. Otorisasi upload PR #94 sudah digunakan. Otorisasi acceptance aktual PR #94 terpisah dari rilis PR #96. [Handoff](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7437148391)

Bukti paket gratis Cloudflare dan batas anggaran GitHub Actions diperbarui pada 10 Desember 2026. Gate memeriksa identitas pemilik dan usia komentar dengan batas tujuh hari. [Bukti Rp0](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7581725234)

Preflight Access mencocokkan Client ID Actions dengan metadata Cloudflare. Jika filter nama API tidak menemukan kecocokan, gate mencari Client ID yang sama dalam inventaris akun Pages dengan batas empat halaman. Gate tetap memeriksa nama token yang diharapkan dan jendela rotasi. Log hanya mencatat kategori kegagalan. Jika API tidak membuktikan jendela secret yang dipakai, jalur `access_window` memerlukan bukti pemilik yang terikat pada Client ID.

## Persiapan update privat PR #101

Refinement v02 memakai SHA merge `c2b2d28d854fce99343449ce21f2a688b4cb269c` dan manifest `a445096e17bfda342ff15256e35e67e46c6fd07ab517f6bb57d6fbf8fb33ddc4`. Pendahulu PR #96 memakai deployment `949edcad-ba61-4fff-9773-a6da4abb4596`. Gate mempertahankan PR #89, #92, #94, dan #96. Kandidat PR #101 telah lulus preflight, satu upload, dan postflight. [Postflight PR #101](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7583248815)

## Delegasi update privat mulai 10 Desember 2026 WIB

Untuk update privat yang memenuhi [aturan internal](../AGENTS.md#standing-private-deployment-authorization--10-december-2026), operator menjalankan `update-preflight` lalu mencatat satu otorisasi exact di Issue #41 berdasarkan delegasi pemilik. Workflow tetap mensyaratkan catatan pemilik `GT2 Hosted Connected Alpha update authorization`, review exact kandidat, satu percobaan, seluruh pemeriksaan keamanan, dan postflight. Pertahankan pendahulu dan jalur rollback yang dapat diverifikasi. Persetujuan individual dari gate eksternal tetap berlaku. [Delegasi pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7583335140) · [Postflight PR #101](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7583248815)

Kandidat statis kesiapan harian memakai `daily-preflight`, lalu `daily-update` dengan catatan exact `GT2 Hosted Connected daily readiness authorization`. Untuk kandidat penghematan Drive, guard memakai PR #114 sebagai rollback dan mempertahankan deployment sebelumnya, termasuk PR #104 dan sesi PR #108. Kandidat memakai alur Google browser dan plafon tulis 512. Preflight dan postflight memeriksa Access serta hasil baca aset tanpa menghubungi Google. Uji aktual tujuh hari memakai akun dan workbook fiktif yang memenuhi gate acceptance. [Prosedur acceptance](GT2_HOSTED_CONNECTED_FINAL_ACCEPTANCE.md)

Untuk rilis statis, langkah pemeriksaan, upload, dan postflight tercatat terpisah di GitHub Actions. Kegagalan boleh dicoba ulang untuk SHA kandidat yang sama jika job pertama mencatat langkah upload dilewati. Unggahan yang berhasil, percobaan dengan hasil ambigu, dan bukti yang tidak lengkap mengunci kandidat. Job lama PR #129 diperiksa dari log exact dan terbukti berhenti sebelum pemanggilan uploader. [Log job PR #129](https://github.com/rovainc-studio/gajian-terkendali-lab/actions/runs/48942444972/job/150530470036)

Jika main hanya maju karena perubahan release gate, workflow tetap memakai SHA merge dan manifest kandidat dari review asli. Input `artifact_run` dapat memakai artefak kandidat yang masih tersedia dari job build terverifikasi. Workflow memeriksa ulang manifest, Access, keamanan target, serta inventaris rollback sebelum upload dan sesudahnya.

## Persiapan update privat PR #104

Optimasi arsip memakai SHA merge `70c6b13e0ba342ed5f4e0d54e08bfe82341885ae` dan manifest `3cb6bb811f44bbdba710be50abd0a82a21c4f7752bad4e087e3cb4f8032814a6`. Pendahulu PR #101 memakai deployment `bb75d1af-6eea-4cce-874e-795ec7722756`. Inventaris mempertahankan PR #89, #92, #94, #96, dan #101. Batas tulis, format arsip, dan akses workbook tetap kompatibel dengan pendahulu. [Postflight PR #101](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7583248815)

### Benchmark performa lokal dan batas pengukuran

Pada 12 Desember 2026 WIB, Codex Local menguji Google Drive dan Sheets aktual melalui Chrome pada workbook fiktif yang sama. Baseline PR #131 membuka head 9 dan kandidat membuka head 10. Keduanya menulis satu pengeluaran fiktif Rp1 dan mengonfirmasi baca balik dengan selisih Rp0. Tidak ada workbook baru. Otorisasi, jaringan dan cache browser dapat berbeda antarpengukuran.

| Tahap | PR #131 | Kandidat |
| --- | ---: | ---: |
| Otorisasi Google | 3,30 dtk | 0,74 dtk |
| Penemuan workbook | 1,40 dtk | 0,84 dtk |
| Buka dan verifikasi workbook | 7,47 dtk (checkpoint lokal) | 8,68 dtk (buka bersih) |
| Replay arsip saat buka bersih | Tidak dijalankan | 0,04 dtk |
| Siapkan histori dan render dashboard | 4,47 dtk | 0,04 dtk |
| Dashboard sesudah otorisasi | 13,86 dtk | 10,08 dtk |
| Buka ulang dengan checkpoint lokal, tanpa popup | 22,12 dtk | 6,64 dtk |
| Simpan sampai konfirmasi lokal | 10,15 dtk | 4,38 dtk |
| Baca balik transaksi | 1,66 dtk | 0,56 dtk |

Pacing sebelumnya memisahkan setiap pasangan request dengan jeda yang sama walau kuota Drive, baca Sheets, dan tulis Sheets terpisah. Dashboard buka bersih sempat membaca ulang segmen yang isinya sudah diverifikasi oleh replay. Kandidat memakai histori dari replay tersebut dan mempertahankan verifikasi pemilik, izin, guard, pending dan baca balik. Target 3–5 dtk buka dan 1–3 dtk simpan masih belum tercapai pada sampel ini. Pengukuran ini memakai Chrome lokal dan satu workbook kecil. Validasi visual mencakup ukuran layar ponsel, tablet, dan desktop melalui Chromium. Safari fisik memakai bukti pemilik untuk PR #131.
