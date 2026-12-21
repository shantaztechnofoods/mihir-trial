# BOM (Bill of Materials) — `src/modules/bom/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- BOM lifecycle: create / duplicate / rename / safe archive + restore, lines, paste-from-Excel, cost panel, photo, department durations.
- Per-BOM checklists and line check points; Trial certificate form choice (Standard / SRM); trial report template and linked BOMs.
- "Always joins with BOM" pairing (migration 115) and the read-only Pick list.

## Key files
28 tracked files (largest and rule/handler files shown; full list in the folder README):
`BOMDrawer.jsx` (1779), `BOMPasteLines.jsx` (175), `BomChecklistSlots.jsx` (342), `BomChecklistsPanel.jsx` (293), `BomCostPanel.jsx` (103), `BomEditTabs.jsx` (120), `BomFields.jsx` (153), `BomJoinPairField.jsx` (81), `BomLineCheckPointsModal.jsx` (109), `BomPickList.jsx` (90), `BomTrialReport.jsx` (453), `MODULE.json` (118), `OutwardSaveGuard.jsx` (74), `README.md` (96), `bomDurations.js` (86), `bomJoinPairHandlers.js` (59), `bomPickList.css` (86), `handlers.js` (287), `index.js` (16), `pickList.js` (76), `rackZeroLines.js` (41), `trialTemplateHandlers.js` (67)

## Pages and handlers
No page of its own (opened from Outward and the BOM section of Machine Tracker; `BOMDrawer.jsx`).
`handle*` handlers (defined in this module unless noted):
- `handleUpdateBOM` — `src/modules/bom/handlers.js:21`
- `handleCreateBOM` — `src/modules/bom/handlers.js:29`
- `handleDuplicateBOM` — `src/modules/bom/handlers.js:69`
- `handleDeleteBOM` — `src/modules/bom/handlers.js:126` — archives; via `guarded.deleteBOM`; clears rack machines through `shell.call("inventory.removeRackMachine")`
- `handleRestoreBOM` — `src/modules/bom/handlers.js:183`
- `handleRenameBOM` — `src/modules/bom/handlers.js:204`
- `handleSaveBomChecklist` — `src/modules/bom/handlers.js:262`
- `handleSaveBomTrialTemplate` — `src/modules/bom/trialTemplateHandlers.js:21` — via `guarded.saveTrialTemplate`; RPC `bom_save_trial_template` (105)
- `handleSetBomTrialLinks` — `src/modules/bom/trialTemplateHandlers.js:41` — RPC `bom_set_trial_links` (105)
- `handleSetBomJoinPair` — `src/modules/bom/bomJoinPairHandlers.js:21` — via `guarded.setBomJoinPair`; RPC `bom_set_join_pair` (115)
- `handleRemoveRackMachine` — `src/modules/outward/handlers.js:405` — adapter at `bom/handlers.js:16`; the real one is in outward (see outward.md)
- `handleCreateChecklistTemplate` — `src/modules/settings/handlers.js:98` — settings module
- `handleUpdateChecklistTemplate` — `src/modules/settings/handlers.js:111` — settings module
- `handleDeleteChecklistTemplate` — `src/modules/settings/handlers.js:131` — settings module (soft: sets `active:false`)
Factories `createBomHandlers`, `createBomTrialTemplateHandlers`, `createBomJoinPairHandlers` (`bomJoinPairLazy.js` loads it on demand for the size budget). Also exports `computeBOMDeletionInfo`.

## Stores
From MODULE.json: `src/stores/bomsStore.js`, `src/stores/checklistsStore.js`, `src/stores/machineJoinStore.js`, `src/stores/machinesStore.js`, `src/stores/outwardStore.js`, `src/stores/pendingStore.js`.

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): `bom_definitions`, `checklist_responses`, `checklist_templates`, `machine_log`, `outward_log`, `pending_log`.
- RPCs reached (defining migrations): `add_critical_serial` (103_mt_admin_serial_edit); `auto_join_paired_machine` (115_mt_bom_join_pair); `bom_save_trial_template` (105_bom_trial_template); `bom_set_join_pair` (115_mt_bom_join_pair); `bom_set_trial_links` (105_bom_trial_template); `change_machine_serial` (103_mt_admin_serial_edit); `correct_critical_serial` (084_correct_critical_serial, 103_mt_admin_serial_edit); `fulfil_pending_on_inward` (074_dev_audit_safety, 080_db_hardening); `join_machine_group` (115_mt_bom_join_pair); `join_trial_group` (104_mt_trial_group_join); `leave_machine_group` (115_mt_bom_join_pair); `leave_trial_group` (104_mt_trial_group_join, 109_mt_trial_group_leave_partly_sent); `machine_append_history` (063_machine_history_append); `machine_release_hold` (082_hold_release_any_viewer); `trial_group_members` (115_mt_bom_join_pair).
- MODULE.json migrations: `028_bom_checklist_scope`, `037_item_check_points`, `041_bom_dept_durations`, `046_bom_retired`, `061_bom_photo`, `105_bom_trial_template`.
- Edge Functions: none.

