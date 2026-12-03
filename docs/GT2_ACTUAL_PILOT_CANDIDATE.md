# GT2 · Kandidat actual-pilot yang masih dikunci

Mode `connected-actual-pilot` dibangun secara terpisah dan memakai marker `GT2_LAYOUT4_PILOT_ACTUAL_V1` serta dataset `dummy-pilot-actual-…`. Checkpoint IndexedDB terpisah berdasarkan binding itu. Jalur proof aktual lama tetap 64 versi dan memakai otorisasinya sendiri. Fixture pilot 512 tetap terpisah. Kandidat aktual kecil memakai batas 12 mutasi, termasuk alur finansial minimum K01–K08, histori terverifikasi, dan verifikasi kit offline.

Preview aktual hanya boleh dimulai setelah ada komentar pemilik baru yang mencantumkan scope khusus dan SHA kandidat lengkap. Preview memeriksa pengguna dan Issue pemilik, SHA checkout bersih dan SHA build. Marker eksklusif di direktori Git untuk komentar itu dikonsumsi saat A mengaktifkan run. Gunakan satu checkout pengawas dan pertahankan marker tersebut setelah run. Marker lokal bergantung pada disiplin pengawas dan tidak menyediakan konsumsi lintas checkout secara global.

Satu pengawas loopback memegang tiket A dan B. A boleh membuat satu workbook dan mengubahnya. B hanya membaca. Kode perangkat harus berbeda, acak dan dipindahkan secara privat. Tiket disimpan di sessionStorage agar halaman yang sama dapat memeriksa pending setelah reload. Token OAuth M1 tetap di memori, scope tetap `drive.file`. Kedua perangkat memverifikasi akun yang sama dan hanya membaca workbook yang diikat. Perubahan metadata/owner/izin memblokir langkah tulis berikutnya. Proof tetap bergantung pada klien yang kooperatif dan pemeriksaan izin Drive terpisah dari batch Sheets.

| Anggaran | A | B | Total |
| --- | ---: | ---: | ---: |
| Drive | 64 | 12 | 76 |
| Baca Sheets | 48 | 16 | 64 |
| Tulis Sheets | 13 | 0 | 13 |

Tulis mencakup satu seed dan paling banyak 12 mutasi; percobaan tulis yang ditolak tetap memakai anggaran. Server menahan request sebelum 2.100 ms per tiket dan maksimal 55 gabungan per jendela bergulir 60 detik. Klien memberi jeda 2.500 ms per profil agar ada ruang untuk variansi loopback. Session dibatasi 60 menit dari aktivasi A. Perhitungan lokal dan inspeksi kit tidak memakai anggaran provider. Saat hasil tidak pasti, hentikan aktivitas. Simulasi kehilangan ACK yang direncanakan setelah batch diakui boleh diperiksa secara baca-saja. Kandidat ini tidak memiliki jalur kirim ulang pending.

## Latihan tanpa Google

```sh
npm exec vite -- build --config vite.layout4-connected.config.ts --mode connected-pilot-rehearsal
GT_BROWSER_TOOLS=/path/to/browser-tools node tests/layout4-actual-pilot-rehearsal.mjs
npm test -- --maxWorkers=2 tests/layout4/pilot-approval.test.ts tests/layout4/pilot-actual-transport.test.ts
```

Latihan memakai profil, batas mutasi, dan gerbang loopback yang sama dengan kandidat kecil, dengan provider fixture, kode dummy, serta waktu pacing virtual. Chromium dua konteks memverifikasi 12 perubahan, ACK baca-saja, penolakan witness usang secara offline, dan pairing B yang tidak menulis. Bukti ini tidak menunjukkan Google, dua perangkat fisik, atau kapasitas provider di atas head 12. [Paket acceptance dan gate kapasitas](GT2_PILOT_ACCEPTANCE_PLAN.md)
