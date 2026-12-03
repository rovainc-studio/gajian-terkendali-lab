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

Target publikasi satu-satunya adalah cabang preview `layout4-daily-private` pada proyek Direct Upload `gt2-native-alpha`. Mode `publish` memakai kebijakan privat berkelanjutan yang disetujui owner dalam percakapan GT2 dan tercatat lingkupnya pada Issue #41. Catatan review per rilis mengikat kedua parent merge, hash kandidat dan penarikan, serta keadaan alias sebelum upload. Job mengikat sumber Free plan dan GitHub $0 Usage blocked ke bukti owner berumur paling lama tujuh hari. Bukti biaya dapat dipakai ulang selama masih aktual. Flow memakai Direct Upload untuk file statis yang sudah dibangun. Cloudflare mendokumentasikan file statis tanpa biaya request ketika tidak memicu Functions. Alokasi Direct Upload akun dicatat sebagai **tidak diketahui**. [Kebijakan standing](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7364206184) · [Free plan](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7350295254) · [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) · [Harga Pages](https://developers.cloudflare.com/pages/functions/pricing/)

Hanya kandidat latihan fiktif yang aman jika terlihat publik memenuhi syarat. Allowlist membatasi HTML, CSS, JS, lisensi dan header berukuran maksimal 1 MB per file. Direktori Functions, Worker, R2, peta sumber, data nyata dan integrasi live tidak masuk artefak. Workflow memeriksa produksi serta preview lama immutable, login Access anonim pada aset dan rute, dan Service Auth sebelum upload. Setelah berhasil, workflow membuktikan ulang hash, header dan Access pada alias serta host immutable baru.

Setiap commit yang direview memperoleh satu percobaan POST kandidat. Jika kandidat yang sudah memegang alias gagal diverifikasi, workflow dapat menggunakan satu POST penarikan. Cloudflare dapat menolak penarikan sehingga kandidat mungkin tetap tersedia sementara pada alias atau URL immutable. Jika API menegaskan kandidat sudah lepas dari alias, workflow menghapus hanya ID dan metadata kandidat yang tepat bila perlu. Wrangler 4.170.0 dipatok dan patch-nya mematikan retry dan redirect untuk POST deployment final. Pada 429, penolakan provider, atau hasil yang belum dapat dipastikan, workflow berhenti tanpa upload ulang. Periksa keadaan provider sebelum percobaan rilis lain. [Status preview lama](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7351566260) · [Perilaku preview Pages](https://developers.cloudflare.com/pages/configuration/preview-deployments/)

### Catatan eksekusi dan masa berlaku kredensial

Masukkan `reviewed_pr` dan `release_evidence` dari catatan review independen di PR itu. Catatan berumur maksimal 24 jam, diawali `GT2 independent review: pass`, lalu judul `GT2 Hosted Daily execution evidence` dan blok JSON.

| Field | Nilai |
| --- | --- |
| `reviewedHead`, `reviewedBase` | SHA head dan base yang direview |
| `candidate`, `withdrawal` | SHA-256 manifest dari output prepare yang direview |
| `previousDailyDeployment` | ID pemegang alias harian atau `none` jika belum ada |
| `freePlanEvidence`, `githubBudgetEvidence` | ID komentar bukti Free plan dan GitHub $0 Usage blocked pada Issue #41 |
| `accessWindowEvidence` | Opsional. ID catatan pada Issue #41 untuk kredensial Access yang sama |

Job memverifikasi waktu kedaluwarsa Pages lewat endpoint token dan waktu Access lewat metadata Cloudflare bila scope dan respons provider membuktikan batas secret lama maupun token aktif. Jika respons tidak menunjukkan masa overlap, gate memerlukan bukti owner. Jika metadata Access hanya dapat dibaca owner, satu catatan owner pada Issue #41 dapat dipakai ulang sepanjang kredensial yang sama masih aktif. Gunakan judul `GT2 Hosted Daily Access credential window` dan blok JSON berisi `team`, `clientIdSha256` (hash ID, tanpa nilai ID atau secret), `enabled: true`, `currentSecretStored: true`, `previousSecretOverlap: false` serta `expiresAt` berzona waktu dari dashboard. Ganti catatan tersebut bila secret atau token dirotasi. Job menguji Service Auth langsung dan memerlukan jendela 12 menit setelah preflight. Masa berlaku sesi aplikasi tidak menunjukkan masa berlaku Service Token. Scope dan nilai secret tetap. [Metadata Service Token](https://developers.cloudflare.com/api/resources/zero_trust/subresources/access/subresources/service_tokens/methods/get/) · [Sesi Access](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/)

Untuk token awal yang tercatat di Issue #41, bila dashboard hanya menampilkan tanggal, catatan dapat memakai `durationEvidence: {"hours":24,"after":7350295254,"installed":7350631958}` dan `durationUnchanged: true` sebagai ganti `expiresAt`. Owner mengonfirmasi durasi 24 jam untuk token dan secret yang sama, tanpa rotasi, overlap, atau pemendekan. Gate memakai waktu checkpoint sebelum pemasangan ditambah 24 jam sebagai batas konservatif. Fingerprint yang dicatat preflight setelah Service Auth berhasil mengikat bukti pada Client ID yang dipakai runner. [Checkpoint sebelum pemasangan](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7350295254) · [Checkpoint pemasangan](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7350631958)

Workflow merekam sumber dan hasil aktual di log run ber-SHA persis. Operator merekam URL dan ID deployment hanya setelah verifikasi. Persiapan proof Google Sheets tercatat terpisah. [Rencana proof Sheets](GT2_LAYOUT4_SHEETS_PROOF_PLAN.md)
