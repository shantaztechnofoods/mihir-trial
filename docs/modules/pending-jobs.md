# Pending Jobs — `src/modules/pending-jobs/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- Pending jobs / issues on a machine (kinds: fault, owed, part jobs): the editable rows in Finish & Transfer, Accept and BOM Outward, validation helpers, job history line, Called jobs, part-arrived bell.

## Key files
16 tracked files:
`JobChecklist.jsx` (114), `JobDetailLines.jsx` (42), `JobHistory.jsx` (53), `MODULE.json` (105), `MarkSelectedDoneBar.jsx` (73), `PendingJobRows.jsx` (301), `README.md` (83), `calledForMachine.js` (28), `calledJobs.js` (63), `handlers.js` (366), `index.js` (13), `jobChecklist.css` (113), `jobChecklist.js` (98), `partArrived.js` (95), `pendingJobs.js` (198), `pendingStockSafety.js` (31)

## Pages and handlers
No page of its own (shared pieces used inside Machine Tracker, BOM Outward and reports).
`handle*` handlers (defined in this module unless noted):
- `handleRaisePendingItem` — `src/modules/pending-jobs/handlers.js:27` — via `guarded.raisePending`
- `handleResolvePendingItem` — `src/modules/pending-jobs/handlers.js:107` — via `guarded.resolvePending`
- `handleReceivePendingItem` — `src/modules/pending-jobs/handlers.js:112` — RPCs `receive_pending_part` / `receive_pending_part_once` (090) / `fit_pending_part` (078)
- `handleIssuePendingPart` — `src/modules/pending-jobs/handlers.js:303` — writes the outward row through `shell.call("inventory.addOutward")`
Factory `createPendingJobsHandlers(shell)`.

## Stores
From MODULE.json: `src/stores/pendingItemsStore.js`.

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): `pending_handover_items`, `pending_item_receipts`.
- RPCs reached (defining migrations): `fit_pending_part` (078_pending_part_fit); `receive_pending_part` (054_pending_item_receipts, 055_machine_hold, 058_department_rls, 074_dev_audit_safety); `receive_pending_part_once` (090_pending_receipt_once).
- MODULE.json migrations: `023_pending_handover_items`, `033_pending_item_assigned_department`, `034_pending_item_kind`, `039_pending_item_parts`, `040_pending_item_policies`, `042_pending_item_update_guard`, `043_pending_item_receive_department`, `052_pending_item_outward`, `054_pending_item_receipts`, `056_pending_item_critical_checks`, `078_pending_part_fit`, `090_pending_receipt_once`.
- Edge Functions: none.

## Workflows and business rules
- Pending jobs are tracking, not gates — except Trial → Ready (see machine-tracker.md).
- Owed work stays with the raising department wherever the machine is.
- A receipt is recorded once (`receive_pending_part_once`, migration 090); a received part is fitted via `fit_pending_part` (078).

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: none.
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- **LOCKED** (owner 2026-12-09 09:37): logic-lock rule (c) protects every file in this folder; MODULE.json `frozen: true`, `liveLock: true` (Live `tests/mtLock.test.mjs` / `docs/MT-LOCK.json`).
- Any change to an existing line needs the owner's explicit yes, quoted in the PR body with the `owner-approved-logic` label. DEEP mode (protocol §2).

## Unit tests that read this module
- `tests/criticalOptions.test.mjs`, `tests/partReceivedCompletes.test.mjs`, `tests/pendingJobs.test.mjs`, `tests/rackSlots.test.mjs`, `tests/regression.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: `go-live-workflows`, `pending-part-or-comment`, `sender-undo`, `staff-hold`, `mt-polish`, `back-closes-popup`, `frame-budget`, `arrival-alert`, `bom-photo`, `offline-draft`, `machine-journey-ready`, `pending-blocks-ready`, `mt-pending-hold-keyboard`, `mt-pending-sheet`, `mt-speed-phone-text`, `mt-phone-taps-keyboard`, `mt-a11y-touch`, `mt-compact-header`, `mt-card-guards`, `mt-card-guards-3`, `mt-layout-batch3`, `mt-premium-icons-photo`, `mt-premium-live`, `mt-my-work-today`, `mt-finish-photo`, `mt-called-in-pending`, `mt-reason-chips`, `mt-staff-top-actions`, `mt-late-parts-checklist`, `mt-phone-speed`, `mt-journey-pdf`, `mt-dispatch`, `mt-bom-join`, `ready-popup`, `delay-reasons`, `trial-signature-report`, `srm-trial-cert`, `trial-cert-phone`, `fill-rack-shortage`, `trial-video`, `trial-video-replace`.
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Same suites as Machine Tracker; a change here makes CI run the FULL suite.
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs
- Mark selected done must never stay stuck on Please wait (86da540).
- Qty-0 part job closes; receipt retried once (62aeec4).
- Receive gate honours `dept_unscoped` (158ab27); Call Department visibility (21aaf57).
- `index.js` re-export lines without trailing comments (863c262).

## Common mistakes
- Treating pending stock (`pending_log`) and pending jobs (`pending_handover_items`) as one thing.
- Editing without the owner's yes.
- A new mutation must call `logAudit({type,…})` and add the type to `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs`.
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.
