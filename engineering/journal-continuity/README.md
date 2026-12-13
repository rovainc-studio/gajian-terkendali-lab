# Prototipe buku lanjutan GT2

Branch prototype/gt2-journal-continuity berangkat dari main PR #133. Rollover dimulai di lingkungan pengujian dengan workbook fiktif. Kandidat Hosted memakai batas 1.024 mutasi per volume dan menjaga binding Layout 4 dari buku pertama.

## Perilaku yang diuji

Dua perangkat berbagi record kontrol per pendahulu dan berebut compare-and-set. Hanya pemenang yang mencatat percobaan sebelum create. Bila ACK hilang, perangkat baru membaca record dan mencari marker yang sama. Satu penerus yang cocok dapat diselesaikan. Pencarian parsial atau belum menemukan file menahan penulisan. Dua penerus atau izin yang berubah memblokir seed dan aktivasi. Seed tidak menimpa checkpoint yang sudah berbeda.

Prototipe membangun replay arsip gabungan dengan engine Layout 4 dan bukti head dari luar arsip. File penerus membawa hash checkpoint dan head pendahulu. Sesi penerus fixture menerima mutasi pertama dalam storage memori yang dipulihkan dari bukti itu. Arsip pendahulu tetap identik. Fixture tiga volume membandingkan saldo, utang, alokasi anggaran, koreksi, urutan transaksi dan arsip lengkap dengan replay satu buku. CSV lintas tiga volume memakai serializer dan proyeksi transaksi yang sama dengan aplikasi. Hasilnya identik dengan replay satu buku dan koreksi tidak menduplikasi transaksi.

## Google aktual · 12 Desember 2026 WIB

Probe lokal memakai dua sesi OAuth independen di dua tab Chrome pada mesin yang sama. Kedua sesi memeriksa akun dan satu izin pemilik dari Google. Percobaan awal membuat satu workbook fiktif, lalu berhenti karena format fields baca Sheets. Koordinator membuktikan balapan belum dimulai. Resume memverifikasi fixture yang sama kosong, dengan nol create tambahan.

Pada resume, kedua sesi membaca head kosong dan mencoba menulis ke sel yang sama dengan ID metadata unik yang sama, dalam jendela balapan yang ditentukan probe. A menerima HTTP 200 dan B menerima HTTP 400. Sel hanya memuat nilai A dan cocok dengan satu guard. Batch berikutnya diterima Google, lalu probe membuang respons sebelum klien menerima ACK. Kedua sesi membaca balik sel dan guard kedua. Tidak ada resend. Hitungan resume adalah A: 3 Drive, 3 baca, 2 batch tulis. B: 3 Drive, 3 baca, 1 batch tulis. Tidak ada panggilan pada workbook pengguna.

Untuk menjalankan ulang setelah otorisasi spesifik, siapkan GT2_CONTINUITY_OAUTH_CLIENT_ID dan GT2_CONTINUITY_OWNER_EMAIL pada lingkungan lokal, lalu jalankan Vite dengan config google-actual/vite.config.mts dan buka kedua peran di port loopback 5173. Resuming memakai hanya ID dan marker fixture yang sama jika sudah diketahui belum ada percobaan tulis. Konstruktor browser juga memverifikasi fixture kosong sebelum fase balapan. Sesi Google, ID file dan identitas peserta tidak dicatat di repo.

Probe membuktikan uniqueness metadata dan atomisitas batch satu workbook. Ia menggunakan koordinator loopback untuk menyelaraskan waktu, bukan menentukan pemenang. Bukti ini tidak menguji CAS lintas file, bootstrap record kontrol produksi, atau perangkat fisik kedua.

## Gate tinjauan implementasi produksi

