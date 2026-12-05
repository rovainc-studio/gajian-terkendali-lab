# Final Functional Acceptance Hosted Connected Alpha

Rencana perubahan gate untuk [otorisasi #7436529104](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7436529104). Berlaku untuk URL `https://gt2-connected-alpha.pages.dev/`, SHA `dd3f5d4e3fcd596165327096fe15f295166127dc`, manifest `45d87fe671d10bef717acee40c7005d8a82d665b9d59ce3b83b1a5c5f6b4ab87`, deployment `dc59129f-c739-48c3-bd37-a25890307bc5`. [Postflight](https://github.com/rovainc-studio/gajian-terkendali-lab/actions/runs/47509622096/job/145641756044) membuktikan artefak aktif dan Access.

## Gate sebelum OAuth aktual

- Periksa ulang deployment aktif pada hostname kanonis, manifest, dan Access secara read-only tepat sebelum OAuth. Pertahankan build aktif dan OAuth M1 `drive.file`. Mode aktual dari PR #61 dan #64 hanya berlaku untuk kandidat dan alur asal. Pilot aktual juga terikat ke build, origin, dan marker loopback. Hosted Alpha memakai anggaran baru pada tiap login. Anggaran itu tidak membatasi satu run yang melintasi refresh, login ulang, atau perangkat.
- Adaptasi penghitung dan gate one-run dari pilot di sisi pengawas HTTPS. Hitung semua permintaan provider sebelum dikirim, termasuk percobaan gagal, batas waktu, dan pembacaan setup dan snapshot. Gunakan satu pencatatan bersama untuk profil penulis dan pembaca. Tolak request yang melampaui batas sebelum diteruskan. Pertahankan OAuth browser langsung dan jangan menyimpan token, surel, URL provider lengkap, payload, atau ID workbook di log. Tidak perlu mengubah deployment atau menambah infrastruktur.
- Plafon yang diusulkan mengikuti [pilot aktual terdokumentasi](GT2_ACTUAL_PILOT_CANDIDATE.md), yaitu 60 menit, 76 Drive, 64 baca Sheets, 13 tulis Sheets, maksimal 55 percobaan provider gabungan per 60 detik dan jeda minimal 2.100 ms per profil. Dari total itu, penulis maksimal 64 Drive, 48 baca, dan 13 tulis. Pembaca maksimal 12 Drive, 16 baca, dan 0 tulis. Skenario membatasi diri pada enam mutasi berhasil, satu pembuatan bila perlu dan satu seed bila workbook baru, sehingga maksimal tujuh batch tulis yang direncanakan. Sebelum menyalakan transport aktual, buat trace sintetis rute ini termasuk verifikasi tiap head, pembatalan, refresh, login ulang, dan perangkat kedua. Buktikan jumlah panggilan dalam batas, penghitung tetap sama lintas login, pembaca tidak bisa menulis, dan satu run tidak bisa dikonsumsi ulang. Gunakan batas yang lebih ketat jika berlaku. Berhenti jika runtime fisik tidak dapat dipantau dengan batas yang sama.
- Baca receipt sebelumnya serta penanda konsumsi dan pembuatan secara read-only. Setelah akun uji yang dikenal menyelesaikan Access dan consent, lakukan discovery terbatas melalui appProperties. Sebelum mutasi, cocokkan identitas workbook privat owner-only dengan bukti fiktif yang diketahui dan verifikasi head. Jika kosong dan tidak ada penanda pembuatan yang belum pasti, buat satu workbook. Jika ada satu file yang status fiktifnya tidak diketahui, beberapa hasil, atau penanda tanpa hasil pasti, hentikan. Jangan memakai workbook proof lama, menimpa file, mereset penanda, atau mengulang tulis yang meragukan.

## Oracle independen untuk satu sesi

Gunakan dua rekening fiktif, ops Rp900.000 dan tabungan Rp80.000. Pilih tanggal yang sama dalam periode laporan. Cocokkan ID/head, saldo per rekening, rekonsiliasi Rp0, dan perubahan laporan setelah tiap langkah. Untuk input `900000`, amati `900.000` sebelum konfirmasi.

| Head | Tindakan | Ops | Tabungan | Total |
| --- | --- | ---: | ---: | ---: |
| 0 | Saldo awal | Rp900.000 | Rp80.000 | Rp980.000 |
| 1 | Pemasukan Rp1.000 | Rp901.000 | Rp80.000 | Rp981.000 |
| 2 | Pengeluaran Rp400 dan biaya Rp20 | Rp900.580 | Rp80.000 | Rp980.580 |
| 3 | Transfer ke tabungan Rp250 dan biaya Rp10 | Rp900.320 | Rp80.250 | Rp980.570 |
| 4 | Catat utang awal Rp10.000 tanpa pencairan | Rp900.320 | Rp80.250 | Rp980.570 |
| 5 | Bayar lewat Catat Rp500, pokok Rp450 dan bunga Rp50 | Rp899.820 | Rp80.250 | Rp980.070 |
| 6 | Batalkan pengeluaran pada head 2 | Rp900.240 | Rp80.250 | Rp980.490 |

Pada head 3, transfer tidak menambah pemasukan dan hanya biaya Rp10 menambah pengeluaran. Pada head 5, verifikasi satu debit Rp500, pokok terbayar Rp450 dan sisa pokok Rp9.550. Pada head 6, cek pembatalan tetap di histori dan utang konsisten. Buka kembali head 6 setelah refresh, tutup sesi dan masuk lagi, lalu buka dari perangkat lain dengan akun yang sama. Satu penulis saja. Laporkan perangkat fisik hanya jika ada bukti dari perangkat tersebut. Selisih, penolakan autentikasi tak terduga, atau tulis yang tidak pasti menghentikan sesi tanpa pengiriman ulang maupun restore.

## Bukti dan status

- [PR #61](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/61) punya [receipt Google aktual historis](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7370279138) untuk atomisitas, guard dan idempotensi. [PR #64](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/64) menguji kandidat Connected Daily pada fixture. Bukti tersebut memberi cakupan berbeda dari acceptance HTTPS PR #94.
- Saat menyusun rencana ini, runner Cloud menerima HTTP 403 dari proxy sebelum koneksi ke hostname privat. Akses pengguna melalui Cloudflare dan Google belum diuji ulang. Tidak ada panggilan Google, mutasi, atau file baru pada PR #94.
- Untuk kesiapan komersial, verifikasi acceptance HTTPS dan perangkat kedua, relogin pada browser yang dilaporkan, kapasitas aktual dan waktu replay pada histori panjang, serta jalur setelah batas Alpha 512. Batas 64 hanya berlaku pada proof historis. Kesiapan OAuth produksi dan kebijakan akses komersial membutuhkan keputusan terpisah.
