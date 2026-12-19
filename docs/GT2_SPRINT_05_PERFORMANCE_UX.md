# GT2 Sprint 05 · Paket A

Baseline 19 Desember 2026, repository `db75481`, aplikasi Sprint 04 `66bbaa3`. Hanya instrumentasi lokal dan feedback. Paket B, C, D tetap dibekukan. Tidak ada perubahan kontrak jurnal, OAuth, Worker, pacing, billing atau deployment. Biaya infrastruktur tambahan Rp0.

## Perilaku yang diuji

- Simpan mengunci form dan menampilkan “Menyimpan…”. Setelah respons batch, tombol berubah menjadi “Memverifikasi transaksi…”. Setelah lima detik menunggu ada pengingat agar pengguna tidak menekan Simpan lagi. Timer tidak menentukan hasil.
- Status “Tersimpan” tetap memerlukan readback yang sesuai dan penerimaan checkpoint. Jika respons batch hilang, pengguna dapat memeriksa pending. Kasus konflik tetap mengikuti pemeriksaan Riwayat.
- Saat membuka sesi tersimpan, status mengikuti pemeriksaan sesi, penemuan workbook, verifikasi jurnal dan persiapan dashboard. Tahap cepat dapat selesai dalam satu render.

## Membaca pengukuran

Gunakan fixture lokal. Di DevTools halaman tersebut, setelah menyimpan dan sebelum reload, jalankan:

```js
console.table(performance.getEntriesByType('measure')
  .filter(item => item.name.startsWith('gt2.'))
  .map(({name, startTime, duration}) => ({
    tahap: name, mulaiMs: Math.round(startTime), durasiMs: Math.round(duration)
  })))
```

Nama tahap tetap. Aplikasi tidak mengirim hasil, menyimpannya ke disk atau menyertakan URL, ID, nominal, payload, token maupun pesan error. Setiap nama dibersihkan saat sampel ke-61 masuk. Dukungan User Timing yang tidak lengkap dapat menghilangkan pengukuran tanpa membatalkan transaksi.

| Nama | Batas pengukuran |
| --- | --- |
| `gt2.save.feedback` | Mulai tindakan simpan hingga perubahan DOM pertama melalui React layout effect. Waktu paint fisik belum diukur. |
| `gt2.save.intent / refresh / initial-read` | Pembuatan intent, refresh perangkat dan rencana baca, lalu pembacaan awal. |
| `gt2.save.prepare / pending` | Verifikasi awal, perhitungan dan preflight, kemudian penyimpanan kandidat lokal. |
| `gt2.save.atomic` | Termasuk pencarian ulang, validasi kepemilikan dan batch. |
| `gt2.save.readback / accept / render` | Baca dan verifikasi server, penerimaan checkpoint, pembaruan DOM. |
| `gt2.open.session / discovery / journal / history` | Pemulihan sesi, koneksi dan pencarian, pembukaan jurnal, persiapan histori hingga DOM dashboard. |
| `gt2.request.about / list / file / permissions / reads / writes` | Panggilan logis klien termasuk pacing, retry internal, proxy dan decoding. |
| `gt2.save.total / gt2.open.total` | Operasi selesai. Feedback dan request berada di dalam tahap lain, jangan dijumlahkan lagi. |
| `gt2.save.interrupted / gt2.open.interrupted` | Jalur tanpa sukses langsung. Untuk open termasuk sesi anonim dan onboarding. Pisahkan dari statistik sukses. |

Hitung sampel menurut urutan waktu. Pengukuran permintaan tidak memisahkan operasi internal Worker, D1 atau jumlah panggilan Google di belakang proxy. Pemulihan pending tidak dihitung sebagai simpan baru. Reload memulai timeline baru.

## Reproduksi lokal

Gunakan Node 24 dan Playwright eksternal dengan Chromium. Seluruh request halaman dicegat fixture. Origin dan client ID berikut fiktif.

```sh
npm run typecheck
npm test -- --maxWorkers=3 tests/layout4
GT2_CUSTOMER_ORIGIN=https://gt2-commercial-fixture.pages.dev GT_ALPHA_GOOGLE_CLIENT_ID=123-fixture.apps.googleusercontent.com node_modules/.bin/vite build --config vite.layout4-hosted-connected.config.ts --mode hosted-commercial
GT_BROWSER_TOOLS=/tmp/gt2-tools node tests/layout4-commercial-loading-browser.mjs
```

