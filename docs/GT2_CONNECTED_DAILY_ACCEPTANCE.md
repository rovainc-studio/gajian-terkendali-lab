# Connected Daily Alpha

Kandidat loopback ini memakai formulir GT2 Daily, Layout 4, transport REST proof, dan checkpoint IndexedDB opt-in. Sesi default menggunakan fixture Drive dan Sheets dari proses Vite lokal. Reopen memilih ulang workbook dan mengautentikasi sesi lagi. Pada mode aktual, OAuth M1 meminta hanya `drive.file` dan token tinggal di memori halaman.

## Menjalankan kandidat fixture

```sh
npm exec vite -- build --config vite.layout4-connected.config.ts
npm exec vite -- preview --config vite.layout4-connected.config.ts
```

Buka `http://localhost:5173` dan pilih **Siapkan koneksi**. Profil pertama dapat membuat satu workbook fixture pada proses itu. Untuk membuka workbook di profil lain, pindahkan identitas workbook secara privat dan ambil bukti head dari sumber tepercaya yang terpisah. Konfirmasi sumber dan versi bukti sebelum pairing atau membuka checkpoint. Konfirmasi diulang jika identitas atau isi bukti berubah. **Pasangkan dengan bukti** membuat checkpoint baru. **Buka checkpoint tersimpan** memerlukan opt-in dan checkpoint sebelumnya. Hentikan proses preview untuk mengakhiri workbook fixture. [Batas kit dan keputusan Private Beta](GT2_CONNECTED_DAILY_BETA_GATE.md)

Checkpoint menyimpan head terakhir dan batch pending jika ada. Saat buka ulang dengan pending, gunakan bukti head terakhir sebelum batch. **Periksa ulang simpan** menerima hasil bila provider sudah menyimpan kandidat persis. Jika head lama masih terverifikasi, engine menghitung ulang kandidat persis sebelum mengirim. Jika bukti basi, workbook berbeda, atau checkpoint hilang, UI memblokir penggunaan sesi. Izin owner-only diperiksa kembali sebelum setiap batch transaksi dan pada ekspor. Bila checkpoint hilang, pasangkan ulang hanya dengan bukti head terkini yang berasal dari sumber tepercaya. Jangan mengganti bukti dengan salinan dari workbook yang meragukan atau mereset pending untuk memaksa simpan. Hash dan IndexedDB tidak membuktikan freshness independen. Guard melindungi balapan klien kooperatif. Edit manual, klien nonkooperatif, dan perubahan izin di antara pemeriksaan tidak tercakup.

```sh
GT_BROWSER_TOOLS=/path/to/browser-tools node tests/layout4-connected-browser.mjs
```

Tes browser membutuhkan Chromium, `playwright-core`, dan `@axe-core/playwright`. Jalankan saat port 5173 kosong. Pengujian lokal memakai fixture. [Bukti provider terdahulu](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7370279138)

## Satu keputusan pemilik untuk acceptance aktual

Acceptance membutuhkan **satu workbook fiktif baru** di My Drive. Workbook proof sebelumnya dan workbook lain tidak boleh dipakai. Sebelum memulai, pastikan proyek M1 masih memiliki Drive API dan Sheets API aktif, origin `http://localhost:5173` dan scope `drive.file`, serta bukti biaya Rp0 tanpa perubahan billing. Gunakan dua profil browser independen pada satu mesin dan satu akun uji pemilik. Seluruh run berbagi plafon **60 menit, 64 mutasi berhasil, 240 baca Sheets, 90 tulis Sheets, 30 panggilan Drive**, serta maksimum 55 upaya gabungan per 60 detik. Hitungan termasuk provisioning, upaya ditolak dan retry. Persetujuan proof sebelumnya sudah terpakai.

Jika pemilik menyetujui, kirim baris berikut sebagai seluruh isi satu komentar baru pada Issue #41.

```text
GT2_CONNECTED_DAILY_ONE_RUN: one new fictional owner-only My Drive workbook, M1 drive.file, two profiles, 64 mutations, 60 minutes, Sheets 240 reads/90 writes, Drive 30 calls, Rp0, abort on uncertainty, no restore.
```

### Menyiapkan run aktual setelah persetujuan

Jalankan dari checkout merge yang direview dengan GitHub CLI yang sudah terautentikasi. Prompt lokal menampung alamat akun uji. Kandidat memakai Client ID publik M1 yang sudah tercatat. Persetujuan diverifikasi lewat API GitHub. Mode aktual punya build dan preview eksplisit dengan aset terpisah. Mode ini tidak digunakan oleh Hosted Daily. [Client ID publik M1](INFRASTRUCTURE.md)

