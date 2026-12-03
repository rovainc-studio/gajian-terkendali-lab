# GT2 · Acceptance aktual dummy untuk pilot terbatas

**Status: disiapkan, belum dijalankan.** Approval Connected Daily sebelumnya sudah terpakai. Jalur tersebut tetap proof 64 versi. Kandidat actual-pilot memakai dataset lain, batas 12 mutasi, M1 `drive.file`, dan kit offline. Pilot 512 tetap fixture. [Acceptance terdahulu](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7373424972) · [Kandidat dan gate](GT2_ACTUAL_PILOT_CANDIDATE.md)

## Otorisasi dan persiapan

Sesudah review kandidat, pemilik menempel **dua baris berikut** sebagai isi satu komentar baru di Issue #41, dengan SHA lengkap dari commit kandidat bersih yang akan dipakai. Baris ini mengotorisasi satu run dummy saja.

```text
GT2_ACTUAL_PILOT_ONE_RUN: one new fictional owner-only My Drive workbook, M1 drive.file, same owner on two physical devices, A writes and B reads only, 12 planned mutations, 60 minutes, Sheets 64 reads/13 writes, Drive 76 calls, Rp0, abort on uncertainty, no restore.
Candidate SHA: <SHA lengkap kandidat yang direview>
```

- Verifikasi akun uji M1, tier dan batas biaya Rp0 dari bukti yang masih berlaku. Cocokkan checkout bersih dan SHA dengan komentar. Build `npm exec vite -- build --config vite.layout4-connected.config.ts --mode connected-actual-pilot` di checkout itu.
- Satu pengawas memakai satu preview di `http://localhost:5173`. Kedua perangkat fisik memakai browser terpisah dan origin loopback yang sama melalui akses privat yang sudah diotorisasi ke proses pengawas. Jangan mengubah origin M1, menggunakan public bind, atau membuka tunnel baru tanpa izin yang berlaku. Jika perangkat B tidak dapat mencapai pengawas secara privat, hentikan sebelum mengaktifkan A.
- Siapkan dua kode independen dari generator acak aman, minimal 32 karakter base64url, dan kirim masing-masing secara privat kepada A dan B. Masukkan sebagai `GT2_PILOT_CODE_A` dan `GT2_PILOT_CODE_B` melalui input aman. Isi `GT2_CONNECTED_OWNER_EMAIL` dan URL persetujuan `GT2_ACTUAL_PILOT_APPROVAL`. Hindari URL query, log, argumen proses, dan riwayat shell untuk kode/token. Preview memakai `npm exec vite -- preview --config vite.layout4-connected.config.ts --mode connected-actual-pilot`. Verifikasi bahwa mode yang dipilih menampilkan pilot terbatas.
- A mencentang **Simpan checkpoint dan pending dummy di browser ini**, memasukkan kode dan mengaktifkan run tepat sekali. Aktivasi A memulai jam dan menggunakan komentar meski OAuth atau provisioning kemudian gagal. Gunakan satu checkout pengawas dan pertahankan marker. B mengaktifkan kode sendiri setelah A selesai. Tiket A tetap pada tab yang sama saat reload. Unduh identitas workbook di head 0. Tutup preview ketika selesai atau ada ketidakpastian.

## Urutan dan oracle

Tanggal saldo awal 1 November 2026. Tanggal transaksi, jatuh tempo dummy dan laporan 1 Desember 2026, memakai jam sintetis kandidat. Rekening awal Kas operasional Rp900.000 dan Dana simpanan Rp80.000. Catatan, rujukan dan nama utang tetap fiktif.

