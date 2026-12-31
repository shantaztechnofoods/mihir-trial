# Machine Tracker — `src/modules/machine-tracker/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- Production flow after BOM issue: Production Rack View, Active Builds, stages Rack → Assembly → Mechanical → Electrical → Trial → Ready.
- Finish & Transfer, Accept (signature + team), ON HOLD, sender pull-back, during-work checklists, attachments, ratings.
- Trial groups and paired-BOM joins, Dispatch + gate pass, critical-serial correction, staff My Dashboard / My work today, Ready popup.
- "What to do now" for Admin / Production Head (2026-12-31, owner 15:08; display only): six boxes On hold · Accept late · On rack · Problems · Parts missing · Late from the page's own lists; each machine with what / who / since / what to do + one button to the existing sheet (`adminPreview.js`, `AdminPreview.jsx`, own chunk via `mtFlowLazy.jsx`).

## Key files
124 tracked files (largest and rule/handler files shown; full list in the folder README):
`HistoryPdf.jsx` (190), `MODULE.json` (210), `MachineJobsSheet.jsx` (340), `MachinePage.jsx` (5553), `README.md` (233), `RackCriticalSerials.jsx` (349), `StartProductionModals.jsx` (206), `dispatchHandlers.js` (87), `handlers.js` (1499), `index.js` (4), `machine3dScene.js` (214), `machineJoinHandlers.js` (125), `machineJoinRules.js` (85), `mtMotion.css` (295), `mtMotion.js` (377), `mtPolish.css` (198), `mtUx.js` (239), `rackSerials.css` (197), `rackSerials.js` (300), `readyRules.js` (50), `trialGroupHandlers.js` (130), `trialGroupRules.js` (146)

## Pages and handlers
Pages: `MachinePage` (`src/modules/machine-tracker/MachinePage.jsx:162`); nav id(s) `machines`.
`handle*` handlers (defined in this module unless noted):
- `handleUpdateMachineStage` — `src/modules/machine-tracker/handlers.js:37` — via `guarded.updateStage`
- `handleStartProduction` — `src/modules/machine-tracker/handlers.js:140`
- `handleReserveRackSlot` — `src/modules/machine-tracker/handlers.js:211`
- `handleFillRack` — `src/modules/machine-tracker/handlers.js:218`
- `handleAssignRackSlot` — `src/modules/machine-tracker/handlers.js:238`
- `handleFinishTransfer` — `src/modules/machine-tracker/handlers.js:292`
- `handleAcceptHandover` — `src/modules/machine-tracker/handlers.js:803` — via `guarded.acceptHandover`
- `handleSubmitDuringWorkChecklist` — `src/modules/machine-tracker/handlers.js:1146`
- `handlePullBackHandover` — `src/modules/machine-tracker/handlers.js:1205`
- `handleSetMachineHold` — `src/modules/machine-tracker/handlers.js:1312` — via `guarded.setMachineHold`
- `handleDeleteMachine` — `src/modules/machine-tracker/handlers.js:1379` — Super Admin; RPC `delete_machine_super_admin`
- `handleReleaseHandover` — `src/modules/machine-tracker/handlers.js:1405`
- `handleUploadAttachment` — `src/modules/machine-tracker/handlers.js:1442`
- `handleDeleteAttachment` — `src/modules/machine-tracker/handlers.js:1462`
- `handleOverrideRating` — `src/modules/machine-tracker/handlers.js:1479`
- `handleDispatchMachine` — `src/modules/machine-tracker/dispatchHandlers.js:21` — RPC `dispatch_machine` (114)
- `handleUndoDispatch` — `src/modules/machine-tracker/dispatchHandlers.js:60`
- `handleJoinTrialGroup` — `src/modules/machine-tracker/trialGroupHandlers.js:23`
- `handleLeaveTrialGroup` — `src/modules/machine-tracker/trialGroupHandlers.js:56`
- `handleJoinMachines` — `src/modules/machine-tracker/machineJoinHandlers.js:32` — RPC `join_machine_group` (115)
- `handleLeaveMachineGroup` — `src/modules/machine-tracker/machineJoinHandlers.js:68`
- `handleAutoJoinPaired` — `src/modules/machine-tracker/machineJoinHandlers.js:97` — run by `PairedAutoJoin` in App.jsx
- `handleCorrectCriticalSerial` — `src/modules/machine-tracker/serialCorrection.js:23`
- `handleAddCriticalSerial` — `src/modules/machine-tracker/serialCorrection.js:58`
- `handleChangeMachineSerial` — `src/modules/machine-tracker/serialCorrection.js:90`
Factories in `handlers.js`, `dispatchHandlers.js`, `trialGroupHandlers.js`, `machineJoinHandlers.js` (loaded via `machineJoinLazy.js`), `serialCorrection.js`. Pending-job and trial-certificate handlers come from those modules. Embeds Outward as `bomSection`.

