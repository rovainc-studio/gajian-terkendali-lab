# GT2 · Product Completion lokal

Kandidat ini adalah fixture loopback `connected-pilot`. Semua nominal dan identitas uji fiktif. PR #73 tetap acuan untuk acceptance Google aktual pada SHA `eb950549da6f3639e7a3ed5baa407fec21f85ab8`. Uji tersebut, dua perangkat fisik, autentikasi, dan pekerjaan forwarding lokal ditunda. [Batas Actual Pilot](GT2_PILOT_ACCEPTANCE_PLAN.md)

## Cakupan kandidat

| Kontrak | Perilaku yang diuji di fixture |
| --- | --- |
| K01–K02 | Saldo awal bertanda, kas dan simpanan terpisah, penyesuaian beralasan, dan rekening dengan ID stabil. Arsip memakai saldo hari sebelumnya yang dibuktikan dari checkpoint dan saldo kini Rp0. Posting atau referensi dari transfer yang ditinjau pada hari pengarsipan menunda arsip hingga hari berikutnya, termasuk ketika netonya Rp0. Riwayat tetap ada saat rekening diarsipkan atau dipulihkan. Mutasi lama yang mengubah bukti penutupan ditolak sebelum pending. |
| K03–K05 | Kategori kustom, ikon, warna, pemetaan prospektif, koreksi dan batal dengan audit. Nominal diterima kosong tetap mengikuti nominal kirim. Bila terima eksplisit Rp0, pengguna harus meninjau debit teramati. Bukti debit yang positif mengurangi kas sekali dan tampil sebagai arus belum terklasifikasi, tanpa kredit tujuan atau biaya hasil tebakan. Koreksi dan pembatalan memulihkan saldo berdasarkan bukti yang ditautkan. |
| K06–K08 | Rencana gajian dan alokasi manual/preset, rencana terdahulu, cicilan dengan debit tunggal dan pembagian susulan, serta laporan siklus/kalender/rentang. Perbandingan menggunakan hari berlalu yang sama dan hanya muncul jika dua periode tercakup. Arus yang belum diklasifikasi diberi tanda. |
| Histori dan kapasitas | Cache laporan lengkap maju bersama record yang sudah dikonfirmasi baca balik dan hanya jika digest sebelumnya cocok. Penggantian head, histori parsial atau pemulihan mengikuti verifikasi ulang yang sesuai. Pada ekspor fixture 512, 65 halaman antara meminta proyeksi tanpa pengulangan metadata. Pemeriksaan set metadata tetap penuh di awal dan akhir. Arsip tetap memeriksa head setiap halaman dan memutar ulang semua record, guard sel dan manifest. Jalur proof lama dan kandidat aktual tetap meminta metadata pada setiap baca terkait. |

## Satu sesi lokal

Dari root checkout dengan Node, dependensi yang sudah terpasang, Chromium, dan direktori berisi `playwright-core` serta `@axe-core/playwright`:

```sh
GT_BROWSER_TOOLS=/path/to/browser-tools npm run test:gt2-product
```

Gunakan port loopback 5173 yang kosong. Opsional atur `CHROMIUM_PATH` jika Chromium bukan di lokasi default. Perintah menjalankan typecheck, tes Layout 4 dan satu build serta rangkaian Chromium dengan fixture. Browser memeriksa pending sebelum/sesudah kirim, konflik tab, kerahasiaan owner, pairing, arsip dan kit, mutasi debit Rp0 penerimaan, laporan Rp0 dan perbandingan, kategori, cicilan serta penolakan arsip rekening dengan aktivitas pada hari yang sama. Tes Layout 4 memverifikasi pengarsipan dan pemulihan rekening setelah hari tersebut. Preview berakhir ketika rangkaian selesai. Bukti provider 512/10k, perangkat fisik, OAuth, aplikasi yang di-host, dan kuota nyata berada di luar sesi ini.

## Backlog dan batas

Bagian kontrak yang masih terbuka mencakup revisi saldo awal dan rekaman prabaseline tanpa posting ulang, pemetaan historis kategori, serta koreksi cicilan dan aturan riwayat utang sebelum saldo awal. Jadwal cicilan majemuk dan aturan akhir rasio/budget utang perlu bukti lanjutan. Kapasitas metadata untuk simpan rutin masih linear dengan head pada fixture, dan ukuran/latensi provider aktual belum diukur. Migrasi GT1 tetap di jalur terpisah.

Financial intelligence tambahan, perkiraan otomatis, rekomendasi dan pengembangan di luar K01–K08 tetap backlog. Feature freeze, Rp0, dan pemisahan jalur aktual dipertahankan. Tidak diperlukan perubahan OAuth, izin, billing, atau deployment untuk sesi lokal ini.
