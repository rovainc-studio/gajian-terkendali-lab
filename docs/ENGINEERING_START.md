# Engineering start — M0 to M1

Dokumen ini menyimpan rencana awal M0–M1. Untuk progres setelah deployment pertama dan patch v0.1.1, gunakan [handover](../HANDOVER.md) dan [bukti M1](M1_VERIFIKASI.md).

## Step A — foundation checks
1. Inspect the repository and these docs. Confirm PR #2 merged and use latest main as base.
2. Locate the legacy source and visual reference from the owner. Treat v1.3.2 patch as a candidate baseline, not verified production. Inventory legacy behavior and protect spreadsheet IDs, license codes, personal finance records and credentials before importing anything.
3. Identify unavailable artifacts as context gaps. Do not claim full audit or copy unreviewed source.
4. Create a dedicated engineering branch; propose test scaffold and record what was actually verified.

## Step B — minimal technical proof
- React + TypeScript + Vite candidate. Reproducible dependency lock, local setup guide, build output dist and environment variable VITE_GOOGLE_CLIENT_ID. Do not commit actual secrets.
- Create a minimal diagnostic screen with connection status, user-driven authorize/disconnect, create/select test sheet, write a uniquely identified dummy transaction, read it and show status. Keep scope drive.file; no broad Drive permission or central financial store.
- Use clear error states, explicit user consent, safe token handling and no logging of tokens/financial values. Handle token expiration and denied authorization. Do not claim offline support or multi-device reliability from a demo.
- Separate API adapter from UI; include unit tests with mocks and manual integration checklist. Do not migrate existing data.
- Build and test locally in the engineering environment. Submit PR; owner reviews and merges before configuring initial Pages deployment.
- Owner saves Cloudflare build settings and sets public client ID when buildable main is ready. Confirm actual pages.dev URL and authorized origin; test with two or more test users in separate browser profiles.
- Record result for each acceptance criterion: build, deploy, OAuth, spreadsheet creation/ownership, dummy read/write, cross-account isolation, unauthorized file denial, token expiry/reconnect, second deploy retaining data and no paid infrastructure required.

## Step C — evidence and handover
M0 is not complete until required baseline inventory and test scaffold are reviewed. M1 is not complete until acceptance evidence exists for the technical proof. Update HANDOVER.md, PROGRESS.csv and CHANGELOG.md with commit IDs, actual test results, outstanding blockers, rollback and next action. Only then expand design/finance implementation. In-app help remains required in the final product.
