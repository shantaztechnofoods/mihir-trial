# Dashboard — `src/modules/dashboard/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- Home page: stock / PO / machine KPIs, recent stock movements, charts, quick links.
- Production line today (Rack → Assembly → Mechanical → Electrical → Trial → Ready) for logins that can view `machines`, with an optional 3D view.
- Owner Brief card (Super Admin / Admin only) and Data health card.

## Key files
19 tracked files:
`DashboardPage.jsx` (586), `Line3DView.jsx` (520), `LinePoster.jsx` (36), `MODULE.json` (60), `OwnerBrief.jsx` (125), `ProductionLinePanel.jsx` (411), `README.md` (113), `Spark.jsx` (23), `dashCounts.js` (176), `dashboard-v2.css` (270), `dashboard.css` (511), `dashboardStats.js` (111), `gpuCheck.js` (60), `index.js` (3), `line3d.css` (159), `line3d.js` (806), `lineSlide.js` (71), `photoCutout.js` (104), `productionLine.js` (288)

## Pages and handlers
Pages: `DashboardPage` (`src/modules/dashboard/DashboardPage.jsx:119`); nav id(s) `dashboard`.
`handle*` handlers: none (read-only / presentational module).
Read-only. App.jsx passes data plus `onNavigate={goToPage}`, `canView={canOpenPage}`, `ownerBriefUid` (admins only).

## Stores
From MODULE.json: `src/stores/pendingItemsStore.js`, `src/stores/stockMovementsStore.js`.

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): `pending_handover_items`, `pending_item_receipts`, `stock_movements`.
- RPCs reached (defining migrations): `fit_pending_part` (078_pending_part_fit); `receive_pending_part` (054_pending_item_receipts, 055_machine_hold, 058_department_rls, 074_dev_audit_safety); `receive_pending_part_once` (090_pending_receipt_once); `record_stock_movement` (013_record_stock_movement, 053_go_live_security, 074_dev_audit_safety).
- MODULE.json migrations: `012_stock_movements`.
- Edge Functions: none.

## Workflows and business rules
- All counts come from `dashCounts.js` / `dashboardStats.js` / `productionLine.js` (pure).
- Owner Brief reuses Analytics `isCountedPO` / `poAmount` (only allowed module dependency).
- Department heads shown under stage names are display only and grant no rights.
- Status is shown with icon + words, never colour alone.

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: none.
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- Not frozen. No `handlers.js`.

## Unit tests that read this module
- `tests/dashAnalyticsAuditHarden.test.mjs`, `tests/dashCounts.test.mjs`, `tests/dashboardLine.test.mjs`, `tests/purchaseAudit2.test.mjs`, `tests/regression.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: `dashboard-line`, `dashboard-v4-text`, `dashboard-v2`, `my-dashboard`, `go-live-workflows`, `owner-brief`.
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs

- 2026-12-23 (owner 18:22, MT end-to-end audit N1): Ready = finished and NOT dispatched (`utils/readyRule.js` `isReadyNow`) for the KPI, the stage chip and the line's Ready column; the column's big number is all Ready (it used to be Ready today, while its tap opened the full list); "N ready today" / "N dispatched" are small lines; the 3D poster's (`LinePoster.jsx`) Ready plate shows the same all-Ready number; "In Production" is unchanged (it already left dispatched machines out; `dashCounts.js` keeps that with the line's `finishedTotal`). Test `tests/readyRule.test.mjs`.
- 3D "took too long" clock starts only once the 3D area is on screen (62568f9); device check, 8 s fallback, context-lost guard (a97f528).
- 12 px text floor at 390/1366/1920 (c371b7a).
- Role-aware links and correct counts (0bf46b2); hardened against empty / partial / huge data (d8b8b89).

## Common mistakes
- Adding a Machine Tracker filter here (MT is locked — the stage tap reuses existing MT filters).
- Loading three.js eagerly (size + speed budgets).
- Computing counts differently from Machine Tracker (one time format, `formatDuration`).
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.
