# GT2 v0.5.0 Connected · Uji Google Sheets dummy

Basis main `b5ee0bf`. Persetujuan pemilik mencakup aturan anggaran dan cicilan yang ditinjau di PR #38, layout 3, dan tulis uji hanya pada spreadsheet dummy baru yang dibuat oleh aplikasi untuk akun uji M1. [Persetujuan owner](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/38#issuecomment-7316509789)

## Satu kali uji dengan akun M1

1. Dari branch PR, gunakan Node 24, lalu jalankan perintah berikut dengan **ID publik dari klien OAuth M1 yang sudah ada**. Hentikan server lokal lain pada port 5173 jika port terpakai. [ID publik klien M1](INFRASTRUCTURE.md#oauth-client-configuration)

   ```sh
   npm ci
   VITE_GOOGLE_CLIENT_ID='<ID publik OAuth M1>' npm run dev:v050-connected
   ```

2. Buka **http://localhost:5173/v050-connected.html**, klik **Hubungkan akun uji Google**, dan selesaikan persetujuan Google dengan akun uji yang sudah terdaftar. Halaman awal adalah Pengaturan.
3. Buka **Diagnostik Google Sheets → Jalankan uji dummy Google**. Aplikasi membuat satu file privat baru dan menjalankan lima pemeriksaan berurutan. Tunggu hasil **Lima pemeriksaan Google Sheets lulus** atau catat tahap gagal. Bagikan hasil tahap saja. Token, ID file dan data akun tidak diperlukan dalam laporan.

Rangkaian ini memeriksa bootstrap dan baca balik, siklus dan konfirmasi defisit, rekening/kategori/transfer/K05, utang dan bukti cicilan, lalu buka ulang, cadangan, dan rekonsiliasi. Setelah lulus, Ringkasan membuka file dummy yang sama. Untuk penggunaan manual, tombol **Buat spreadsheet dummy baru** membuka fixture standar yang siap diedit. Pilih salah satu alur untuk memulai.

## Tampilan untuk review

Semua gambar di bawah memakai Google tiruan di Chromium. Status terverifikasi pada gambar menunjukkan baca balik terhadap simulator.

| Tampilan | Bukti |
| --- | --- |
| Ponsel terang, 390 × 844 | [Ringkasan setelah baca balik](v050-connected-dummy-evidence/mobile-ringkasan.webp) |
| Ponsel terang, 390 × 844 | [Simpan tertunda dan retry di Pengaturan](v050-connected-dummy-evidence/mobile-pending.webp) |
| Desktop gelap, 1440 × 1000 | [Ringkasan Connected](v050-connected-dummy-evidence/desktop-ringkasan.webp) |
| Desktop gelap, 1440 × 1000 | [Hasil diagnostik simulasi](v050-connected-dummy-evidence/desktop-diagnostik.webp) |

## Batas dan hasil

- Status simpan mengikuti baca balik dari Sheets. Jika pengiriman belum pasti, UI menampilkan angka checkpoint terakhir dan menjeda penulisan. Pending dan kandidat sintetis tersimpan atomik di IndexedDB terpisah. OAuth berada di memori sesi. Perintah ulang membandingkan ulang ID operasi, versi dan digest. Tinjauan konflik memerlukan penerimaan versi Google secara eksplisit. Pemulihan cadangan terverifikasi membuka tampilan baca saja.
- Layout 3 memeriksa marker Drive dan workbook, kepemilikan, daftar izin, topologi grid, teks literal dan guard pada level spreadsheet. Setiap append memakai satu batch dengan guard, fakta, operasi, dan pembaruan head. Batas versi 0–63 berlaku mulai genesis. Bukti perangkat tepercaya diperlukan untuk memasangkan browser baru. Gunakan transfer bukti secara pribadi dan simpan salinan terpisah.
- Build kandidat lokal terpisah dapat dibuat dengan `VITE_GOOGLE_CLIENT_ID='<ID publik M1>' npm run build:v050-connected`. Hasil `dist-v050-connected/` hanya menjalankan aplikasi pada origin M1 lokal dan jalur opt-in tersebut. Kandidat ini belum terkait proyek atau proses deployment.
- Typecheck, 535 unit test, Chromium dan axe pada 390/820/1440 px, dan regresi Native lokal, M2, sandbox serta Connected Alpha dengan Google tiruan dijalankan. Build produksi, sandbox dan Protected Alpha identik byte per byte dengan `b5ee0bf`. Uji dua penulis memicu penolakan metadata duplikat pada simulator. Uji browser membuktikan retry persis setelah reload dan pemulihan cadangan dalam mode baca saja.
- **Google aktual menunggu satu login akun uji M1.** Screenshot dan hasil otomatis tidak mewakili tulis aktual. Pemeriksaan Safari fisik, akun kedua, konflik/pairing dua perangkat fisik serta Access/header/hash hosted PR #35 tetap terbuka. Persetujuan deployment, data nyata, migrasi, dan rilis tetap terpisah. Biaya yang ditargetkan tetap Rp0. [Arahan Issue #36](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/36)