## Workflows and business rules
- An emptied BOM checklist is switched off, never deleted (`handleSaveBomChecklist`).
- `trialCertForm` (standard|srm) is stored inside `bom_definitions.dept_durations` under `_trialCertForm` (no migration).
- Trial template saves only via `bom_save_trial_template`; the normal BOM save never sends it. Main signer "Machine Set and Trial By" is always on (owner rule 50).
- Pick list is read-only: never changes stock, the BOM or the issue.
- Edit + rename save order matters (ce54936).

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: `machines.configDept`, `outward.bom`, `outward.editBOM`.
- `machines.configDept` gates every checklist edit (passed as `canConfigChecklist`).
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- **FROZEN** (MODULE.json `frozen: true`, README owner lock): part of BOM out → Machine Tracker → Ready. Change nothing without the owner's clear yes (skill `shantaz-erp-frozen-modules`). Not in the Live MT-LOCK (`liveLock: false`).
- Logic lock rule (c) (`scripts/logic-lock.mjs`): any removed or changed line in this folder's `handlers.js` (and any `src/stores/*.js`, `*Rules.js`, migration) needs the `owner-approved-logic` label and an `Owner approval:` line. Pure additions pass.

## Unit tests that read this module
- `tests/goLiveApp.test.mjs`, `tests/regression.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: `mt-bom-join`, `bom-unselected`, `fill-rack-pending-item`, `fill-rack-shortage`, `direct-production-rack-full`, `bom-photo`, `settings-bom-organised`, `stress-fixes`, `bom-trial-phone`.
- Component rule (`BOMDrawer`, `BOMPasteLines`, `BomChecklistSlots`, `BomChecklistsPanel` …) adds: `bom-create-dialog`, `store-audit`, `no-delete`, `inward-outward-stock`, `machine-journey-ready`, `keyboard-rows-cards`.
- Component rule (`BomPhotoField`, `BomPhotoThumb`) adds: `bom-create-dialog`.
- Component rule (`RackStatusNote`) adds: `go-live-workflows`, `pending-part-or-comment`, `sender-undo`, `staff-hold`, `mt-polish`, `back-closes-popup`, `frame-budget`, `arrival-alert`, `offline-draft`, `machine-journey-ready`, `pending-blocks-ready`, `mt-pending-hold-keyboard`, `mt-pending-sheet`, `mt-speed-phone-text`, `mt-phone-taps-keyboard`, `mt-a11y-touch`, `mt-compact-header`, `mt-card-guards`, `mt-card-guards-3`, `mt-layout-batch3`, `mt-premium-icons-photo`, `mt-premium-live`, `mt-my-work-today`, `mt-finish-photo`, `mt-called-in-pending`, `mt-reason-chips`, `mt-staff-top-actions`, `mt-late-parts-checklist`, `mt-phone-speed`, `mt-journey-pdf`, `mt-dispatch`, `ready-popup`, `delay-reasons`, `trial-signature-report`, `srm-trial-cert`, `trial-cert-phone`, `trial-video`, `trial-video-replace`.
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs
- `bom/index.js` must hold pure re-export lines only — a trailing comment failed health (1cf39f8, 4d401e0).
- Leaving edit mode must clear the tab attribute (6df1e69).
- Rack 0-line warning (9a6d109).
- Paired BOMs: a group of one is not joined; a member already sent on must not be blocked (protocol §5).

## Common mistakes
- Changing anything without the owner's yes (frozen).
- Importing `bom` internals from other modules instead of `bom/index.js`.
- Eager-loading the join-pair code (it is lazy for the App chunk size budget, 12f9606).
- Store calls must stay gated by `isSupabaseEnabled()` with the localStorage path kept (local write first, Supabase mirror after).
- A new mutation must call `logAudit({type,…})` and add the type to `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs`.
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.
