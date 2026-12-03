# GT2 · Gate sebelum pilot dengan data pengguna

Status saat ini adalah kandidat sintetis. Acceptance Connected Daily terdahulu membuktikan satu workbook dummy pada dua profil dengan akun uji yang sama dan batas proof 64. Otorisasi run itu sudah terpakai. Pilot fixture memakai binding dan namespace terpisah, mencapai 512 mutasi, dan menjalankan alur finansial minimum. Mode aktual lama masih memakai batas 64. [Bukti acceptance](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7373424972) · [Panduan pilot](GT2_PILOT_LOCAL.md)

## Gate kandidat

| Gate | Bukti yang diperlukan |
| --- | --- |
| Pemulihan kit | Unduh identitas, arsip, serta witness terpisah. Profil bersih pada perangkat kedua memeriksa kit tanpa request, lalu pairing hanya setelah memastikan sumber dan versi. Tolak identitas lain, witness lebih lama terhadap workbook yang lebih baru, dan arsip rusak. Pending yang belum pasti menahan transaksi sampai hasil dapat diperiksa. |
| K01–K08 | Setup dan saldo bertanda, pengelolaan rekening, transaksi dan koreksi/batal, transfer dengan selisih/biaya, anggaran, laporan, dan pembagian cicilan lulus dengan oracle rupiah independen. Alokasi anggaran dan perubahan klasifikasi pembayaran tidak menambah mutasi kas. |
| Kapasitas | Pegang hasil 512 versi, rotasi, dua baca Sheets serta satu batch per simpan normal dalam fixture, dan histori per segmen. Ukur terpisah pembacaan izin, pemulihan pada perangkat referensi, biaya jaringan, byte dan throttling sebelum menetapkan batas pilot aktual. Bukti fixture 512 dan bukti engine mock 10k memiliki tingkat berbeda. |
| Privasi dan biaya | Satu workbook baru owner-only di My Drive, satu akun uji dan OAuth M1 dengan `drive.file` saja. Material kit tetap privat dan terpisah. Catat hanya status, versi, perhitungan oracle yang fiktif, jumlah panggilan, dan batas. Verifikasi Rp0 sebelum setiap run. |
| Hosted | Aktivasi peserta dan deployment membutuhkan persetujuan terpisah. Pertahankan Hosted Daily yang ada. Owner melaporkan perpanjangan Service Token Access yang sudah ada. Sebelum preflight terautentikasi, cocokkan bukti provider, identitas token, secret aktif/overlap, keberhasilan Service Auth dan batas kedaluwarsa konservatif sesuai runbook. [Checkpoint Access](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7378693778) · [Gate kedaluwarsa](GT2_LAYOUT4_HOSTED_DAILY.md#catatan-eksekusi-dan-masa-berlaku-kredensial) |

## Urutan uji aktual yang diusulkan

Setelah otorisasi terpisah, tinjau kandidat, SHA, alokasi kuota dan perangkat bersama pemilik. Verifikasi baseline sebelumnya dan susun jumlah panggilan untuk langkah yang disetujui. Pisahkan uji kit dari pekerjaan menyiapkan mode Google untuk binding pilot. Mode aktual lama dapat melakukan pairing dengan witness kompatibel. Pemeriksaan kit offline, operasi finansial khusus pilot, dan kapasitas di atas 64 baru terbukti di fixture. Jangan arahkan fixture pilot ke Google.

1. Buat satu workbook fiktif owner-only melalui kandidat aktual yang ditinjau. Gunakan maksimal 12 mutasi terencana, dua perangkat fisik, dan jendela maksimum 60 menit. Tetapkan plafon baca/tulis Sheets dan Drive secara eksplisit dalam persetujuan berdasarkan langkah dan kapasitas sesi. Dilarang membuat workbook cadangan lain di Google, melakukan restore, mengubah izin, atau memasukkan data nyata.
2. Dari A, simpan urutan transaksi fiktif yang telah ditetapkan dan rekam oracle kas, simpanan, dan head. Simpan kit privat di luar workbook serta perangkat A. Matikan A, lalu verifikasi kit secara offline pada B. Cocokkan identitas dan versi buku pada pairing baca-saja. Hitungan tulis saat recovery harus tetap.
3. Uji satu witness lama atau salah dengan workbook head yang lebih baru. Uji bukti hilang lewat UI tanpa menyentuh workbook. Bila A berhenti sebelum witness terpisah tersedia, penerimaan kit manual adalah berhenti aman. Kontrol rollback serentak tetap fixture karena hasilnya bergantung pada sumber independen yang memegang versi terakhir.
4. Hentikan saat kepemilikan, kerahasiaan, biaya, integritas, hasil penulisan, atau konsumsi anggaran tidak pasti. Catat satu checkpoint tanpa token, ID file atau materi kit. Pengujian aktual dengan data fiktif tidak mengotorisasi onboarding peserta ataupun penggunaan data nyata.
