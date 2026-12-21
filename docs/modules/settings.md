# Settings — `src/modules/settings/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- Company and app settings, report language, PO template, Modules on/off switch, checklist templates, department employees and heads, working-day overrides, signature registration, backups (Drive), build badge.

## Key files
19 tracked files:
`AdminCleanupPanel.jsx` (25), `ChecklistAdminPanel.jsx` (243), `DepartmentHeadsPanel.jsx` (121), `DriveBackupPanel.jsx` (189), `EmployeeMembersPanel.jsx` (280), `MODULE.json` (112), `ModulesPanel.jsx` (72), `README.md` (109), `ReportMasterPanel.jsx` (116), `SaveMorph.jsx` (52), `SettingsPage.jsx` (1024), `backupData.js` (197), `driveBackupPoll.js` (11), `handlers.js` (159), `imageUpload.js` (15), `index.js` (3), `settings.css` (44), `settingsMerge.js` (29), `settingsUi.jsx` (48)

## Pages and handlers
Pages: `SettingsPage` (`src/modules/settings/SettingsPage.jsx:41`); nav id(s) `settings` (and `machines_settings`, restricted to department / checklists / employees tabs).
`handle*` handlers (defined in this module unless noted):
- `handleSaveModules` — `src/modules/settings/handlers.js:36`
- `handleAdminCleanupDone` — `src/modules/settings/handlers.js:70`
- `handleCreateChecklistTemplate` — `src/modules/settings/handlers.js:98`
- `handleUpdateChecklistTemplate` — `src/modules/settings/handlers.js:111`
- `handleDeleteChecklistTemplate` — `src/modules/settings/handlers.js:131` — soft: `active:false`
- `handleSaveUserDepartments` — `src/modules/settings/handlers.js:136`
- `handleSaveSettings` — `src/app/App.jsx:475` — shell (App.jsx)
- `handleRegisterSignature` — `src/app/App.jsx:1397` — shell; via `guarded.registerSignature`
- `handleSetWorkingDay` — `src/app/App.jsx:1177` — shell; via `guarded.setWorkingDay`; audit `work_day_override_set`
Factory `createSettingsHandlers(shell)`.

## Stores
From MODULE.json: `src/stores/adminApi.js`, `src/stores/attachmentsStore.js`, `src/stores/checklistsStore.js`, `src/stores/handoverStore.js`, `src/stores/localDate.js`, `src/stores/machinesStore.js`, `src/stores/outwardStore.js`, `src/stores/pendingItemsStore.js`, `src/stores/ratingsStore.js`, `src/stores/settingsStore.js`.

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): `checklist_responses`, `checklist_templates`, `department_ratings`, `handover_events`, `machine_attachments`, `machine_log`, `outward_log`, `pending_handover_items`, `pending_item_receipts`, `settings`.
- RPCs reached (defining migrations): `add_critical_serial` (103_mt_admin_serial_edit); `change_machine_serial` (103_mt_admin_serial_edit); `correct_critical_serial` (084_correct_critical_serial, 103_mt_admin_serial_edit); `fit_pending_part` (078_pending_part_fit); `get_org_settings` (053_go_live_security); `join_trial_group` (104_mt_trial_group_join); `leave_trial_group` (104_mt_trial_group_join, 109_mt_trial_group_leave_partly_sent); `machine_append_history` (063_machine_history_append); `machine_release_hold` (082_hold_release_any_viewer); `receive_pending_part` (054_pending_item_receipts, 055_machine_hold, 058_department_rls, 074_dev_audit_safety); `receive_pending_part_once` (090_pending_receipt_once); `save_org_setting` (072_admin_settings_keys).
- MODULE.json migrations: `002_master`, `022_dept_checklists`, `029_dept_employees`, `051_admin_cleanup`, `071_drive_backup`.
- Edge Functions: `drive-backup` (deploy via Supabase CLI, not Vercel).

## Workflows and business rules
- `save_org_setting` (072) accepts only some keys, so the work calendar lives in `settings.departmentHeads.workCalendar` (FEATURE-MAP §9).
- Modules switch is capped per deployment by `VITE_ENABLED_MODULES`.
- Department heads are display only, no rights.
- A save keeps a later clear / change in the same visit (3faa081); partial save rolls back only unsaved keys (d6f5672).

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: `machines.configDept`.
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- Not frozen.
- Logic lock rule (c) (`scripts/logic-lock.mjs`): any removed or changed line in this folder's `handlers.js` (and any `src/stores/*.js`, `*Rules.js`, migration) needs the `owner-approved-logic` label and an `Owner approval:` line. Pure additions pass.
- Backup migrations were renumbered twice (d575fae, f957533) — check numbers at merge time.

## Unit tests that read this module
- `tests/rackSlots.test.mjs`, `tests/regression.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: `settings-bom-organised`, `compact-checklist`, `dept-staff-create`, `settings-clear-after-save`.
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs
- Form fields need real labels (2265208).
- Backup residuals: Drive skips Sheet pairing hashes, offline Backup Now (e938f0b).

## Common mistakes
- Changing configuration / env or backup schedules (needs owner approval).
- Writing a settings key that `save_org_setting` refuses.
- Store calls must stay gated by `isSupabaseEnabled()` with the localStorage path kept (local write first, Supabase mirror after).
- A new mutation must call `logAudit({type,…})` and add the type to `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs`.
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.
