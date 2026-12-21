# Order Pipeline (POs, receive, follow-ups) — `src/modules/order-pipeline/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- Create / edit / approve / reject / order / receive / delete POs with GST lines; follow-ups; PO Search Center; PO PDF.
- Low Stock column + "Create draft POs for low stock"; reverse receive; PO template settings panel (`POSettings`, shown in Settings).

## Key files
23 tracked files (largest and rule/handler files shown; full list in the folder README):
`ApprovalsPage.jsx` (120), `LowStockDraftsSheet.jsx` (167), `MODULE.json` (88), `OrderPipelinePage.jsx` (1268), `PODetailModal.jsx` (170), `POModal.jsx` (799), `POSearchCenter.jsx` (214), `POSettings.jsx` (321), `PurchasePage.jsx` (197), `README.md` (100), `ReceiveGoodsSheet.jsx` (118), `SearchableSelect.jsx` (228), `ZeroRateConfirm.jsx` (43), `handlers.js` (725), `index.js` (4), `lazyPOModal.jsx` (38), `lowStockDrafts.js` (191), `order-pipeline.css` (68), `pipelineStages.js` (37), `poStatus.js` (82), `poZeroRate.js` (56), `receiveMath.js` (148)

## Pages and handlers
Pages: `OrderPipelinePage` (`src/modules/order-pipeline/OrderPipelinePage.jsx:30`); nav id(s) `pipeline`.
`handle*` handlers (defined in this module unless noted):
- `handleCreatePO` — `src/modules/order-pipeline/handlers.js:46`
- `handleUpdatePO` — `src/modules/order-pipeline/handlers.js:95`
- `handleReceivePO` — `src/modules/order-pipeline/handlers.js:156`
- `handleDeletePO` — `src/modules/order-pipeline/handlers.js:451`
- `handleReverseReceive` — `src/modules/order-pipeline/handlers.js:492`
- `handleConfirmOrder` — `src/modules/order-pipeline/handlers.js:653`
- `handleFollowUpDone` — `src/modules/order-pipeline/handlers.js:693`
- `handleLowStockDraftsDone` — `src/app/App.jsx:1457` — App.jsx (audit `po_low_stock_drafts`)
- `handleFulfillPending` — `src/modules/pending-stock/handlers.js:63` — pending-stock module
- `handleSetItemDefaultRate` — `src/modules/item-master/handlers.js:156` — item-master; passed only with `inventory.edit`
- `handleUpdateStock` — `src/app/App.jsx:1201` — shell
Factory `createOrderPipelineHandlers(shell)`. `PurchasePage.jsx` / `ApprovalsPage.jsx` are older screens, not in the nav.

## Stores
From MODULE.json: `src/stores/followupsStore.js`, `src/stores/inwardStore.js`, `src/stores/itemsStore.js`, `src/stores/pendingStore.js`, `src/stores/posStore.js`.

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): `follow_ups`, `inward_log`, `item_history`, `items`, `pending_log`, `purchase_orders`, `users`.
- RPCs reached (defining migrations): `fulfil_pending_on_inward` (074_dev_audit_safety, 080_db_hardening); `next_po_number` (074_dev_audit_safety); `receive_po` (074_dev_audit_safety, 075_partial_po_receive, 079_inward_arrived_qty, 096_po_partial_receive).
- MODULE.json migrations: `002_master`, `003_transactional`, `015_po_template_columns`, `018_po_gst_and_item_gst_rate`, `019_po_gst_type_check`, `074_dev_audit_safety`.
- Edge Functions: `whatsapp-send` (deploy via Supabase CLI, not Vercel).

## Workflows and business rules
- Receive goes through RPC `receive_po` (074/075/079/096): the inward row is the qty that actually arrived; a partly received PO stays open for the rest (ba51dd4).
- PO numbers come from `next_po_number`; collisions retried (5b8a0b8).
- Delete PO and Reverse Receive are Super Admin only in the app (`isSuperAdmin` prop).
- A rejected PO puts the item back in Low Stock; a ₹0 rate needs an explicit "Save with ₹0" (`ZeroRateConfirm.jsx`).
- Low-stock drafts: one draft per default vendor; Unassigned items are not created.

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: `pipeline.approve`, `pipeline.create`, `pipeline.ordered`, `pipeline.receive`, `pipeline.reject`.
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- Not frozen.
- Logic lock rule (c) (`scripts/logic-lock.mjs`): any removed or changed line in this folder's `handlers.js` (and any `src/stores/*.js`, `*Rules.js`, migration) needs the `owner-approved-logic` label and an `Owner approval:` line. Pure additions pass.
- Migration numbers collide easily here (c800168 renumbered 092 → 096).

## Unit tests that read this module
- `tests/goLiveApp.test.mjs`, `tests/regression.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: `ui-polish-phone`, `perf-budget`, `store-audit`, `po-receive-local`, `po-full-cycle`, `po-reverse-receive`, `stress-fixes`, `item-media`, `po-zero-rate`, `low-stock-drafts`.
- Component rule (`OrderPipelinePage`, `POSettings`) adds: `no-delete`, `keyboard-rows-cards`, `vendor-preference`, `import-fresh-dedupe`.
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs
- Receive fills per row (shared pendingKey); never a negative "added"; reverse adds no stock (d6f5672).
- View PO line amounts = qty × rate; dates in one format (a3137f7).
- PO Search partial-status filter and number-code crash (4c259ff).
- Reports/totals must leave rejected and cancelled POs out (b25c3c0, e364456).

## Common mistakes
- Adding stock on receive outside `receive_po` (double stock).
- Grabbing a migration number without checking open PRs.
- Store calls must stay gated by `isSupabaseEnabled()` with the localStorage path kept (local write first, Supabase mirror after).
- A new mutation must call `logAudit({type,…})` and add the type to `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs`.
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.
