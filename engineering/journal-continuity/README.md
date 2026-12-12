# Prototipe buku lanjutan GT2

Branch prototype/gt2-journal-continuity berangkat dari main PR #133. Modul ini hanya dijalankan pada fixture. Legacy Layout 4, provider GT2 dan batas Hosted 1.024 mutasi tidak diubah.

## Perilaku yang diuji

Dua perangkat berbagi record kontrol per pendahulu dan berebut compare-and-set. Hanya pemenang yang mencatat percobaan sebelum create. Bila ACK hilang, perangkat baru membaca record dan mencari marker yang sama. Satu penerus yang cocok dapat diselesaikan. Pencarian parsial atau belum menemukan file menahan penulisan. Dua penerus atau izin yang berubah memblokir seed dan aktivasi. Seed tidak menimpa checkpoint yang sudah berbeda.

Prototipe membangun replay arsip gabungan dengan engine Layout 4 dan bukti head dari luar arsip. File penerus membawa hash checkpoint dan head pendahulu. Sesi penerus fixture menerima mutasi pertama dalam storage memori yang dipulihkan dari bukti itu. Arsip pendahulu tetap identik. Fixture tiga volume membandingkan saldo, utang, alokasi anggaran, koreksi, urutan transaksi dan arsip lengkap dengan replay satu buku. Pemindahan logika CSV aplikasi tidak termasuk prototipe ini.

## Gate tinjauan sebelum pekerjaan provider

1. **Fence klien lama.** Prototipe memerlukan pendahulu yang sudah dipagari, head cocok dan pending kosong. Untuk workbook lama pertama, pagar head 1.024 adalah kandidat. Buktikan eksplisit kondisi ketibaan mutasi yang bersaing dan versi lama yang masih online. Pagar byte lebih dini perlu desain tersendiri.
2. **Resolusi CAS.** Port fixture memodelkan CAS atomik untuk reservasi, percobaan dan pointer aktif. Google tidak menyediakan transaksi lintas workbook. Buktikan implementasi koordinasi yang dimiliki pengguna dan berjangkar ke pendahulu, dengan semantik kondisional di store kontrol serta tanpa menambah metadata ke guard legacy. Bootstrap kontrol juga harus memilih identitas deterministik lintas perangkat. Jika provider tidak dapat memberikan properti ini, tahan rollover.
3. **Recovery create.** Tindakan setelah status ambiguous harus memakai bukti positif dari marker, atau prosedur operator dengan bukti bahwa upaya lama definitif tidak berjalan. Keadaan kosong tidak memberi izin membuat ulang. Jalur manual ini perlu ditinjau sebelum mengotomasi akses provider.
4. **Tumbuh dan rollback.** Replay prototipe sengaja memeriksa ulang arsip penuh pada batas setiap volume sebagai oracle. Batas arsip dan engine awal masih berlaku untuk replika logis ini. Untuk produksi diperlukan model pembuktian checkpoint portabel dan append volume aktif yang tidak memutar ulang seluruh histori tiap buka. Klien lama tetap pembaca induk setelah rollover. Rollback setelah commit pada penerus perlu pembaca yang memahami rantai atau prosedur baca/pemulihan yang menghormati fence.
5. **OAuth.** Uji fixture proyek baru sengaja memberi akses file yang sama dan menghilangkan metadata PROJECT. Klien lama menolak dengan GT2-GUARD dan tidak menulis apa pun. Google mendokumentasikan visibilitas metadata hanya untuk proyek pembuat. Klien Production terpisah memerlukan jalur kompatibilitas yang menjaga proof lama sebelum tes aktual baca-saja, tanpa memperluas OAuth scope atau mengubah workbook lama.

Rujukan [buka ulang PR #124](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7642601690), [head 1.024 PR #125](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7644827247), [rilis aktif PR #132](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7651626962), [basis PR #133](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/133), dan [metadata Google Sheets](https://developers.google.com/workspace/sheets/api/guides/metadata).
