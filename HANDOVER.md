# Handover — 29 November 2026

## Keputusan pemilik

- GT 1.x tetap live. Baseline yang dikonfirmasi pemilik adalah v1.3.2 Patch Hapus Utang dan template asli. Gunakan data dummy baru untuk M1. Master dan duplikat 1.x berada di luar lingkup.
- M0 disetujui sebagai dokumentasi audit dan PR #3 sudah di-merge pada `ea072be2a89bd0a96da81a33f9fd48ef804133a9`. Pemilik mengizinkan implementasi POC dummy dalam instruksi M1. Deployment, migrasi produksi serta pengaktifan billing memerlukan persetujuan terpisah. [Review pemilik](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/3#issuecomment-7241209111)
- Target Rp0 dan file Google Sheets milik pengguna. Prinsip D02 meliputi satu engine finansial, mutasi internal netral terhadap arus eksternal, biaya aktual sebagai pengeluaran, saldo negatif apa adanya, konflik ID ditolak, serta koreksi berjejak. Rincian rekonsiliasi saldo, utang historis dan kasus tepi masih terbuka.
- Arah visual tetap permukaan solid yang ringkas dengan tampilan terang/gelap dan aksesibilitas. Arah aksen Sage & Ink / Calm Financial Confidence disetujui pada 29 November; token detail dan kepatuhan distribusi aset masih perlu review. Panduan pengguna in-app wajib dan wishlist tetap terbuka.

## M0 — Sisa audit

Bukti sebelumnya meliputi delapan pemeriksaan baseline dan empat observasi penyimpangan dari fixture Node, inspeksi statis template XLSX arsip dan konfirmasi pemilik. Validasi runtime Google Sheets dan Apps Script, formula hasil konversi, tab runtime, fingerprint deployment, manifest, scopes, trigger, locale, zona waktu, dan konfigurasi sharing masih tertunda. Lampiran ZIP, source legacy, PNG dan `AUDIT_INPUT.md` yang dirujuk tidak tersedia di checkout ini. Audit artefak yang dapat diulang, pemeriksaan sanitasi/hak pakai sebelum impor, dan review serta perluasan scaffold regresi M0 tetap terbuka. Scaffold di `docs/audit/legacy-checks.cjs` memerlukan `Code.gs` dan `Index.html` ber-hash sesuai laporan, sehingga M1 memakai bukti terdokumentasi dan belum menjalankan ulang skrip M0. [Audit](docs/audit/LEGACY_AUDIT.md) · [Regresi dan migrasi](docs/audit/REGRESSION_AND_MIGRATION.md) · [Keputusan D01–D08](docs/audit/DESIGN_AND_DECISIONS.md)

## M1 — v0.1.1 live; gate POC diterima

Deployment awal PR #4 `219f826`, lalu update otomatis dari PR #5 `57e25cb` berhasil pada origin lab yang sama. Dua file dummy lama terbaca dengan agregat konsisten, OAuth per-file, penolakan akses silang via ID dan pemulihan sesi teramati. Pemilik melaporkan URL lengkap, Owner/Restricted kedua file, dua tab tanpa duplikasi, konflik ID, denied consent, expiry dan revoke lulus. Patch mencatat 53 tes otomatis lulus menurut Codex. Screenshot billing/kuota: Workers Free, tanpa metode pembayaran, Google Cloud tanpa linked billing, kuota API tidak mendekati batas. [Rincian bukti dan batas](docs/M1_VERIFIKASI.md#29-november-2026--live-acceptance-checkpoint-v011).

Gate M1 diterima untuk lingkup dummy melalui merge PR #6 e659007 oleh pemilik; lihat komentar transisi M2 pada PR tersebut. Tetap catat regresi silang URL dua arah dan pembandingan raw row, detail log tes manual, serta kapasitas dan kebijakan produksi. Tidak ada persetujuan migrasi, perubahan skema, billing atau rilis publik. M0 tetap memiliki sisa audit. Rollback aplikasi melalui deployment lab v0.1.0 pada `219f826` bila masih tersedia atau PR revert yang disetujui; file dummy tetap di Drive pemilik.

## M2 — Arah dan spesifikasi kerja siap untuk implementasi setelah izin

Arah Sage & Ink / Calm Financial Confidence disetujui pemilik. Baca docs/DESIGN.md untuk palet kandidat, prinsip bahasa/data dan usulan navigasi M2.2. Ledger tetap acuan layout; referensi warna tambahan bukan acuan layout. Owner menyetujui Solar Broken/Bold Duotone dan syarat lisensi komersial; memprioritaskan launch atas polishing UI, termasuk feedback proses/sukses/pending/error yang jelas. IA, dashboard dan palet status adalah spesifikasi kerja yang perlu divalidasi pada prototype, bukan pixel-perfect freeze. Baca bagian M2.4–M2.7 di DESIGN.md untuk acceptance, motion, state contract dan batas scope. Belum ada izin implementasi kode atau deployment. Hijau diagnostik hanya sementara dan tidak menjadi arah visual. Eksplorasi shell responsif, tema terang/gelap, tipografi dan aksesibilitas dengan dummy; jangan ubah kontrak engine, OAuth, file atau skema. Evaluasi identitas akun terhubung/pemilihan file yang intuitif tanpa menambah scope diam-diam. Prototipe dan implementasi memerlukan persetujuan terpisah. Sebelum core migration, selesaikan validasi legacy dan artefak.

## Aturan kontinuitas

Perbarui PROGRESS.csv, CHANGELOG.md dan HANDOVER.md setiap milestone dengan commit, bukti, blocker, keputusan, rollback dan tindakan berikutnya. Pertahankan wishlist dan fitur legacy yang masih berlaku.