## Stores
From MODULE.json: `src/stores/attachmentsStore.js`, `src/stores/checklistsStore.js`, `src/stores/dispatchStore.js`, `src/stores/handoverStore.js`, `src/stores/localDate.js`, `src/stores/machineJoinStore.js`, `src/stores/machinesStore.js`, `src/stores/outwardStore.js`, `src/stores/pendingItemsStore.js`, `src/stores/ratingsStore.js`, `src/stores/signaturesStore.js`.

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): `checklist_responses`, `checklist_templates`, `department_ratings`, `employee_signatures`, `handover_events`, `machine_attachments`, `machine_dispatches`, `machine_log`, `outward_log`, `pending_handover_items`, `pending_item_receipts`.
- RPCs reached (defining migrations): `add_critical_serial` (103_mt_admin_serial_edit); `auto_join_paired_machine` (115_mt_bom_join_pair); `bom_set_join_pair` (115_mt_bom_join_pair); `change_machine_serial` (103_mt_admin_serial_edit); `correct_critical_serial` (084_correct_critical_serial, 103_mt_admin_serial_edit); `delete_machine_super_admin` (060_super_admin_delete_machine, 070_no_hard_delete); `dispatch_machine` (114_mt_dispatch); `fit_pending_part` (078_pending_part_fit); `join_machine_group` (115_mt_bom_join_pair); `join_trial_group` (104_mt_trial_group_join); `leave_machine_group` (115_mt_bom_join_pair); `leave_trial_group` (104_mt_trial_group_join, 109_mt_trial_group_leave_partly_sent); `machine_append_history` (063_machine_history_append); `machine_release_hold` (082_hold_release_any_viewer); `receive_pending_part` (054_pending_item_receipts, 055_machine_hold, 058_department_rls, 074_dev_audit_safety); `receive_pending_part_once` (090_pending_receipt_once); `trial_group_members` (115_mt_bom_join_pair); `undo_machine_dispatch` (114_mt_dispatch).
- MODULE.json migrations: `021_dept_workflow_phase_a`, `022_dept_checklists`, `023_pending_handover_items`, `024_machine_attachments`, `025_department_ratings`, `027_machine_dept_durations`, `029_dept_employees`, `030_dept_roster_view`, `031_accept_team_snapshot`, `035_role_machine_permissions`, `036_rack_release`, `038_rack_release_policy`, `044_handover_admin_pullback`, `045_machine_rack_slot`, `047_rack_set_guard`, `048_rack_set_serial_guard`, `049_rack_unit_guard`, `050_handover_main_employee_ref`, `051_admin_cleanup`, `053_go_live_security`, `055_machine_hold`, `057_accept_signature`, `058_department_rls`, `060_super_admin_delete_machine`, `063_machine_history_append`, `064_realtime_publication`.
- Edge Functions: `voice-transcribe`, `whatsapp-send` (deploy via Supabase CLI, not Vercel).

## Workflows and business rules
- Ready only through the Trial Certificate; a machine cannot go to Ready with open pending jobs (`readyRules.js`); Accept into Ready raises no new job and is Admin/Super Admin by default (migration 110).
- Timers use working minutes: weekly off Tuesday + holidays (IST, `stores/localDate.js`), working-day overrides; time ON HOLD does not count; the accept clock stops while on hold.
- Acceptance timeout default 120 min; sender undo window 5 minutes (`utils/handoverLogic.js`).
- Rack: one machine per slot, a slot belongs to one model family, R units in pairs (migrations 045, 047–049).
- Department staff see only their departments (migration 058).
- One time format everywhere (`formatDuration`).

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: `inward.submit`, `machines.accept`, `machines.dispatch`, `machines.finishTransfer`, `machines.release`, `machines.updateStage`, `outward.bom`, `outward.delete`.
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- **LOCKED** (owner 2026-12-09 09:37): logic-lock rule (c) protects every file in this folder; MODULE.json `frozen: true`, `liveLock: true` (Live `tests/mtLock.test.mjs` / `docs/MT-LOCK.json`).
- Any change to an existing line needs the owner's explicit yes, quoted in the PR body with the `owner-approved-logic` label. DEEP mode (protocol §2).

