# Gajian Terkendali 2.0 — engineering instructions

Read README.md, HANDOVER.md, PROGRESS.csv and docs/ before implementing. The owner is new to GitHub; provide simple concrete instructions for manual actions. Use Indonesian for collaboration and user-facing content unless otherwise requested.

## Guardrails
- Keep 1.x live and intact. No destructive migration, removal of legacy behavior, access to real customer finances or changes to production spreadsheets.
- Target Rp0 recurring infrastructure cost. Never enable paid plans/billing or buy domains without explicit approval.
- User owns their spreadsheet; no centralized financial database, financial telemetry, credential logging or secrets in source code. Use minimal OAuth scopes and dummy data.
- Issue #41 freezes new wishlist implementation during daily-use readiness. Preserve the backlog and validate the technical proof before considering a rewrite.
- Use separate branches and pull requests. Do not merge to main or trigger production deployment without owner approval. Keep documentation with changes. Never claim tests passed without running them and retaining evidence.
- UI: compact solid surfaces, no glassmorphism, responsive desktop/mobile, light/dark, restrained animations with reduced motion, accessible interactions. Google Sans subject to license. In-app user guide and contextual help are mandatory.
- Keep financial rules independent of UI and transport; integer rupiah, ledger, stable transaction IDs, transfer/fee rules and correction trail. Reconcile before changing existing semantics.

## First engineering task (after owner authorizes coding)
Read docs/INFRASTRUCTURE.md and docs/ENGINEERING_START.md. Inventory legacy source if available; report context gaps instead of claiming audit completion. Create a small buildable POC on a new branch, not a full app. Use mock data first. Verify npm install/build/tests as applicable; open a PR with evidence, risks and rollback. Real OAuth tests and initial Cloudflare deployment require owner participation. Do not use real production finance data.
