# Inward — `src/modules/inward/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- Record goods received into stores (manual inward) with vendor, qty and notes.
- On receipt, auto-fulfil open Pending Stock shortfalls for that item.
- Inward Log view + Excel export; Admin undo of an inward entry (reason, audited).

## Key files
9 tracked files:
`InwardPage.jsx` (343), `MODULE.json` (76), `README.md` (53), `handlers.js` (196), `index.js` (3), `inward.css` (8), `inwardDraft.js` (50), `inwardLog.js` (62), `inwardVendor.js` (26)

## Pages and handlers
Pages: `InwardPage` (`src/modules/inward/InwardPage.jsx:30`); nav id(s) `inward`.
`handle*` handlers (defined in this module unless noted):
- `handleAddInward` — `src/modules/inward/handlers.js:43`
- `handleInwardComplete` — `src/modules/inward/handlers.js:57`
- `handleUndoStockEntry` — `src/modules/inward/handlers.js:146` — wired only when `isAdminUser && canDo("inventory","adjust")` (App.jsx `canUndoStockEntries`)
- `handleUpdateStock` — `src/app/App.jsx:1201` — shell (App.jsx), passed in as a prop
Factory `createInwardHandlers(shell)`; App.jsx passes `onInwardComplete`, `onAddInward`, `onUndoEntry` to `<InwardPage>`.

## Stores
From MODULE.json: `src/stores/inwardStore.js`, `src/stores/localDate.js`, `src/stores/pendingStore.js`.

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): `inward_log`, `pending_log`.
- RPCs reached (defining migrations): `fulfil_pending_on_inward` (074_dev_audit_safety, 080_db_hardening).
- MODULE.json migrations: `002_master`, `003_transactional`, `011_inventory_engine_items`, `012_stock_movements`, `013_record_stock_movement`, `074_dev_audit_safety`.
- Edge Functions: none.

## Workflows and business rules
- Stock goes up only through Inward / PO receive (and Super Admin / adjust) — migration 087 `stock_increase_inward_only`; every change is a `stock_movements` row via `record_stock_movement`.
- With Supabase, the auto-fulfil stock-out and the pending rows are one transaction (`fulfil_pending_on_inward`, migration 074); local mode keeps the old path.
- Vendor pre-fill follows the item's 1st → 2nd → 3rd vendor preference (`inwardVendor.js`); the vendor stays selected after a save, only item / qty / notes clear.
- The form is kept as a per-user draft for a day and restored after a refresh (`inwardDraft.js`); cleared on Submit / Clear.
- Log-row save is retried and duplicate-safe (`saveWithRetry` + `idempotentSave`).
- Qty rules from `shared/qtyRules.js` (whole numbers for Nos items); a vendor typed but not picked is refused.

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: `inventory.adjust`, `inward.submit`.
- Undo needs Admin/Super Admin **and** `inventory.adjust` (`App.jsx` `canUndoStockEntries`).
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- Not frozen (MODULE.json `frozen: false`).
- Logic lock rule (c) (`scripts/logic-lock.mjs`): any removed or changed line in this folder's `handlers.js` (and any `src/stores/*.js`, `*Rules.js`, migration) needs the `owner-approved-logic` label and an `Owner approval:` line. Pure additions pass.

## Unit tests that read this module
- `tests/regression.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: `store-audit`, `part-received-completes`, `inward-outward-stock`, `stress-fixes`.
- Component rule (`InwardPage`) adds: `ui-polish-phone`, `perf-budget`, `no-delete`, `item-media`, `keyboard-rows-cards`, `im-rows-load`, `vendor-preference`, `role-visibility`.
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs
- The atomic save (116) sends ONE retry key per logical save, kept in localStorage per user (`stores/stockSaveAttempt.js`): Save pressed again after a lost answer, or after a reload, re-sends the same key and the database replays "Already saved" (no second stock move). New key after a confirmed save, Clear, or a changed item / qty / vendor / notes (fix/atomic-retry-key, 2026-12-23; `tests/atomicRetryKey.test.mjs`).
- Undo matches the marker by DB id first, natural key only for older events (b2a2775); undone on another device → "Already undone by X" (1df8e3a).
- Enter key must respect `inward.submit` (19f0ecf).
- Vendor preference compare must use `sameId` (adc4b7b); preference was once lost and restored (4fdc055).
- Decimal auto-fill is rounded so no ghost 0.00000000000000006 remains (FEATURE-MAP §3).
- Failed saves must surface, not vanish (5b8a0b8).

## Common mistakes
- Writing stock directly instead of through `handleUpdateStock` / `record_stock_movement` (breaks the movement ledger and idempotency).
- Fulfilling locally when the Supabase RPC already did it.
- Store calls must stay gated by `isSupabaseEnabled()` with the localStorage path kept (local write first, Supabase mirror after).
- A new mutation must call `logAudit({type,…})` and add the type to `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs`.
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.
