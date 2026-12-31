# Outward (+ BOM issue) — `src/modules/outward/`

> **Partly frozen:** partly — the Outward BOM issue (rack / direct production) is part of the frozen production flow;
> This folder was `src/modules/inventory/` (renamed by modules/outward, pure move). Item Master moved to `src/modules/item-master/`, Inward to `src/modules/inward/` and Pending Stock to `src/modules/pending-stock/` (pure moves).

## What it does
Stock movements: Outward (manual issue and BOM issue to a rack or straight to production) and Pending Stock (shortfalls waiting for material).

## Screens
- Outward (nav `outward`, also embedded at the top of Machine Tracker)

## Files
| file | lines |
|---|---|
| `OutwardPage.jsx` | 1135 |
| `handlers.js` | 479 |
| `index.js` | 5 |
| `outwardPhone.js` | 2026-12-31 (owner 09:46, mobile-friendly) — loaded with `import()` by `OutwardPage.jsx`: pulls in `outwardPhone.css` (Outward History rows as cards on a phone) and `bomIssuePhone.css` (BOM issue / Fill Rack / Direct Production drawer on a phone: lines as cards, - / + steppers, header actions and filter chips in one swipe row, compact sticky footer) as their own small CSS file; desktop unchanged |
| `directIssue.js` | 35 — 2026-12-31 (owner 16:56, migration 118): a Direct Production issue opens the BOM Issued → Assembly hand-over (Assembly accepts it before work); `sendDirectToAssembly` |
| `abortMachine.js` | 19 — pure helpers used by `handleAbortMachineCreate`: how a half-created machine is taken back out (rack RPC or hold + ask Super Admin) |
| `historyQty.js` | 19 — Outward History "Qty" cell: never adds different units together (`historyQtyLabel`) |
| `toastDuration.js` | 7 — how long an Outward toast stays: only a finite number above 0 sets it, else 3.5 s (`toastDurationMs`) |
| `issueGuards.js` | 29 — BOM issue: the serial is checked again right before the machine is created (`activeSerialClash`, 2026-12-07) |
| `lazyBom.jsx` | BOM editor parts (BOMDrawer, Paste from Excel, line check points, checklist slots) load from their own chunk after the page draws, through `../bom/index.js` (perf WP8, 2026-12-11) |
| `pendingIdAdopt.js` | After a BOM issue's shortfall rows are saved, each line on screen gets ITS OWN database id, matched by issue + code + occurrence, so two lines with the same code never share one id (`adoptSavedPendingIds`, data-safety hunt #3, 2026-12-17) |
| `outwardDraft.js` | Manual Outward draft: a half-filled entry survives a refresh, one per user, never issued by itself (audit 07-6, 2026-12-11) |

`index.js` is the public surface — the app shell and other modules import only from it:
`OutwardPage`

`outward.css` holds the Outward-only styles (the touch-screen size of the BOM card ⋮ button, `.bom-kebab`), moved from
`src/index.css` (modules/outward-css) and imported by `OutwardPage.jsx`.

## How it plugs into the app
The screens here are presentational: state and every write (handler) still live in the app shell
`src/app/App.jsx` and come in as props. Handlers wired into this module's components:

| component | prop | App.jsx handler(s) |
|---|---|---|
| `<OutwardPage>` | `...spread` | `handleUpdateStock`, `handleSetItemDefaultRate`, `handleUpdateBOM`, `handleCreateBOM`, `handleRenameBOM`, `handleAddOutward`, `raiseNotIssuedJobs`, `handleClearPending`, `handleCreateMachine`, `handleAbortMachineCreate`, `handleRemoveRackMachine`, `handleDuplicateBOM`, `handleDeleteBOM`, `computeBOMDeletionInfo`, `handleCreateChecklistTemplate`, `handleUpdateChecklistTemplate`, `handleDeleteChecklistTemplate`, `handleSaveBomChecklist`, `flashSaveError` |

