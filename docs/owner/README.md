# Panduan operasional GT2 untuk owner

Unduh [Owner Hub privat](../../GT2-OWNER-HUB.html) serta [panduan pelanggan terpisah](../../GT2-CUSTOMER-QUICK-START.html). Buka file HTML langsung dari perangkat. Lihat [daftar tautan dan celah verifikasi](LINKS.md) serta [checkpoint Sprint 05](../GT2_RELEASE_CRITICAL_PATH.md).

Mulai dari [pemeriksaan harian](DAILY_OPERATIONS.md). Jika pelanggan sedang menunggu bantuan, buka [playbook gangguan](INCIDENT_PLAYBOOK.md) dan pilih gejalanya.

| Panduan | Gunakan saat |
| --- | --- |
| [Pemeriksaan harian](DAILY_OPERATIONS.md) | Mengecek pembayaran, pengiriman kode, trigger, dan kesehatan layanan. |
| [Playbook gangguan](INCIDENT_PLAYBOOK.md) | Mencari penyebab dan menentukan kapan harus berhenti atau eskalasi. |
| [Pemulihan kode aktivasi](ACTIVATION_RECOVERY.md) | Memeriksa satu order dan menerbitkan atau mengirim ulang kode melalui jalur operator. |
| [Direktori infrastruktur](INFRASTRUCTURE_DIRECTORY.md) | Mencari dashboard, fungsi, binding, alat, dan batas kuota. |
| [Dukungan pelanggan](CUSTOMER_SUPPORT.md) | Menerima laporan dengan aman dan memakai template jawaban. |
| [Pemulihan dan rollback](RECOVERY_AND_ROLLBACK.md) | Menangani gangguan produksi dan menjaga data saat pemulihan. |
| [Serah terima maintenance](MAINTENANCE_HANDOVER.md) | Melanjutkan operasi dengan developer lain atau tanpa ChatGPT/Codex. |

## Cara membaca status prosedur

- **Teruji aktual** berarti langkah atau alurnya sudah dibuktikan pada acceptance atau rollout yang dicatat.
- **Teruji fixture** berarti perilaku dibuktikan dengan data sintetis atau lingkungan lokal.
- **Tersedia, belum teruji pada skenario ini** berarti fungsi atau jalur operator ada, tetapi bukti untuk kejadian produksi tersebut masih terbatas.
- **Belum tersedia** berarti owner harus memakai jalur eskalasi yang tertulis.

Baseline penerimaan Early Access adalah [PR #136](https://github.com/rovainc-studio/gajian-terkendali-lab/pull/136). Bukti historis Early Access tercatat di [checkpoint rilis](../GT2_RELEASE_CRITICAL_PATH.md#gt2-early-access--baseline-operasional). Sprint dokumentasi dan pekerjaan berikutnya dicatat di [Issue #137](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/137).
