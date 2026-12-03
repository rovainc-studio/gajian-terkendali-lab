# Uji Google Sheets dummy Layout 4

## Satu persetujuan pemilik sebelum uji aktual

Pemilik melaporkan QC Hosted Daily 5/5. Otorisasi tanggal 3 Desember 2026 mencakup persiapan dan pengujian mock. Untuk menjalankan uji aktual, pemilik perlu menyetujui lingkup berikut dalam satu komentar baru di Issue #41. [Otorisasi persiapan](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7364958711)

> Saya menyetujui satu uji Google Sheets Layout 4 pada satu workbook fiktif baru di My Drive, privat dan hanya milik akun uji yang disetujui. Gunakan dua profil browser independen dengan akun pemilik yang sama dan OAuth M1 drive.file yang sudah ada. Batas satu percobaan pembuatan, 64 mutasi sintetis berhasil, 60 menit, 240 baca Sheets, 90 tulis Sheets dan 30 panggilan Drive untuk kedua profil digabung. Biaya tambahan Rp0. Hentikan pada ketidakpastian integritas, biaya atau kepemilikan. Persetujuan ini mencakup satu workbook dan ekspor arsip baca-saja. Workbook pemulihan, data pribadi, perubahan izin atau billing memerlukan otorisasi tersendiri.

Kirim baris berikut sebagai seluruh isi komentar persetujuan. Salin teksnya tanpa pagar kode, markup, atau keterangan tambahan.

```text
GT2_SHEETS_DUMMY_ONE_RUN: owner-only My Drive, one new fictional workbook, drive.file, two profiles, 64 mutations, 60 minutes, Sheets 240 reads/90 writes, Drive 30 calls, Rp0, abort on uncertainty, no restore.
```

Sebelum mulai, operator mencocokkan komentar tersebut dengan akun pemilik dan memeriksa bukti yang tersedia untuk proyek Google M1 bahwa API Drive dan Sheets sudah aktif serta kondisi free tanpa perubahan billing masih berlaku. Jika bukti biaya atau konfigurasi tidak tersedia, berhenti. Paket memakai project, OAuth client publik, scope `drive.file` dan origin localhost M1 yang sudah ada. Tidak ada pengaturan OAuth/IAM baru. Harness membaca komentar dengan GitHub CLI yang sudah terautentikasi untuk repo ini dan memeriksa akun pemilik, nomor Issue, serta baris lingkup persis. Pemeriksaan komentar membutuhkan akses baca GitHub yang sudah tersedia. Akun uji Google ditetapkan lewat input lokal dan diperiksa oleh Drive sebelum pembuatan file. Jangan tulis alamat akun uji di GitHub.

## Perintah dan dua profil

Pemeriksaan offline dapat dijalankan kapan saja dari root repo dengan `npm test -- --run tests/layout4/sheets-proof.test.ts tests/layout4/sheets-proof-approval.test.ts`. Semua respons provider pada tes tersebut adalah fixture.

Untuk uji aktual, hanya setelah persetujuan di atas, jalankan pada checkout PR yang telah digabung. Gunakan Bash. Masukkan akun uji Google pemilik lewat prompt lokal. Ganti placeholder dengan Client ID **publik** M1 dan URL komentar persetujuan aktual. GitHub token, client secret dan spreadsheet ID tidak dibutuhkan pada perintah.

```sh
read -r -s -p 'Email akun uji Google pemilik: ' GT2_SHEETS_PROOF_OWNER_EMAIL
export GT2_SHEETS_PROOF_OWNER_EMAIL
VITE_GOOGLE_CLIENT_ID='<CLIENT_ID_PUBLIK_M1>' \
GT2_SHEETS_PROOF_APPROVAL='<URL_KOMENTAR_PERSETUJUAN_ISSUE_41>' \
npm run dev:layout4-sheets-proof
unset GT2_SHEETS_PROOF_OWNER_EMAIL
```

