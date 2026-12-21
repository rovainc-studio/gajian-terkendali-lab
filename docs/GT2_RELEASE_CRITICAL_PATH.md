# GT2 · Checkpoint kesiapan rilis

## Sprint 05 Paket A+B · 20 Desember 2026

- **Bukti GitHub.** [PR #146](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/146) mengintegrasikan aplikasi `598246df172a60e085ca207d2f8036246865aee4` pada `c12bb0c` tanggal 20 Desember WIB. Git diff kedua tree kosong. [Paket A](GT2_SPRINT_05_PERFORMANCE_UX.md) dan [identitas A2](GT2_SPRINT_05_BRAND_IDENTITY.md) merekam tahap pra-merge.
- **Laporan owner.** Rilis 20 Desember 2026, deployment `454fe4e7-752c-4e2e-bf11-b5658fd49c1a`. ID deployment dan postflight ini belum ditemukan dalam bukti rilis yang diperiksa. Tanggal merge tidak membuktikan upload. Periksa Pages → gt2-customer-alpha → Deployments → Production, waktu, hash aset dan hasil postflight. Catat perbedaan dan hentikan proses bila target tidak cocok.
- **Kandidat sebelumnya.** Sprint 04 `3eb98a39-0936-48dc-b57e-c2c9144687b8` dari `66bbaa3` memiliki bukti di bawah. Konfirmasi ketersediaan dan kompatibilitas sebelum meminta otorisasi rollback. [Prosedur](owner/RECOVERY_AND_ROLLBACK.md).
- Semua bagian berikut adalah arsip pada tanggal masing-masing. Status aktif dan target lama hanya berlaku dalam konteks catatan itu.

## GT2 Sprint 04 · Feature Freeze

Customer Alpha aktif pada deployment `3eb98a39-0936-48dc-b57e-c2c9144687b8` dari `66bbaa3dc8cf52fb615aac6cef9d6b3caf90db55`, 17 Desember 2026 pukul 20.51 WIB. PR #143 masuk `main` pada `ec4e7ee` dengan `[CF-Pages-Skip]`. Satu Direct Upload Production memakai ZIP terverifikasi tanpa rebuild atau perubahan konfigurasi. Biaya tambahan Rp0. [PR #143](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/143)

- ZIP `gt2-66bbaa3.zip` SHA-256 `34f184c20c520098e398ecf83a151437b7c9ed14804ccb9d7763710d3bad2d27`. Manifest `3f8b2e284a255fb7e041762357051830bbba1de569a814cc844d618d132b10e6`. Seluruh 10 file cocok. Worker, routes, headers, penamaan aset serta paket atribusi tetap mengikuti rollback.
- Preflight membuktikan byte baseline, binding Production `GT2_AUTH_DB` dan `GT2_ADMISSION`, flag `fetch_redirect_error` dan **Fail closed**. Dashboard menunjukkan 9 dari 100.000 request Workers akun Free terpakai pada hari itu.
- Postflight lulus untuk hash HTML dan empat aset dengan `no-store`, state anonim 200 (`authenticated:false`), POST issuer tanpa token 401, dan sentinel webhook `test_event`. Alias aktif, rollback, Connected Alpha privat dan operator withdrawal diarahkan ke Access. Chromium juga membuka layar aktivasi dan bantuan dengan sesi anonim.
- File atribusi di kedua paket byte-identik. Saat postflight, tautan atribusi pada apex mengarah ke Access. Owner kemudian melaporkan atribusi PASS. [Status bukti handoff](GT2_COMMERCIAL_RELEASE_READINESS.md#bukti-yang-tersedia) Pemeriksaan prod menggunakan GET dan probe tanpa order atau lisensi aktual.
- Rollback utama `0f50b8d6-aaf7-4329-81f7-750918fda18b` pada `a62aa3a`. Paket recovery kompatibel `159b235` tetap tersedia. [Runbook rollback](owner/RECOVERY_AND_ROLLBACK.md#rollback-pages)

**Feature Freeze berlaku sejak postflight lulus.** Pertahankan desain, onboarding, sinkronisasi, CSV, akses, fulfillment, dan integritas jurnal. Prioritas berikutnya adalah kesiapan penawaran dan acceptance satu pembeli baru untuk peluncuran terbatas. [Checklist keputusan](GT2_FINAL_LAUNCH_CHECKLIST.md) · [Commercial Release Readiness Report](GT2_COMMERCIAL_RELEASE_READINESS.md)

## GT2 Sprint 03 · Customer Onboarding & Help

Customer Alpha aktif pada deployment `0f50b8d6-aaf7-4329-81f7-750918fda18b` dari aplikasi `a62aa3a`, 17 Desember 2026 pukul 20.06 WIB. PR #141 head `a931f7a` masuk `main` pada `37e8d3a` dengan `[CF-Pages-Skip]`. Owner meluluskan QC Safari iPhone. Cloudflare menerima semua 10 file pada satu Direct Upload Production dengan biaya tambahan Rp0. [PR #141](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/141)

- SHA-256 ZIP `64a2fa3a0db2108999bc99f4f8846bb850200214bae2743de3965e089b34b084`. Manifest `a87157d6f728e05a8811128b5a9371c0d5189ea066120dd6c4dd3f73bea1383b`. Paket mempertahankan path publik, Worker, headers, dan routes produksi.
- HTML dan empat aset produksi cocok dengan ZIP dan memakai `no-store`. State anonim HTTP 200 dengan `authenticated:false`. Issuer anonim HTTP 401. Alias baru, alias predecessor, dan Connected Alpha privat dialihkan ke Access. Pemeriksaan selesai tanpa checkout, login, atau perubahan data.
- Rollback utama `ec857ad8-3297-4fce-a381-5c42bcae576d` pada `02440a3`. Paket recovery kompatibel `159b235` tetap tersedia. [Checksum dan guardrail jurnal](GT2_SPRINT_02_JOURNAL_COMPATIBILITY.md#rilis-produksi--16-desember-2026)

## GT2 Early Access · Baseline operasional

Pada 15 Desember 2026 WIB, Customer Alpha menjalankan `a20884a984e6244ecf677efe478e451fb9308c45` pada Pages deployment `be109284-97f5-4c34-8e64-62b49c4dc67b`. Head awal review release PR #136 adalah `001fd68a4c7866a5fd13f21481146cb8d7c2e558` dengan base `d5ddd0845563d6800c0afe102fa14262cee9298c`. Cloudflare readback mengonfirmasi proyek Direct Upload dan deployment aktif tersebut. Workflow upload GitHub memerlukan dispatch manual. Gunakan prefix `[CF-Pages-Skip]` pada commit merge dan pertahankan target produksi. [PR #136](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/136) · [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) · [Skip build Pages](https://developers.cloudflare.com/pages/get-started/git-integration/#skipping-a-build)

**Bukti aktual.** Baseline `dd4159b8` lulus dari checkout voucher Rp0 hingga dashboard dengan penerbitan manual. Order acceptance otomatis terpisah menghasilkan masing-masing satu payment proof, penerbitan dan email, serta entitlement `paid`. Owner mengonfirmasi aktivasi sampai onboarding di iPhone. Customer access tanpa OTP Cloudflare telah lulus. Trigger operasional merchant berjalan setiap 10 menit sejak cutoff 21.32.13 WIB dan eksekusi terjadwal pertama selesai dalam 1,568 detik. Preview template dikirim ke merchant dengan SPF, DKIM, dan DMARC lulus. [Acceptance manual](GT2_COMMERCIAL_AUTH_SESSION.md#gt2-commercial-acceptance-pass) · [Acceptance fulfillment](GT2_LYNK_APPS_SCRIPT_FULFILLMENT.md)

**Pemeriksaan release.** Final delta review memeriksa autentikasi issuer, DKIM dan pengikatan TRX dengan email pembeli, query proof dan penerbitan idempoten, cutoff, reservasi delivery, Gmail readonly, expiry 24 jam, dan pemakaian ulang identitas Drive. Typecheck dan 43 tes terfokus dijalankan kembali. Bukti build komersial dan smoke Worker berasal dari artefak deployment `a20884a`. Tidak ada checkout tambahan pada closure ini.

**Operasional berbatas.** Early Access mempertahankan feature freeze, tanpa seat Access pembeli dan dengan biaya tambahan Rp0. Owner menerima sementara batas logout 240 permintaan per hari dan potensi habisnya kuota Free bersama. Catat sebagai backlog waktu verifikasi Google aktual di iPhone, penempatan email pembeli setelah perubahan template, serta pemantauan antrean yang tertahan atau melebihi jendela otomatis. Placement inbox bergantung pada filter penerima. Penjualan umum berskala luas berada di luar baseline ini. [Panduan pembeli](GT2_EARLY_ACCESS_BUYER.md)

**Fallback.** Setel `GT2_FULFILLMENT_ENABLED=false`, pertahankan mode acceptance nonaktif, lalu hentikan trigger sebelum pemulihan. Untuk status delivery `reserved`, cek riwayat kirim, payment proof dan entitlement sebelum memakai issuer operator dan resend ke email yang direkonsiliasi di Lynk. Rollback Pages yang disimpan adalah `497f5276-50ed-42f9-bd92-462102ae7666` pada `dd4159b8`. Pertahankan D1, workbook, dan proteksi Access saat pemulihan. Lakukan rollback hanya dengan otorisasi operasional yang berlaku. [Runbook penghentian dan fallback](GT2_LYNK_APPS_SCRIPT_FULFILLMENT.md#penghentian-dan-fallback-manual)

## Riwayat checkpoint Hosted Connected privat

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
