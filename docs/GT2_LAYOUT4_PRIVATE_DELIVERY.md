# GT2 Layout 4 · Review privat

Pratinjau menjalankan jurnal dan Finance Engine Layout 4 di browser dengan data dummy, jam deterministik dan state di memori tab. Simulasi memperlihatkan pembacaan balik, timeout sesudah batch, retry tanpa duplikasi, rotasi dan pemulihan arsip. Artefak memakai CSP `connect-src 'none'`. SHA-256 browser memakai Noble Hashes yang dipatok dan hanya dibundel untuk entry review. [Delegasi dan lingkup](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7348412040)

## Reproduksi lokal

```sh
npm ci
npm run build:layout4-review
GT_BROWSER_TOOLS=/path/ke/peralatan-browser node tests/layout4-browser.mjs
python3 -B ops/layout4-delivery/test_release.py
```

Chromium menguji CSP, nol request keluar, penyimpanan lokal yang diblokir, lebar 320–1440 piksel, tema terang/gelap dan axe. Pada viewport ponsel, uji membuat 251 mutasi, memverifikasi segmen 2 dan memulihkan saldo Rp954.751 dengan selisih Rp0. Bundle aplikasi sekitar 33 kB gzip. [Tes browser](../tests/layout4-browser.mjs) · [Ponsel terang](layout4-preview-evidence/layout4-320-light.png) · [Ponsel gelap](layout4-preview-evidence/layout4-390-dark.png) · [Desktop terang](layout4-preview-evidence/layout4-1440-light.png) · [Desktop gelap](layout4-preview-evidence/layout4-1440-dark.png)

## Gate publikasi