1. **Fence klien lama.** Prototipe memerlukan pendahulu yang sudah dipagari, head cocok dan pending kosong. Untuk workbook lama pertama, pagar head 1.024 adalah kandidat. Buktikan eksplisit kondisi ketibaan mutasi yang bersaing dan versi lama yang masih online. Pagar byte lebih dini perlu desain tersendiri.
2. **Resolusi CAS.** Port fixture memodelkan CAS atomik untuk reservasi, percobaan dan pointer aktif. Google tidak menyediakan transaksi lintas workbook. Gunakan primitive unik yang sudah terbukti sebagai salah satu komponen. Buktikan implementasi koordinasi yang dimiliki pengguna dan berjangkar ke pendahulu, dengan semantik kondisional di store kontrol serta tanpa menambah metadata ke guard legacy. Bootstrap kontrol juga harus memilih identitas deterministik lintas perangkat. Jika provider tidak dapat memberikan properti ini, tahan rollover.
3. **Recovery create.** Tindakan setelah status ambiguous harus memakai bukti positif dari marker, atau prosedur operator dengan bukti bahwa upaya lama definitif tidak berjalan. Keadaan kosong tidak memberi izin membuat ulang. Jalur manual ini perlu ditinjau sebelum mengotomasi akses provider.
4. **Tumbuh dan rollback.** Replay prototipe sengaja memeriksa ulang arsip penuh pada batas setiap volume sebagai oracle. Batas arsip dan engine awal masih berlaku untuk replika logis ini. Untuk produksi diperlukan model pembuktian checkpoint portabel dan append volume aktif yang tidak memutar ulang seluruh histori tiap buka. Klien lama tetap pembaca induk setelah rollover. Rollback setelah commit pada penerus perlu pembaca yang memahami rantai atau prosedur baca/pemulihan yang menghormati fence.
5. **OAuth.** Uji fixture proyek baru sengaja memberi akses file yang sama dan menghilangkan metadata PROJECT. Klien lama menolak dengan GT2-GUARD dan tidak menulis apa pun. Google mendokumentasikan visibilitas metadata hanya untuk proyek pembuat. Klien Production terpisah memerlukan jalur kompatibilitas yang menjaga proof lama sebelum tes aktual baca-saja, tanpa memperluas OAuth scope atau mengubah workbook lama.