Jika WebKit tersedia, gunakan tambahan variabel `GT2_TEST_WEBKIT=1` untuk profil iPhone 13. Pengujian perangkat fisik masih diperlukan. Jangan memakai hasil fixture dengan jeda buatan sebagai benchmark Google atau klaim percepatan produksi.

## Bukti lokal 19 Desember 2026

- Typecheck dan build frontend fixture lulus. Chunk utama 505,55 kB, gzip 154,83 kB. Vite masih memberi peringatan ukuran di atas 500 kB.
- Chromium lulus pada fixture sesi anonim, kegagalan sesi dan coba lagi, discovery, serta transaksi pada viewport 390 × 844. Respons batch ditahan hingga pesan lima detik muncul. Selama readback tertahan, tombol terkunci dan Rp50.000 tetap di form. Respons batch kedua sengaja dihilangkan dan pemeriksaan pending mengonfirmasi transaksi tanpa penulisan ketiga. Durasi submit ke DOM pada run terakhir 20,3 ms, satu sampel sintetis.
- Uji fokus `performance.test.ts` dan `layout4.test.ts` lulus 25/25. Suite Layout 4 mencatat 180 lulus, 2 dilewati, 1 gagal. Pada `customer-auth.test.ts:126` respons about adalah 200 saat tes mengharapkan 401. Uji ulang file yang sama dari arsip Git `db75481` menghasilkan kegagalan identik (11 lulus, 1 gagal). Worker dapat menggunakan identitas callback selama 60 detik. Tidak ada perubahan autentikasi maupun ekspektasi tes ini.
- WebKit tidak dapat diunduh (HTTP 403). Safari fisik, jaringan Google aktual, serta p50/p95 produksi belum diuji.

## Integrasi continuous recording · PR #146

Pada halaman Catat di build Customer Alpha, form transaksi berikutnya tersedia setelah checkpoint pending transaksi sebelumnya berhasil dicatat di perangkat. Simpan berikutnya tetap terkunci sampai transaksi sebelumnya lolos verifikasi baca balik atau pemulihan selesai. Form mempertahankan nominal, kategori, rekening, tanggal, dan catatan yang sedang diisi. Jika simpan tertunda, gunakan tombol **Periksa ulang simpan**. Status Tersimpan tetap mengikuti hasil verifikasi.

Pencatatan tetap memakai satu write yang aktif. Isi draf berikutnya berada di memori form. Reload, keluar dari halaman Catat, atau berakhirnya sesi dapat menghapus draf yang belum dikirim. Transaksi yang sudah masuk checkpoint pending tetap memakai pemulihan existing dengan binding akun dan workbook. Koreksi, pembayaran cicilan, dan simpan terakhir sebelum rollover tetap mengikuti perilaku Paket A.

### Bukti validasi

- **Google Sheets dummy aktual.** Laporan owner cocok dengan JSON yang direkam harness lokal. Status `PASS_GT2_CONTINUOUS_GOOGLE`, 10 transaksi terverifikasi dengan 10 write, nol duplikasi, nol transaksi hilang, selisih rekonsiliasi Rp0, pemulihan pending tanpa write tambahan, dan sembilan draf berikutnya bertahan. Harness memutus konfirmasi batch pertama setelah Google menerima batch, lalu memeriksa entri tepat satu kali di histori.
- **Safari iPhone fisik.** Owner melaporkan pencatatan terasa cukup cepat. Simpan aktif kembali setelah draf diisi dan verifikasi transaksi sebelumnya selesai. Jika simpan masih perlu ditinjau, tombol tetap terkunci. Input yang sangat cepat masih mengejar penyimpanan serial. Bukti fisik mencakup observasi tersebut. Pemeriksaan terpisah untuk keyboard, scroll, atau tema perangkat fisik belum dilaporkan.
- **Isolasi akun.** Pada fixture Chromium, identitas Google berbeda ditolak sebelum discovery workbook saat checkpoint lama masih pending. Setelah sesi akun awal kembali, dashboard terbuka tanpa write tambahan. Fixture WebKit menggunakan profil iPhone emulasi.

- **Regresi integrasi.** Typecheck, build frontend fixture, Chromium, dan WebKit profil iPhone 13 lulus. Browser memeriksa penguncian sebelum pending, double tap, pemutusan koneksi, lost ACK, refresh, dan isolasi akun setelah sesi berakhir. Suite Layout 4 mencatat 180 lulus, dua dilewati, dan satu kegagalan baseline di `customer-auth.test.ts:126` dengan hasil 200 ketika tes mengharapkan 401.

Biaya tambahan Rp0. Draft PR #146 menunggu review owner.
