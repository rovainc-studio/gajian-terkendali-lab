# Pemulihan dan rollback Customer Alpha

Rollback adalah pengembalian **versi aplikasi**. Database hak akses dan workbook pelanggan harus dipertahankan. Gunakan bagian ini jika insiden nyata membutuhkan tindakan yang telah diotorisasi owner. Untuk gangguan satu pesanan, mulai dari [pemulihan kode](ACTIVATION_RECOVERY.md).

## Menjeda pengiriman otomatis

1. Catat deployment Production, status trigger, waktu WIB dan kasus yang sudah diproses. Simpan bukti tanpa isi email atau nilai properti privat.
2. Dengan otorisasi insiden, di **GT2 Fulfillment — Merchant → Setelan Project → Properti Skrip**, setel `GT2_FULFILLMENT_ENABLED=false`. Pertahankan mode acceptance nonaktif. Buka **Pemicu** dan hentikan pemicu waktu `gt2FulfillNewOrders` bila jeda perlu dipertahankan. Catat jadwal dan akun pemilik sebelum menghapus trigger dari daftar.
3. Di **Eksekusi**, pastikan tidak ada eksekusi yang masih berjalan sebelum fallback manual. Rekonsiliasi Terkirim dan entitlement untuk pengiriman yang statusnya belum pasti, termasuk `reserved`. Pertahankan penanda delivery. Jika terjadi dugaan kebocoran, owner dapat mengotorisasi penonaktifan service token khusus issuer melalui operator Access. Cakupan token khusus harus terverifikasi sebelum tindakan.
4. Gunakan fallback manual hanya per order terverifikasi. Catat kasus yang dikirim manual. Sebelum menyalakan trigger kembali, rekonsiliasi setiap kasus yang masih masuk cutoff dan jendela scan. Registrasi D1 yang idempoten melindungi hak lisensi, tetapi kirim manual tidak otomatis membuat penanda MailApp. Jika risiko email ganda belum bisa ditutup, tahan pengaktifan dan minta operator menilai antrean.

**Bukti:** jalur manual dan trigger aktif teruji aktual. Urutan menonaktifkan dan memulihkan trigger tersedia melalui kontrol proyek. Sprint ini tidak menjalankan latihan produksi. [Runbook penghentian](../GT2_LYNK_APPS_SCRIPT_FULFILLMENT.md#penghentian-dan-fallback-manual)

## Memulihkan trigger

1. Pastikan akar masalah selesai. Jalankan `gt2CheckGmailReadOnly`, `gt2CheckMailQuota` dan `gt2ProbeIssuer` dari akun merchant untuk pemeriksaan yang relevan. Cek permission dan kuota sebelum mencoba mode yang mengirim.
2. Periksa cutoff dan order selama masa jeda. Apps Script mencari sampai sekitar 24 jam ke belakang, mulai dari cutoff yang lebih baru. Jangan memundurkan cutoff untuk memaksa pemrosesan historis. Tahan item di luar jendela untuk rekonsiliasi manual.
3. Dengan otorisasi owner, pulihkan satu trigger `gt2FulfillNewOrders` pada `Head`, tipe **Berbasis waktu → Timer menit → Setiap 10 menit**, dari akun merchant. Aktifkan `GT2_FULFILLMENT_ENABLED=true` setelah pemeriksaan, dengan mode acceptance tetap nonaktif.
4. Pastikan satu trigger terdaftar dan baca hasil eksekusi terjadwal. Cocokkan hasil order yang memang masuk secara alami. Jangan membuat checkout untuk mengejar bukti saat penanganan insiden.

## Rollback Pages

1. Operator memastikan proyek **gt2-customer-alpha**, deployment bermasalah dan waktu kejadian, serta binding Production dan kompatibilitas data. Jika Sprint 05 `454fe4e7-752c-4e2e-bf11-b5658fd49c1a` terkonfirmasi, kandidat sebelumnya adalah Sprint 04 `3eb98a39-0936-48dc-b57e-c2c9144687b8` dari `66bbaa3`. Verifikasi artefak dan minta persetujuan spesifik sebelum memilih Rollback pada deployment kompatibel. [Bukti rilis](../GT2_RELEASE_CRITICAL_PATH.md#gt2-sprint-04--feature-freeze)
2. Paket recovery `159b235` tetap tersedia dengan checksum yang tercatat. Dengan otorisasi untuk memakai paket tersebut, lakukan satu Direct Upload Production. Setelah jurnal menerima `Draft.budgetGroup`, hindari `a20884a`, `dd4159b8`, dan build lain yang tidak mendukung metadata tersebut. [Artefak dan uji kompatibilitas](../GT2_SPRINT_02_JOURNAL_COMPATIBILITY.md#artefak-rollback)
3. Baca ulang deployment kanonis, status Production, binding, dan alur yang terdampak. Pertahankan endpoint webhook, proteksi Access dan Apps Script. Jika insiden menyangkut fulfillment, ikuti prosedur jeda dan fallback manual di atas untuk order yang terverifikasi.
4. Jika pilihan proyek, binding, kompatibilitas workbook, atau hasil rollback meragukan, hentikan tindakan lanjutan dan eskalasi ke operator rilis. Pertahankan D1, tombstone refund/revokasi, penanda workbook, dan file Drive. Customer Alpha tetap menjadi tujuan pelanggan.

Paket rollback kompatibel sudah diuji sintetis dan disimpan. Pemulihan mandiri workbook pelanggan dari arsip **belum tersedia**. [Baseline dan fallback](../GT2_SPRINT_02_JOURNAL_COMPATIBILITY.md#rilis-produksi--16-desember-2026)
