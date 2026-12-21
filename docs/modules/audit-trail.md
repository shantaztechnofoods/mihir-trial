# Audit Trail — `src/modules/audit-trail/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- Read-only view of the append-only `audit_log` (who did what, when), filters, export.

## Key files
7 tracked files:
`AuditHistoryPage.jsx` (544), `MODULE.json` (44), `README.md` (68), `audit-trail.css` (11), `auditFetch.js` (70), `auditMerge.js` (105), `index.js` (5)

## Pages and handlers
Pages: `AuditHistoryPage` (`src/modules/audit-trail/AuditHistoryPage.jsx:188`); nav id(s) `audit`.
`handle*` handlers: none (read-only / presentational module).
Reads `audit_log` directly (`auditFetch.js`) and merges local rows (`auditMerge.js`).

## Stores
From MODULE.json: `src/stores/localDate.js`.
Also `src/auth/auditStore.js` (`getAuditLog`, `subscribeAudit`).

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): none; `audit_log` (read directly by `auditFetch.js`).
- RPCs: none.
- MODULE.json migrations: `004_audit`, `010_fix_audit_user_fk`.
- Edge Functions: none.

## Workflows and business rules
- Audit log is append-only.
- Dates filter in IST on any device zone; one DB read at a time (d8b8b89).

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: none.
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- Not frozen. No `handlers.js`.

## Unit tests that read this module
- `tests/auditTrailRestore.test.mjs`, `tests/dashAnalyticsAuditHarden.test.mjs`, `tests/regression.test.mjs`, `tests/settingsAuditAnalyticsAi.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: `perf-budget`.
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs
- CSV starts with the UTF-8 mark so Excel shows ₹ (cc23302).
- Local rows below the loaded DB window are hidden while older pages exist (a2dc5f8); local-only failed saves kept (d293807).

## Common mistakes
- Writing or deleting audit rows from here.
- Formatting CSV cells without escaping (f11efae).
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.
