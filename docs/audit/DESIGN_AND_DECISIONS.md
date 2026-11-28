# Kajian UI dan keputusan terbuka

## Referensi Ledger

Gambar 880 × 635 memperlihatkan sidebar kiri ringkas, toolbar pencarian, satu aksi penambahan transaksi yang menonjol, empat metrik berjejer, grafik kolom dan donat dengan aksen jingga, serta daftar transaksi dan progress tujuan. Yang cocok untuk GT2 ialah hierarki angka, label periode yang dekat dengan metrik, garis pemisah tipis, dan pengulangan pola yang memudahkan pemindaian data. Arah GT2 memakai permukaan solid, menghilangkan latar bertekstur/transparan, dan membangun komponen serta ikon sendiri. Panel saham dan promosi integrasi berada di luar cakupan yang dideskripsikan.

- **Desktop.** Sidebar untuk Beranda, Transaksi, Rencana/Utang, Laporan dan Bantuan. Posisikan aksi Catat di area utama. Tabel menaruh nominal rata kanan dengan angka tabular dan label status berbentuk teks. Pisahkan Saldo tersedia, Tabungan dan Aset kas dari safe-to-spend yang baru diperkenalkan setelah model perhitungannya disetujui.
- **Mobile.** Prioritaskan angka utama, Catat yang mudah dijangkau dan bottom nav. Tampilkan detail periode, rincian transfer, status sync dan kebutuhan konfirmasi dekat aksi. Ringkas grafik menjadi kartu yang tetap dapat dibaca dengan data angka atau ringkasan teks. Pertahankan akses Panduan dan shortcut isi/tarik kantong.
- **Token kandidat.** Peran warna semantik untuk teks/permukaan/garis/fokus/status; radius 8–12 px dari desain baseline, skala jarak konsisten, dukungan terang/gelap, format rupiah dan tanggal `id-ID`. Aksen GT2 belum dipilih. Uji Google Sans Flex beserta lisensi dan opsi font sistem. Target contoh untuk review berikutnya adalah contrast WCAG AA, fokus keyboard terlihat, target sentuh 44 px untuk aksi utama, dan pembacaan grafik melalui teks. Transisi seperlunya memakai opacity/transform dan menghormati reduced motion.
- **Keadaan yang harus dirancang.** File belum terhubung, izin ditolak/kedaluwarsa, data kosong atau parsial, rekonsiliasi gagal, perubahan pending, konflik, error kuota, serta berhasil/batal. Panduan harus dapat dibuka ulang, dapat dicari dan memberikan bantuan di tempat pengguna mengambil tindakan.
- **Evaluasi M2.** Tinjau lebar sekitar 320/390/768/1280 px, zoom 200%, navigasi keyboard dan screen reader, light/dark, reduced motion serta Android kelas bawah. Uji pencatatan, pemahaman selisih transfer, makna saldo, pencarian bantuan dan pemulihan error. PNG hanya memberikan bukti arah desktop. Perilaku interaksi, desain mobile dan tema gelap masih usulan.

## Bukti yang diperlukan dan keputusan pemilik

| ID | Bukti/keputusan | Rekomendasi M0 | Gate |
| --- | --- | --- | --- |
| D01 | Konfirmasi versi live dan daftar fitur workbook yang dijual/dibagikan; manifest, locale/zona waktu, sharing, mode akses/deployment, scope dan trigger yang disanitasi | Minta label/versi deployment atau fingerprint source yang aman dan template dummy bersih, termasuk formula, proteksi, validation dan tab historis. Tanpa kredensial, ID file live, URL pribadi, data pelanggan atau kode lisensi. | Kelengkapan audit 1.x dan parity migrasi |
| D02 | Sahkan aturan finansial ketika agregasi lama berbeda | Sepakati perlakuan prabaseline terhadap utang, baris tak valid, definisi count, biaya transfer, baseline setelah cancel, saldo negatif, utang dan histori perubahan setup. Catat selisih sebagai keputusan, lalu gunakan fixture penerimaan. | Sebelum pembekuan kontrak engine/migrasi |
| D03 | Tentukan mode migrasi dan akses workbook | Mulai dari salinan dummy per pengguna, impor opt-in, preview plus rekonsiliasi, rollback ke 1.x; sepakati dukungan workbook dengan editor dan apakah perpindahan 1.x ke 2.0 hanya sekali atau berulang. | Sebelum rencana cutover produksi |
| D04 | Sahkan M1 dan partisipasi untuk uji OAuth/deployment lab | Usulkan React/TypeScript/Vite sesuai baseline, data dummy, `drive.file`, browser token dan dua akun uji terpisah. Tinjau kebijakan origin/subdomain, kuota dan syarat Rp0 sebelum menyetujui deployment terpisah. | Sebelum coding, integrasi riil atau deployment |
| D05 | Putuskan UI, font, aksen dan target review aksesibilitas | Gunakan pola UI yang dijelaskan di atas sebagai usulan untuk prototipe terpisah; verifikasi hak distribusi font dan pilih fallback bila dibutuhkan. | Sebelum menetapkan token M2 |
| D06 | Putuskan rumus fitur baru | Definisikan multi-income rutin/nonrutin, alokasi, safe-to-spend, simulasi belanja, deteksi leak, dan aturan cadangan. Skenario harus menunjukkan penghindaran hitung ganda dan pemisahan file jika akses privat diperlukan. | Sebelum M4 |
| D07 | Putuskan akses offline, retensi data lokal dan model komersial | Tentukan cache/antrean dan pembersihan pada disconnect, konflik, backup/restore, lisensi sekali bayar, identitas Google bila diperlukan, dan lingkup lifetime update. Batasi pelaporan bug pada data teknis yang disanitasi. | Sebelum M6 |
| D08 | Putuskan apakah source legacy dan PNG perlu diimpor ke GitHub | Bukti audit saat ini memakai hash dan jalur lampiran. Tinjau sanitasi, hak penggunaan dan rekomendasi lokasi artefak internal sebelum mengizinkan impor. | Sebelum publikasi artefak legacy |

