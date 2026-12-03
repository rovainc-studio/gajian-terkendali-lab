# GT2 Layout 4 · Hosted Daily Preview

Pratinjau privat memakai formulir dan pembukuan Layout 4 yang sama dengan kandidat harian lokal. Sesi latihan menyimpan perubahan di memori halaman dan dimulai ulang saat reload atau halaman ditutup. Semua data yang dimasukkan harus fiktif. Build hosted hanya berisi HTML, CSS, JavaScript, header, 404, dan lisensi. Vite membuang modul loopback dan IndexedDB dari bundle. CSP menutup koneksi aplikasi. [Lingkup Issue #41](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7363487341)

## Checklist review dari HP

1. Buka URL privat bila hasil release sudah tercatat di Issue #41. Masuk melalui Cloudflare Access. Pilih **Mulai sesi latihan** dan periksa saldo awal Rp980.000 dari dua rekening contoh.
2. Catat pemasukan Rp1.000, pengeluaran Rp400 dengan biaya Rp20, lalu transfer Rp250 dari Kas operasional ke Dana simpanan dengan biaya Rp10. Saldo tercatat menjadi Rp980.570 dan Dana simpanan Rp80.250. Selisih laporan tetap Rp0.
3. Tinjau pengeluaran melalui riwayat. Koreksi nominal menjadi Rp300. Batalkan transfer. Saldo tercatat menjadi Rp980.680 dan Dana simpanan kembali ke Rp80.000.
4. Coba buka rekening latihan, ubah kategori contoh, atau simpan hari gajian. Klik **Latihan memulihkan simpan**, siapkan simulasi, catat Rp1.200 dan pilih **Periksa ulang simpan**. Pastikan transaksi tampil satu kali.
5. Periksa formulir saat keyboard angka dan pemilih tanggal terbuka, tema gelap, posisi tombol dan status setelah simpan. Muat ulang untuk memastikan formulir saldo awal kembali.

Anggaran, utang, penyesuaian saldo, dan transfer dengan nominal kirim dan terima berbeda belum tersedia. Foto layar di bawah diambil dari build statis pada Chromium dengan viewport yang disimulasikan. [HP 320 terang](layout4-hosted-evidence/daily-320-light.png) · [HP 390 gelap](layout4-hosted-evidence/daily-390-dark.png) · [Tablet terang](layout4-hosted-evidence/daily-768-light.png) · [Desktop gelap](layout4-hosted-evidence/daily-1440-dark.png)

## Reproduksi artefak

```sh
npm ci
npm run typecheck
npm exec vite -- build --config vite.layout4-hosted.config.ts
GT_BROWSER_TOOLS=/path/ke/browser-tools node tests/layout4-daily-browser.mjs --hosted
```

Artefak reproducible berada di `dist-layout4-hosted`. Tes Chromium memeriksa asset langsung, header, riwayat, pending, reset sesi, aliran transaksi dan axe. `GT_BROWSER_TOOLS` mengarah ke instalasi lokal Playwright dan axe. [Tes browser](../tests/layout4-daily-browser.mjs)

## Publikasi privat dan penarikan

Workflow **GT2 Hosted Daily Preview** hanya berjalan dari dispatch eksplisit pada SHA `main` yang sudah direview. Mode `verify` membangun kandidat dan halaman penarikan tanpa kredensial, lalu mencatat hash manifest. Mode `preflight` memakai GET untuk memeriksa token Pages, Service Auth, status dan Access produksi, hash preview sebelumnya dan rute alias harian. Artefak Actions memakai retensi satu hari dan anggaran organisasi tetap $0 dengan Usage blocked. [Workflow](../.github/workflows/gt2-layout4-daily.yml) · [Bukti batas biaya GitHub](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7348850665)

Target publikasi satu-satunya adalah cabang preview `layout4-daily-private` pada proyek Direct Upload `gt2-native-alpha`. Alias lama `layout4-private` dan produksi v0.5.0 tetap terpisah. Bukti awal yang sudah dipakai untuk bootstrap tidak berlaku di sini. Mode `publish` hanya menerima satu percobaan pada SHA yang sama. Ia mengikat kedua parent merge, review independen, autentikasi, byte artefak, status alias, dan bukti owner berumur maksimal 24 jam. Jika verifikasi kandidat gagal setelah alias berpindah, workflow menyediakan satu upload halaman penarikan. Setelah API membuktikan alias tidak lagi menunjuk kandidat, workflow menghapus hanya ID dan metadata kandidat dari percobaan itu. Penghapusan tetap dilakukan ketika Access penarikan gagal. Workflow melaporkan hasil penarikan sebagai gagal jika proteksi atau byte halaman belum terbukti. Jika hasil upload tidak dapat dipastikan, jangan ulangi upload dari log gagal. Periksa status provider dan pemegang alias dahulu. [Status preview lama](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7351566260) · [Perilaku preview Pages](https://developers.cloudflare.com/pages/configuration/preview-deployments/)

Komentar owner pada Issue #41 berjudul `GT2 Hosted Daily release evidence` diikuti blok JSON dengan field berikut.

| Field | Nilai yang diperlukan |
| --- | --- |
| `project`, `branch`, `accessTeam` | `gt2-native-alpha`, `layout4-daily-private`, `gt2-native-alpha-pages.cloudflareaccess.com` |
| `commit`, `reviewedHead`, `reviewedBase`, `reviewPr`, `reviewComment` | SHA merge `main`, kedua parent, PR dan komentar sumber berisi `GT2 independent review: pass` beserta SHA head/base |
| `candidate`, `withdrawal` | SHA-256 dari output prepare, CI atau build lokal yang identik |
| `stableDeployment`, `stableAsset`, `protectedPreviewDeployment`, `protectedPreview`, `previousDailyDeployment` | Ketetapan produksi, aset JS stabil, ID dan host immutable preview lama, serta ID pemegang alias harian atau string `none` |
| `freePlan`, `githubUsageBlocked`, `wildcardPreviewAccess`, `freeRemaining`, `quotaEvidence`, `quotaObservedAt` | Ketiga status benar, angka kapasitas Direct Upload yang benar-benar terverifikasi minimal dua, ID komentar owner dengan bukti provider, waktu pengamatan ISO 8601 |
| `expiresAt`, `pagesTokenValidUntil`, `accessTokenValidUntil` | Waktu berzona dengan jendela cukup untuk upload dan penarikan, tanpa mengirim nilai secret |

Komentar terpisah `GT2 Hosted Daily Direct Upload capacity` pada Issue #41 memuat blok JSON dengan `project`, `limit` yang bernilai `Direct Upload`, `remaining`, `observedAt` dan URL `attachment` untuk bukti provider. Gate mencocokkan proyek, kapasitas, waktu, lampiran dan waktu pembuatan komentar. Reviewer memeriksa makna bukti provider sebelum dispatch. Patch kecil pada Wrangler 4.170.0 yang dipatok memverifikasi hash byte upstream dan hasil patch. Ia menghilangkan retry dan redirect pada POST deployment final, sehingga job dapat membatasi satu permintaan kandidat dan paling banyak satu penarikan. Instalasi dan patch dilakukan sebelum secret tersedia pada langkah publish.

Pemeriksaan otomatis mengikat asal komentar dan waktunya. Angka sisa hanya boleh diisi bila sumber provider benar-benar membuktikannya. Batas build yang diiklankan Cloudflare dan status Free secara umum tidak membuktikan sisa Direct Upload akun. Workflow memakai secret yang sudah diotorisasi. Jika token kedaluwarsa atau bukti kapasitas tidak tersedia, simpan artefak review dan tahan upload. Persiapan proof Google Sheets berikutnya tercatat terpisah. [Rencana proof Sheets](GT2_LAYOUT4_SHEETS_PROOF_PLAN.md)
