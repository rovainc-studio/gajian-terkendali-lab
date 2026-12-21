# GT2 · Checklist keputusan peluncuran

Gunakan [checkpoint Sprint 05](GT2_RELEASE_CRITICAL_PATH.md) dan cek [alamat etalase, checkout dan dokumen legal](owner/LINKS.md) pada sesi tanpa login. Jangan menyimpulkan status komersial dari merge aplikasi.

**HOLD. Checkout publik tetap tertutup.**

| Blocker aktual | Tindakan owner | Kriteria lulus |
| --- | --- | --- |
| Penawaran, ketentuan pembeli, dan kapasitas gelombang belum dikonfirmasi | Setujui ringkasan merchant yang memuat produk, harga dan total pembeli, metode bayar dan biaya merchant, cakupan lisensi, ekspektasi pengiriman, kanal bantuan, serta ketentuan privasi dan refund. Tetapkan operator dan gunakan jalur penjualan yang bisa dibatasi ke undangan. | Ketentuan dan privasi berbahasa Indonesia dapat dibaca sebelum bayar, dengan kontak bantuan/privasi dan ketentuan refund yang jelas. Operator mengonfirmasi dari dashboard existing bahwa layanan Free dan jatah kirim cukup untuk sisa slot serta kebutuhan bantuan. Satu undangan diproses dahulu. |
| Acceptance satu pembeli baru belum lulus | Tunjuk satu pembeli baru di luar akun operator/daftar penguji. Setelah penawaran siap, izinkan operator menjalankan [acceptance satu pembeli](GT2_NEW_BUYER_ACCEPTANCE.md) lewat jalur terbatas yang tersedia. | Satu pesanan sah menghasilkan satu proof, satu penerbitan, satu email aktivasi dan satu entitlement `paid` terikat. Akun Google yang sesuai membuka Customer Alpha tanpa Cloudflare Access, sekali menyiapkan jurnal privat dan mencapai Ringkasan. |
| Dashboard setelah sesi kedaluwarsa belum dikonfirmasi | Minta pembeli yang sama melanjutkan acceptance setelah sesi kedaluwarsa alami. Gunakan satu kali masuk ulang dengan akun Google yang sama. | Ringkasan dan jurnal yang sama terbuka tanpa kode aktivasi baru, setup ulang, atau Cloudflare Access. Consent Google bila muncul dapat diselesaikan. |

**GO terbatas** setelah semua baris lulus dan owner mencatat keputusan GO. Lanjutkan lewat undangan hingga total lima pembeli, termasuk peserta acceptance bila memakai pesanan nyata. Checkout publik tetap tertutup.

**HOLD** jika satu baris gagal, buktinya belum lengkap, atau jalur undangan tidak bisa membatasi akses. Tahan undangan berikutnya bila pengiriman atau aktivasi belum jelas, ada risiko salah akun atau duplikasi, atau kuota tidak cukup. Setelah penanganan, verifikasi bagian yang terdampak sebelum melanjutkan.
