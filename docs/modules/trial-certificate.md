# Trial Certificate — `src/modules/trial-certificate/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- Trial department certificate: fill-in modal (Standard or SRM form per BOM), signatures, A4 print sheet, trial video (Drive upload / QR / skip / replace).

## Key files
22 tracked files:
`MODULE.json` (66), `README.md` (90), `SrmCertFields.jsx` (240), `SrmCertificateSheet.jsx` (265), `TcJoinedMachines.jsx` (29), `TcPhoneForm.jsx` (188), `TcTemplateFields.jsx` (188), `TcTemplateSheet.jsx` (160), `TcVideoGate.jsx` (300), `TcVideoQr.jsx` (31), `TrialCertificateModal.jsx` (730), `TrialCertificateSheet.jsx` (516), `certRules.js` (75), `handlers.js` (161), `index.js` (4), `srmCertRules.js` (259), `tcGridNav.js` (48), `tcPhoneSteps.js` (62), `trialGroupCert.js` (29), `trialVideoQr.js` (29), `trialVideoRules.js` (270), `trialVideoUpload.js` (199)

## Pages and handlers
No page of its own (modal and print sheet opened from a Trial-stage machine; sheet also printed by reports).
`handle*` handlers (defined in this module unless noted):
- `handleUpdateTrialCertificate` — `src/modules/trial-certificate/handlers.js:24`
- `handleSaveTrialVideo` — `src/modules/trial-certificate/handlers.js:83` — also replaces a video on every joined trial machine (8ecdc52)
- `handleSkipTrialVideo` — `src/modules/trial-certificate/handlers.js:140` — Drive not connected / unreachable — never blocks Trial → Ready
Factory `createTrialCertificateHandlers(shell)`. Rules in `certRules.js`, `srmCertRules.js`, `trialVideoRules.js`.

## Stores
From MODULE.json: `src/stores/localDate.js`, `src/stores/machinesStore.js`.

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): `machine_log`; `machine_log.trial_certificate` / `trial_video` columns.
- RPCs reached (defining migrations): `join_trial_group` (104_mt_trial_group_join); `leave_trial_group` (104_mt_trial_group_join, 109_mt_trial_group_leave_partly_sent); `machine_append_history` (063_machine_history_append); `machine_release_hold` (082_hold_release_any_viewer).
- MODULE.json migrations: `032_trial_certificate`, `057_accept_signature`, `105_bom_trial_template`, `107_trial_video`.
- Edge Functions: `trial-video` (deploy via Supabase CLI, not Vercel).

## Workflows and business rules
- A machine reaches Ready only through this certificate.
- Overrun reason required for Trial → Ready; joined trial asks it when any machine is over its own target (12b4c3e, af4ba43).
- SRM "Copy from last" copies parameters only — never names, signatures or dates.
- A helper name without a signature is not a signer (91a3faa).
- Default date is the Indian date (26dac36).

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: none.
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- **LOCKED** (owner 2026-12-09 09:37): logic-lock rule (c) protects every file in this folder; MODULE.json `frozen: true`, `liveLock: true` (Live `tests/mtLock.test.mjs` / `docs/MT-LOCK.json`).
- Any change to an existing line needs the owner's explicit yes, quoted in the PR body with the `owner-approved-logic` label. DEEP mode (protocol §2).

## Unit tests that read this module
- `tests/rackSlots.test.mjs`, `tests/regression.test.mjs`, `tests/srmCertRules.test.mjs`, `tests/trialCertRules.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: `go-live-workflows`, `pending-part-or-comment`, `sender-undo`, `staff-hold`, `mt-polish`, `back-closes-popup`, `frame-budget`, `arrival-alert`, `bom-photo`, `offline-draft`, `machine-journey-ready`, `pending-blocks-ready`, `mt-pending-hold-keyboard`, `mt-pending-sheet`, `mt-speed-phone-text`, `mt-phone-taps-keyboard`, `mt-a11y-touch`, `mt-compact-header`, `mt-card-guards`, `mt-card-guards-3`, `mt-layout-batch3`, `mt-premium-icons-photo`, `mt-premium-live`, `mt-my-work-today`, `mt-finish-photo`, `mt-called-in-pending`, `mt-reason-chips`, `mt-staff-top-actions`, `mt-late-parts-checklist`, `mt-phone-speed`, `mt-journey-pdf`, `mt-dispatch`, `mt-bom-join`, `ready-popup`, `delay-reasons`, `trial-signature-report`, `srm-trial-cert`, `trial-cert-phone`, `fill-rack-shortage`, `trial-video`, `trial-video-replace`.
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Same suites as Machine Tracker; a change here makes CI run the FULL suite.
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs
- Desktop Khakhra table line must stay unchanged; grid key handler on its box (f539e96).
- Saved Standard certificate on a now-SRM BOM keeps the old one under `trialCertificate.legacyStandard`.

## Common mistakes
- Editing without the owner's yes.
- Assuming the `trial-video` Edge Function deploys with Vercel.
- A new mutation must call `logAudit({type,…})` and add the type to `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs`.
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.
