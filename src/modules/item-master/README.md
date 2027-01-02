# Item Master — `src/modules/item-master/`

> Not frozen. Item Master is the owner's next big Trial work area: changes here should touch only this folder.

## What it does
Item Master: the item list, quick stock change, item detail with history, add / edit item, Excel import, archive / restore, default purchase rate, clear demo data (Trial only), and the Super Admin stock correction.

## Screens
- Item Master (nav `inventory` — the page id stays `inventory`, so roles, permissions (`canDo("inventory", …)`), the module switch and saved links are unchanged)

## Files
| file | lines |
|---|---|
| `AddItemModal.jsx` | 732 |
| `InventoryPage.jsx` | 1019 |
| `itemMasterAccess.js` (2027-01-01 owner 09:57) — `itemMasterTransferAllowed(canDo)`: a store login (issues BOMs, no purchase approval, no item add) gets no Export / Import | 10 |
| `ItemDetailModal.jsx` | 684 |
| `ItemImportModal.jsx` | 207 |
| `handlers.js` | 293 |
| `index.js` | 3 |
| `itemImport.js` | 230 |
| `item-master.css` | 18 |
| `PriceChangesSheet.jsx` | 103 — read-only "Price changes" sheet: items whose purchase rate changed in a period, biggest rise first |
| `itemDates.js` | 47 — pure date helpers for item history (display strings and ISO dates in one month bucket / sort order) |
| `itemHistory.js` | 62 — pure merge of this-session and DB item history rows without duplicates (`mergeItemHistory`; fallback key = code + change on a nearby day; rows added after the fetch always kept) |
| `itemVendor.js` | 17 — pure Vendor-column name (`itemVendorName`): current vendor-list name first, so a renamed vendor shows its new name |
| `stockCorrection.js` | 24 — pure helpers for the Super Admin "Correct stock" form (`canCorrectStock`, `stockCorrectionPreview`); the write stays `handleInventoryCorrection` |
| `itemSheetIO.js` (2027-01-01 owner 15:16–15:37) | pure rules of the Admin **Export sheet / Import sheet**: field catalog, nickname normalisation (`normNickname`, case / space-insensitive; `looseKey` for near-duplicate warnings), header auto-mapping (`suggestMapping`, `detectHeaderRowIndex`), export sheet + hidden `_erp_export` stock snapshot (stale-file guard), `buildImportPlan` (New / Update / Error / No change / Skipped, old → new diff, empty-cell rule, duplicates = every occurrence an error, Mark as same, inline edits), `toRpcRows`, local apply / undo with previous values; near-duplicate choice (owner 2027-01-02 11:46: `nearChoice` / `row.near`, Add to existing item pre-selected / Create new item, `bulkNearChoice`, `nearDuplicateLabel`); nothing guessed (owner 2027-01-02 16:36: placeholder code via `utils/itemCode.js`, "Uncategorised", `newItemDefaultsLine`; audit 16:46: `mappingConflicts`, `sheetReadOptions`, HSN never → Code) |
| `importHandlers.js` | `createItemImportHandlers(shell)`, called by `InventoryPage` (App.jsx passes `currentUser` + `setArchivedItems`; own in-flight lock): `handleApplyItemImport` (Supabase: `item_import_stage` + `item_import_commit`, one transaction; local: `applyPlanLocal`), `handleUndoItemImport` (24 hours, whole import), `handleListItemImports`. Admin only (Super Admin / Admin, never a store login) |
| `importApply.js` | lazy chunk: the apply / undo work (`applyItemImport`, `undoItemImport`) that `importHandlers.js` loads on demand, so the page chunk stays small |
| `ItemSheetIO.jsx` + `item-sheet-io.css` | lazy chunk: `ItemSheetExportDialog` (tick columns, with data or blank template, saved templates) and `ItemSheetImportWizard` (file → header row + mapping the admin must confirm → virtualized preview with inline fix / skip / Mark as same, problem rows download → apply → Undo) |
| `ItemExportDialog.jsx` + `item-export.css` (2027-01-01 owner 18:08–18:11) | lazy chunk: the ONE Export dialog (was `ItemSheetExportDialog` in `ItemSheetIO.jsx`): presets Stock / Minimum stock / Full item list (old Export) / Blank template, saved templates, folded Choose columns, one Download Excel |
| `itemExportPresets.js` (2027-01-01 owner 18:08–18:11) | pure: `EXPORT_PRESETS`, `exportPresetsFor(canSheet)`, `fullItemListRows` (the old Export columns) |
| `itemImportPreview.js` (2027-01-02 owner 16:36 / 16:46) | pure import-screen helpers: `newItemDefaultsLine` (what new items get when the file has no Code / Category / Item Name), `mappingConflicts` (two columns that look like one field), `sheetReadOptions` (CSV read as text) |