| Head | Aksi yang direncanakan | Kas tercatat | Simpanan |
| ---: | --- | ---: | ---: |
| 0 | Buat satu workbook dan seed setelah owner/app/izin diperiksa | Rp980.000 | Rp80.000 |
| 1 | Pemasukan kategori Gaji Rp1.000 | Rp981.000 | Rp80.000 |
| 2 | Pengeluaran Rp150 dan biaya Rp5 | Rp980.845 | Rp80.000 |
| 3 | Transfer kirim Rp250, terima Rp240, biaya tambahan Rp10 | Rp980.825 | Rp80.240 |
| 4 | Koreksi pengeluaran head 2 menjadi Rp120, biaya tetap Rp5 | Rp980.855 | Rp80.240 |
| 5 | Batalkan hasil koreksi head 4 dengan alasan | Rp980.980 | Rp80.240 |
| 6 | Penyesuaian kas minus Rp20 dengan alasan | Rp980.960 | Rp80.240 |
| 7 | Daftarkan utang dummy Rp400 dengan jatuh tempo 1 Desember | Rp980.960 | Rp80.240 |
| 8 | Catat pencairan bruto Rp400, diterima Rp390, biaya Rp10. Unduh witness head 8 | Rp981.350 | Rp80.240 |
| 9 | Catat debit aktual Rp100 tanpa pembagian. Aktifkan simulasi kehilangan ACK sebelum menyimpan. Reload tab yang sama dan centang ulang penyimpanan checkpoint. Siapkan koneksi tanpa memasukkan ulang kode. Masukkan identitas dan witness head 8, konfirmasi sumber/versi, pilih **Buka checkpoint tersimpan**, autentikasi dengan akun uji yang sama, lalu **Periksa ulang simpan** secara baca-saja | Rp981.250 | Rp80.240 |
| 10 | Konfirmasi pokok Rp80, bunga Rp15, admin Rp5, denda Rp0. Kas tidak didebit lagi | Rp981.250 | Rp80.240 |
| 11 | Jadwal gajian hari ke-1, estimasi Rp800. Verifikasi histori laporan | Rp981.250 | Rp80.240 |
| 12 | Simpan alokasi 50/30/20 dari gaji aktual Rp1.000. Unduh witness dan arsip head 12 | Rp981.250 | Rp80.240 |

Selisih harus **Rp0** di setiap head yang terverifikasi. Anggaran akhir Rp500/Rp300/Rp200. Pokok tersisa Rp320. Arus periode terverifikasi mencakup Rp1.000 pemasukan, Rp400 pendanaan bruto, Rp50 biaya, Rp80 pokok terbayar dan penyesuaian minus Rp20. Saldo per rekening Rp901.010 operasional dan Rp80.240 simpanan.

- Pindahkan kit lewat saluran privat. Simpan witness terpisah dari arsip. B memeriksa arsip head 12 dengan witness head 8 secara offline dan harus ditolak. Ulangi dengan witness head 12 dan rekonsiliasi Rp0. Pemeriksaan kit tidak menambah request.
- Tutup sesi A ketika kit selesai, lalu di B pasangan identitas dan witness head 12 dari sumber tepercaya. Cocokkan ulang versi, Rp981.250, Rp80.240, dan selisih Rp0. B harus baca-saja. Hitungan tulis tetap 13 termasuk seed. Jika witness terbaru tidak tersedia ketika A hilang, hentikan pairing. Ketika workbook dan seluruh sumber bukti sama-sama mundur, kit manual tidak menjamin freshness.
- Hentikan bila ada hasil tidak pasti, kesalahan provider, pencocokan izin/identitas gagal, batas tercapai, atau selisih bukan Rp0. Jangan paksa retry tulis atau membuat workbook kedua. Simulasi ACK pada head 9 adalah satu-satunya pemulihan pending yang direncanakan. Jangan melakukan restore, perubahan izin, pembersihan workbook, reset marker, atau pengujian Google tambahan. Catat SHA, hasil, durasi, head, selisih, dan jumlah request tanpa nama akun, ID file, kode, token atau salinan kit.

## Anggaran dan dasar pacing

