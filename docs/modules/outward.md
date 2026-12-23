# Outward (BOM issue and manual issue) — `src/modules/outward/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- Manual issue of stock and BOM issue to the Production Rack, Fill Rack, or Direct Production (creates the machine).
- Outward History; Remove from rack (returns issued materials); abort a half-made machine issue.

## Key files
13 tracked files:
`MODULE.json` (107), `OutwardPage.jsx` (1325), `README.md` (124), `abortMachine.js` (19), `handlers.js` (553), `historyQty.js` (19), `index.js` (3), `issueGuards.js` (28), `lazyBom.jsx` (60), `outward.css` (7), `outwardDraft.js` (49), `pendingIdAdopt.js` (41), `toastDuration.js` (8)

## Pages and handlers
Pages: `OutwardPage` (`src/modules/outward/OutwardPage.jsx:41`); nav id(s) `outward` (also embedded at the top of Machine Tracker as `bomSection`).
`handle*` handlers (defined in this module unless noted):
- `handleAddOutward` — `src/modules/outward/handlers.js:24`
- `handleCreateMachine` — `src/modules/outward/handlers.js:210`
- `handleAbortMachineCreate` — `src/modules/outward/handlers.js:332`
- `handleRemoveRackMachine` — `src/modules/outward/handlers.js:405` — via `guarded.removeRackMachine`; RPC `rack_remove_machine`
- `handleUpdateStock` — `src/app/App.jsx:1201` — shell (App.jsx)
Factory `createOutwardHandlers(shell)` (also returns `raiseNotIssuedJobs`). One `outwardPageProps` object (App.jsx) feeds both the Outward page and the Machine Tracker embed — never a second copy. BOM handlers come from the bom module.

## Stores
From MODULE.json: `src/stores/machinesStore.js`, `src/stores/outwardStore.js`, `src/stores/pendingItemsStore.js`, `src/stores/pendingStore.js`.

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): `machine_log`, `outward_log`, `pending_handover_items`, `pending_item_receipts`, `pending_log`.
- RPCs reached (defining migrations): `add_critical_serial` (103_mt_admin_serial_edit); `change_machine_serial` (103_mt_admin_serial_edit); `correct_critical_serial` (084_correct_critical_serial, 103_mt_admin_serial_edit); `fit_pending_part` (078_pending_part_fit); `fulfil_pending_on_inward` (074_dev_audit_safety, 080_db_hardening); `join_trial_group` (104_mt_trial_group_join); `leave_trial_group` (104_mt_trial_group_join, 109_mt_trial_group_leave_partly_sent); `machine_append_history` (063_machine_history_append); `machine_release_hold` (082_hold_release_any_viewer); `rack_remove_machine` (053_go_live_security, 070_no_hard_delete); `receive_pending_part` (054_pending_item_receipts, 055_machine_hold, 058_department_rls, 074_dev_audit_safety); `receive_pending_part_once` (090_pending_receipt_once).
- MODULE.json migrations: `002_master`, `003_transactional`, `011_inventory_engine_items`, `012_stock_movements`, `013_record_stock_movement`, `014_repair_item_history`, `016_item_media`, `017_storage_buckets`, `018_po_gst_and_item_gst_rate`, `020_items_default_purchase_rate`, `026_items_critical`, `052_pending_item_outward`, `062_harden_load_indexes`, `074_dev_audit_safety`.
- Edge Functions: none.

## Workflows and business rules
- A machine issue (Rack, Fill Rack, Direct Production) is never blocked by short parts: the shortfall becomes a "Part not issued at BOM Outward" pending job (Stores, owed); Fill Rack is never hidden because of stock (acad732).
- Retry never double-inserts the outward row: lookup by issue_id + ref + type and adopt (1d2abd9); a failed save shows "Not saved — retry" (`bom/OutwardSaveGuard.jsx`).
- A rack unit just taken by someone else is refused, never swapped.
- Same BOM + same serial refused by the DB (`machine_log_serial_guard`).
- Abort: rack machine → `rack_remove_machine`; direct production → hold "ask Super Admin to delete" (`abortMachine.js`); local state changes only after the DB confirms.

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: `machines.configDept`, `outward.bom`, `outward.editBOM`, `outward.manual`, `pending.clear`.
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- **Partly frozen**: the BOM-issue writes (`handleAddOutward`, `raiseNotIssuedJobs`, `handleCreateMachine`, `handleAbortMachineCreate`, `handleRemoveRackMachine`) are part of the frozen production flow — change only with the owner's yes (README).
- Logic lock rule (c) (`scripts/logic-lock.mjs`): any removed or changed line in this folder's `handlers.js` (and any `src/stores/*.js`, `*Rules.js`, migration) needs the `owner-approved-logic` label and an `Owner approval:` line. Pure additions pass.

## Unit tests that read this module
- `tests/moduleSwitch.test.mjs`, `tests/regression.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: `mt-bom-join`, `store-audit`, `bom-unselected`, `perf-budget`, `bom-create-dialog`, `fill-rack-pending-item`, `fill-rack-shortage`, `inward-outward-stock`, `machine-journey-ready`, `stress-fixes`.
- Component rule (`OutwardPage`) adds: `bom-trial-phone`, `direct-production-rack-full`, `no-delete`, `keyboard-rows-cards`.
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs
- BOM issue atomic save (116): one retry key per BOM + same lines/qty/serial (`stores/stockSaveAttempt.js`); a repeated Issue after a lost answer replays "Already saved" and moves nothing (fix/atomic-retry-key, 2026-12-23; `tests/atomicRetryKey.test.mjs`).
- showToast's 3rd arg used only when a finite positive number (99bed00).
- displayDay must check the day with `localIsoDate` (ba82076).
- Permission gates on manual / BOM issue, safe archive (ce54936); Admin Remove From Rack aligned with DB (7869d09).
- Five pure safety guards from the outward-bom-mt hunt (2092ac9).

## Common mistakes
- Blocking a machine issue on stock shortage (owner rule: shortfall → pending job).
- Forking a second BOM-issue component for Machine Tracker instead of reusing `outwardPageProps`.
- Adding to `OutwardPage.jsx` (1,300+ lines) without lazy-loading — size budget.
- Store calls must stay gated by `isSupabaseEnabled()` with the localStorage path kept (local write first, Supabase mirror after).
- A new mutation must call `logAudit({type,…})` and add the type to `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs`.
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.
