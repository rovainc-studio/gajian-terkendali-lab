# GT2 Private Alpha Connected · uji dummy

Basis `2406387`. Otorisasi mencakup layout 2, batas kepercayaan owner-only, dan tulis pada file dummy baru di akun uji M1. Witness independen tetap menjadi gate di luar pengecualian ini. [Otorisasi Issue #29](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/29#issuecomment-7288063343)

## Jalankan satu kali di salinan lokal repo

Gunakan Node 24. Tutup Vite lain jika port 5173 sedang dipakai. Perintah terakhir memakai **ID klien publik M1 yang sudah tercatat**. Origin `http://localhost:5173` tercantum pada konfigurasi M1. Konfirmasi pop-up pada akun uji menjadi verifikasi runtime atas origin tersebut. [Konfigurasi M1](INFRASTRUCTURE.md#oauth-client-configuration)

```sh
git fetch origin private-alpha-connected
git switch --detach origin/private-alpha-connected
npm ci
VITE_GOOGLE_CLIENT_ID="$(awk '/apps\.googleusercontent\.com$/ { print; exit }' docs/INFRASTRUCTURE.md)" npm run dev:connected
```

1. Buka `http://localhost:5173/connected-alpha.html`. Klik **Siapkan Google → Hubungkan Google**, pilih akun uji M1 pada pop-up, lalu **Buat dummy baru**. Harapkan versi 1, kas Rp-50.000 dan selisih Rp0. Gunakan hanya file yang dibuat dari tombol ini.
2. Klik **Simpan pemasukan uji**, muat ulang, hubungkan kembali akun yang sama, dan klik **Buka dummy …**. Harapkan versi 2, kas Rp12.345.628.901 dan selisih Rp0. Klik **Koreksi transaksi uji**. Harapkan versi 3, kas Rp200.000 dan satu operasi audit.
3. Klik **Uji putus sebelum kirim → Baca ulang → Coba ulang pending identik**. Kemudian klik **Uji respons hilang sesudah kirim**, muat ulang, hubungkan akun yang sama dan buka dummy lagi. Harapkan head terverifikasi tanpa pengiriman ulang.
4. Klik **Balap dua klien Google** untuk mengirim dua batch HTTP dari head yang sama dan menguji penolakan duplikat tanpa perubahan workbook. Untuk uji lintas perangkat/profil, **Unduh proof perangkat** dari A dan pasangkan pada B dengan akun uji pemilik yang sama. Siapkan kandidat A dan B sebelum mengirim keduanya. **Baca ulang** dan tinjau head pemenang pada perangkat yang berkonflik. Pada profil terpisah, pilih akun uji lain dan coba proof yang sama. Akses harus ditolak. Simpan proof secara privat.
5. Unduh cadangan dan pilih file hasil unduhan di **Verifikasi cadangan terhadap checkpoint**. Klik **Uji recovery pada dummy terpisah** untuk menguji rollback nyata terhadap checkpoint. Tombol itu membuat file korban baru dan hanya memundurkan mutasi sentinel pada file tersebut. Laporkan hasil, status HTTP, jumlah request Drive/Sheets dan waktu yang ditampilkan. Gunakan hasil yang sudah disunting untuk menghapus token, akun, ID file, isi proof dan cadangan.

## Implementasi dan verifikasi

File baru dibuat lewat Drive dengan marker, identitas harness, serta dataset unik. Reopen mencari melalui properti privat app dalam cakupan `drive.file`, lalu memeriksa file, MIME, kepemilikan, izin yang hanya berisi satu pemilik, dan layout 2 mentah. Semua angka dan catatan mirip formula tetap sel literal. Setiap commit menyatukan append, update head dan guard, lalu membaca kembali fakta yang cocok. IndexedDB memakai transaksi `readwrite` untuk CAS lintas tab dan menyimpan hanya binding, versi, digest serta ID/versi/digest pending. Token hanya di memori. Kandidat yang putus sebelum dikirim dapat direkonstruksi hanya untuk fixture pemasukan identik. Pending lain memerlukan readback atau review. [Pembuatan Sheets](https://developers.google.com/workspace/sheets/api/guides/create) · [Kuota Sheets](https://developers.google.com/workspace/sheets/api/limits)

Harness dibatasi 64 versi dan respons 4 MB. Commit lazim memakai 3 GET Sheets, 6 GET Drive dan satu batch tulis Sheets karena preflight persiapan, cek ulang sebelum kirim, dan readback. Counter dan waktu browser hanya mencatat jumlah/durasi. Uji nyata memerlukan catatan kuota, latensi, respons guard dan perilaku Google. Perangkat tanpa proof tepercaya tidak dapat mendeteksi rollback yang konsisten. Jika terjadi 429 atau respons ambigu, hentikan pengiriman, baca kembali dan pertahankan pending.

**Hasil lokal.** Node 24.22.3, typecheck, 492/492 Vitest dan regresi M1/M2 56/56 lulus. Chromium lulus untuk M2 18/18, sandbox ber-CSP 8/8, preview loopback 8/8, dan satu suite Connected dengan endpoint Google tiruan. Suite Connected menguji reload IndexedDB, dua profil, CAS antartab, rollback atomik duplikat, pending, cadangan, dan penolakan akun/marker/izin/skema/target. Route menghasilkan 404 pada mode default atau Host yang salah. Kedua build lulus dan identik byte demi byte dengan basis (14 file produksi dan 12 file sandbox). Peringatan font sandbox juga muncul pada basis.

**Sheets aktual.** Persetujuan OAuth dalam pop-up pemilik akun uji M1 belum dilakukan di lingkungan ini. Status HTTP konflik server, bentuk respons aktual dan waktu/kuota nyata menunggu urutan uji owner di atas. Hasil endpoint tiruan hanya membuktikan implementasi sisi klien.

Setelah bukti dummy aktual direview, keputusan berikutnya adalah apakah Connected Alpha boleh dideploy sebagai origin terpisah. Merge, deployment, penggunaan data nyata, dan witness di luar pengecualian tetap memiliki gate masing-masing.