Batas lintas milestone tetap Rp0 biaya infrastruktur berulang, kepemilikan spreadsheet di pengguna, akses Google minimum dan tanpa penyimpanan atau telemetry finansial terpusat. M0 menunggu review dokumen, konfirmasi cakupan baseline dan keputusan yang memengaruhi kerja berikutnya.

## Owner review — 28 November 2026

### D01 — baseline identity (owner-confirmed; runtime verification pending)
Owner confirms v1.3.2 Patch Hapus Utang is the product baseline. The original master workbook remains unchanged and is not deployed; testing and deployment use duplicates. Read-only inspection of `TEMPLATE_BERSIH_Gajian_Terkendali_v1.1.xlsx` from the v1.3.1 package is recorded in [PR #3 review evidence](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/3#issuecomment-7241076543). Static schema and empty data are corroborated. Actual deployment fingerprint, manifest, locale/timezone, runtime-created sheets and real Google Sheets formula behavior remain unverified. Do not touch existing master or duplicates.

### D02 — approved financial principles
Owner accepts the seven financial rules presented in review and explicitly requires internal account mutations not to be treated as expenses, actual negative balances to remain negative, and user corrections to reflect real data. This is approval of principles, not a feature freeze or permission to implement M1.

- Use one canonical Finance Engine and shared transaction validation across balance, budget, reports and insights; period definitions may differ explicitly, but contradictory treatment of the same eligible event is unacceptable.
- A transfer between accounts owned by the same user, including funding or withdrawing savings pockets, is neither external income nor spending. The transfer principal nets to zero in consolidated cash. Only actual transfer fees/losses explicitly recorded as charges are expenses; preserve existing combined fee semantics where historical components cannot be recovered.
- Transaction IDs must be stable; retrying the same ID and payload must not create a second transaction. Same ID with different payload must be treated as a conflict, never silent success.
- Unknown accounts or invalid rows must be flagged and handled consistently; do not silently discard history or include an invalid record in one aggregate while ignoring it in another.
- Count one financial transaction once; an attached fee is not a second transaction in transaction-count metrics.
- Corrections must preserve traceability. Opening balance corrections must be controlled and reconciled; cancellation must not silently erase history or allow an unaudited reset.
- Keep signed negative account balances and aggregate balances; do not clamp cash to zero. Users may enter missing actual events or correct erroneous records to match reality. No fabricated income, automatic balance padding or hidden changes.

### Proposed follow-up design (not yet owner-approved in detail)
A dedicated Rekonsiliasi Saldo / balance-adjustment workflow can record the observed actual balance, delta, date, account, reason and audit trail; distinguish reconciliation adjustments from ordinary income/expenses unless supported by actual transaction evidence. If adjustments are implemented, extend the cash reconciliation equation explicitly to include them and disclose their effect in reports. Use an adjustment only when the underlying transaction is unknown or after a deliberate reconciliation, not as a substitute for known income, expenses or transfers. Define rounding, historical timing and safeguards before implementation.

### Remaining decision gates
The approved D02 principles do not resolve all detailed legacy semantics: historical debt payments before baseline, overpayment, handling of conflicting historical records, exact adjustment schema/report presentation, and historical account classification remain to be specified before locking the relevant engine/migration contract. D03–D08 remain open. A narrow dummy-only M1 can be proposed separately without settling every future feature. No M1 coding, billing or deployment is authorized by this review.