**Phase C (docs/SHELL-CONTEXT.md):** the Item Master / Inward / Pending Stock writes —
`handleInwardComplete`, `handleCreateItemRow`, `handleUpdateItemRow`, `handleDeleteItemRow`,
`handleRestoreItemRow`, `handleSetItemDefaultRate`, `handleBulkAddItems`, `handleClearPending`,
`handleFulfillPending`, `handleFulfillGroup` — now live in this folder's `handlers.js`
(`createOutwardHandlers(shell)` (was `createInventoryHandlers`), moved verbatim; App.jsx calls it and wires the results as before,
incl. `guarded.fulfillPending` / `deleteItemRow` / `restoreItemRow` and the Order Pipeline props
`onFulfillPending` / `onSetItemDefaultRate`). The inline `onAddInward` arrow stays in App.jsx
(turning it into a named handler would not be a pure move). The **frozen** Outward BOM-issue writes
(`handleAddOutward`, `raiseNotIssuedJobs`, `handleCreateMachine`, `handleAbortMachineCreate`,
`handleRemoveRackMachine`) moved into the same `handlers.js` too (modules/c-bom-issue, owner/handler
yes for Trial, 27 Nov 2026) — still owner-locked: change them only with the owner's yes
(skill `shantaz-erp-frozen-modules`). `handleRemoveRackMachine` is also registered as
`shell.call("inventory.removeRackMachine")` for bom's `handleDeleteBOM` (the shell.call names keep their
`inventory.` prefix so the frozen bom / pending-jobs folders are untouched; owner in SHELL_CALLS = `outward`). The BOM handlers live in
`modules/bom/handlers.js`. The Item Master writes (`handleCreateItemRow`, `handleUpdateItemRow`,
`handleDeleteItemRow`, `handleRestoreItemRow`, `handleSetItemDefaultRate`, `handleBulkAddItems`,
`handleInventoryCorrection`) moved on to `modules/item-master/handlers.js` (modules/item-master); `handleInwardComplete` to
`modules/inward/handlers.js` (modules/inward); `handleClearPending`, `handleFulfillPending`,
`handleFulfillGroup` to `modules/pending-stock/handlers.js` (modules/pending-stock). `handleUpdateStock` and `saveFailed` are shell API. Needs `SHELL_API` ≥ 6
(`requiresShell` in MODULE.json).

Depends on other modules (imported through their `index.js`): `modules/bom`
Shared code used: `src/shared/components/ItemSearchSelect.jsx`, `src/shared/components/LeadIcon.jsx`, `src/shared/components/MoreRowsNote.jsx`, `src/shared/components/VendorSearchSelect.jsx`, `src/shared/components/useProgressiveCount.js`, `src/shared/format.js`, `src/shared/loadXlsx.js`, `src/shared/machineStages.js`, `src/shared/ui/Topbar.jsx`, `src/shared/ui/primitives.jsx`
Lower layers used: `src/utils/`
Used by: `app/App.jsx (shell)`

## Data: stores, tables, functions
Store functions called (by this module directly, or by the handlers above):
- `src/auth/AuthContext.jsx` → `useAuth`
- `src/auth/auditStore.js` → `appendAuditWithUser`
- `src/stores/bomsStore.js` → `bomCreate`
- `src/stores/bomsStore.js` → `bomDelete`
- `src/stores/bomsStore.js` → `bomRename`
- `src/stores/bomsStore.js` → `bomUpdate`
- `src/stores/checklistsStore.js` → `createTemplate`
- `src/stores/checklistsStore.js` → `deleteTemplate`
- `src/stores/checklistsStore.js` → `updateTemplate`
- `src/stores/itemsStore.js` → `fetchItems`
- `src/stores/itemsStore.js` → `itemCreate`
- `src/stores/itemsStore.js` → `itemDelete`
- `src/stores/itemsStore.js` → `itemUpdate`
- `src/stores/itemsStore.js` → `updateStockAndHistory`
- `src/stores/machinesStore.js` → `machineAppendHistory`
- `src/stores/machinesStore.js` → `machineCreate`
- `src/stores/machinesStore.js` → `machineDelete`
- `src/stores/machinesStore.js` → `updateMachineBomKey`
- `src/stores/outwardStore.js` → `createOutward`
- `src/stores/outwardStore.js` → `deleteOutwardByIssueId`
- `src/stores/outwardStore.js` → `updateOutwardRef`
- `src/stores/pendingItemsStore.js` → `createPendingItem`
- `src/stores/pendingStore.js` → `bulkCreatePending`
- `src/stores/pendingStore.js` → `clearAllPending`
- `src/stores/pendingStore.js` → `pendingDelete`
- `src/stores/pendingStore.js` → `pendingUpdate`
- `src/stores/pendingStore.js` → `updatePendingBomKey`

