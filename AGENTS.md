# Gajian Terkendali 2.0 — engineering instructions

Read README.md, HANDOVER.md, PROGRESS.csv and docs/ before implementing. The owner is new to GitHub; provide simple concrete instructions for manual actions. Use Indonesian for collaboration and user-facing content unless otherwise requested.

## Guardrails
- Keep 1.x live and intact. No destructive migration, removal of legacy behavior, access to real customer finances or changes to production spreadsheets.
- Target Rp0 recurring infrastructure cost. Never enable paid plans/billing or buy domains without explicit approval.
- User owns their spreadsheet; no centralized financial database, financial telemetry, credential logging or secrets in source code. Use minimal OAuth scopes and dummy data.
- Issue #41 freezes new wishlist implementation during daily-use readiness. Preserve the backlog and validate the technical proof before considering a rewrite.
- Use separate branches and pull requests. Apply the standing owner delegations below to routine merges and eligible private deployments. Keep documentation with changes. Never claim tests passed without running them and retaining evidence.

## Standing delegated review and merge — 2 December 2026

The owner authorizes the reviewing assistant to review and merge routine PRs without repeated confirmation, exclusively in `rovainc-studio/gajian-terkendali-lab`, and to manage issues, documentation and technical instructions. [Owner delegation record in Issue #41](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7347124317).

A delegated merge is permitted only when all of these conditions hold:
- The change is within an already explicitly authorized scope, preserves feature freeze and all existing financial, privacy, security and trust boundaries, and does not activate real data.
- The reviewer inspects actual source/diff and evidence, verifies exact head and current base, resolves material review findings, checks applicable status checks and mergeability, and records tested versus untested conditions. Do not equate reported tests with an independent rerun. For documentation-only changes, verify content and diff rather than claiming runtime tests.
- No build or deployment is triggered. Use `[CF-Pages-Skip]` at the start of pushed commit messages and the actual merge commit message; verify the existing skip mechanism applies. If avoiding deployment cannot reasonably be established, hold the merge. Do not alter deployment configuration to obtain permission.
- Record review and standing delegation in the PR, and merge only the reviewed head using an expected-head check. Re-review when head, base or scope changes. Never bypass checks or branch protection. Hold or request fixes when evidence is inadequate.

Reserved for separate owner approval: deployment outside the standing private update scope, rollback deployment, billing/spending/paid infrastructure, real Google writes or actual workbook changes, migration, schema work beyond an explicit authorization, security/OAuth/access/permission or trust-boundary changes, real or customer financial data, legacy/GT1.x access or destructive changes, and commercial activation. Layouts 1–3 and existing hosted v0.5.0 remain intact. Actual Google tests remain limited to the scope of their separate authorization.

Owner can revoke or narrow delegation at any time. The reviewer must inspect the actual change and evidence before merge.
- UI: compact solid surfaces, no glassmorphism, responsive desktop/mobile, light/dark, restrained animations with reduced motion, accessible interactions. Google Sans subject to license. In-app user guide and contextual help are mandatory.
- Keep financial rules independent of UI and transport; integer rupiah, ledger, stable transaction IDs, transfer/fee rules and correction trail. Reconcile before changing existing semantics.

## Standing private deployment authorization — 10 December 2026

The owner authorizes GT2 private updates to the existing Hosted Connected Alpha project in this repository without asking again for each upload. Apply the conditions in [the Issue #41 delegation record](https://github.com/rovainc-studio/gajian-terkendali-lab/issues/41#issuecomment-7583335140).

- Require a merged, reviewed exact candidate and matching manifest, current credentials, all required release checks, and a passing read-only preflight. Require evidence of Rp0 and Cloudflare Access with the existing policy before dispatch.
- Preserve the verified predecessor and its immutable artifact. Verify compatibility for rollback and preserve protected deployments and user data. The delegation covers one candidate upload, zero actual Google calls, and no use or deletion of real user data.
- Preserve the existing owner-attributed, exact-candidate authorization record and one-attempt guard. With the owner's delegation and approved identity, record the candidate SHA, manifest, predecessor and scope in Issue #41. Obtain any individual approval still required by GitHub, Cloudflare, or another external gate through that gate.
- Require postflight success before declaring the release active. On failure or an ambiguous upload outcome, preserve deployments and check state read-only. A new upload after an uncertain outcome or a rollback deployment requires separate owner authorization.

## First engineering task (after owner authorizes coding)
Read docs/INFRASTRUCTURE.md and docs/ENGINEERING_START.md. Inventory legacy source if available; report context gaps instead of claiming audit completion. Create a small buildable POC on a new branch, not a full app. Use mock data first. Verify npm install/build/tests as applicable; open a PR with evidence, risks and rollback. Real OAuth tests and initial Cloudflare deployment require owner participation. Do not use real production finance data.
