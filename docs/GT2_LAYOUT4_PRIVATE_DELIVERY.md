# GT2 Layout 4 · Review privat

Pratinjau menjalankan jurnal dan Finance Engine Layout 4 di browser dengan data dummy, jam deterministik dan state di memori tab. Simulasi memperlihatkan pembacaan balik, timeout sesudah batch, retry tanpa duplikasi, rotasi dan pemulihan arsip. Artefak memakai CSP `connect-src 'none'`. SHA-256 browser memakai Noble Hashes yang dipatok dan hanya dibundel untuk entry review. [Delegasi dan lingkup](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7348412040)

## Reproduksi lokal

```sh
npm ci
npm run build:layout4-review
GT_BROWSER_TOOLS=/path/ke/peralatan-browser node tests/layout4-browser.mjs
python3 -B ops/layout4-delivery/test_release.py
```

Chromium menguji CSP, nol request keluar, penyimpanan lokal yang diblokir, lebar 320–1440 piksel, tema terang/gelap dan axe. Pada viewport ponsel, uji membuat 251 mutasi, memverifikasi segmen 2 dan memulihkan saldo Rp954.751 dengan selisih Rp0. Bundle aplikasi sekitar 33 kB gzip. [Tes browser](../tests/layout4-browser.mjs)

## Gate publikasi

Workflow `GT2 Layout 4 private review` berjalan melalui dispatch eksplisit pada `main`. Mode `verify` membangun dan menguji paket tanpa kredensial deploy, mencatat hash manifest dan menyimpan artefak satu hari. Mode `publish` memeriksa hash artefak dari run yang sama dan mengunggah ke cabang preview `layout4-private` pada proyek Direct Upload `gt2-native-alpha`. Runner GitHub harus termasuk dalam kuota tanpa biaya. Variabel repo `GT2_PRIVATE_CI_INCLUDED=true` disetel setelah kuota diperiksa. Action dan Wrangler memakai versi dipatok. [Workflow](../.github/workflows/gt2-layout4-private.yml)

Variabel repo `GT2_PRIVATE_RELEASE` menggunakan tabel di bawah. Komentar bukti pada Issue #41 dimulai dengan `GT2 private release evidence`, diikuti fenced block JSON. JSON komentar memuat nilai gate dengan tambahan `project: "gt2-native-alpha"` dan `branch: "layout4-private"`. Key `evidence` hanya ada pada variabel repo.

| Field | Bukti |
| --- | --- |
| `commit`, `reviewedHead`, `reviewedBase` | SHA merge main dan dua induk persis yang diperiksa reviewer |
| `reviewPr`, `reviewComment` | Nomor PR dan ID komentar dengan marker `GT2 independent review: pass` serta kedua SHA |
| `candidate`, `withdrawal` | SHA-256 manifest masing-masing artefak dari run verifikasi |
| `stableDeployment`, `previousPreviewDeployment` | ID deployment produksi v0.5.0 dan preview yang memegang alias sebelum upload. String `none` menyatakan alias belum ada. |
| `accessTeam`, `protectedPreview`, `stableAsset`, `previewAsset` | Domain team Access, host hash preview yang sudah terlindungi dan path aset yang terverifikasi |
| `freePlan`, `freeRemaining`, `wildcardPreviewAccess` | Status Free, sisa kapasitas setidaknya dua upload, serta kebijakan Access yang melindungi seluruh preview termasuk hash baru |
| `expiresAt`, `evidence` | Waktu kedaluwarsa ISO 8601 dalam 24 jam dan URL komentar Issue #41 yang mengikat bukti |

`GT2_CLOUDFLARE_ACCOUNT_ID` menunjuk akun proyek yang disetujui. `GT2_PAGES_EDIT_TOKEN` adalah secret repo berumur pendek dengan cakupan Pages Edit minimum pada akun. Ia diperlukan saat release memenuhi syarat. Pemeriksaan HTTP terautentikasi membutuhkan kredensial Access yang **sudah** diotorisasi dan tersimpan sebagai `GT2_EXISTING_ACCESS_CLIENT_ID` dan `GT2_EXISTING_ACCESS_CLIENT_SECRET`. Simpan secret repo hanya jika semua pihak yang dapat menulis workflow dan branch dipercaya dengan akses Pages Edit pada akun. Perubahan kredensial, kebijakan Access dan billing berada di luar workflow. [GitHub Actions secrets](https://docs.github.com/en/actions/security-guides/using-secrets-in-github-actions)

## Verifikasi dan rollback

Workflow memeriksa proyek, deployment stabil, alias, kuota dalam bukti dan Access sebelum upload. API harus mengonfirmasi deployment preview sukses dengan alias yang tepat. Workflow memeriksa host alias dan hash, penolakan unauthenticated, header serta byte terautentikasi. Apabila verifikasi gagal, workflow menarik alias ke artefak penarikan yang telah di-hash, menghapus ID preview gagal setelah alias berpindah dan memeriksa ulang deployment stabil. Jika provider tidak mengonfirmasi rollback, workflow gagal agar owner memeriksa preview yang terpengaruh. [Preview deployments](https://developers.cloudflare.com/pages/configuration/preview-deployments/) · [Pages API](https://developers.cloudflare.com/api/resources/pages/subresources/projects/subresources/deployments/)

Verifikasi saat ini memakai build lokal, Chromium dan respons provider tiruan. Bukti kuota, secret, Access dan ID rollback aktual masih harus diverifikasi sebelum preview hosted dapat dibuka.