Database tables touched through those stores: `audit_log`, `bom_definitions`, `checklist_responses`, `checklist_templates`, `item_history`, `items`, `machine_log`, `outward_log`, `pending_handover_items`, `pending_item_receipts`, `pending_log`, `users`
Database functions (RPC): `machine_append_history`, `receive_pending_part`
Migrations this module relies on (by file name in `supabase/migrations/`): `002_master`, `003_transactional`, `011_inventory_engine_items`, `012_stock_movements`, `013_record_stock_movement`, `014_repair_item_history`, `016_item_media`, `017_storage_buckets`, `018_po_gst_and_item_gst_rate`, `020_items_default_purchase_rate`, `026_items_critical`, `052_pending_item_outward`, `062_harden_load_indexes`
Edge Functions / serverless: _none_

## Permissions (`canDo(module, action)` keys checked here or in its handlers)
`inventory.add`, `inventory.adjust`, `inventory.delete`, `inventory.edit`, `inward.submit`, `machines.configDept`, `outward.bom`, `outward.editBOM`, `outward.manual`, `pending.clear`, `pending.fulfill`, `pipeline.create`
The database (RLS policies) is the real enforcer; the UI gates only hide buttons.

## Audit event types (written by this module or its handlers)
`bom_created`, `bom_archived`, `bom_restored`, `bom_duplicated`, `bom_renamed`, `bom_updated`, `checklist_template_created`, `checklist_template_archived`, `checklist_template_restored`, `checklist_template_updated`, `inventory_add`, `inventory_delete`, `inventory_edit`, `item_created`, `item_archived`, `item_restored`, `item_updated`, `machine_created`, `machine_issue_aborted`, `machine_rack_removed`, `outward_bom`, `outward_manual`, `pending_cleared`, `pending_fulfilled`, `pending_item_raised`, `rack_crate_filled`, `rack_slot_assigned`, `stock_adjust`
Every audit type is also listed in `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs` when it must never disappear.

## Tests
Unit / static tests that read this module: `tests/moduleSwitch.test.mjs`; plus `tests/regression.test.mjs` (inventory + size floor for this folder).
Browser suites (`tests/e2e/`): `store-audit`, `bom-unselected`, `go-live-workflows`, `fill-rack-pending-item`, `harden-stress`

## How to verify it
Add an item, change its stock, receive an Inward, issue a manual Outward, issue a BOM to a rack, check the shortfall appears in Pending Stock and can be fulfilled.

Automated: `npm test && npm run build`, then `E2E_ONLY=<suite> scripts/ship.sh check` for the suites above (full `scripts/ship.sh check` before any PR).

## Deploy / replace this module in the Live ERP
See `docs/MODULE-PROMOTION.md`. In short:
1. Copy this whole folder from the Trial ERP over `src/modules/outward/` in Live (replace, do not merge by hand).
2. Diff `index.js`: every name other modules import must still be exported (`npm run build` fails if not).
3. The handlers in `handlers.js` travel with the folder. Run `node scripts/module-check.mjs outward --against <live>`: section 5b lists shell keys / the `createOutwardHandlers(shell)` (was `createInventoryHandlers`) line Live's App.jsx still needs (one-time App.jsx step). Changes to `handleUpdateStock` (shell API, still in App.jsx) still need the App.jsx step. The BOM-issue handlers are owner-locked; Machine Tracker in ERP LIVE is LOCKED, so promoting them needs the owner's "haan".
4. Apply any NEW migration the change needs (additive, in number order, BEFORE merging) and redeploy any Edge Function listed above that changed.
5. `npm test`, `npm run build`, the browser suites listed above, then merge; Vercel deploys `main`.
