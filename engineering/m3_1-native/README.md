# M3.1 Native Sprint 01 — Money & Date Engine

Primitif TypeScript untuk data sintetis sesuai kontrak M3.1. Impor `money.ts` dan `business-date.ts` langsung dari kode yang menguji modul. Modul ini berdiri terpisah dari aplikasi lab. [Kontrak teknis](../../docs/audit/M3_1_TECHNICAL_CONTRACT.md) · [Matriks penerimaan](../../docs/audit/M3_1_TEST_MATRIX.md) · [Otorisasi pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/17#issuecomment-7255293091)

## Bentuk hasil

Fungsi mengembalikan `{ ok: true, value }` saat berhasil, atau `{ ok: false, error: { code, field } }` saat validasi gagal. Kode dan nama field tersedia sebagai union TypeScript. Pesan tampilan dapat mengacu pada field terkait, misalnya “Isi saldo yang teramati” untuk `missing` pada `observed` atau “Pilih tanggal yang sesuai kalender” untuk `invalid_date` pada `date`. Nilai pada hasil gagal ditahan sehingga saldo yang belum diketahui tetap kosong.

## Rupiah

Input rupiah adalah teks kanonis `0` atau `-?[1-9][0-9]*`. Awalan `+`, `-0`, spasi, pemisah ribuan, eksponen, pecahan, serta tipe numerik memicu `invalid_format`. Nilai `null`, `undefined`, dan string kosong memicu `missing`. Input, mutasi atomik, dan hasil yang dipublikasikan berada pada rentang ±Rp9.007.199.254.740.991. Hasil nominal berbentuk teks kanonis yang bisa dipakai kembali sebagai input. Perhitungan internal memakai `bigint`.

| Fungsi | Kontrak |
| --- | --- |
| `parseIdr(input, kind?)` | `signed` menerima saldo atau penyesuaian bertanda dan merupakan default. `positive` mewajibkan pokok >0. `nonnegative` menerima biaya atau kredit ≥0. Tanda yang tidak sesuai memicu `invalid_sign`. |
| `calculateDebit(principal, fee)` | Memvalidasi pokok positif, biaya nonnegatif eksplisit, dan total atomik pokok + biaya. Kegagalan batas total dilaporkan pada field `debit` meski saldo hasil dapat masuk rentang. |
| `applyDebit(opening, principal, fee)` | Mengembalikan `{ debit, balance }` setelah total debit dan saldo hasil pengurangan valid. |
| `applyCredit(opening, credit)` | Mengembalikan `{ credit, balance }` setelah kredit nonnegatif eksplisit dan saldo hasil penambahan valid. |
| `adjustmentDelta(recorded, observed)` | Mengembalikan selisih bertanda `observed − recorded` dengan batas pada kedua saldo dan delta. |
| `sumIdr(terms)` | Menjumlahkan daftar nominal bertanda. Setiap nominal divalidasi. Jumlah antara dapat melampaui batas dan hanya total akhir yang diperiksa. Daftar kosong menghasilkan `"0"`. Untuk daftar dengan beberapa jenis error, prioritasnya format, batas nominal, lalu nilai kosong, dengan field `terms`. Overflow total memakai field `total`. |
| `roundIdr(numerator, denominator)` | Pembulatan eksplisit untuk hasil turunan. Kedua operand adalah `bigint` eksak, penyebut bertanda boleh selain nol, dan batas nominal berlaku pada hasil setelah pembulatan. Titik tengah menjauh dari nol. |

Gunakan `calculateDebit` dan validasi kredit untuk memeriksa mutasi sebelum agregasi. Untuk saldo akhir hari atau subtotal, gabungkan nominal yang telah diperiksa dengan `sumIdr` dalam satu operasi agar pembatalan penjumlahan antara tetap eksak. Setiap panggilan `applyDebit` atau `applyCredit` memeriksa saldo hasil satu mutasi. Pembulatan hanya tersedia melalui `roundIdr` dan nominal aktual selalu mengikuti validasi rupiah bulat.

```ts
import {
  adjustmentDelta, applyDebit, calculateDebit, parseIdr, roundIdr, sumIdr,
} from './money';

parseIdr('0');                 // { ok: true, value: '0' }
parseIdr('');                  // { ok: false, error: { code: 'missing', field: 'amount' } }
applyDebit('-10', '20', '3');  // { ok: true, value: { debit: '23', balance: '-33' } }
adjustmentDelta('-8500', '-8000'); // { ok: true, value: '500' }
calculateDebit('9007199254740991', '1'); // { ok: false, error: { code: 'overflow', field: 'debit' } }
sumIdr(['9007199254740991', '2', '-9007199254740991']); // { ok: true, value: '2' }
roundIdr(-5n, 2n);              // { ok: true, value: '-3' }
```

## Tanggal bisnis

Tanggal efektif adalah teks Gregorian kanonis `YYYY-MM-DD` dalam rentang 1900–9999 inklusif. Pemasok waktu memberikan instan secara eksplisit sebagai milidetik epoch integer dalam rentang JavaScript Date atau teks UTC `YYYY-MM-DDTHH:mm:ss[.sss]Z` dengan 1–3 digit jika detik pecahan ada. Zona adalah identifier bernama yang dikenali `Intl`, termasuk alias yang dikenali runtime. Jika argumen zona dihilangkan, default-nya `Asia/Jakarta`.

| Fungsi | Kontrak |
| --- | --- |
| `parseBusinessDate(input)` | Memvalidasi bentuk, hari kalender Gregorian, dan rentang tahun. |
| `validateBusinessTimeZone(zone)` | Memvalidasi zona bernama secara eksplisit dan mengembalikan identifier dari runtime. Offset numerik seperti `+07:00` memicu `invalid_time_zone`. |
| `resolveBusinessDate(instant, zone?)` | Mengonversi instan ke tanggal efektif dalam zona yang dipilih dan memeriksa rentang tahun tanggal lokal. |
| `addCalendarDays(date, days)` | Menggeser tanggal dengan bilangan hari bulat bertanda serta memeriksa rentang hasil. Konversi tanggal ke instan tetap merupakan keputusan terpisah. |
| `classifyDateCoverage(date, baseline, today)` | Memvalidasi ketiga tanggal. Mengembalikan `outside_baseline` untuk tanggal sebelum baseline, `covered` untuk jendela inklusif, dan `future` untuk tanggal setelah hari ini. Baseline setelah hari ini memicu `invalid_date_range`. |

```ts
import { addCalendarDays, classifyDateCoverage, resolveBusinessDate } from './business-date';

const today = resolveBusinessDate('2024-02-28T17:00:00Z', 'Asia/Jakarta');
if (today.ok) {
  classifyDateCoverage('2024-02-28', '2024-02-29', today.value); // outside_baseline
  classifyDateCoverage('2024-02-29', '2024-02-29', today.value); // covered
  addCalendarDays(today.value, 1); // { ok: true, value: '2024-03-01' }
}
```

Simpan tanggal efektif yang telah dihitung secara terpisah dari instan pencatatan. Jika konfigurasi zona diperbarui, gunakan zona baru untuk konversi berikutnya. Validasi zona dan offset historis mengikuti data ICU/IANA runtime. Pengujian sintetik lokal mencakup perubahan DST dan zona host.

## Bukti verifikasi

Commit implementasi `3c3cb7c` memakai `main` `847eead` (merge PR #17). Verifikasi dijalankan dengan Node 24.22.3, npm 11.19.1, Vitest 5.1.2, dan ICU 78.3 dengan tzdb 2026e.

| Pemeriksaan | Hasil aktual |
| --- | --- |
| `npm ci --cache /tmp/gt2-m31-sprint01-cache --no-audit --no-fund` dengan cache yang dapat ditulis | 45 paket terpasang dari lockfile yang ada. |
| `TZ=UTC npm test -- tests/m3_1-native` | 156/156 dalam dua berkas, termasuk 25 kasus uang dan 11 kasus tanggal dari oracle T31-01/02/06. |
| `TZ=America/Los_Angeles npm test -- tests/m3_1-native` | 156/156 pada fixture dan kasus tambahan yang sama. |
| `npm test` dan uji terpisah untuk lima berkas lama | 212/212 total. Regresi M1/M2 56/56, terdiri dari 53 tes M1 dan 3 tes M2. |
| `node tests/m2-browser.mjs` dengan alat uji yang sudah ditetapkan | Chromium 156.0.8078.79 lulus 18 kombinasi viewport/tema dan empat skenario motion, serta cek input, tanggal, diagnostik M1, kontras dan Axe dengan permintaan keluar diblokir. [Setup browser](../../docs/V0_2_2_VERIFIKASI.md#ulangi-pengujian-otomatis) |
| `node docs/audit/fixtures/check-m3_1.mjs` di kedua zona host | Lulus untuk 3 ledger, 7 checkpoint dalam dua urutan, 25 kasus uang, 11 kasus tanggal, 9 kapasitas, 8 arsip, 6 penyesuaian, 5 transfer, 1 pembayaran tanpa alokasi, dan 8 upaya alokasi. |
| `npm run typecheck` dan `npm run typecheck -- --listFilesOnly` | Lulus. Daftar input memuat `money.ts`, `business-date.ts`, `result.ts`, dan kedua berkas tes native. |
| `npm run build` dan `diff -qr` terhadap `dist` dari build `847eead` dengan dependensi yang sama | Lulus. Vite memproses 30 modul dan kedua direktori `dist` identik byte demi byte. |

Cakupan verifikasi ini adalah primitif uang dan tanggal serta regresi lab lokal. Cek saldo per rekening dan per hari pada snapshot, klasifikasi transfer, serta posting lintas rekening memerlukan tahap Account dan Ledger. Cakupan tanggal hanya memberi status kalender. Replay GT1.x, presisi serta tipe sel pada Sheets/Apps Script, kapasitas arsip runtime, Google live dan Safari iPhone fisik tetap membutuhkan bukti terpisah. Gate integrasi, penyimpanan, migrasi, kompatibilitas legacy dan rilis tetap berlaku. [Matriks penerimaan](../../docs/audit/M3_1_TEST_MATRIX.md)
