# Analytics — `src/modules/analytics/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- Charts of purchases, stock and spend (recharts via `shared/components/LazyCharts.jsx`).
- Exports `isCountedPO` / `poAmount` used by Dashboard and Reports.

## Key files
6 tracked files:
`AnalyticsPage.jsx` (266), `MODULE.json` (35), `README.md` (65), `chartColors.js` (34), `index.js` (5), `poAnalytics.js` (90)

## Pages and handlers
Pages: `AnalyticsPage` (`src/modules/analytics/AnalyticsPage.jsx:68`); nav id(s) `analytics`.
`handle*` handlers: none (read-only / presentational module).
Read-only; props from App.jsx (`items`, `pos`, `vendorList`, `settings`).

## Stores
None listed in MODULE.json.

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): none.
- RPCs: none.
- MODULE.json migrations: none.
- Edge Functions: none.

## Workflows and business rules
- `poAnalytics.js` decides which POs count and their amount — Dashboard Owner Brief and Reports rely on it.

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: none.
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- Not frozen. No `handlers.js`.

## Unit tests that read this module
- `tests/dashAnalyticsAuditHarden.test.mjs`, `tests/regression.test.mjs`, `tests/settingsAuditAnalyticsAi.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: `ui-polish-phone`, `perf-budget`, `store-audit`, `po-receive-local`, `po-full-cycle`, `po-reverse-receive`, `stress-fixes`, `item-media`, `po-zero-rate`, `low-stock-drafts`.
- Component rule (`AnalyticsPage`) adds: `no-delete`, `keyboard-rows-cards`, `vendor-preference`, `import-fresh-dedupe`.
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs
- Empty months show as 0; one ₹ format (aed25f5).
- Honest numbers across Reports/Dashboard/Analytics (9a6d109).
- Null-safe against empty/partial data (d8b8b89).

## Common mistakes
- Changing `isCountedPO` / `poAmount` without checking Dashboard and Reports.
- Importing recharts directly instead of `LazyCharts` (bundle size).
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.