Rujukan [buka ulang PR #124](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7642601690), [head 1.024 PR #125](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7644827247), [rilis aktif PR #132](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7651626962), [basis PR #133](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/133), dan [metadata Google Sheets](https://developers.google.com/workspace/sheets/api/guides/metadata).


## Pengikatan workbook fisik

Verifikator arsip menerima pointer handoff aktif dari sumber tepercaya secara terpisah dari data arsip. Pointer mencocokkan seal pendahulu, marker dan ID file penerus bagi setiap volume. Fixture menolak ID penerus yang ditukar, pointer terbalik, dan rantai pointer yang tidak lengkap. Pointer produksi masih memerlukan penyimpanan kontrol yang dapat ditemukan secara independen dengan lock lintas workbook dan fence klien lama yang terbukti. Pengujian sebelumnya pada metadata satu workbook tidak mencakup gate ini.

## Kontrol dan rollback fixture

Kontrol menggunakan tiga slot create-only per ordinal di workbook kontrol yang ID-nya dipasangkan secara independen ke jurnal. Konflik slot atau ACK ambigu tidak memberi izin create baru. Fence induk harus permanen. Tahap ini menguji kontrak transport dengan fixture; enrollment, fence legacy, dan transport Sheets lintas workbook masih perlu verifikasi aktual.

Pembaca rollback memakai witness head dan daftar pointer dari sumber tepercaya, memeriksa seluruh rantai, dan berhenti jika tail/pending belum jelas. Ia hanya mengembalikan proyeksi dan arsip baca-saja. Rollback aplikasi aktif ke pembaca Layout 4 lama tetap tidak dapat menampilkan isi penerus.

## Probe lintas workbook di loopback

Gunakan client Testing localhost dan akun fiktif yang sudah terikat seperti di atas. Untuk satu setup yang disetujui, isi GT2_CONTINUITY_CROSS_WRITE=1 dan GT2_CONTINUITY_SETUP_LOCK dengan path ledger percobaan lokal baru. Buka role A. Probe membatasi upaya setup ke tiga Drive create dan dua batch seed. Claim disimpan sebelum POST. Bila setup gagal atau ACK hilang, periksa marker di ledger dan jangan hapus ledger untuk mengulang.

Setelah setup PASS, simpan output JSON hanya secara lokal. Hentikan server, kosongkan GT2_CONTINUITY_SETUP_LOCK dan gunakan JSON tersebut sebagai GT2_CONTINUITY_CROSS_FIXTURE. Jalankan ulang dan buka role A serta B dalam sesi OAuth independen. Total plafon setup dan balapan: 117 Drive, 58 baca Sheets, 8 batch tulis, dengan jeda 1,25 detik per profil dan jendela maksimum 20 menit per tahap. Sesi balapan tidak membuat file. Probe memverifikasi akun, kepemilikan privat, marker, tiga ID fisik, receipt induk dan seed anak. Hanya workbook kontrol yang dapat ditulis saat balapan. Kedua sesi harus membaca pointer penerus yang sama; hanya satu sesi boleh melewati izin percobaan.

Pendahulu dan penerus berisi receipt fixture. Probe ini memeriksa transport dan urutan lintas tiga file tanpa memutasi arsip induk. Fence klien legacy aktual dan Drive create penerus setelah rollover masih merupakan gate produksi terpisah.

## Hasil Google lintas workbook · 13 Desember 2026 WIB

Satu setup membuat tiga workbook fiktif privat. Setup dilanjutkan dari marker yang dicatat, tanpa Drive create tambahan. Kedua sesi Chrome mengotorisasi akun uji secara independen dan memverifikasi kepemilikan, tiga identitas fisik serta receipt induk/penerus. Klien A mencatat 22 Drive dan 10 baca Sheets, tanpa batch tulis. Klien B mencatat 36 Drive, 17 baca Sheets dan 3 batch tulis, semuanya pada workbook kontrol. B memperoleh satu izin percobaan. ACK untuk slot aktif sengaja dibuang setelah Google mengonfirmasi batch. Kedua klien membaca pointer aktif yang sama, dengan nol pengiriman ulang. Dua sesi berada pada satu mesin. Tidak ada ID file atau token di catatan ini.

Tes lokal tambahan memakai transport Hosted dengan batas 1.024. Klien lama menolak mutasi ke-1.025 sebelum membuat pending atau mengirim batch. Induk tetap byte-identik, dan pembaca rollback memasukkan mutasi pertama penerus tanpa ID ganda, dengan selisih rekonsiliasi Rp0. Pengujian baru tidak mengubah batas atau schema Hosted.

Fixture awal membuktikan izin create tunggal, penguncian dan pemulihan pointer Google pada workbook fiktif yang dipersiapkan sebelumnya. Jalur Hosted memakai bukti itu untuk primitive kontrol dan menjalankan pengujian terpisah untuk bukti yang masih kurang.


## Rollover Hosted dan pemulihan aktual

Acceptance memakai workbook kapasitas fiktif PR #125 yang sudah terverifikasi pada versi 1.024. Pengawas loopback memanggil `hostedConnection().open()` beserta transport dan engine produksi Hosted. Override marker fixture tersedia hanya pada build loopback, akun yang terikat, dan port 5173. Pembuatan buku induk baru diblokir dalam pengujian ini.

Bootstrap menautkan tiga slot rentang bernama pada buku terminal tanpa mengubah isi sel atau guard Layout 4. Google menerima slot pertama. Pengawas menahan proses karena bentuk respons Google menghilangkan koordinat bernilai nol. Setelah verifikasi dinormalisasi, kelanjutan menambah dua slot dan satu workbook kontrol privat. Induk tetap versi 1.024 dengan selisih Rp0. Percobaan awal memakai 17 Drive, 74 baca Sheets, dan satu batch bootstrap. Kelanjutan memakai 24 Drive, 11 baca Sheets, dua batch bootstrap, dan satu Drive create.

Uji penerus menggunakan buku kontrol yang sama. Pengawas mencatat satu Drive create penerus dan lima batch sebelum izin Google berakhir. Pembukaan ulang, dengan Drive create dan seluruh batch tulis diblokir, menemukan penerus pada versi 1.025 dan tepat satu transaksi fiktif Rp1. Pagar klien lama menolak mutasi tambahan pada induk. Rekonsiliasi Rp0 dan CSV memuat 1.021 baris transaksi. Run yang sempat terputus memakai 104 Drive dan 103 baca Sheets. Pemeriksaan ulang memakai 55 Drive, 88 baca Sheets, nol tulis dan nol create.

Buka ulang memakai pointer aktif, seed terikat pada seal pendahulu, guard PROJECT per mutasi volume, dan replay yang memeriksa checkpoint setiap batas buku. Setiap volume menyimpan delta. Format buku induk dan data lama tetap kompatibel. Mode pemulihan Hosted `?mode=pemulihan-baca-saja` menahan penulisan dan berhenti jika rangkaian atau pending belum terverifikasi. Setelah mutasi tercatat pada penerus, rollback ke build lama hanya menyajikan jurnal induk. Gunakan pembaca pemulihan yang memahami rantai untuk menjaga akses ke histori lengkap.

Batas arsip Layout 4 adalah 48 MB dan 29.999 versi jurnal. Setiap volume menampung 1.024 mutasi. Untuk membatasi pemakaian API saat membuka histori, guard penerus menyimpan ukuran respons baris. Halaman Sheets dibagi menurut ukuran dengan batas 800 KB dan setiap ukuran diperiksa dari isi baris saat dibaca. Guard fixture lama tanpa ukuran tetap bisa dibaca dengan alokasi konservatif. Pembukaan dari perangkat baru tetap memutar ulang histori. Kapasitas penuh beberapa volume masih harus diverifikasi terhadap plafon penyedia dan waktu buka.
Setelah reconnect, dua tab Chrome pada satu mesin mengotorisasi akun uji dalam dua sesi Google terpisah. Pengawas membarengkan percobaan simpan pada kedua sesi. Klien lama tetap di versi 1.024, tanpa batch tulis, pending, atau create, dengan 7 Drive dan 4 baca Sheets. Klien penerus menyimpan satu koreksi ke versi 1.026, membaca histori lintas volume dan merekonsiliasi Rp0. CSV tetap 1.021 baris transaksi. Klien penerus memakai 76 Drive, 96 baca Sheets, satu batch tulis dan nol create. Balapan ini tidak memakai dua perangkat fisik.

Pemulihan Hosted baca-saja membuka versi 1.026, memverifikasi histori segmen dan mengekspor 1.021 baris transaksi dengan rekonsiliasi Rp0. Percobaan tulis ditolak sebelum membuat pending. Run memakai 60 Drive, 89 baca Sheets, nol batch tulis dan nol create. Cakupan aktual adalah satu rollover produksi. Saldo, utang, anggaran, koreksi dan CSV tiga volume tetap dibandingkan pada tes sintetis dengan oracle replay satu jurnal.

Preflight harus mematok PR #135 sebagai predecessor saat ini dan memverifikasi PR #132, PR #131 dan seluruh artefak lama yang dipertahankan, termasuk rollback PR #124. [Postflight PR #135](https://github.com/rovainc-studio/gajian-terkendali-lab/actions/runs/49005210542) · [Build terverifikasi PR #135](https://github.com/rovainc-studio/gajian-terkendali-lab/actions/runs/49003353145)


### Pemulihan jika deployment dikembalikan ke PR lama

Pertahankan snapshot kode kandidat yang sudah terverifikasi. Pada perangkat pemilik, siapkan Node 24 dan dependensi dari lockfile pada checkout snapshot itu. Jalankan server recovery loopback dengan GT2_HOSTED_RECOVERY_ARM=1 serta GT_ALPHA_GOOGLE_CLIENT_ID dari catatan infrastruktur untuk Client ID yang aktif. Jalankan `npx vite --config engineering/journal-continuity/hosted-actual/vite.config.mts` dan buka `http://localhost:5173/`. Recovery memakai OAuth yang sama, discovery normal Hosted dan mode yang memblokir batch tulis dan Drive create. Pemilik memilih akun Google yang memegang workbook. Setelah jurnal terverifikasi, pemilik dapat menyimpan arsip JSON dan CSV ke perangkatnya. Jalur ini tidak memakai deployment Cloudflare yang aktif. Hentikan server loopback setelah ekspor.

Penerus memeriksa ulang anchor bootstrap, kepemilikan workbook kontrol dan pointer aktif sebelum simpan serta sebelum pengiriman ulang batch. Hilangnya kontrol menahan penulisan. Pemulihan yang menemukan kontrol aktif tanpa penerus akan menampilkan buku induk jika pencarian lengkap dan tidak ada percobaan ambigu.
Revalidasi Hosted berikutnya pada Google menautkan kembali kontrol sebelum mencatat satu utang fiktif pada versi 1.027. Guard ukuran tersimpan dan isi baris cocok saat dibaca ulang. Selisih Rp0 dan CSV tetap memuat 1.021 baris transaksi. Pengawas mencatat 100 Drive, 106 baca Sheets, satu batch tulis dan nol create. Sesudah itu pemeriksaan pointer dibundel menjadi satu pembacaan kontrol. Saat ada beberapa penerus, head terminal dan kepemilikan tiap volume yang sudah ditutup ikut diverifikasi lagi. Uji aktual masih mencakup satu rollover fisik. Buka ulang pada panjang dan ukuran arsip maksimal belum diukur.

### Gate pemulihan dan QC lanjutan

Pada baseline PR #135 dan kandidat awal, wrapper Ringkasan memiliki margin atas 16 px yang menggeser KPI relatif terhadap panel Catat. Menghapus margin itu hanya pada layout Ringkasan desktop yang dapat ditulis menyelaraskan kedua panel. Hosted Product QC Chromium lulus pada sembilan kombinasi ukuran dan tema, termasuk desktop terang dan gelap, dengan assertion dan ambang yang sama.

Halaman pemulihan loopback berjalan terpisah dari Cloudflare. Login Google menggunakan akun uji yang terikat dan memakai fixture privat yang sama. Pembaca Hosted memverifikasi head 1.027, kepemilikan, pointer, dan selisih Rp0. Unduhan arsip berisi 1.027 mutasi berurutan serta 1.028 guard, dan CSV berisi 1.021 baris transaksi. Transport pemulihan menolak semua mutasi dan Drive create.
