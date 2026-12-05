# GT2 Design System 2.0 — refinement handoff (2026-12-05)

Status: design reference only, not production. Owner requested archiving all recent design work. Standalone HTML v0.1 is the existing prototype; v0.2 below is a backlog, not implemented. All example amounts synthetic. No live financial data, secrets, or workbook IDs.

## Visual baseline
Sage & Ink, mobile-first, responsive flex/grid, outline icons, stronger typography hierarchy, consistent whitespace, light/dark, no glassmorphism. Preserve five navigation destinations: Ringkasan, Riwayat, Catat, Rencana, Utang. Keep Catat prominent. Use Indonesian dates and integer rupiah with dot thousands separators. Avoid redesigning approved visuals during integration.
Tokens: primary #365E49, soft #E4ECE2, ink #202A25, canvas #F1F3EF, surface #FFFFFF, border #E0E6DF; success #39765B, warning #956B17, danger #B54444.

## Rencana
Read-only summary first, edit via bottom sheet. Salary estimate and payday; allocation segmented bar and amounts per category; presets 50/30/20, 60/25/15, 70/20/10. Active preset must match stored allocation (owner screenshot showed possible mismatch). Extra income toggle with explanation, clear save feedback. Example 5m salary at 70/20/10 = 3.5m/1m/500k. Budget below cash flow on Ringkasan.

## Semantic states and debt
Owner requirement: monthly installment burden >15% warning yellow, >=25% danger red; <=15% normal. Proposed denominator monthly income estimate; missing/zero income yields unavailable, not 0%. Verify against GT1 before integration. Audit GT1 error, warning, success, loading, empty and budget states; do not claim parity before audit. Use text/icon as well as color. Debt card: distinguish remaining principal, original principal, paid principal and payoff progress; never use share of aggregate debt as payoff progress. Proposed 0% red status/marker (zero-width fill remains zero), early red, middle amber, near completion green, 100% paid green. Exact progress thresholds provisional; do not color whole cards. Due today warning, overdue danger. Preserve linked installment recording via Catat, one debit only; internal transfer principal excluded from income/expense, fee separate. No changes to financial engine without separate review.

## Statistics
Grouped bar chart income vs expense by week/month/pay cycle; donut (pie alternative) expense distribution with total in center and category legend; horizontal budget realization bars; balance trend line. Ringkasan: cash flow, budget, debt progress; Rencana: allocation donut; Riwayat: filtered statistics; Utang: installment ratio and payoff progress. No extra navigation for MVP. SVG lightweight responsive charts, dark mode, labels and empty states. Derive all numbers from existing engine, avoid double counting, exclude internal transfer principal. Illustrations not financial fixtures.

## Native-like iOS motion (v0.2 backlog)
PWA, not SwiftUI. Press scale ~0.96 with 90ms feedback and spring return; micro 180ms, state 250ms, spring 350–450ms, chart reveal 650–850ms. Smooth tab content transitions, bottom sheet slide/spring + drag-to-dismiss, modal scale/opacity, animated balance numbers, bar growth, donut reveal, progress interpolation, toggle spring, save loading/checkmark/success, gentle invalid shake with message, skeleton, expand detail, swipe actions with confirmation. Safe areas, keyboard handling, momentum scrolling, sticky navigation, touch targets. Respect prefers-reduced-motion; avoid transition:all, heavy libraries, fake haptics, animation delaying input. Physical iOS Safari verification required.

## Storage visibility
Settings card: Google Sheets / personal storage, actual connected status, active account, workbook name, last successful sync if available, verified link 'Buka spreadsheet' opening exact connected workbook. Do not invent URL/status, expose tokens, change sharing or create duplicate workbooks. Show disconnected/error state. User owns data; no financial backend storage. Actual workbook location currently unverified.

## Integration and acceptance
Design -> executable HTML/CSS reference -> Codex integration -> visual regression -> release. Functional pass is not visual pass. Compare screenshots at mobile/tablet/desktop, light/dark, physical Safari keyboard/date overlap, no overflow; verify states and motion. v0.1 prototype uses synthetic reset-on-refresh data; no Sheets integration. Do not treat as production logic. Preserve approved visual design; material deviations need review.
Authentication is separate: PR96 merged d531a2c, reconnect improvement not true persistent session; deployment pending. Existing release gate/preflight checkpoint Issue41 comment 7437148391. Do not merge/deploy this design branch or change infrastructure as part of archiving. Prioritize pending private release before integrating refinement. No new costs.
