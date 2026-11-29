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

## Sprint 02 — Account & Baseline Engine

Implementasi `78151d0` berbasis `main` `7682445` (merge PR #18). Modul memakai input sintetis dan hasil bertipe `{ ok: true, value }` atau `{ ok: false, error: { code, field, accountId? } }`. Snapshot dan hasil dilaporkan secara deterministik untuk urutan fisik berbeda. [Otorisasi pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/18#issuecomment-7255484234)

### Registry rekening

Impor dari `account-registry.ts`. Pemasok ID memberikan token unik dan permanen. Engine menerima huruf ASCII, digit, titik, garis bawah, serta tanda hubung, dengan huruf atau digit di awal. Engine membandingkan ID persis seperti disimpan. Label yang ditulis dipangkas di ujung dan menjaga kapitalisasi serta bentuk Unicode untuk tampilan. Perbandingan label memakai trim, NFC dan huruf kecil dengan locale `id-ID`, termasuk terhadap arsip. Tipe `operational` atau `savings` melekat pada ID.

| Fungsi | Kontrak |
| --- | --- |
| `readAccountRegistry(accounts, asOf)` | Memvalidasi snapshot dan mengembalikan semua ID dengan status `not_open`, `active`, `hidden`, atau `archived` pada tanggal efektif. Urutan tampilan memakai `order` lalu ID. Snapshot di atas 50 aktif tetap terbaca dengan `capacity: 'active_limit_review'`. |
| `openAccount(accounts, { id, label, type, openedOn }, today)` | Membuka rekening aktif pada `openedOn` dengan ID dari pemanggil. Setelah aktivasi baseline, gunakan `openAccountAfterBaseline` untuk menulis fakta saldo awal. |
| `renameAccount(accounts, id, label, today)` dan `reorderAccounts(accounts, ids, today)` | Mengubah label atau urutan seluruh ID dan menjaga kaitan saldo serta histori. `ids` adalah urutan tampilan yang diinginkan. |
| `setAccountVisibility(accounts, { accountId, hidden, effectiveOn, today })` | Mengubah visibilitas. Status tersembunyi tetap aktif untuk kapasitas dan proyeksi sesuai tipe. |
| `assessArchive(accounts, { accountId, effectiveOn, today, evidence })` | Memeriksa bukti saldo rekening pada akhir hari sebelum `effectiveOn`. Bukti bertipe `{ accountId, asOf, status: 'confirmed', amount }` atau `{ accountId, asOf, status: 'unknown' }`. Hasil memuat kelayakan atau alasan saldo belum diketahui, saldo tersisa, atau tanggal bukti berbeda. Panduan tersedia sebagai `record_actual_transfer`, `reconcile_balance`, dan `hide_account`. |
| `archiveAccount(accounts, input)` dan `restoreAccount(accounts, { accountId, effectiveOn, today })` | Arsip mencatat bukti Rp0 terkonfirmasi di histori status. Penolakan terkait saldo membawa rincian `archive`. Pemulihan kembali ke status aktif dengan ID, tipe, dan histori yang sama. Penambahan maupun pemulihan memeriksa batas 50 pada tanggal efektif dan batas berikutnya yang terdampak. |
| `statusAt(account, asOf)` | Mengambil status tanggal efektif saat pemanggil telah memvalidasi rekening dan tanggal. |

Tanggal bisnis `today` berasal dari pemanggil, misalnya dari `resolveBusinessDate` Sprint 01. Perubahan status yang efektif pada hari yang sama memakai `sequence` untuk menentukan status pada batas hari secara konsisten. Perubahan baru dimulai pada atau setelah tanggal perubahan terakhir rekening dan paling lambat pada `today`. Pemanggil menyediakan bukti saldo tercatat dari snapshot yang konsisten saat arsip disimpan.

### Baseline dan proyeksi

Impor dari `baseline.ts`. Setiap rekening yang sudah ada pada tanggal baseline memiliki satu saldo awal eksplisit. Rekening yang sudah berstatus arsip pada tanggal itu memerlukan Rp0 eksplisit. Rekening yang sudah tercatat tetapi dibuka sesudah baseline juga memerlukan Rp0 pada tanggal pembukaannya. Saldo bertanda, termasuk nilai negatif, mengikuti primitif Sprint 01.

| Fungsi | Kontrak |
| --- | --- |
| `createBaselineDraft(date, balances?)` dan `updateBaselineDraft(baseline, { expectedVersion, date, balances })` | Membuat atau memperbarui draf yang dapat memuat saldo kosong. Setiap isian memiliki `accountId` dan `amount`. Setelah konfirmasi, tanggal baseline dikunci. |
| `confirmBaseline(accounts, baseline, { expectedVersion, today, operationId, actorId, recordedAt, payload: { date, balances } })` | Mengaktifkan baseline pada tanggal yang sah hingga `today` jika semua fakta lengkap dan batas rupiah terpenuhi. Aktivasi menyimpan payload asli dalam bentuk kanonis, termasuk tanggal bisnis, tanggal baseline, daftar cakupan rekening, seluruh pasangan ID rekening dan nominal, versi, ID operasi, pelaku dan instan UTC. Kirim ulang payload asli untuk retry. Urutan baris boleh berbeda. Payload berbeda dengan ID operasi yang sama menghasilkan `operation_conflict`. Retry yang cocok mengembalikan snapshot terkini setelah validasi ulang. |
| `reviseOpeningBalance(accounts, baseline, { accountId, amount, reason, expectedVersion, today, operationId, actorId, recordedAt, history })` | Mengganti saldo awal sebelum histori dikomit. Wajib menyertakan `history: { coverage: 'complete', records }` dari snapshot yang sama, termasuk bila daftar lengkap itu kosong. Audit menyimpan versi pembacaan dan revisi, nilai sebelum dan sesudah, selisih, alasan, pelaku dan instan UTC. Revisi yang akan merusak batas arsip ditolak. ID operasi identik dengan muatan yang berubah menghasilkan konflik. Versi usang meminta tinjau ulang. |
| `markCommittedHistory(baseline, { id, status })` | Menyimpan ID, status asal, dan versi pengunci pada commit histori pertama berstatus `posted`, `cancelled` atau `imported`. Revisi baru dengan pengunci yang sah menghasilkan `review_context`. Histori yang tidak cocok menghasilkan `invalid_audit`. |
| `openAccountAfterBaseline(accounts, baseline, { id, label, type, openedOn, today, expectedVersion })` | Mengembalikan registry dan baseline berversi baru sebagai satu hasil, dengan fakta Rp0 terkonfirmasi dan bukti ID, tanggal efektif dan versi pembukaan rekening baru. |
| `projectOpenings(accounts, baseline, asOf, today, history?)` | Mengembalikan `confirmed`, `missing`, `invalid`, `outside_baseline`, atau `future`. Hanya hasil `confirmed` memuat posisi awal dan subtotal `operational`, `savings`, serta total `tracked`. Jika `history` tersedia, pengunci juga diperiksa terhadap rekaman yang disuplai. Histori parsial memberi `missing` saat saldo awal tersedia. Posisi diurutkan menurut ID. Seluruh agregat memakai penjumlahan eksak dan diperiksa pada batas aman. |

Proyeksi menjumlahkan posisi awal sampai `asOf`. Saldo awal yang sah tetap muncul pada proyeksi pembukaan setelah rekening diarsipkan. Saldo berjalan membutuhkan histori mutasi. Saat tiba di tahap penyimpanan, adapter harus membuktikan penyimpanan atomik, kontrol versi antarpenulis dan baca balik, termasuk untuk penanda histori dan bukti batas arsip.

### Verifikasi Sprint 02

Node 24.22.3, npm 11.19.1, Vitest 5.1.2. Tes unit baru memakai ekspektasi independen dari fixture yang disetujui dan cakupan sintetis tambahan.

| Pemeriksaan | Hasil aktual |
| --- | --- |
| `TZ=UTC npm test -- tests/m3_1-native` dan `TZ=America/Los_Angeles npm test -- tests/m3_1-native` | 210/210 di masing-masing zona, termasuk 54 tes Sprint 02 untuk bagian unit T31-03/04/05/07/08/12/16. |
| `npm test` dan regresi unit terpisah | 266/266 total di sembilan berkas, 56/56 M1/M2 dan 53/53 M1. |
| `node docs/audit/fixtures/check-m3_1.mjs` di kedua zona | Lulus untuk 3 ledger, 7 checkpoint × 2 urutan, 25 uang, 11 tanggal, 9 kapasitas, 8 arsip, 6 penyesuaian, 5 transfer, 1 pembayaran tanpa alokasi dan 8 upaya alokasi. |
| `npm run typecheck`, `npm run build`, dan `diff -qr` | Lulus. Vite memproses 30 modul. Isi `dist` dari Sprint 02 dan checkout bersih `7682445` identik byte demi byte dengan toolchain yang sama. |
| `node tests/m2-browser.mjs` | Chromium 156.0.8078.79 lulus 18 kombinasi viewport/tema, empat skenario motion, cek input, tanggal, diagnostik M1, kontras dan Axe. Alat uji berada di direktori sementara dan permintaan keluar diblokir. [Setup browser](../../docs/V0_2_2_VERIFIKASI.md#ulangi-pengujian-otomatis) |
| `node --check docs/audit/legacy-checks.cjs` | Sintaks lulus. Replay GT1.x menunggu sumber, template dan manifest tersanitasi. |

Dataset sintetis dengan 0, 50 dan 1.000 arsip mempertahankan seluruh ID dan referensi uji. Kapasitas, latensi, biaya baca dan rekonsiliasi Google Sheets/Apps Script memerlukan bukti runtime dummy. Posting transfer, utang, saldo berjalan, penyesuaian bertanggal dan pemeriksaan ulang batas arsip terhadap koreksi ledger menunggu tahap terkait. Gate kompatibilitas legacy, integrasi, penyimpanan, migrasi dan rilis tetap berlaku. [Matriks penerimaan](../../docs/audit/M3_1_TEST_MATRIX.md)

### Verifikasi review PR #19

Sembilan tes regresi baru mencakup retry kanonis, perubahan payload dengan ID sama, versi usang, dan snapshot terkonfirmasi yang tidak valid. Lulus 219/219 tes native di masing-masing zona UTC dan America/Los_Angeles, 275/275 tes unit total, dan 56/56 regresi M1/M2 pada pengujian terpisah. Regresi Chromium lulus pada 18 kombinasi viewport/tema dan empat skenario motion. Checker fixture lulus di kedua zona. Typecheck dan build lulus. Direktori `dist` identik byte demi byte dengan build bersih dari `7682445`.

### Persyaratan Sprint 03 untuk batas arsip

Untuk setiap peristiwa arsip historis, termasuk rekening yang kemudian dipulihkan, Ledger Engine harus memproyeksikan saldo rekening yang sama secara independen pada akhir hari bisnis sebelum tanggal efektif arsip. Bandingkan hasil proyeksi dengan bukti tersimpan. Syaratnya saldo ledger lengkap dan tepat Rp0. Saldo yang hilang, invalid, atau bukan nol harus memicu review. Validasi ulang batas terdampak saat ada posting atau koreksi bertanggal mundur, lalu tolak kandidat yang merusak batas itu. Bukti arsip tersimpan tidak menghasilkan mutasi saldo.

## Sprint 03 · Ledger Projection Engine

`projectLedger(input)` di [ledger-projection.ts](ledger-projection.ts) menerima registry `Account[]`, `Baseline`, daftar `LedgerEvent[]`, serta tanggal bisnis `asOf` dan `today`. Hasilnya adalah posisi akhir hari. Hari baseline dan `asOf` inklusif. Gunakan `projectOpenings` untuk posisi pembukaan intrahari. Kedua fungsi memvalidasi bukti konfirmasi, cakupan rekening asli, dan fakta pembukaan setelah konfirmasi dengan aturan yang sama. Engine bekerja pada fakta sintetis dalam memori. [Kontrak teknis](../../docs/audit/M3_1_TECHNICAL_CONTRACT.md)

```ts
const result = projectLedger({
  accounts,
  baseline, // Snapshot yang sudah memuat pengunci histori yang cocok.
  today: '2024-03-02',
  asOf: '2024-03-02',
  events: [{
    id: 'save-01',
    status: 'posted',
    date: '2024-03-02',
    kind: 'transfer',
    account: 'acct-bank',
    destination: 'acct-savings',
    sent: '100000',
    received: '98000',
    fee: '500',
  }],
});

if (result.cashStatus === 'confirmed') {
  console.log(result.balances.tracked, result.reconciliation.difference);
}
```

### Fakta dan cakupan

Semua peristiwa memakai ID stabil, tanggal bisnis dan status rekaman. `posted` dan `imported` mewakili fakta efektif dalam rentang proyeksi. `cancelled` dan `quarantined` tetap tersedia menurut ID dan status asal serta memiliki efek kas nol. Rekaman karantina memerlukan keputusan eksplisit sebelum bisa efektif. Rupiah masuk dan keluar sebagai string desimal kanonis. Gunakan `undefined` atau hilangkan field opsional untuk menyatakan nilai yang tidak disuplai. `debtId` merujuk kewajiban historis atau aktif di sumber. Engine memeriksa bentuk ID dan kecocokan alokasi dengan pembayaran.

| Jenis `kind` | Fakta dan efek |
| --- | --- |
| `income`, `expense`, `fee` | Berikan `account` dan `amount`. `expense` dapat menyertakan biaya tambahan aktual dalam `fee`. `fee` mencatat debit biaya transaksi yang berdiri sendiri. |
| `transfer` | Berikan `account`, `destination`, `sent`, opsional `received`, `fee` dan `observedDebit`. Pakai jenis yang sama untuk isi atau tarik tabungan. Jika `received` absen, gunakan `sent`. Untuk `received: '0'`, tujuan mendapat nol kredit. Debit aktual terkonfirmasi masuk sekali sebagai arus belum terklasifikasi. Jika debit belum diketahui, kas parsial. |
| `combined_transfer` | Berikan dua rekening, `storedPrincipal` dan `storedCombinedFee` dari histori terverifikasi. Kedua kaki memakai pokok tersimpan. Biaya gabungan dibebankan pada sumber sekali dan tetap dapat dilihat dalam `combinedTransferFees`. |
| `disbursement`, `financing_fee` | Untuk pencairan, berikan `account`, `debtId`, `gross`, `observedNet` dan `withheldFee`. Gross sama dengan neto plus potongan aktual. Gunakan `financing_fee` dengan `amount` untuk debit aktual terpisah. |
| `repayment`, `observed_repayment` | Pembayaran dengan pembagian diketahui memakai `principal`, `interest`, `admin`, `penalty` dan opsional `observedDebit`. Jika pembagian belum diketahui, `observed_repayment` memakai `observedDebit` dan dapat membawa `allocation` efektif yang terkonfirmasi kemudian. Alokasi memuat komponen tersebut, `paymentId` dan `debtId` yang cocok. Jumlahnya wajib tepat sebesar debit awal dan hanya mengubah klasifikasi. |
| `adjustment` | Berikan `account` dan `delta` bertanda dan bukan nol dari fakta penyesuaian yang sudah ditetapkan. Selisih berlaku tetap pada tanggalnya. |
| `debt_registration`, `allocation` | Registrasi kewajiban dengan `debtId` dan `obligation`, serta alokasi rencana dengan `amount`, memiliki efek kas dan count nol. |

Hasil `cashStatus` dapat berupa `confirmed`, `missing`, `partial`, `invalid`, `outside_baseline` atau `future`. `classificationStatus` menyatakan cakupan klasifikasi secara independen. Contohnya, debit pembayaran yang teramati tanpa pembagian dapat memberi kas `confirmed` dan klasifikasi `partial`. Angka saldo, arus dan rekonsiliasi hanya tersedia saat kas `confirmed`. Dalam hasil tersebut, arus pada klasifikasi `partial` adalah subtotal dari fakta yang diketahui. Count transaksi dan penyesuaian menghitung efek efektif yang tercatat. Debit Rp0 dalam transfer yang sedang ditinjau memberi count nol. `coverage` memuat perlakuan per ID peristiwa, ID rekening dengan saldo awal belum tersedia, ID peristiwa dengan debit belum diketahui dan hasil pemeriksaan batas arsip. `issues` memuat anomali terurut pada snapshot invalid.

`projectLedger` memakai `historyCoverage: 'complete'` secara default. Daftar lengkap mencakup rekaman historis, transaksi batal, dan rekaman sesudah `asOf` yang diketahui pada `today`. Pengunci versi harus cocok dengan ID dan status rekaman asal atau pembatalannya. Histori berstatus `posted`, `imported`, atau `cancelled` mengunci saldo awal, termasuk fakta prabaseline. Rekaman karantina saja memberi efek nol dan tidak memasang pengunci.

Gunakan `historyCoverage: 'partial'` jika sumber histori belum lengkap. Hasil kas dalam cakupan menjadi `partial` atau `missing` sesuai ketersediaan saldo awal. Batas arsip dalam cakupan menjadi `unverified/missing_history`, dan angka serta count resmi ditahan. Pengunci yang bertentangan dengan rekaman yang tersedia, pengunci hilang saat histori yang sudah dikomit terlihat, dan ID pengunci yang absen dari daftar lengkap menghasilkan `invalid`.

### Invariant keuangan

- Saldo awal efektif masuk sekali. Rekening baru dengan Rp0 muncul sejak hari pembukaan. Rekening tersembunyi tetap termasuk subtotal sesuai tipe. Rekening arsip tetap dapat dirujuk dengan ID yang sama. Posting mengikuti status dan tanggal pembukaan kedua rekening pada hari efektif.
- Posting rekening dan klasifikasi arus dihitung dalam dua jalur dari fakta yang sama. Persamaan arus memakai saldo awal ditambah pemasukan eksternal dan pencairan bruto, dikurangi pengeluaran ekonomi, pokok dibayar dan debit belum terklasifikasi, lalu ditambah penyesuaian bertanda. `reconciliation.difference` harus Rp0. Jumlah rekening per tipe juga diperiksa terhadap subtotal operasional dan tabungan.
- Setiap debit atau kredit atomik diperiksa batasnya. Posting satu hari dijumlahkan dengan `BigInt` sebelum memeriksa saldo penutupan. Total dan subtotal yang dipublikasikan harus berada dalam batas rupiah Sprint 01. ID ganda invalid, termasuk fakta identik serta rekaman batal atau historis.
- Setiap penutupan sebelum batas arsip dicek ulang dari posting, termasuk untuk rekening yang telah dipulihkan dan batas historis sesudah `asOf`. Bukti arsip dengan saldo proyeksi selain Rp0 membuat snapshot invalid. Batas sebelum baseline diberi `unverified/outside_baseline`. Bukti dalam cakupan dengan saldo pembuka atau debit yang belum tersedia tetap belum terverifikasi dan menahan saldo resmi sampai fakta tersedia.

### Verifikasi dan batas Sprint 03

Pada verifikasi revisi PR #20, lulus 298 tes native di masing-masing zona UTC dan America/Los_Angeles, termasuk 79 tes proyeksi. Regresi lengkap lulus 354/354 tes, termasuk 56 regresi M1/M2 yang juga dijalankan terpisah. Checker fixture independen lulus di kedua zona. Typecheck dan build lulus. Seluruh 14 berkas `dist` identik byte demi byte dengan checkout bersih `43c1e5af8d7042463399c330fb7f0045535e0f3b`. Chromium 156.0.8078.79 lulus 18 kombinasi viewport/tema dan empat skenario motion. [Log verifikasi](sprint-03-verification.txt) · [Setup Chromium](../../docs/V0_2_2_VERIFIKASI.md#ulangi-pengujian-otomatis)

Satu fakta kanonis digunakan per ID. Pemeriksaan ini menilai konsistensi snapshot sintetis yang diberikan. Adapter berikutnya perlu membuktikan kelengkapan histori, menjaga pengunci dan data finansial secara atomik, menetapkan ID sumber dan menangani duplikasi yang datang dengan ID berbeda. Model alokasi hanya memproyeksikan fakta efektif terkonfirmasi. Mutasi dan replay audit penyesuaian, retry lintas operasi, pengelolaan kewajiban, integrasi aplikasi dan penyimpanan tetap menjadi tahap lanjutan. Sisa gate legacy, dummy Sheets/Apps Script, kapasitas runtime, migrasi, Safari iPhone fisik dan rilis masih terbuka.

Sebelum merge, **Close pull request** membatalkan usulan. Jika perubahan ini kelak sudah di-merge, buat PR revert atas seluruh perubahan Sprint 03 dan gunakan `[CF-Pages-Skip]` pada pesan commit merge aktual setelah persetujuan pemilik. [Aturan Pages](../../docs/INFRASTRUCTURE.md#cost-quota-and-build-checkpoint--29-november-2026)

## Sprint 04 — Adjustment & Audit Engine

API publik berada di `adjustment-engine.ts`. `AdjustmentSnapshot` menerima registry, baseline, peristiwa sumber, `today`, versi snapshot, cakupan histori, dan array audit. Awali audit Sprint 04 dengan `[]` untuk snapshot yang belum memiliki operasi Sprint 04. Revisi awal dan fakta efektif dari Sprint 01–03 tetap dapat dibaca. Berikan `historyCoverage: 'complete'` untuk mengizinkan mutasi. Cakupan yang hilang atau parsial menahan perubahan. Klasifikasi parsial tetap dapat ditinjau jika seluruh fakta kas tersedia.

| Fungsi | Input dan hasil |
| --- | --- |
| `previewBalanceAdjustment` | Terima rekening, konteks `opening` atau `running`, tanggal efektif, dan saldo aktual yang diisi. Kembalikan saldo tercatat, saldo aktual, delta, versi yang dibaca, serta total rekening, operasional, tabungan, kas dan arus penyesuaian sebelum dan sesudah pada tanggal efektif dan hari ini. Untuk revisi awal, sertakan total saldo pembukaan secara terpisah. Nilai yang belum dapat ditetapkan tetap `null`. |
| `reviewAdjustmentRecord` | Terima ID penyesuaian aktif. Kembalikan versi dan fakta target, termasuk ID asal, ID revisi aktif, rekening, tanggal, dan delta. Pakai target tersebut untuk `correct_adjustment` atau `cancel_adjustment`. Koreksi menerima delta pengganti bertanda yang bukan nol. Pembatalan mengakhiri rantai efek. |
| `reviewDebtPayment` | Terima ID pembayaran aktual dan ID utang. Kembalikan versi, rekening, tanggal pembayaran, debit asli, pembagian aktif bila tersedia, dan ID operasi alokasi terakhir. Pakai referensi ini dan empat komponen eksplisit untuk `confirm_allocation`. Pembayaran lama dengan alokasi yang sudah tertanam tetap menyimpan pembagian sumber dan memakai `replaces: null` sampai revisi Sprint 04 pertama. |
| `applyFinanceOperation` | Terima ID operasi stabil, aktor, instan UTC, alasan, versi yang ditinjau, dan payload. Kembalikan kandidat dan receipt (`applied`), receipt asli dan snapshot terkini (`replayed`), atau snapshot yang sama untuk `already_matches`. Kegagalan menyertakan kode, field, dan rincian ledger bila tersedia. |
| `validateOperationAudit` | Periksa ID, versi logis, tanggal efektif, fakta pembuka, referensi, dan efek receipt. Kembalikan daftar audit dalam urutan versi. |
| `projectAdjustmentLedger` | Replay audit pada peristiwa sumber, lalu proyeksikan tampilan efektif dengan Ledger Projection Engine untuk `asOf` (default `today`). Audit invalid mengembalikan kegagalan dan status kas ledger tetap tersedia untuk audit yang valid. |

```ts
const preview = previewBalanceAdjustment(snapshot, {
  context: 'running',
  accountId: 'acct-bank',
  effectiveOn: '2024-03-02',
  observed: '10500',
});

if ('confirmation' in preview) {
  const result = applyFinanceOperation(snapshot, {
    operationId: 'reconcile-01',
    actorId: 'owner',
    recordedAt: '2024-03-05T09:00:00Z',
    reason: 'Saldo aktual sudah diperiksa',
    expectedVersion: preview.expectedVersion,
    payload: preview.confirmation,
  });
  // Untuk perhitungan berikutnya, panggil projectAdjustmentLedger dengan kandidat yang dikembalikan.
}
```

### Aturan konfirmasi dan replay

- Konteks pembukaan memakai tanggal baseline dan hanya berlaku untuk rekening yang sudah ada pada baseline sebelum histori dikomit. Bila konteks berubah, minta peninjauan. Tanggal berjalan sesudah baseline dapat menjadi histori pertama dan memasang pengunci. Impor dan transaksi batal tetap mengunci pembukaan. Penyesuaian Rp0 tidak menambah versi, peristiwa, atau receipt.
- Review bertanggal memakai saldo penutupan tanggal tersebut. Receipt menyimpan saldo sebelum, saldo teramati dan selisih tetap. Posting mundur selanjutnya dapat mengubah saldo yang kini diproyeksikan pada tanggal observasi. Untuk memeriksanya, bandingkan proyeksi tanggal itu dengan observasi asli pada receipt. Untuk perubahan saldo awal, revisi efektif mengganti pembukaan rekening dengan jejak versi baseline.
- Penyesuaian bertanggal dan koreksi menghasilkan ID peristiwa `adjustment.<operationId>`. ID peristiwa yang sudah dipakai menghalangi kandidat. Koreksi hanya mengganti revisi yang masih efektif, mempertahankan akun dan tanggal, dan menautkan ID revisi serta ID asal. Pembatalan menyisakan rekaman tanpa efek kas. Referensi ke revisi sendiri, ke depan, atau ke rekaman nonaktif gagal.
- Setiap receipt menyimpan aktor, instan UTC kanonis, alasan, tanggal efektif, ID operasi, versi sebelum dan sesudah, payload kanonis, referensi hasil dan perubahan finansial. Cocokkan retry dengan permintaan kanonis yang sama, termasuk metadata dan versi semula. Urutan fisik array serta urutan tanggal efektif dan instan UTC dapat berbeda dari urutan operasi. Tiap operasi menaikkan versi snapshot satu angka. Celah di antara receipt diperbolehkan untuk perubahan fakta dari luar engine. Pemasok snapshot wajib menaikkan versi setiap kali fakta berubah. Versi baseline tetap dikelola terpisah oleh Baseline Engine.
- Manifestasi koreksi dan alokasi hanya berlaku pada tampilan proyeksi. Simpan peristiwa sumber dan receipt bersama kandidat logis saat meneruskan perhitungan in-memory. Penyesuaian memiliki arus dan count tersendiri. Alokasi mengubah pokok, biaya pembiayaan, dan debit belum terklasifikasi dengan jumlah yang tepat, sementara kas dan count transaksi tetap.
- Kandidat diperiksa pada tanggal efektif dan hari ini. Ledger memeriksa saldo penutupan harian, arus kumulatif sejak tanggal efektif, seluruh batas arsip historis dalam cakupan, dan kesamaan total dua jalur kas. Pemeriksaan memakai `BigInt` sebelum batas agregat. Batas arsip di luar baseline tetap bertanda belum terverifikasi.

### Panduan untuk pemanggil

| Hasil atau peringatan | Bahasa yang bisa ditampilkan |
| --- | --- |
| `already_matches` | Saldo sudah cocok. |
| `review_context` | Tinjau kembali jenis saldo dan tanggal penyesuaian. |
| `missing`, `missing_history`, `partial_history`, `partial_cash` | Lengkapi fakta saldo atau riwayat yang tersedia sebelum menyimpan. |
| `stale_version`, `stale_preview` | Catatan saldo berubah. Periksa kembali sebelum menyimpan. |
| `archive_boundary_conflict` | Perubahan ini memengaruhi saldo pada tanggal pengarsipan. Tinjau kembali riwayat rekening. |
| `allocation_mismatch` | Jumlah pokok dan biaya harus sama dengan debit pembayaran yang tercatat. |
| `backdated`, `classification_partial` | Lihat saldo terbaru bila tanggalnya lebih awal dan tandai pembagian yang masih perlu dilengkapi. |

Kandidat berlaku untuk snapshot sintetis yang diberikan. Penyimpanan, autentikasi aktor, edit manual, baca balik sesudah timeout, dan tulis paralel membutuhkan verifikasi adapter terpisah. Cakupan utang berhenti pada klasifikasi pembayaran. Status historis transaksi umum dan nilai sisa pokok berada di luar sprint. [Hasil verifikasi](sprint-04-verification.txt) · [Matriks penerimaan](../../docs/audit/M3_1_TEST_MATRIX.md#penerimaan-terkonsolidasi-m31-native)