1. Buka `http://localhost:5173/layout4-sheets-proof/index.html` pada dua profil browser independen di satu mesin, dengan JavaScript serta pop-up Google tersedia. Tutup tab proof lama. Sepakati satu profil A yang membuat workbook dan satu profil B yang bergabung. Di kedua profil, baca persetujuan, centang, klik **Siapkan Google Identity**. Profil A memilih **Buat satu dummy**. Gunakan akun uji pemilik yang sama saat masing-masing profil diminta memilih akun.
2. Setelah head 0 dan Rp980.000 tampil, salin undangan dari A langsung ke B melalui saluran privat. B menempel dan memilih **Sambungkan dummy**. Kedua profil harus menampilkan head 0. Jangan membagikan undangan atau bukti melalui Issue #41 karena memuat identitas target. A membuat file hanya sekali. Jika pembuatan atau provisioning belum pasti, berhenti, simpan status yang tersedia dan jangan membuat ulang.
3. Klik **Siapkan kandidat balapan** pada keduanya. Setelah keduanya menyatakan kandidat dari head 0 siap, klik **Kirim kandidat** pada A dan B. Harus ada tepat satu batch terverifikasi pada head 1 dan satu penolakan HTTP 400 atau 409. Jika hasil berbeda, berhenti. Profil kalah menyimpan status pending dalam sesi dan tidak mengirimkannya lagi.
4. Profil pemenang memilih **Periksa retry dan arsip di profil pemenang**. Harness menguji satu batch dengan guard duplikat dan sentinel terpisah, dua jalur pending dengan simulasi putus sebelum kirim dan kehilangan respons setelah ACK, serta penolakan ID ganda. Head akhir harus 3. Kas total Rp978.431 apabila A menang atau Rp978.231 apabila B menang, tabungan Rp80.000, selisih rekonsiliasi Rp0. Arsip dibaca pada rentang terbatas dan diputar ulang lokal terhadap bukti head independen.
5. Pemenang mengirim bukti akhir langsung ke profil kalah. Profil kalah menempelkannya dan memilih **Verifikasi bukti akhir di profil lain**. Simpan hasil yang disediakan kedua profil, jumlah percobaan dan status HTTP, termasuk hasil rekonsiliasi. Tambahkan hasil pemeriksaan biaya, peran, waktu mulai/selesai, konfigurasi owner-only dan status pass/fail pada satu checkpoint Issue #41. Jangan sertakan clipboard undangan, token, identitas file/pemilik atau isi arsip.

Batas waktu dibagikan dari A ke B sejak A mulai, termasuk consent. Harness membagi anggaran menjadi 120 baca Sheets, 45 tulis Sheets dan 15 Drive per profil. Upaya awal, penolakan dan retry ikut dihitung. Gunakan hanya dua profil dalam satu run. Vite loopback mencatat satu klaim A dan satu klaim B per persetujuan di direktori Git lokal bersama hingga lintas tab, proses dan worktree. Catatan memuat batas waktu serta hash klaim dan undangan. Profil B hanya dapat bergabung ke undangan yang terikat pada workbook dari profil A. Token Google dan ID workbook tidak disimpan ke direktori Git. Jangan gunakan clone lain, hapus penanda, membuka profil tambahan, mulai ulang run yang gagal, menyunting workbook manual, mengubah izin atau memindah file. Google token, witness dan pending ada dalam memori halaman. Halaman ditutup, izin ditolak, 401/403, hitungan habis, bentuk data tak dikenal, perubahan owner atau hasil finansial berbeda menghentikan sesi. Saat gangguan tak pasti, cek status tanpa mengulangi tulis. Sesi proof ini tidak menyediakan hapus, rollback workbook atau restore. Hentikan Vite dan tutup dua profil setelah mencatat hasil. Workbook fiktif tetap privat sampai ada keputusan owner tentang disposisinya.

## Apa yang dapat disimpulkan

Fixture memeriksa bentuk request, scope yang digunakan kembali, literal, binding owner/app serta izin yang terlihat, rentang fisik arsip, penjagaan versi, dua penulis bekerja sama dan pemulihan pending. Penolakan atomic serta keunikan ID berlaku sebagai asumsi dalam mock. Uji aktual di atas memeriksa perilaku provider pada satu balapan dua profil dan satu guard duplikat. Gangguan yang diinstrumentasi menguji logika aplikasi. Hasilnya tidak mengukur outage, kuota aktual atau semua bentuk respons jaringan provider. Jangan mengarang angka kuota; angka di sini adalah cap pengujian.

REST Sheets tidak menawarkan prasyarat CAS umum bagi semua sel dan Drive tidak dapat dimasukkan ke transaksi Sheets. Edit manual, klien nonkooperatif, perubahan permission di antara pemeriksaan, perubahan akun, atau penggantian workbook beserta bukti tepercaya berada di luar mekanisme guard. Proof perlu bukti yang disimpan terpisah dan hanya mencakup file dummy. Tidak ada kesimpulan kesiapan untuk migrasi, data produksi, pairing perangkat berbeda, atau penyimpanan multiuser. [Kontrak dan referensi provider](GT2_LAYOUT4_SHEETS_PROOF_PLAN.md)