`index.js` is the public surface — the app shell imports only from it: `InventoryPage`.
`itemImport.js` (Excel parsing / item-code generation) moved here from `src/utils/` — only Item Master uses it.
`item-master.css` holds the Item Master table styles (moved from `src/world-ui.css`, modules/item-master-css; imported by
`InventoryPage.jsx`, so it loads with this folder's chunk). `.wu-status` stays in `world-ui.css` — it is the shared `StatusBadge`.

## How it plugs into the app
Moved here from `src/modules/inventory/` as a pure move (modules/item-master, owner/handler yes 27 Nov 2026, 17:43;
proven by `node scripts/split-accounting.mjs`: whole-file moves + handler bodies, 0 missing, 0 extra).
The writes live in this folder's `handlers.js` — `createItemMasterHandlers(shell)`: `handleCreateItemRow`,
`handleUpdateItemRow`, `handleDeleteItemRow`, `handleRestoreItemRow`, `handleSetItemDefaultRate`,
`handleBulkAddItems`, `handleInventoryCorrection` (defined but not wired to any page; removing it is the owner's call).
App.jsx calls the factory and wires the results exactly as before: `<InventoryPage onCreateItem onUpdateItem
onDeleteItem={guarded.deleteItemRow} onRestoreItem={guarded.restoreItemRow} onBulkAddItems>`, and
`handleSetItemDefaultRate` also goes to Outward (BOM issue), Machine Tracker and Order Pipeline as a prop.
Shell keys used: `currentUser`, `items`, `logAudit`, `setArchivedItems`, `setItems` (`requiresShell` 4).
Shell API it is passed: `handleUpdateStock`, `logAudit`. Page props and the nav entry are still built in
App.jsx / `src/app/layout/navItems.js` (Phase D).

Lower layers used: `src/stores/itemsStore.js` (items are also read by Purchase, so the store stays shared),
`src/shared/*` (see MODULE.json), `src/config/env.js`.

## Data
Tables: `items` (incl. `nickname`, migration 122), `item_history`, `audit_log` (through `itemsStore`); `item_import_batches` / `item_import_batch_rows` (through `src/stores/itemImportStore.js`, migration 122). Migrations: see MODULE.json `migrations`.
Edge Functions / serverless: _none_

## Permissions
`inventory.add`, `inventory.adjust`, `inventory.delete`, `inventory.edit` (page id `inventory`).

## Audit event types
`item_import_applied`, `item_import_undone`, `stock_import_correction` (2027-01-01, sheet import), `item_created`, `item_updated`, `item_archived`, `item_restored`, `inventory_add`, `inventory_edit`, `inventory_delete`, `stock_adjust`, `inventory_correction`

## Tests
`tests/itemSheetIO.test.mjs` (+ fixtures `tests/fixtures/item-import/`), `tests/db/122_item_nickname_import_tests.sql`, `tests/e2e/item-sheet-io.mjs`, `tests/itemImport.test.mjs`, `tests/archive.test.mjs`, `tests/regression.test.mjs` (size floor for this folder).
Browser suites: `store-audit`, `perf-budget`, `no-delete`.

## Replace this module in the Live ERP
Copy this whole folder over `src/modules/item-master/` in Live. If Live's App.jsx already calls
`createItemMasterHandlers(shell)` with the same names, nothing else is needed.

**ONE Export + ONE Import** (owner 2027-01-01 18:08–18:11): the header has one **Export** and one **Import**. Admin Export opens `ItemSheetExportDialog` with presets (Stock, Minimum stock, Full item list = the old Export file, Blank template, saved templates) and a folded **Choose columns**; other logins keep the old one-tap Export. Admin Import opens `ItemSheetImportWizard` (compact **Columns look right?** check → **Check and save** with a plain summary line, problem rows first, **Save**) with an **Old format import** link to `ItemImportModal`; a non-admin login with item add opens `ItemImportModal` directly. Helpers `EXPORT_PRESETS`, `exportPresetsFor`, `fullItemListRows`, `mappingSummary`, `importSummaryLine`, `pinProblemRows` in `itemSheetIO.js`.
