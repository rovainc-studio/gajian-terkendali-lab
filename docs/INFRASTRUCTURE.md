# Infrastructure handover — 28 November 2026

## Verified setup (evidence: user console screenshots and GitHub connector)
- GitHub Free organization: rovainc-studio; private repository: gajian-terkendali-lab; production candidate branch: main.
- GitHub connector read/write verified through PR #1, merged into main at c202d25bb9648c575f52248a12a95efb8c89e45c.
- Cloudflare Pages authorization and repository selection were verified during setup. The owner later deployed v0.1.0 from `219f826`; the production lab origin and initial build are recorded in the [PR #4 live evidence](M1_VERIFIKASI.md#v010--bukti-live-pemilik-pada-pr-4).
- Google Account 2-step verification enabled; Google Cloud console accessible.
- Google Cloud project: Gajian Terkendali Lab (rovainc-gt-lab).
- Google Sheets API (sheets.googleapis.com) and Google Drive API (drive.googleapis.com): Enabled.
- Google Auth Platform: External audience, Testing, 3 registered test users. Do not record their email addresses here.
- Data Access saved with only https://www.googleapis.com/auth/drive.file (non-sensitive); sensitive and restricted scope lists empty at setup.
- OAuth client: GT Lab Web Client, type Web application, created on 28 November 2026.

## Cloudflare build configuration (initial setup reference)
| Field | Value |
| --- | --- |
| Project name | gajian-terkendali-lab |
| Production branch | main |
| Framework preset | None |
| Build command | npm run build |
| Build output directory | dist |
| Root directory | blank (repository root) |
| Environment variables | blank at setup |
| Intended URL | https://gajian-terkendali-lab.pages.dev |

The first and second deployments were completed under owner control; v0.1.1 is active at the lab origin after merge PR #5 `57e25cb`. Any new deployment requires owner approval. See the [persistence checklist](M1_POC.md#checklist-deployment-kedua-dan-persistence). Publish only generated dist, never the repository root or internal documentation. Verify actual URL and adjust OAuth origins if needed. Pages was offered as a legacy workflow; reassess current provider guidance and static hosting terms before production release. Do not switch architecture silently.

## OAuth client configuration
Authorized JavaScript origins:
- http://localhost
- http://localhost:5173
- https://gajian-terkendali-lab.pages.dev

Authorized redirect URIs: none. Intended flow: browser Google Identity Services OAuth token model with popup, no server-side secret or refresh-token service required for the POC. Distinguish granting file access from identity/login; only request additional identity scopes if actually necessary and documented. Preview deployment origins differ from the intended Pages origin and must not be assumed authorized.

Frontend configuration key: VITE_GOOGLE_CLIENT_ID
Public OAuth client identifier supplied by owner:
```text
502830107664-224j12na886hqr54n56mg9ngr92f91oq.apps.googleusercontent.com
```
Client ID is public configuration, not a secret. Keep client secrets, downloaded OAuth credential JSON, access tokens, backup codes, user emails, live sheet IDs and financial data out of GitHub, frontend and logs. Configure the public ID locally and in Cloudflare build variables when the POC is ready. Never place a secret in a VITE_ variable.

## Cost, quota and build checkpoint — 29 November 2026

Owner dashboard evidence: no Google Cloud billing account linked; Workers Free active, no payment method, visible Spectrum billable-usage panel No data. This is not an invoice audit. No paid infrastructure needed for the current tested lab. Sheets project quota read/write 300 each per minute and user quota 60 each; Drive project 1,000,000 quota units/min and user 325,000 units/min; both quota views have no rows above 90% current or 7-day peak. Units are not requests. Free-tier terms and capacity are not guaranteed indefinitely.

Pages Free has 500 builds/month and one concurrent build per account as documented in [Pages limits](https://developers.cloudflare.com/pages/platform/limits/). Two successful lab production builds observed; account-wide remaining allowance not independently checked. A build packages source into dist on Cloudflare. Visitors, transactions, local Codex builds and skipped previews do not consume Pages build allowance. Treat failed/retried remote builds as budget risk. Preview branch None shown; automatic production deployment enabled. For docs-only changes prefix the actual merge commit message with `[CF-Pages-Skip]` or use approved build-watch path exclusions; don't assume branch commit prefixes propagate to the merge commit. [Git integration](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/) · [Build watch paths](https://developers.cloudflare.com/pages/configuration/build-watch-paths/). Keep approval-controlled releases and consider excluding docs-only paths after owner review.

## Remaining checks

- See [live acceptance checkpoint](M1_VERIFIKASI.md#29-november-2026--live-acceptance-checkpoint-v011) for evidence and open regression detail. Recheck quota, pricing, billing and build consumption before scaling; do not enable billing or paid tiers without permission.
- External production release, branding, privacy/terms and authorized-domain/ownership verification (including whether a provider subdomain satisfies requirements), OAuth policy, licensing, migration and load/security validation remain unresolved. Do not promise universal free usage or public readiness.

## Recovery
Keep documentation and source backed up independently. Do not rotate/delete existing OAuth clients, projects, app integrations or legacy assets without owner approval. A failed POC may be rolled back to the last verified commit/deployment; test spreadsheets remain user-owned. No destructive migration.
