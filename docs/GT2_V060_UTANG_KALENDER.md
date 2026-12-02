# GT2 v0.6.0 · Prototipe utang dan kalender finansial

Batch lanjutan Issue #41 dari main `9abaa9c`. Pratinjau tersedia melalui `npm run dev:v050` di `http://127.0.0.1:5179/v050.html`. Data sintetis di Utang → Prototipe utang terpisah dari notebook contoh dan dimulai ulang ketika halaman prototipe ditinggalkan. Kalender & target tersedia di Rencana dan dari Utang. [Arahan pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7344642264)

## Tampilan

| Tampilan | Ponsel terang | Ponsel gelap | Desktop terang | Desktop gelap |
| --- | --- | --- | --- | --- |
| Koreksi | [Terang](v060-core-evidence/ponsel-terang-koreksi.webp) | [Gelap](v060-core-evidence/ponsel-gelap-koreksi.webp) | [Terang](v060-core-evidence/desktop-terang-koreksi.webp) | [Gelap](v060-core-evidence/desktop-gelap-koreksi.webp) |
| Pembatalan | [Terang](v060-core-evidence/ponsel-terang-pembatalan.webp) | [Gelap](v060-core-evidence/ponsel-gelap-pembatalan.webp) | [Terang](v060-core-evidence/desktop-terang-pembatalan.webp) | [Gelap](v060-core-evidence/desktop-gelap-pembatalan.webp) |
| Pencairan bertahap | [Terang](v060-core-evidence/ponsel-terang-pencairan.webp) | [Gelap](v060-core-evidence/ponsel-gelap-pencairan.webp) | [Terang](v060-core-evidence/desktop-terang-pencairan.webp) | [Gelap](v060-core-evidence/desktop-gelap-pencairan.webp) |
| Kalender dan target | [Terang](v060-core-evidence/ponsel-terang-kalender.webp) | [Gelap](v060-core-evidence/ponsel-gelap-kalender.webp) | [Terang](v060-core-evidence/desktop-terang-kalender.webp) | [Gelap](v060-core-evidence/desktop-gelap-kalender.webp) |

![Kalender finansial dan target tabungan siklus di desktop](v060-core-evidence/desktop-terang-kalender.webp)

## Yang dapat diuji

- **Koreksi dan pembatalan** menargetkan versi aktif setelah atau pada tanggal saldo awal. Penggantian debit Rp580.000 dengan Rp325.000 memulihkan kas Rp255.000. Tanggal 31 Desember → 24 Desember memindahkan dampak di antara dua siklus. Simulasi menghitung ulang sisa pokok, tautan dan sisa jadwal, anggaran, serta laporan siklus/bulan. Versi asli dan alasan tersimpan dalam jejak simulasi. Retry dengan ID dan isi sama tidak menerapkan ulang debit. Bukti prabaseline tetap menjadi histori.
- **Pencairan bertahap** memisahkan plafon Rp2.400.000 dari bruto aktif, neto, biaya terpotong, dan plafon belum ditarik. Setelah contoh dua termin, bruto Rp1.800.000, neto Rp1.755.000, biaya Rp45.000, dan plafon tersisa Rp600.000. Setiap termin dan agregat dapat direkonsiliasi. Referensi ganda dan bruto di atas plafon ditolak.
- **Kalender finansial** menampilkan gajian terjadwal, gaji aktual, dan sisa jadwal cicilan dengan status terjadwal, jatuh tempo, tunggakan, sebagian, belum pasti, atau terpenuhi. Utang tersembunyi dikecualikan dari kalender. Bila histori belum lengkap, nominal cicilan dan gaji aktual ditahan. Proyeksi di Rencana tetap memakai aturan kewajiban yang sudah disetujui.
- **Target tabungan siklus** memakai target Rp930.000 dari anggaran dan setoran neto aktual Rp800.000, sehingga sisa target Rp130.000. Penarikan mengurangi setoran neto. Perubahan basis anggaran menahan sisa target. Tampilan ini membaca ledger dan anggaran yang sama dengan Rencana.

## Satu paket keputusan produk

| Bidang | Usulan keputusan sebelum integrasi |
| --- | --- |
| Koreksi atau pembatalan debit | Setujui apakah rekening tersembunyi boleh menjadi rekening pengganti dan apakah tautan jadwal boleh dipindah lintas tanggal berdasarkan bukti. Gunakan ID versi aktif dan alasan wajib. Kandidat menyimpan debit pengganti yang alokasinya belum diketahui sebagai arus keluar teramati, lalu menahan klasifikasi dan sisa pokok yang bergantung padanya. Bukti prabaseline memerlukan alur koreksi histori terpisah dengan rekonsiliasi saldo awal dan tanpa pembukuan debit ulang. Setujui perlakuan kelebihan bayar dan prioritas bukti pada sengketa alokasi. |
| Pencairan dan pembayaran pada fasilitas parsial | Kandidat untuk ditinjau adalah sisa pokok tercatat dari bruto aktif yang benar-benar dicairkan dikurangi pelunasan pokok terkonfirmasi. Plafon dan kewajiban kontraktual tetap ditampilkan terpisah. Putuskan kapan bunga mulai berlaku, bagaimana saldo prabaseline diverifikasi dan bagaimana debit tak teralokasi menahan sisa pokok. Untuk pembatalan/penggantian termin, usulkan versi berantai dan validasi atomik bruto/neto/biaya, plafon serta dampak pada pembayaran. Tahan pengurangan bruto di bawah pokok yang sudah dilunasi sampai aturan koreksi atau realokasi disetujui. |
| Kalender dan tabungan | Pertahankan tanggal gajian sebagai jadwal tanpa nominal estimasi dan target berbasis setoran neto serta alokasi siklus. Putuskan sumber tanggal/nominal serta aturan pencocokan transaksi aktual sebelum menambah recurring, langganan, atau pocket. |

Integrasi aturan tulis tetap menunggu persetujuan dan pembuktian replay, witness, CAS, konflik, kapasitas, dan kompatibilitas. Connected memakai alur pencairan tunggal yang berlaku. Pemeriksaan Access/aset/header/hash dan analytics hosted, akun kedua, Safari fisik, pairing/konflik perangkat, provenance dan gate komersial tetap terbuka. [Bukti hosted v0.5.0 dari pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/40#issuecomment-7339322237)

## Verifikasi dan rollback

Lihat hasil aktual pengujian dan perbandingan build pada bukti otomatis. Draft bisa ditutup sebelum merge. Salinan prototipe hilang saat halaman ditinggalkan atau dimuat ulang. [Bukti pengujian](v060-core-evidence/verification.txt)
