# Reports (History & Reports, Report Center, machine reports) — `src/modules/reports/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- History & Reports: audit-history tabs with CSV / Excel / PDF export.
- Report Center: KPIs, tables, department scoreboard, exports.
- Printable machine reports (Company A-to-Z, Customer, On hold, Pending jobs) with letterhead / signature / A4 print.

## Key files
19 tracked files:
`AtoZMachineReport.jsx` (542), `HistoryPage.jsx` (1210), `MODULE.json` (86), `MachineReports.jsx` (315), `README.md` (81), `ReportCenterPage.jsx` (820), `history.css` (28), `historyDate.js` (34), `historyExport.js` (33), `i18n.js` (47), `index.js` (11), `poTotals.js` (101), `reportCenterLogic.js` (142), `reportFlow.jsx` (222), `reportFormat.js` (568), `reportMaster.js` (106), `reportNumbers.js` (66), `reportParts.jsx` (234), `reportV4.css` (338)

## Pages and handlers
Pages: `HistoryPage` (`src/modules/reports/HistoryPage.jsx:214`), `ReportCenterPage` (`src/modules/reports/ReportCenterPage.jsx:20`); nav id(s) `history`, `reports`.
`handle*` handlers: none (read-only / presentational module).
Read-only; reads what other modules write. Machine Tracker loads the machine reports on demand (`machine-tracker/lazyReports.jsx`).

## Stores
From MODULE.json: `src/stores/localDate.js`, `src/stores/pendingItemsStore.js`.

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): `pending_handover_items`, `pending_item_receipts`.
- RPCs reached (defining migrations): `fit_pending_part` (078_pending_part_fit); `receive_pending_part` (054_pending_item_receipts, 055_machine_hold, 058_department_rls, 074_dev_audit_safety); `receive_pending_part_once` (090_pending_receipt_once).
- MODULE.json migrations: `004_audit`.
- Edge Functions: none.

## Workflows and business rules
- Durations use `formatDuration` working minutes (one time format, `tests/oneTimeFormat.test.mjs`); CSV / Excel keep minutes.
- Totals leave rejected and cancelled POs out (b25c3c0, e364456).
- CSV cells are escaped (f11efae).
- Report language strings in `i18n.js`.

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: none.
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- Not frozen; it prints the frozen Trial Certificate sheet via `trial-certificate/index.js` — don't change that sheet from here.

## Unit tests that read this module
- `tests/rackSlots.test.mjs`, `tests/regression.test.mjs`, `tests/staffMode.test.mjs`, `tests/workCalendar.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: `reports-v2`, `reports-pdf`, `perf-budget`.
- Component rule (`PendingJobsReport`) adds: `bom-unselected`, `part-received-completes`, `store-audit`.
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs
- A plain yyyy-mm-dd day must not shift west of UTC (2b09a89).
- Text quantities add as numbers — no "0510"; bad time shows — not "Invalid Date" (f8350a5).
- `reports/index.js` must stay pure re-exports (651c43d).

## Common mistakes
- Importing Machine Tracker from reports (creates a cycle; ARCHITECTURE dependency rules).
- Parsing dates with `new Date("yyyy-mm-dd")` (UTC shift).
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.