## Unit tests that read this module
- `tests/finishPhoto.test.mjs`, `tests/moduleSwitch.test.mjs`, `tests/mtJourney.test.mjs`, `tests/mtLayoutBatch3.test.mjs`, `tests/mtPhoneSpeed.test.mjs`, `tests/mtPremiumIconsPhotoInk.test.mjs`, `tests/mtTopActions.test.mjs`, `tests/myWorkToday.test.mjs`, `tests/popupHost.test.mjs`, `tests/rackSlots.test.mjs`, `tests/readyPopup.test.mjs`, `tests/regression.test.mjs`, `tests/staffMode.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: `go-live-workflows`, `pending-part-or-comment`, `sender-undo`, `staff-hold`, `mt-polish`, `back-closes-popup`, `frame-budget`, `arrival-alert`, `bom-photo`, `offline-draft`, `machine-journey-ready`, `pending-blocks-ready`, `mt-pending-hold-keyboard`, `mt-pending-sheet`, `mt-speed-phone-text`, `mt-phone-taps-keyboard`, `mt-a11y-touch`, `mt-compact-header`, `mt-card-guards`, `mt-card-guards-3`, `mt-layout-batch3`, `mt-premium-icons-photo`, `mt-premium-live`, `mt-my-work-today`, `mt-finish-photo`, `mt-called-in-pending`, `mt-reason-chips`, `mt-staff-top-actions`, `mt-late-parts-checklist`, `mt-phone-speed`, `mt-journey-pdf`, `mt-dispatch`, `mt-bom-join`, `ready-popup`, `delay-reasons`, `trial-signature-report`, `srm-trial-cert`, `trial-cert-phone`, `fill-rack-shortage`, `trial-video`, `trial-video-replace`.
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Any change here makes CI run the FULL suite (risky path in `ci.yml` "Plan the suites").
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs

- 2026-12-23 (owner 18:22, MT end-to-end audit): Ready is ONE rule — `utils/readyRule.js` `isReadyNow` (finished, not dispatched) — on the Dashboard, bell, Reports and this tile; an admin who heads a department still sees the factory's Ready (Ready is never "in a department"). Active Builds: department headings + All / department buttons (`activeGroups.js`, stable order — the owner rejected a late-first reorder); card rows main · work · grey Records (`src/mt-rows.css`, first-download CSS because this module's CSS chunk is at its budget); Assembly is step 1 on the card stepper (`cardSteps.js`). Tests `tests/readyRule.test.mjs`, `tests/mtActiveGroups.test.mjs`.
- Joined groups: a group of one counts as not joined; never auto-join a machine already sent on to Ready (d6df17f, 339557e).
- Local pending-job ids must never collide (a5f1aff); one save per tap burst (3d76869).
- Scoped RLS hides partner rows from department users (protocol §5).
- Idempotent Accept move, one acceptance clock (ef5ea9a); ids compared with `sameId` (48bd3f7).

- A Ready department login: Ready machines are `completed`, so never in `myWorking`; the staff board lists them in
  "Ready machines" (`data-staff-ready-list`, MT audit M7, 2026-12-23) unless the login may dispatch ("Ready to dispatch").
- "Part received" on a Stores part is shown to the department HOLDING the machine too — that is the server rule
  `pending_can_act` (058) and the owner's 2026-12-07 restore; pinned by `tests/mtPartReceivedOwner.test.mjs` (audit m11).
- The BOM "Enter serial" sheet (Outward, embedded here) closes on Esc / backdrop / phone Back (`tests/e2e/bom-serial-sheet.mjs`, audit M1).

- The Machine Tracker page chunk is at its gzip budget: new screens go in their own lazy chunk; the Ready popup is its own chunk since 2026-12-31 (`src/app/lazyPages.js`) — do not import it back through `index.js` in the app shell. "What to do now" duplicates Needs action's `acts` text on purpose (same openers, same gates).

## Common mistakes
- Editing any line without the owner's quoted yes.
- Adding code to `MachinePage.jsx` (5,500+ lines) without lazy-loading — App/MT chunk budgets.
- Testing only as admin: department users see scoped rows.
- Store calls must stay gated by `isSupabaseEnabled()` with the localStorage path kept (local write first, Supabase mirror after).
- A new mutation must call `logAudit({type,…})` and add the type to `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs`.
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.