| Bagian | Drive | Baca Sheets | Tulis Sheets |
| --- | ---: | ---: | ---: |
| A menurut rehearsal fixture | 56 | 39 | 13 |
| B tambahan menurut rehearsal | 6 | 2 | 0 |
| Total rehearsal | 62 | 41 | 13 |
| Batas A | 64 | 48 | 13 |
| Batas B | 12 | 16 | 0 |
| Batas run aktual | 76 | 64 | 13 |

Drive A terdiri dari 8 untuk provisioning dan cek ulang sebelum seed, 36 untuk pemeriksaan owner/file/izin sebelum 12 mutasi, kemudian 12 untuk reopen, pemuatan histori pemulihan, laporan dan ekspor. B membutuhkan 3 untuk binding dan 3 untuk pembacaan histori. Baca Sheets A meliputi 2 saat seed/pair, 24 untuk preflight dan verifikasi 12 mutasi, 4 untuk tinjau koreksi/batal, 2 witness, 2 saat laporan setelah pemulihan, 1 laporan, dan 4 untuk ekspor. B memakai 1 pairing dan 1 segmen. Cadangan baca dan Drive untuk variasi yang telah ditinjau tetap tunduk pada penghentian saat kelainan. Anggaran tulis tidak memiliki ruang tambahan.

Server membatasi 55 panggilan gabungan per 60 detik bergulir dan minimal 2.100 ms per tiket. Klien memberi jeda 2.500 ms per profil, sehingga dua profil idealnya mencapai sekitar 48 panggilan per menit. Rehearsal menguji pagar dengan jam virtual. Waktu nyata dipengaruhi network, OAuth dan perpindahan kit. Jendela 60 menit tidak diperpanjang oleh reload.

## Gate kapasitas dan hosted yang tetap terbuka

1. **12 aktual.** Acceptance kecil menilai shape REST, pemilik dan izin, arus kas, kesesuaian histori, ACK baca-saja dan pairing lintas perangkat pada beban terencana. Ukur latensi, byte serta jumlah Drive/Sheets secara terpisah. Hasil tidak membuktikan rotasi atau throughput.
2. **512 aktual.** Setelah lulus dan dengan otorisasi baru, siapkan kandidat terpisah dengan paginasi dan rotasi yang sama, meninjau kembali guard metadata, routing, size/budget per perangkat dan jangka waktu. Gunakan beban campuran, koreksi lintas segmen, arsip dan recovery profil bersih. Ukur p50/p95 dengan sedikitnya 30 sampel untuk save dan open, penggunaan izin, ukuran gabungan baca fisik ≤1 MB dan batch ≤2 MB, serta batas yang tetap aman saat 429 dan konflik. Gunakan hasil 512 fixture sebagai oracle, bukan bukti provider. Jangan mengubah cap kandidat 12 pada run penerimaan ini.
3. **10k.** Sebelum pengujian provider skala ini, buktikan desain batas metadata/guard, pertumbuhan respons fisik, dan pemulihan terverifikasi dengan fixture berbentuk provider serta pengukuran perangkat. Pertahankan deteksi kompetisi penulis dan rantai manifest. Perubahan envelope yang membatasi metadata harus diuji terhadap guard hilang/ekstra, head usang, rotasi, dan beban per request. Snapshot mock engine 10k tidak membuktikan envelope Sheets. Aktivasi peserta, data nyata, migrasi GT1, dan deployment tetap memerlukan persetujuan tersendiri.
4. **Hosted.** Pertahankan Hosted Daily. Perpanjangan Access telah dilaporkan pemilik. Verifikasi bukti provider, identitas, kedaluwarsa konservatif dan Service Auth hanya saat deployment atau preflight terautentikasi yang relevan sudah diotorisasi. [Checkpoint Access](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7378693778) · [Gate kedaluwarsa](GT2_LAYOUT4_HOSTED_DAILY.md#catatan-eksekusi-dan-masa-berlaku-kredensial)
