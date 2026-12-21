# Item Master — `src/modules/item-master/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- Item list with stock status (critical / low / safe / idle), search, sort, location.
- Add / edit item, item detail with history and media, Excel import, archive / restore (never hard delete).
- Default purchase rate, vendor 1st/2nd/3rd preference, Clear Demo Data (archives), Super Admin stock correction.

## Key files
15 tracked files:
`AddItemModal.jsx` (756), `InventoryPage.jsx` (1154), `ItemDetailModal.jsx` (796), `ItemImportModal.jsx` (215), `MODULE.json` (88), `PriceChangesSheet.jsx` (103), `README.md` (65), `handlers.js` (388), `index.js` (3), `item-master.css` (120), `itemDates.js` (76), `itemHistory.js` (62), `itemImport.js` (332), `itemVendor.js` (17), `stockCorrection.js` (24)

## Pages and handlers
Pages: `InventoryPage` (`src/modules/item-master/InventoryPage.jsx:438`); nav id(s) `inventory` (page id kept for roles and links).
`handle*` handlers (defined in this module unless noted):
- `handleCreateItemRow` — `src/modules/item-master/handlers.js:32`
- `handleUpdateItemRow` — `src/modules/item-master/handlers.js:66`
- `handleDeleteItemRow` — `src/modules/item-master/handlers.js:106` — archives; wired via `guarded.deleteItemRow`
- `handleRestoreItemRow` — `src/modules/item-master/handlers.js:127` — via `guarded.restoreItemRow`
- `handleSetItemDefaultRate` — `src/modules/item-master/handlers.js:156` — also passed to Outward, Machine Tracker and Order Pipeline
- `handleBulkAddItems` — `src/modules/item-master/handlers.js:203`
- `handleInventoryCorrection` — `src/modules/item-master/handlers.js:318` — wired as `onCorrectStock` only for `super_admin` with `inventory.adjust` (App.jsx); the folder README's "not wired" note is stale
- `handleUpdateStock` — `src/app/App.jsx:1201` — shell (App.jsx)
Factory `createItemMasterHandlers(shell)` in `handlers.js`.

## Stores
From MODULE.json: `src/stores/itemsStore.js`, `src/stores/localDate.js`.

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): `item_history`, `items`, `users`.
- RPCs: none.
- MODULE.json migrations: `002_master`, `011_inventory_engine_items`, `012_stock_movements`, `013_record_stock_movement`, `014_repair_item_history`, `016_item_media`, `017_storage_buckets`, `018_po_gst_and_item_gst_rate`, `020_items_default_purchase_rate`, `026_items_critical`, `062_harden_load_indexes`, `074_dev_audit_safety`.
- Edge Functions: none.

## Workflows and business rules
- Editing an item never changes stock (`itemsStore` + DB trigger `items_stock_guard`, migration 074).
- Delete = archive with Restore; nothing is hard-deleted (migration 070 `no_hard_delete`).
- Idle stock = stock > 0 and no inward/outward for 90+ days (`utils/idleStock.js`), show-only.
- Excel import skips rows repeated inside one sheet ("Repeated — skipped"); import updates keep items only the fresh list had (6ad3778).
- Clear Demo Data: Admin/Super Admin only, typed ARCHIVE confirm, archives (restorable).
- Recommended order qty = max(2×min − stock, min) (FEATURE-MAP §22 #6).

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: `inventory.add`, `inventory.adjust`, `inventory.delete`, `inventory.edit`, `pipeline.approve`.
- Clear Demo Data needs `isAdminUser(currentUser)` (App.jsx `canClearDemoData`) plus `inventory.delete`.
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- Not frozen; README calls it the owner's next big Trial work area — keep changes inside this folder.
- Logic lock rule (c) (`scripts/logic-lock.mjs`): any removed or changed line in this folder's `handlers.js` (and any `src/stores/*.js`, `*Rules.js`, migration) needs the `owner-approved-logic` label and an `Owner approval:` line. Pure additions pass.

## Unit tests that read this module
- `tests/archive.test.mjs`, `tests/itemImport.test.mjs`, `tests/regression.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: `store-audit`, `perf-budget`, `no-delete`, `inward-outward-stock`, `item-media`, `im-rows-load`.
- Component rule (`InventoryPage`) adds: `ui-polish-phone`, `stress-fixes`, `keyboard-rows-cards`, `vendor-preference`, `role-visibility`.
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs
- "1e3" typed as qty and opening-stock rules on Add Item (7a95b0d).
- Location column must sort by location; money shown with 2 decimals (8965343).
- Vendor preference was lost once and restored (4fdc055) — never remove it without the owner's yes.
- Keyboard access for clickable rows (76b58a9); phone layout of media Remove (3e3100f).

## Common mistakes
- Letting an edit path touch `stock` (DB guard will refuse; UI then shows a false save).
- Using a hard DELETE instead of archive.
- Adding heavy imports to `InventoryPage.jsx` without lazy-loading (chunk size budget).
- Store calls must stay gated by `isSupabaseEnabled()` with the localStorage path kept (local write first, Supabase mirror after).
- A new mutation must call `logAudit({type,…})` and add the type to `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs`.
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.
