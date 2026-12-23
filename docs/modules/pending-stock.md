# Pending Stock — `src/modules/pending-stock/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- Shortfalls left when a BOM was issued without enough stock: list, fulfil one line, fulfil a whole issue, clear all.
- Parts-arrived panel: owed Stores parts whose stock now covers the full owed qty, with an issue-now action and a bell alert.
- Read-only order status chip per short line ("On PO-123 · due 12 Dec").

## Key files
9 tracked files:
`MODULE.json` (62), `PartsArrivedPanel.jsx` (94), `PendingPage.jsx` (791), `README.md` (52), `handlers.js` (245), `index.js` (4), `partsArrivedIssue.js` (116), `pending-stock.css` (69), `pendingAllocation.js` (46)

## Pages and handlers
Pages: `PendingPage` (`src/modules/pending-stock/PendingPage.jsx:35`); nav id(s) `pending`.
`handle*` handlers (defined in this module unless noted):
- `handleClearPending` — `src/modules/pending-stock/handlers.js:25` — also in the Outward props
- `handleFulfillPending` — `src/modules/pending-stock/handlers.js:63` — via `guarded.fulfillPending` (key = row id or natural key); also passed to Order Pipeline
- `handleFulfillGroup` — `src/modules/pending-stock/handlers.js:153`
- `handleIssuePendingPart` — `src/modules/pending-jobs/handlers.js:303` — pending-jobs module, passed as `onIssuePendingPart`
Factory `createPendingStockHandlers(shell)`.

## Stores
From MODULE.json: `src/stores/pendingItemsStore.js`, `src/stores/pendingStore.js`.

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): `pending_handover_items`, `pending_item_receipts`, `pending_log`.
- RPCs reached (defining migrations): `fit_pending_part` (078_pending_part_fit); `fulfil_pending_on_inward` (074_dev_audit_safety, 080_db_hardening); `receive_pending_part` (054_pending_item_receipts, 055_machine_hold, 058_department_rls, 074_dev_audit_safety); `receive_pending_part_once` (090_pending_receipt_once).
- MODULE.json migrations: `003_transactional`, `012_stock_movements`, `013_record_stock_movement`, `026_items_critical`, `052_pending_item_outward`, `074_dev_audit_safety`.
- Edge Functions: none.

## Workflows and business rules
- Parts-arrived list shows only what `handleIssuePendingPart` would accept, oldest job first (a younger job never jumps the queue).
- Bell `parts_arrived_issue` only for logins with Outward → BOM; opens Pending Stock (store keeper has no Machine Tracker, owner rule 44).
- Two devices, one line: Give one / Give All save the row only while its qty is unchanged (data safety C-6).
- This is NOT the frozen Pending Jobs module (`src/modules/pending-jobs/`).

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: `outward.bom`, `pending.clear`, `pending.fulfill`, `pipeline.create`.
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- Not frozen.
- Logic lock rule (c) (`scripts/logic-lock.mjs`): any removed or changed line in this folder's `handlers.js` (and any `src/stores/*.js`, `*Rules.js`, migration) needs the `owner-approved-logic` label and an `Owner approval:` line. Pure additions pass.

## Unit tests that read this module
- `tests/regression.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: `bom-unselected`, `part-received-completes`, `store-audit`.
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs
- Give material / Give All atomic save (116): one retry key per pending row + qty (`stores/stockSaveAttempt.js`); pressed again after a lost answer → "Already saved", no second stock out; a changed qty is a new key (fix/atomic-retry-key, 2026-12-23; `tests/atomicRetryKey.test.mjs`).
- Esc must close View BOM and confirmation popups (b8128e8).
- One date format with Outward History (5b2ba57).
- Cross-device guard on pending give (1df8e3a); awaited saves and shared pending stock (c5999ea).

## Common mistakes
- Confusing pending *stock* (`pending_log`) with pending *jobs* (`pending_handover_items`, locked).
- Skipping the in-flight guard key on fulfil (double-tap double issue).
- Idempotency: stock writes must stay duplicate-safe.
- Store calls must stay gated by `isSupabaseEnabled()` with the localStorage path kept (local write first, Supabase mirror after).
- A new mutation must call `logAudit({type,…})` and add the type to `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs`.
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.