```sh
npm exec vite -- build --config vite.layout4-connected.config.ts --mode connected-actual
read -r -s -p 'Email akun uji Google pemilik: ' GT2_CONNECTED_OWNER_EMAIL
export GT2_CONNECTED_OWNER_EMAIL
GT2_CONNECTED_APPROVAL='<URL_KOMENTAR_PERSETUJUAN_BARU>' \
npm exec vite -- preview --config vite.layout4-connected.config.ts --mode connected-actual
unset GT2_CONNECTED_OWNER_EMAIL
```

Jendela dimulai saat **Siapkan koneksi** pertama kali. Biarkan satu proses Vite berjalan sampai selesai. Loopback menyimpan satu penanda persetujuan di direktori Git bersama dan mengikat permintaan ke hash identitas workbook yang dibuat. Pemrosesan ulang persetujuan setelah proses Vite berhenti akan ditolak. Gunakan checkout yang sama, pertahankan penandanya, dan jangan mengulang pembuatan bila hasilnya tidak pasti.

### Skenario dan bukti yang perlu dicatat

1. Profil A mencentang penyimpanan checkpoint, menyiapkan koneksi, dan memilih **Buat satu workbook dummy**. Login dengan akun uji. Harus tampil head 0 dengan kas total Rp980.000, tabungan Rp80.000 dan selisih Rp0. Harness memeriksa akun, file buatan aplikasi, dan izin privat owner-only. Simpan identitas workbook secara privat.
2. Pada A, catat pemasukan Rp1.000, pengeluaran Rp400 dengan biaya Rp20, dan transfer Rp250 dari kas ke tabungan dengan biaya Rp10. Harus tampil head 3, kas total Rp980.570, tabungan Rp80.250 dan selisih Rp0. Unduh bukti head 3 dan simpan terpisah.
3. Pada A, aktifkan **Siapkan simulasi simpan tertunda**, lalu catat pengeluaran Rp200 tanpa biaya. Saat pending, tutup sesi atau muat ulang, aktifkan opt-in lagi, tempel identitas dan bukti head 3, lalu pilih **Buka checkpoint tersimpan** dan autentikasi. **Periksa ulang simpan** harus mencapai head 4 tanpa menambah panggilan tulis. Kas total harus Rp980.370, tabungan Rp80.250 dan selisih Rp0. Unduh bukti head 4. Jalur pending sebelum pengiriman tercakup pada fixture.
4. Pindahkan identitas dan bukti head 4 secara privat. Pada profil B, gunakan akun yang sama dan **Pasangkan dengan bukti**. Kedua profil harus membaca head 4. Aktifkan tahan kirim pada kedua profil. Siapkan pengeluaran Rp30 di A dan Rp40 di B, tanpa biaya. Lepas kedua batch setelah keduanya menunjukkan pending siap. Harus ada satu head 5 terverifikasi dan satu penolakan HTTP 400 atau 409. Catat respons batch dari panel Network tanpa menyalin URL, headers atau payload. Jangan ulangi batch profil kalah. Kas total harus Rp980.340 jika A menang atau Rp980.330 jika B menang, tabungan Rp80.250 dan selisih Rp0. Unduh arsip terverifikasi dan bukti head secara terpisah pada pemenang.
5. Catat waktu, hasil per langkah, head, saldo, peran, jumlah permintaan dan status HTTP, konfirmasi owner-only dan biaya Rp0 pada satu checkpoint Issue #41. **Lihat pemakaian run** menampilkan total bersama. Hentikan preview dan tutup dua profil. Workbook tetap privat. Jangan masukkan token, surel, ID workbook, identitas yang dipindahkan, isi arsip, payload, atau bukti head ke GitHub.

Hentikan bila kepemilikan, billing, persetujuan, identitas, integritas, batas, atau hasil penulisan tidak pasti. Khusus simulasi pending yang direncanakan, gunakan jalur verifikasi persis di atas. Hentikan pada penolakan autentikasi yang tidak diperkirakan, perubahan izin, konflik yang berbeda dari oracle, atau selisih selain Rp0. Pemulihan ke workbook terpisah, akses data nyata, deployment, perubahan OAuth/izin dan biaya berada di luar lingkup acceptance.
