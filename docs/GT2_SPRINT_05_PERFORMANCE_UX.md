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
