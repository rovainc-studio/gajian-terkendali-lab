# GT2 · Checkpoint kesiapan rilis

Mengikuti [arahan terbaru Issue #41](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7655948309). Basis d41d3f8034c0ac036f5c60a4433c1aa0108e0b04. Deployment privat terakhir yang terverifikasi berasal dari [PR #132](https://github.com/rovainc-studio/gajian-terkendali-lab/actions/runs/48974359762). PR #134 tetap draft terpisah.

## P0 · OAuth dan aktivasi pembeli

Proyek aktif rovainc-gt-lab kembali diperiksa di konsol. Audience masih External / Testing, Publish app dinonaktifkan dan Google meminta Branding dilengkapi. Beranda, kebijakan privasi dan ketentuan kosong. Domain yang tercatat mencakup origin GT2 privat. Proyek kandidat terpisah mengembalikan nol workbook pada dua GET Drive dengan drive.file, sehingga tahap pembacaan metadata tidak tercapai. Pertahankan proyek dan Client ID aktif. Metadata PROJECT hanya terlihat dari Google Cloud project yang membuatnya. Simpan bukti lama dan lakukan uji baca-saja pada kandidat konfigurasi yang disetujui sebelum mengubah rute pengguna. Pisahkan pengujian mendatang dari tier produksi sesuai kebijakan Google, tanpa menukar identitas klien aktif. [Syarat Google](https://support.google.com/cloud/answer/13464321) · [Metadata Google Sheets](https://developers.google.com/workspace/sheets/api/guides/metadata) · [Pemisahan tier Google OAuth](https://developers.google.com/identity/protocols/oauth2/policies#use-separate-projects-for-testing-and-production)

Tiga halaman informasi publik sudah tersedia. Search Console memverifikasi host informasi. Google Auth Platform menuntut domain induk pekerja Cloudflare untuk URL tersebut. Simpan hanya setelah rute verifikasi domain yang diminta bisa dibuktikan. Penerimaan entri Authorized domains atau keterangan Testing tidak wajib verifikasi belum merupakan persetujuan merek. [Beranda informasi](https://gt2-informasi.shadramul.workers.dev/)

Arah akses tanpa daftar email manual adalah Access Allow berbasis grup pelanggan dari penyedia identitas yang mendukung group claims, dengan pembelian atau undangan mengatur keanggotaan dan revokasi. Identitas Google workbook harus dicocokkan dengan identitas Access sebelum discovery. Mengubah OAuth menjadi Production saja tidak melakukan keduanya. Belum ada bukti grup pelanggan tersinkron Rp0, pengikatan dua identitas pada build aktif, atau onboarding aktual tanpa allowlist. Pertahankan Access saat ini dan gate uji pemilik/pembanding sebelum mengubah akses. [Kebijakan Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/)

## P1 · Jalur kritis

Baseline PR #132 tetap 6,64 detik untuk warm reconnect dan 4,38 detik untuk simpan. Pada warm reconnect dengan satu segmen, baca head yang wajib juga mengautentikasi isi segmen, checkpoint dan guard. Gunakan isi tersebut setelah pemeriksaan ulang owner dan revisi perangkat. Ini menghemat 3 GET Drive dan 1 baca Sheets dibanding membuka ulang segmen pertama. Pending tetap menahan pemuatan histori dan jurnal multi-segmen tetap memakai pembacaan bertahap. Tes fixture membuktikan hasil terverifikasi dan hitungan request. Belum ada angka waktu Google aktual untuk kandidat ini.

Simpan tetap memakai validasi sebelum POST, pengecekan bahwa target tunggal dan privat, satu batch atomik dan baca balik untuk mengonfirmasi. Ukur ulang hanya kandidat yang mengubah jalur ini. Target 1–3 detik masih terbuka, sehingga mengurangi pengaman semata untuk mengejar target tidak layak. [Baseline dan rilis PR #132](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7651626962)

## P2 · Pemulihan sesi

QC pemilik menyatakan grant Drive biasanya diingat dan pemilih akun sering dilewati. Refresh membuang token akses dalam memori. Reconnect yang aktif meminta token baru melalui tindakan pengguna dengan prompt kosong untuk akun yang dikenal. Browser GIS mendokumentasikan alur token yang dimulai dengan tindakan pengguna. Menyimpan bearer token ke penyimpanan browser atau sekadar mengotomasi popup saat refresh tidak memberikan pemulihan aman dan andal. Artefak sesi server sudah ada, tetapi publikasi bergantung pada konfigurasi privat Worker, basis data, kunci, verifikasi identitas dan gate provider yang terpisah. Pertahankan satu klik dan jangan menahan milestone pada sesi otomatis. [Alur token GIS](https://developers.google.com/identity/oauth2/web/guides/use-token-model) · [Gate jalur sesi](GT2_HOSTED_CONNECTED_FINAL_ACCEPTANCE.md)

## Bukti aktual kandidat

Satu sampel localhost pada kode runtime bd1bf9f, dengan akun dan fingerprint workbook fiktif PR #124 yang sama seperti pengukuran PR #132. Pada head 11, buka hangat sampai histori terverifikasi 4,417 detik, 5 GET Drive dan 2 baca Sheets. Total termasuk pembukaan pertama 14 Drive, 7 baca Sheets dan nol tulis. Baseline terdahulu 6,64 detik berasal dari pengukuran lokal terdahulu, jadi perbandingan waktu bersifat indikatif. Jalur simpan tidak berubah dan tidak ditulis ulang demi pengukuran.

Branding pada proyek aktif sekarang tersimpan dengan tiga tautan resmi. Utamakan verifikasi kepemilikan pada domain yang diminta Google sebelum perubahan status Audience. Client ID dan scope aktif tetap.
