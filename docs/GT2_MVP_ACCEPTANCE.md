# GT2 · Satu sesi acceptance MVP

Sesi penerimaan terdiri dari pemeriksaan UI di iPhone dan satu percobaan Connected dengan data fiktif. Catat kedua hasil secara terpisah. QC pemilik pada build PR #77 menerima fungsi dasar dan alur utang, sekaligus menemukan masalah tampilan dan input. Acceptance perangkat fisik dan transport Google untuk revisi MVP masih perlu dijalankan. [Perbandingan ponsel](assets/gt2-mvp-mobile.webp) · [Perbandingan desktop](assets/gt2-mvp-desktop.webp) · [Temuan QC pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7402920841)

## Persiapan oleh pengawas

1. Isi catatan sesi dengan SHA lengkap kandidat UI, hash manifest statis, SHA kandidat Connected, dan tautan review independen. Gunakan checkout bersih. Untuk bukti layar, bandingkan build PR #77 `830b410677a1ee2d3c48ea70adc4eb7f0f999a42` dengan kandidat UI pada ukuran ponsel dan desktop dalam tema terang serta gelap. Catat WebKit otomatis dan Safari iPhone fisik sebagai dua hasil terpisah. [Preflight build ganda](GT2_HOSTED_PRODUCT_QC.md#preflight-release-candidate)
2. Uji alur K01–K08 dari build `connected-product` dan latihan dua perangkat dari build `connected-product-rehearsal`. Keduanya memakai fixture Drive dan Sheets. Pada latihan terbatas, pastikan hasil baca kembali, rekonsiliasi, pemulihan ACK, dan pagar perangkat B cocok dengan oracle sebelum meminta waktu pemilik. PR #73 tetap acuan actual-pilot pada `eb950549da6f3639e7a3ed5baa407fec21f85ab8`. Mode `connected-product-actual` menyiapkan kandidat aktual revisi yang terikat SHA dan jenis build, dengan batas pilot yang sama. [Batas actual-pilot](GT2_ACTUAL_PILOT_CANDIDATE.md)
3. Verifikasi iPhone Safari dan perangkat B dapat mencapai alamat kandidat lewat akses privat yang sudah disetujui. Untuk Google, gunakan origin M1 `http://localhost:5173` dan akun uji yang sama pada kedua perangkat. Bila akses privat dari kedua perangkat belum tersedia, tahan aktivasi A. Jika pemeriksaan UI saja memerlukan publikasi baru, ajukan otorisasi untuk preview QC statis di sesi persetujuan yang sama. [Prosedur akses dan aktivasi](GT2_PILOT_ACCEPTANCE_PLAN.md#otorisasi-dan-persiapan)

Build fixture Connected secara lokal dari root repo. Gunakan mode yang sama saat menjalankan `vite preview`. Kedua build memiliki keluaran terpisah dari artefak latihan statis.

```sh
npm exec vite -- build --config vite.layout4-connected.config.ts --mode connected-product
npm exec vite -- build --config vite.layout4-connected.config.ts --mode connected-product-rehearsal
```

## Pemeriksaan UI di iPhone Safari

Mulai dengan data latihan. Periksa tema terang dan gelap, orientasi potret dan lanskap, fokus papan ketik, dan keterbacaan kontrol ketika papan ketik terbuka. Pengujian otomatis menargetkan lebar 320, 375, 390, 430, 768, dan 1440 piksel. Catat model iPhone, versi iOS, dan langkah yang gagal.

| Langkah | Hasil yang dicari |
| --- | --- |
| Buka panduan dan mulai latihan | Panduan menjelaskan lingkup data fiktif dan cara mulai. Ringkasan menonjolkan kas dan simpanan. Catat, Riwayat, Rencana, Kelola (rekening dan utang), serta Laporan mudah dijangkau. |
| Revisi saldo awal dengan `1000000`, lalu periksa utang baru dengan `2000000`. Coba tempel `1.000.000`, hapus tepat di separator, dan koreksi nominal terisi. | Nominal tampil `1.000.000` dan `2.000.000` dengan papan ketik numerik, caret tetap mengikuti angka, serta nilai rupiah yang disimpan tepat. Masukan transfer, biaya dan anggaran juga berkelompok. Tanda minus hanya diterima pada saldo/penyesuaian yang memang bertanda. |
| Buka pemilih tanggal transaksi, jatuh tempo cicilan, dan tanggal mulai utang lama. Gunakan keyboard dan VoiceOver untuk berpindah ke input berikutnya. | Tanggal dapat dipilih, seluruh kontrol tetap di dalam kartu, fokus terlihat, dan tombol simpan bisa dijangkau. |
| Catat pengeluaran, buka detail di Riwayat, tinjau kategori lama, lalu koreksi dan batalkan dengan alasan. | Riwayat mudah dipindai. Detail memuat aksi yang relevan dan konfirmasi pembatalan. Jejak tetap tersedia setelah perubahan terverifikasi. |
| Simulasikan simpan tertunda, berpindah bagian, dan pilih **Periksa ulang simpan** sekali. Periksa laporan dan tab latihan baru. | Status terlihat dan saldo terakhir terverifikasi bertahan selama pending. Setelah verifikasi, debit tercatat satu kali dengan selisih Rp0. Tab latihan baru mulai dari saldo contoh. |

Simpan tangkapan layar yang menunjukkan hasil tanpa kode perangkat, akun, identitas workbook, atau data keuangan nyata. [Oracle tambahan untuk latihan statis](GT2_HOSTED_PRODUCT_QC.md#checklist-qc-pemilik)

## Connected pada dua perangkat

Setelah kandidat aktual revisi dan akses privat dua perangkat terverifikasi, pemilik mengotorisasi **satu** run baru pada SHA lengkap tersebut. Format di Issue #41 memakai dua baris berikut. Ganti placeholder dengan SHA lengkap hasil review. Pagar yang berlaku untuk rencana ini adalah satu workbook privat fiktif baru di My Drive, akun uji yang sama, OAuth M1 `drive.file`, A menulis dan B membaca, maksimal 12 mutasi terencana dalam 60 menit, Rp0, dan berhenti pada hasil meragukan. Batas total 76 panggilan Drive, 64 baca Sheets, dan 13 tulis Sheets termasuk seed. A dibatasi 64/48/13 dan B 12/16/0. [Oracle setiap head dan anggaran](GT2_PILOT_ACCEPTANCE_PLAN.md)

```text
GT2_ACTUAL_MVP_PILOT_ONE_RUN: one new fictional owner-only My Drive workbook, M1 drive.file, same owner on two physical devices, A writes and B reads only, 12 planned mutations, 60 minutes, Sheets 64 reads/13 writes, Drive 76 calls, Rp0, abort on uncertainty, no restore.
Candidate SHA: <SHA-lengkap>
```

Dari checkout bersih pada SHA itu, buat build dengan `npm exec vite -- build --config vite.layout4-connected.config.ts --mode connected-product-actual`. Untuk sesi yang sudah diotorisasi, jalankan `npm exec vite -- preview --config vite.layout4-connected.config.ts --mode connected-product-actual` memakai rujukan persetujuan Issue #41 di `GT2_ACTUAL_PILOT_APPROVAL` serta identitas pengujian dan kode perangkat lokal sesuai runbook. Gunakan satu origin lokal M1 yang sama untuk kedua perangkat dan periksa aksesnya sebelum memulai. Build dan latihan dipersiapkan tanpa panggilan Google. [Prosedur pengawas](GT2_PILOT_ACCEPTANCE_PLAN.md)

- A membuka panduan, memilih checkpoint lokal, dan membuat satu workbook. Jalankan oracle yang sudah direview dari saldo awal Rp980.000, lalu pemasukan, pengeluaran dan biaya, transfer, koreksi dan batal, penyesuaian, pencairan utang, cicilan, serta rencana gajian dan anggaran. Cocokkan laporan di head 12 dengan kas tercatat Rp981.250, simpanan Rp80.240, sisa pokok Rp320, dan rekonsiliasi Rp0.
- Pada head 9 yang direncanakan, buka checkpoint di tab A yang sama dan periksa hasil ACK secara baca-saja. Hitungan tulis harus tetap. Pertahankan pending dan hentikan bila akun, izin, versi, hasil simpan, atau sumber bukti meragukan. Hindari pengiriman ulang dan pembuatan workbook kedua. Simpan identitas, arsip, dan bukti versi terakhir secara privat, dengan bukti terpisah dari workbook, arsip, dan perangkat A.
- B memeriksa kit offline dengan bukti lama untuk memastikan penolakan, lalu memasangkan identitas dengan bukti head 12 dari sumber tepercaya. Cocokkan versi, saldo, digest bukti, dan selisih. Pemakaian tulis B harus nol. Jika bukti terpisah hilang atau usang, pairing tetap tertahan. Kit manual bergantung pada bukti terbaru yang benar-benar tersedia. Restore dan pengujian rollback gabungan berada di luar sesi ini.

Catat hasil lulus/gagal, SHA, head, saldo, selisih, durasi, perangkat, dan hitungan Drive/baca/tulis saja. Uji UI statis mencakup fitur seperti peninjauan transfer dengan penerimaan Rp0, bukti prabaseline, reklasifikasi historis, dan perubahan cicilan tertaut. Skenario Google 12 mutasi memberi bukti hanya untuk jalur pada oracle actual-pilot. [Cakupan fixture K01–K08](GT2_PRODUCT_COMPLETION.md#cakupan-kandidat) · [Batas pemulihan](GT2_CONNECTED_DAILY_BETA_GATE.md#pemulihan-milik-pengguna-pada-batas-rp0)

## Rilis privat versi berikutnya dan penarikan

Workflow PR #79 mengikat artefak PR #77 dan menuntut alias kosong. Alias `product-qc-private` sekarang ditempati deployment `a2f25d7b-8a6f-44d0-8eb4-8ed059d0409e`. Otorisasi `#7401866733` telah dipakai. Untuk revisi, buat dan review perubahan gate terpisah yang membuktikan keadaan alias berisi versi sebelumnya. Publikasi Connected memerlukan tinjauan tersendiri atas transport, origin OAuth, izin, dan privasi. Hanya bundle latihan statis yang memenuhi scope workflow Pages saat ini. [Catatan publikasi](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7402082074) · [Workflow PR #79](GT2_HOSTED_PRODUCT_QC.md#workflow-github-actions-hosted-product-qc)

| Tahap | Bukti wajib |
| --- | --- |
| Review dan otorisasi | Ikat SHA workflow yang direview, SHA dan hash manifest kandidat, ID dan hostname immutable versi yang sedang memegang alias, serta hash artefak pemulihan. Siapkan otorisasi baru untuk satu POST kandidat dan satu penarikan yang menyebut tindakan serta target persis. |
| Preflight baca-saja | Cocokkan pemilik alias, provenance dan byte versi sebelumnya, produksi, Hosted Daily, Access wildcard dan rute langsung, Service Auth, jendela token terverifikasi, Free plan dan GitHub Usage blocked. Hentikan bila salah satu drift, identitas berlaku meragukan, atau batas biaya tidak terbukti. |
| Publikasi dan penarikan | Validasi allowlist statis, byte, header, dan Access anonim serta Service Auth pada alias dan hostname immutable. Jika verifikasi kandidat gagal, pulihkan hanya target QC sesuai tindakan yang diotorisasi, cocokkan lagi ID/hash dan proteksi. Pada hasil POST tidak pasti, baca keadaan provider sebelum tindakan berikutnya. Pertahankan produksi, Hosted Daily, dan versi QC yang lama sebagai bukti. |

## Syarat keputusan Closed Beta

Satu rangkaian hasil yang layak mencakup UI iPhone, Connected dua perangkat dengan rekonsiliasi Rp0 dan pagar tulis B, serta panduan pembukaan ulang yang dapat diikuti pemilik. Aktivasi peserta, publikasi aplikasi Connected, dan penggunaan data nyata tetap memerlukan keputusan rilis sesuai lingkup yang telah diuji. Prioritas pascapeluncuran meliputi migrasi GT1, financial intelligence, kapasitas provider 512/10k, dan pemulihan tahan rollback lintas perangkat. Aturan keuangan yang belum disetujui tetap berada di luar lingkup MVP. [Batas kontrak](GT2_PRODUCT_COMPLETION.md#batas-kontrak-dan-gate-berikutnya)
