# Infrastructure handover — 28 November 2026

## Verified setup (evidence: user console screenshots and GitHub connector)
- GitHub Free organization: rovainc-studio; private repository: gajian-terkendali-lab; production candidate branch: main.
- GitHub connector read/write verified through PR #1, merged into main at c202d25bb9648c575f52248a12a95efb8c89e45c.
- Cloudflare Pages authorization succeeded; organization and repository appeared in the selector. The build form was filled but not saved. No Pages project deployment or working URL is verified yet.
- Google Account 2-step verification enabled; Google Cloud console accessible.
- Google Cloud project: Gajian Terkendali Lab (rovainc-gt-lab).
- Google Sheets API (sheets.googleapis.com) and Google Drive API (drive.googleapis.com): Enabled.
- Google Auth Platform: External audience, Testing, 3 registered test users. Do not record their email addresses here.
- Data Access saved with only https://www.googleapis.com/auth/drive.file (non-sensitive); sensitive and restricted scope lists empty at setup.
- OAuth client: GT Lab Web Client, type Web application, created on 28 November 2026.

## Cloudflare build configuration (entered in form; NOT saved)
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

Do not click Save and Deploy until a reviewed POC with package.json and reproducible build is merged. Publish only generated dist, never the repository root or internal documentation. Verify actual URL and adjust OAuth origins if needed. Pages was offered as a legacy workflow; reassess current provider guidance and static hosting terms before production release. Do not switch architecture silently.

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

## Remaining checks
- Confirm no paid plan or billing is required by the POC; no paid service or billing was authorized in this setup. Actual billing status and usage must be verified separately, and free-tier availability is not guaranteed indefinitely.
- Test a clean install/build and static deployment.
- Run OAuth against real authorized origin using at least two test accounts in separate browser profiles. Verify denied consent, expired access token, revoke/disconnect and reauthorization.
- Test create/open/read/write using new user-owned dummy spreadsheets only. Verify file ownership, isolation and inability to access unauthorized files; no edits to 1.x master spreadsheet.
- Test second deployment without losing data; record commit, deployment URL and outcome. No live OAuth or data access has been tested yet.
- External production release, branding and authorized-domain/ownership verification (including whether a provider subdomain satisfies applicable requirements), OAuth policy, quotas, consent disclosures and licensing remain unresolved. Do not promise public release or universal free usage until verified.

## Recovery
Keep documentation and source backed up independently. Do not rotate/delete existing OAuth clients, projects, app integrations or legacy assets without owner approval. A failed POC may be rolled back to the last verified commit/deployment; test spreadsheets remain user-owned. No destructive migration.
