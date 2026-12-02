# GT2 Connected v0.5.0 · Kandidat HTTPS privat

Basis `ddda0f6`. Kandidat hanya aktif di root **https://gt2-native-alpha.pages.dev/**. Gunakan proyek Pages Free dan Cloudflare Access yang sudah ada. Pemilik telah melaporkan diagnostik Google aktual **5/5** di localhost, ledger **32/63**, dan rekonsiliasi **Rp0**. Pengujian hosted dan unggah masih menunggu izin terpisah. [Bukti pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/39#issuecomment-7334032474) · [Otorisasi kandidat](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/39#issuecomment-7334200994)

## Paket yang direview

`gt2-connected-v0.5.0.zip` berisi **12 berkas**, **586.851 byte**. SHA-256 **`4575695175ed3c9b54e3460ef675c7272a4803a75503e4f3f6ed7fd2202c349c`**. Hanya ZIP ini yang diunggah. Manifest dan checksum disimpan terpisah. [Manifest per berkas](v050-https-evidence/gt2-connected-v0.5.0.manifest.txt) · [Checksum ZIP](v050-https-evidence/gt2-connected-v0.5.0.sha256)

### Buat ulang dan verifikasi di Windows

Dengan Node 24 dan Python 3.12, jalankan PowerShell dari commit kandidat di draft PR. Perintah mengambil **ID publik** M1 yang sudah tercatat dan memakai origin yang telah diotorisasi. [Referensi OAuth M1](INFRASTRUCTURE.md#oauth-client-configuration)

```powershell
npm ci
$env:GT_ALPHA_ORIGIN = 'https://gt2-native-alpha.pages.dev'
$env:GT_ALPHA_GOOGLE_CLIENT_ID = ((Get-Content docs/INFRASTRUCTURE.md |
  Where-Object { $_.Trim() -match '^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$' } |
  Select-Object -First 1).Trim())
npm run build:v050-https
py -3 scripts/package-v050-https.py "$env:TEMP/gt2-v050"
Get-FileHash -Algorithm SHA256 "$env:TEMP/gt2-v050/gt2-connected-v0.5.0.zip"
```

Di Linux atau macOS, gunakan `npm ci` lalu `GT_ALPHA_ORIGIN=https://gt2-native-alpha.pages.dev GT_ALPHA_GOOGLE_CLIENT_ID="$(awk '/^[0-9][0-9]*-.*\.apps\.googleusercontent\.com$/ { print; exit }' docs/INFRASTRUCTURE.md)" npm run build:v050-https`. Jalankan `python3 scripts/package-v050-https.py /tmp/gt2-v050` dan cocokkan SHA-256.

Packager menetapkan LF pada entry, 404, header, SVG, dan lisensi setelah membandingkan teks dengan template/sumber yang disetujui. JS, CSS, dan font disalin persis. Layout ZIP memakai jalur relatif, urutan dan timestamp tetap. Build dari salinan checkout CRLF menghasilkan ZIP, manifest dan checksum identik. Fixture CRCRLF lulus tes packager. Windows fisik belum diuji.

## Satu sesi rollout setelah izin unggah

1. **Sebelum upload.** Di proyek yang sama, catat deployment produksi v0.4.0 untuk rollback. Cocokkan SHA-256 ZIP. Gunakan **Direct Upload** pada proyek yang ada. Periksa bahwa Access membatasi apex dan alias preview/hash kepada penguji serta Web Analytics atau injeksi skrip hosting tidak aktif. Tahan unggah bila pemeriksaan ini gagal.
2. **Periksa proteksi dulu.** Dalam jendela privat tanpa sesi Access, buka apex, alias baru, serta URL JS, CSS, font, dan SVG dari manifest di kedua host. Semua harus meminta Access atau menolak akses. Dengan sesi penguji, cek header pada response HTML dan aset terhadap `_headers` paket. Cocokkan file yang disajikan dengan SHA-256 manifest. `_headers` adalah konfigurasi Pages, sedangkan `index.html` diverifikasi lewat URL root. Alias boleh menyajikan aset untuk penguji yang lolos Access, namun UI tetap tidak aktif di alias.
3. **Satu tes hosted dengan akun uji.** Di Safari fisik, buka root HTTPS dan login akun M1 yang sama. Buat dummy layout 3 baru atau impor bukti terverifikasi yang dipindahkan secara privat dari localhost. IndexedDB terikat origin. Proof lokal baru tersedia di HTTPS melalui impor. Uji satu simpan, reload, buka ulang, dan baca balik dengan rekonsiliasi Rp0. Gunakan satu sesi akun kedua untuk memastikan proof/file ditolak. Pasangkan perangkat fisik kedua dengan proof pemilik lalu uji perubahan bersamaan. Perubahan usang atau konflik harus ditahan sampai baca ulang dan tinjauan selesai. Simpan hasil pass/gagal tanpa token, email, atau ID file.

**Rollback.** Jika proteksi atau baca balik gagal, hentikan uji dan gunakan **Rollback to this deployment** untuk deployment produksi v0.4.0 yang dicatat di proyek tersebut. Periksa ulang proteksi apex, alias/direct URL dari deployment gagal, dan aset v0.4.0. File layout 3 dan proof tetap terpisah dari layout 2. Cadangan v0.4.0 terdokumentasi jika diperlukan dan diotorisasi. [Runbook lama](PRIVATE_ALPHA_CONNECTED_ONLINE.md#bukti-build-lokal) · [Rollback Pages](https://developers.cloudflare.com/pages/configuration/rollbacks/)

## Verifikasi kandidat

- Typecheck, 536 unit test, 8 tes packager v0.5.0 dan 7 tes packager v0.4.0 lulus. Regresi browser Chromium M2, Native, Sandbox, layout 2 dan v0.5.0 lokal lulus.
- Chromium menguji isi ZIP pada HTTPS simulasi dengan Google tiruan. Origin/alias/path lain gagal sebelum OAuth atau akses IndexedDB. CSP memblokir skrip inline dan tujuan koneksi lain. Header, aset dan 404 terverifikasi. Uji mencakup pairing eksplisit localhost → HTTPS, proof usang ditolak, isolasi layout 2, retry pending setelah reload, baca balik dan pemulihan baca saja. Tampilan lulus axe pada 390, 820 dan 1.440 px.
- Tiga build lama `dist`, `dist-sandbox` dan `dist-alpha` identik byte per byte terhadap `ddda0f6` dengan konfigurasi sintetis yang sama. Deployment aktual, Access hosted, Safari fisik, akun kedua dan konflik antardua perangkat fisik masih menunggu sesi di atas.
