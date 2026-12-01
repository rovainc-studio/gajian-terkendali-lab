# GT2 Private Alpha Connected Online

Basis `92ca969`. Persiapan saja. Nama usulan `gt2-native-alpha` dan origin `https://gt2-native-alpha.pages.dev` belum dipesan. Owner melaporkan QC dummy lokal 15/16 pada UI Connected. Kategori kustom belum dicoba pada QC aktual. Hasil detail diagnostik, isolasi akun kedua, serta pairing dan konflik antarperangkat fisik masih terbuka. [Otorisasi Issue #29](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/29#issuecomment-7302575385)

## Buat paket untuk direview

Gunakan Node 24 dan Python 3. Perintah memakai ID **publik** klien web OAuth M1 dari dokumentasi infrastruktur. Jika dashboard kelak memberi hostname berbeda, ganti origin dengan apex HTTPS yang telah diverifikasi dan buat ulang ZIP, manifest serta checksum.

```sh
npm ci
export GT_ALPHA_ORIGIN=https://gt2-native-alpha.pages.dev
export GT_ALPHA_GOOGLE_CLIENT_ID="$(awk '/apps\.googleusercontent\.com$/ { print; exit }' docs/INFRASTRUCTURE.md)"
npm run build:alpha
python3 scripts/package-alpha.py /tmp/gt2-alpha-review
(cd /tmp/gt2-alpha-review && shasum -a 256 -c gt2-connected-alpha.sha256)
```

Hanya `gt2-connected-alpha.zip` untuk Direct Upload. Manifest dan checksum disimpan terpisah. ZIP berisi root entry, 404 statis, `_headers`, bundle JS/CSS, font, ikon, dan lisensi lokal. Build menolak origin yang hilang, alias preview, HTTP, port, path, dan origin produksi yang tercatat. Bootstrap hanya berjalan di root origin HTTPS yang ditanam pada build. Artefak memakai CSP tanpa wildcard, `unsafe-inline` atau `unsafe-eval`; GIS, Drive dan Sheets menjadi satu-satunya tujuan koneksi. Header mencakup COOP pop-up, no-store, no-referrer, nosniff, noindex dan larangan framing. Access tetap diperlukan untuk melindungi file statis dan URL langsung. [GIS CSP dan COOP](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid) · [Headers Pages](https://developers.cloudflare.com/pages/configuration/headers/)

## Satu paket persetujuan owner

Tahap di bawah memerlukan persetujuan owner. Periksa hasil setiap langkah sebelum melanjutkan.

1. **Proyek dan biaya.** Cek dashboard untuk Pages Free, Zero Trust Free, alokasi kursi penguji, kuota dan ketiadaan billing. Dokumentasi mencantumkan Free hingga 50 pengguna dan batas dashboard Direct Upload 1.000 file dengan 25 MiB per file. Buat satu proyek Direct Upload terpisah setelah disetujui. Jika dashboard membutuhkan unggahan awal, gunakan placeholder polos tanpa kode Connected atau data dan pastikan ada rute aset probe. Jika paket gratis atau perlindungan host tidak tersedia tanpa pembayaran, tahan hosting dan lanjutkan QC lewat localhost yang sudah ada. [Harga Cloudflare](https://www.cloudflare.com/plans/) · [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)
2. **Kunci apex dan semua alias.** Aktifkan kebijakan Access preview di Settings proyek. Dari Manage, buka aplikasi itu dan hapus wildcard pada kolom Subdomain untuk melindungi apex. Aktifkan lagi kebijakan preview agar ada dua aplikasi, masing-masing untuk `<proyek>.pages.dev` dan `*.<proyek>.pages.dev`. Pada keduanya, atur **Allow → Include → Emails** dengan alamat penguji persis dan **Require → Login methods → One-time PIN**. Simpan daftar email hanya di dashboard. Verifikasi login diizinkan untuk penguji, alamat lain ditolak, dan profil privat tanpa sesi hanya mendapat tantangan login atau penolakan. Uji root, URL aset langsung, dan alias preview/hash yang muncul pada dashboard. Jalankan cek ini saat belum ada kode Connected pada proyek. Toggle preview saja belum melindungi apex. [Known issues Pages](https://developers.cloudflare.com/pages/platform/known-issues/#enable-access-on-your-pagesdev-domain) · [Kebijakan Access OTP](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/common-policies/)
3. **Origin OAuth dan unggah.** Setelah origin aktual dan penolakan Access terbukti, minta persetujuan untuk menambahkan **hanya origin HTTPS apex aktual** ke **Authorized JavaScript origins** klien web M1. Pertahankan origin lama, mode Testing, akun uji, `drive.file` dan alur pop-up. Gunakan ID publik tanpa client secret. Jika Google menolak origin atau meminta verifikasi domain di luar gate ini, hentikan. OAuth Testing dan noindex tidak melindungi aset. Sesudah persetujuan unggah, pastikan Web Analytics dan injeksi skrip hosting tidak aktif di proyek baru. Cek SHA-256 lalu unggah ZIP melalui dashboard Direct Upload. Verifikasi header serta uji ulang penolakan Access, termasuk terhadap URL JS/CSS/font hasil build. [Kebijakan OAuth](https://developers.google.com/identity/protocols/oauth2/policies) · [Konfigurasi GIS Web](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid)
4. **QC dummy aktual.** Gunakan Chrome dan Safari untuk pop-up M1, setup preset, simpan, reload/relogin, kategori kustom, K05 dan diagnostik. Periksa waktu kedaluwarsa atau putus sesi dengan menghubungkan ulang akun yang sama. Token Google hanya di memori. IndexedDB hanya menyimpan proof/pending. Storage terikat per origin, jadi buat dummy baru atau impor proof terverifikasi dari localhost. Jangan menghapus atau menimpa proof lama. Jalankan isolasi akun kedua dan pairing fisik sebagai uji terpisah dari balapan satu sesi. Gunakan runbook Connected untuk rekonsiliasi dan pemulihan. [Langkah QC dummy](PRIVATE_ALPHA_CONNECTED.md)

**Rollback.** Tahan akses penguji jika ada kegagalan dan pertahankan proteksi apex, alias dan aset. Di proyek baru, kembalikan deployment produksi ke paket terlindungi yang sudah diverifikasi atau unggah ulang placeholder setelah persetujuan. Periksa lagi URL langsung deployment lama dan baru. Pertahankan file dummy dan proof. Pencabutan sesi Access atau penghapusan origin OAuth baru dapat dilakukan setelah otorisasi, tanpa menyentuh origin M1 yang lama maupun proyek GT1.x, live atau sandbox. [Rollback Pages](https://developers.cloudflare.com/pages/configuration/rollbacks/)

## Bukti build lokal

Node 24.22.3. Typecheck, 513 tes Vitest, 56 regresi unit M1/M2, dan 7 tes packager lulus. Build produksi `dist` (14 file) dan `dist-sandbox` (12 file) identik byte demi byte dengan `92ca969`. Suite Chromium Connected lulus untuk localhost dan origin HTTPS usulan dengan respons Google tiruan. Uji HTTPS menerapkan `_headers` pada HTML dan aset, memblokir skrip inline dan fetch di luar CSP, menolak preview/HTTP/path salah sebelum OAuth, memeriksa 404, token kedaluwarsa, serta menguji write/readback, reload dan impor proof. Peringatan resolusi font Vite juga muncul pada basis sandbox. Font dan ikon lokal terlayani saat uji.

Regresi browser Chromium lulus di M2 18/18, sandbox ber-CSP 8/8 dan preview loopback 8/8.

ZIP kandidat terverifikasi ulang pada dua build dengan keluaran identik, termasuk saat variabel Vite lain diberikan. Berisi 12 file, 536.446 byte. SHA-256 `4570632a2cc0672eb9d08ddc58152e2f844ab8ce5908ebe0914ffdb35514fbef`. Artifact tidak menyertakan ZIP atau log sebagai bagian dari dist.

Cloudflare Access, ketersediaan nama, kuota akun aktual, dan OAuth di origin hosted belum diuji. Uji Safari fisik dan verifikasi Google Sheets hosted menunggu persetujuan. Data nyata, witness independen di luar pengecualian dummy, dan deployment tetap pada gate masing-masing.