Workflow `GT2 Layout 4 private review` berjalan melalui dispatch eksplisit pada `main`. Mode `verify` membangun dan menguji paket tanpa kredensial deploy, mencatat hash manifest dan menyimpan artefak satu hari. Mode `preflight` memakai GET untuk proyek yang disetujui dan memeriksa ID deployment produksi untuk acuan rollback. Probe anonim memeriksa redirect ke team Access yang diotorisasi. Probe Service Auth membaca root dan aset yang dirujuk oleh deployment produksi serta satu preview immutable yang terdaftar. Kredensial dikirim hanya ke host GT2 dan redirect tidak diikuti. Probe memakai User-Agent deskriptif sesuai panduan Browser Integrity Check. [Checkpoint Service Auth](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7350631958) · [Panduan Pages](https://developers.cloudflare.com/pages/platform/known-issues/#browser-integrity-check-on-pages) Mode `publish` memeriksa hash artefak dari run yang sama dan mengunggah ke cabang preview `layout4-private` pada proyek Direct Upload `gt2-native-alpha`. Owner memverifikasi GitHub Free dan batas pengeluaran $0 dengan Usage blocked. Workflow dibatasi pada runner standar dan retensi artefak satu hari. [Bukti owner](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7348850665) Action dan Wrangler memakai versi dipatok. [Workflow](../.github/workflows/gt2-layout4-private.yml)

Input `release_evidence` pada mode publish menunjuk ID komentar Issue #41 dari owner atau anggota organisasi. Komentar dimulai dengan `GT2 private release evidence`, diikuti fenced block JSON. JSON komentar memuat field di bawah beserta `project: "gt2-native-alpha"` dan `branch: "layout4-private"`.

| Field | Bukti |
| --- | --- |
| `commit`, `reviewedHead`, `reviewedBase` | SHA merge main dan dua induk persis yang diperiksa reviewer |
| `reviewPr`, `reviewComment` | Nomor PR dan ID komentar dengan marker `GT2 independent review: pass` serta kedua SHA |
| `candidate`, `withdrawal` | SHA-256 manifest masing-masing artefak dari run verifikasi |
| `stableDeployment`, `previousPreviewDeployment` | ID deployment produksi v0.5.0 dan preview yang memegang alias sebelum upload. String `none` menyatakan alias belum ada. |
| `accessTeam`, `protectedPreview`, `stableAsset`, `previewAsset` | Domain team Access, host hash preview yang sudah terlindungi dan path aset yang terverifikasi |
| `freePlan`, `freeRemaining`, `wildcardPreviewAccess` | Status Free, bukti kapasitas Direct Upload akun untuk setidaknya dua upload, serta kebijakan Access yang melindungi seluruh preview termasuk hash baru. Angka 500 build Free bulanan pada dokumentasi Git tidak menyatakan sisa Direct Upload akun. |
| `expiresAt` | Waktu kedaluwarsa ISO 8601 dalam 24 jam |

`CLOUDFLARE_ACCOUNT_ID` menunjuk akun proyek yang disetujui. `CLOUDFLARE_API_TOKEN` adalah secret repo berumur pendek dengan cakupan Pages Edit minimum pada akun. Ia diperlukan saat release memenuhi syarat. Pemeriksaan HTTP terautentikasi membutuhkan kredensial Access yang **sudah** diotorisasi dan tersimpan sebagai `GT2_EXISTING_ACCESS_CLIENT_ID` dan `GT2_EXISTING_ACCESS_CLIENT_SECRET`. Simpan secret repo hanya jika semua pihak yang dapat menulis workflow dan branch dipercaya dengan akses Pages Edit pada akun. Perubahan kredensial, kebijakan Access dan billing berada di luar workflow. [GitHub Actions secrets](https://docs.github.com/en/actions/security-guides/using-secrets-in-github-actions)

## Verifikasi dan rollback

Workflow memeriksa proyek, deployment stabil, alias, kuota dalam bukti dan Access sebelum upload. API harus mengonfirmasi deployment preview sukses dengan alias yang tepat. Workflow memeriksa host alias dan hash, penolakan unauthenticated, header serta byte terautentikasi. Apabila verifikasi gagal, workflow menarik alias ke artefak penarikan yang telah di-hash, menghapus ID preview gagal setelah alias berpindah dan memeriksa ulang deployment stabil. Jika provider tidak mengonfirmasi rollback, workflow gagal agar owner memeriksa preview yang terpengaruh. [Preview deployments](https://developers.cloudflare.com/pages/configuration/preview-deployments/) · [Pages API](https://developers.cloudflare.com/api/resources/pages/subresources/projects/subresources/deployments/)

Verifikasi lokal lulus 583 tes reguler, lima kombinasi Chromium dan lima tes gate dengan respons provider tiruan. Lint workflow dan pemeriksaan versi Wrangler 4.170.0 lulus. Lima build lama identik byte demi byte. Manifest lokal kandidat `0cae24f27c1f71efea79166be3c4630972b9723af214ca264f5bd3db25d4e1fb`. Manifest penarikan `476dd4d7548f552e0c971d36b016daddb41e6d878c3114247851a71eae70e3e7`. Bukti kuota Cloudflare, Access dan ID rollback aktual tetap harus diverifikasi sebelum preview hosted dibuka.

## Preview pertama

Persetujuan bootstrap di Issue #41 memperbolehkan satu upload dummy non-sensitif sebelum ada host preview immutable. Mode `bootstrap` memeriksa SHA review, Free plan, Access wildcard, respons anonim alias dan rute dummy, akses terautentikasi produksi, status produksi yang sukses, alias kosong, serta riwayat percobaan. Wrangler hanya menerima folder dummy berisi HTML, CSS, 404, dan header. Setelah upload, verifikasi anonim dan Service Auth memeriksa hash byte, CSP dan ID produksi pada alias dan host immutable. Kegagalan menghentikan tahap selanjutnya. [Delegasi bootstrap](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7351035219)

Bukti tahap pertama memakai `bootstrap: true`, SHA-256 `canary`, dan `previousPreviewDeployment: "none"`. Mode `publish-bootstrap` memakai `bootstrapCandidate: true`, SHA-256 `canary`, `candidate` dan `withdrawal`, serta ID dan host immutable canary. Gate mencocokkan run canary pada SHA yang sama, mewajibkan job bootstrap lulus, dan memverifikasi ulang canary pada alias serta host immutable sebelum satu upload kandidat. Kedua tahap memakai `bootstrapApproval: 7351035219`, `staticDirectUploadFree: true` dan `costSources` yang menunjuk bukti pemilik dan dokumentasi provider. `freeRemaining` ditiadakan khusus pada jalur ini. Bukti biaya mengacu pada Free plan akun, GitHub Usage blocked dan Direct Upload file statis yang sudah dibangun tanpa Functions. Angka sisa upload akun tidak diketahui. Penolakan provider menghentikan percobaan. [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) · [Harga Pages Functions](https://developers.cloudflare.com/pages/functions/pricing/)

Cloudflare tidak mendukung rollback produksi ke preview atau penghapusan deployment terakhir suatu cabang. Jika verifikasi canary gagal, byte dummy aman tetap bisa dimiliki oleh alias dan aplikasi tidak dipublikasikan. Jika kandidat terpublikasi tetapi gagal verifikasi, workflow mencadangkan satu upload halaman penarikan untuk memindahkan alias. Deployment kandidat yang gagal dapat dihapus setelah hasil API membuktikan alias sudah berpindah. Uji lokal menirukan jalur ini. Rehearsal penarikan di provider akan membutuhkan upload tambahan di luar bootstrap. [Rollbacks](https://developers.cloudflare.com/pages/configuration/rollbacks/) · [Preview deployments](https://developers.cloudflare.com/pages/configuration/preview-deployments/)
