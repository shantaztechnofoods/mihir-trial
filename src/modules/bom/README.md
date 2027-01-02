# BOM (Bill of Materials) — `src/modules/bom/`

> **FROZEN (owner lock).** Part of the production flow BOM out → Machine Tracker → Ready. Do not change anything here without the owner's clear "yes" (skill `shantaz-erp-frozen-modules`).

## What it does
BOM lifecycle and editors: the BOM drawer (create / duplicate / rename / safe delete, lines, paste-from-Excel, cost panel, photo, department durations, checklist slots, line check points) used by BOM Outward.

## Screens
- BOM drawer (opened from Outward / the BOM section on Machine Tracker)
- Create BOM modal pieces shared with Outward (paste lines, durations, photo, checklist slots)

## Files
| file | lines |
|---|---|
| `BOMDrawer.jsx` | 1719 |
| `BOMPasteLines.jsx` | 176 |
| `BomChecklistSlots.jsx` | 322 |
| `BomCostPanel.jsx` | 104 |
| `BomFields.jsx` — photo, durations, rack note, Trial certificate form (Standard / SRM) | 151 |
| `BomLineCheckPointsModal.jsx` | 109 |
| `bomDurations.js` | 87 |
| `bomDroppedLines.js` | 37 — Create BOM: names the lines with no valid quantity that the save drops, shown in the "BOM Created" toast for 8 s instead of 3.5 s (owner 2026-12-09) |
| `atomicIssue.js` | 32 — BOM issue as ONE atomic database save with a retry key (migration 116, 2026-12-21): stock + outward row + shortfall rows together; false = local / no 116 → the old one-by-one moves |
| `issueUnits.js` + `BomUnitsFixed.jsx` | 15 + 18 — 1 serial = 1 machine (2026-12-24, owner ~15:40): with a serial or a rack set the issue units are 1 (required = qty × units); the drawer shows "Units 1 · 1 serial = 1 machine" in place of the stepper; planning without a serial keeps the stepper |
| `issueQtyInput.js` | 20 — BOM issue box: negative / decimal-Nos / too-large value → inline error instead of a silent 0 (2026-12-07) |
| `bomLineQty.js` | 2026-12-31 (bug hunt C) — `bomLineWholeProblems`: a BOM line of a "Nos" item takes a whole number; message names the lines; tested in `tests/bughunt1231.test.mjs` |
| `issueQtyStep.js` | 2026-12-31 — pure maths of the phone - / + steppers: step 1, never below 0, capped at stock (decimal units too); tested in `tests/issueQtyStep.test.mjs` |
| `rackZeroLines.js` | 41 — rack BOM issue: in-stock parts typed as 0 are listed before confirming (`rackZeroLines`, `rackZeroGate`, owner 2026-12-11 11:47, item 8) |
| `RackZeroWarn.jsx` | 36 — the "parts set to 0" warning shown by `doIssue` (Go back and fix / Issue anyway) |
| `pickList.js` | 76 — READ-ONLY pick list rules: `buildPickList` (qty × units, photo, location), `splitLocation`, natural rack → place → code order, `groupByRack` (idea 6, 2026-12-11) |
| `BomEditTabs.jsx` | BOM edit REAL tabs (owner 2026-12-14 17:47): `BomEditTabs` (tablist; only the chosen step shows, others hidden by CSS and kept mounted), `bomEditTabKey` (← → Home End), `BomTabError` (an error of another tab + "Open <tab>") |
| `trialPreviewModel.js` | `trialPreviewModel(tpl)` — what the live Certificate preview of the Trial report tab draws (read-only; logic stays in `utils/trialTemplate.js`), `trialSectionCount` |
| `BomTrialReport.jsx` | BOM edit tab bar `BomEditTabs` (re-export of `BomEditTabs.jsx`), step 6 Trial report builder `BomTrialReportStep`, step 7 `BomLinkedMachinesStep`, wrapper `BomTrialSteps` (owner 2026-12-14 14:07, migration 105; logic in `utils/trialTemplate.js`) |
| `BomPaperFormat.jsx` | BOM edit → Trial report → "Paper certificate format" editor (owner 2027-01-02 11:32 / 11:41): title, header fields, sections of rows × columns, Numbers / Text / Yes / No, copy from another BOM, Undo / Cancel changes, live paper preview; saved with Save trial report (`trialTemplate.paper`; logic in `utils/trialPaperFormat.js`); loaded on demand |
| `BomPaperPreview.jsx` | "Preview" of the paper certificate format (owner 2027-01-02 12:30): the real printed sheet for this BOM with the unsaved edits, full screen, Esc / Close; loaded on demand |
| `trialTemplateHandlers.js` | `createBomTrialTemplateHandlers(shell)` → `handleSaveBomTrialTemplate` (template shared by the Trial link group), `handleSetBomTrialLinks` (audit `bom_trial_template_updated` / `bom_link_updated`; RPCs `bom_save_trial_template` / `bom_set_trial_links`, migration 105) |
| `bomJoinPairHandlers.js` | `createBomJoinPairHandlers(shell)` → `handleSetBomJoinPair(key, partner, { afterCreate })` — "Always joins with BOM" (2026-12-21, owner 12-18 19:08): both BOMs get the same `joinPairGroup`; local write first, then RPC `bom_set_join_pair` (migration 115, audit `bom_join_pair_updated`). |
| `bomJoinPairLazy.js` | `createBomJoinPairHandlers(shell)` as exported by `index.js` (2026-12-21, size budget): loads `bomJoinPairHandlers.js` on first use and calls the real `handleSetBomJoinPair` — pure loading change. |
| `BomJoinPairField.jsx` | `BomJoinPairSelect` (Create BOM picker) and `BomJoinPairStep` (BOM edit → Linked machines, "Save pairing"). |
| `SerialBackGuard.jsx` | `SerialBackGuard` — phone Back on Outward's "Enter serial" sheet (shared `useBackGuard` + `DiscardEntryConfirm`), loaded through `outward/lazyBom.jsx` so BackGuard stays out of the Outward page chunk (MT audit M1, 2026-12-23). |
| `BomPickList.jsx` | 90 — "Pick list" button in the BOM drawer header + overlay (portal on body): photo, code, name, qty, location, tap to tick (local only, never saved); `bomPickList.css` prints only the list |
| `IssueQtyStep.jsx` | 2026-12-31 (owner 09:46, mobile-friendly) — phone-only - / + button beside a BOM issue line's Issue box; same `applyIssueQtyInput` as typing; `src/modules/outward/bomIssuePhone.css` (imported by `OutwardPage.jsx`, the only page that opens the drawer) draws the lines as cards below 768 px and the two-row sticky footer |
| `bomCostText.js` | `pricesMissingText` — the drawer cost button says "₹… · N prices missing" (amber), 2026-12-17 owner 14:04 (layout batch 3 item 5; same batch: "Save trial report" right after step 3, one close control in edit mode — `tests/e2e/bom-trial-phone.mjs`) |
| `OutwardSaveGuard.jsx` | 74 — 2026-12-07 guard (hunt finding 1): BOMDrawer waits for the outward_log save and stays open with a red "Not saved — retry" until it is saved |
| `handlers.js` | 249 |
| `index.js` | 9 |
| `BomChecklistsPanel.jsx` | 285 |
| `bomWhy.js` (2026-12-31 owner 17:04) — pure: the reasons (Not in stock / Ordered / Wrong part / Other + words) for a short or unticked line when a machine is created, and the lines still missing one; the reason is added after the old automatic remark | 30 |
| `BomWhyAsk.jsx` (2026-12-31) — "N parts are not issued — why?" popup shown by doIssue before any stock moves; returns code → text | 75 |
| `bomWhyLazy.jsx` (2026-12-31) — loads BomWhyAsk on demand with a small loader (importWithReload; no React.lazy, to fit the BOM chunk size budget) | 13 |

`index.js` is the public surface — the app shell and other modules import only from it:
`BomChecklistSlots`, `BomChecklistsPanel`, `BOMDrawer`, `durationsFormFrom`, `durationsStoreFrom`, `validateDurationsForm`, `BomPhotoField`, `BomPhotoThumb`, `DeptDurationFields`, `RackStatusNote`, `BomLineCheckPointsModal`, `BOMPasteLines`

## How it plugs into the app
State lives in the app shell `src/app/App.jsx` and comes in as props.

**Phase C (docs/SHELL-CONTEXT.md):** the BOM writes — `handleUpdateBOM`, `handleCreateBOM`,
`handleDuplicateBOM`, `computeBOMDeletionInfo`, `handleDeleteBOM`, `handleRestoreBOM`,
`handleRenameBOM`, `handleSaveBomChecklist` — now live in this folder's `handlers.js`
(moved verbatim; `createBomHandlers(shell)`, `requiresShell` 5). `handleDeleteBOM` clears
rack machines through `handleRemoveRackMachine`, which belongs to inventory (BOM issue):
it is reached through `shell.call("inventory.removeRackMachine", …)` (one adapter line).
App.jsx passes the returned handlers to the pages exactly as before. Handlers wired into this module's components:

* `handleSaveBomChecklist` (2026-11-05) — BOM screen → Checklists (`BomChecklistsPanel`): saves one BOM's own list for one department × stage (update or create; an emptied list is switched off, never deleted). Prop path: `outwardPageProps.onSaveBomChecklist` → `OutwardPage` → `BOMDrawer`.
* `handleCreateChecklistTemplate` / `handleUpdateChecklistTemplate` / `handleDeleteChecklistTemplate` — used by the older full-list editor (`BomChecklistSlots`).

Depends on other modules (imported through their `index.js`): `modules/pending-jobs`
Shared code used: `src/shared/components/ItemSearchSelect.jsx`, `src/shared/components/LeadIcon.jsx`, `src/shared/format.js`, `src/shared/ui/OrgLayout.jsx`, `src/shared/ui/primitives.jsx`
Lower layers used: `src/utils/`
Used by: `modules/inventory`, `modules/machine-tracker`

## Data: stores, tables, functions
Store functions called (by this module directly, or by the handlers above):
`checklistsStore.createTemplate`, `checklistsStore.updateTemplate` (via the handlers)

Database tables touched through those stores: _none_
Database functions (RPC): _none_
BOM field `trialCertForm` ("standard" | "srm", 2026-12-07): edited in BOM edit → Details (`TrialCertFormField`), copied by Duplicate, stored by `stores/bomsStore.js` in `bom_definitions.dept_durations` under the reserved key `_trialCertForm` (no migration); the Trial Certificate modal reads it to open the Standard or the SRM form.
Migrations this module relies on (by file name in `supabase/migrations/`): `028_bom_checklist_scope`, `037_item_check_points`, `041_bom_dept_durations`, `046_bom_retired`, `061_bom_photo`, `2026-11-02_demo_cleanup_and_empty_boms (ops, one-off)`
Edge Functions / serverless: _none_

## Permissions (`canDo(module, action)` keys checked here or in its handlers)
`machines.configDept` — passed in as `canConfigChecklist` (OutwardPage); gates every checklist edit (same key as Settings → Department Checklists). Page access is gated by `canView(<nav id>)` in the app shell.
The database (RLS policies) is the real enforcer; the UI gates only hide buttons.

## Audit event types (written by this module or its handlers)
`bom_checklist_changed` (handleSaveBomChecklist)
Every audit type is also listed in `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs` when it must never disappear.

## Tests
Unit / static tests that read this module: `tests/goLiveApp.test.mjs`, `tests/checklist-scope.test.mjs` (bomChecklistSlot + point helpers); plus `tests/regression.test.mjs` (inventory + size floor for this folder).
Browser suites (`tests/e2e/`): `bom-pick-list`, `bom-checklists`, `bom-unselected`, `bom-photo`, `settings-bom-organised`, `fill-rack-pending-item`, `go-live-workflows`

## How to verify it
Create a BOM, paste lines from Excel, set durations and a photo, duplicate it, rename it, try to delete a BOM that is in use (must refuse) and one that is not.

Automated: `npm test && npm run build`, then `E2E_ONLY=<suite> scripts/ship.sh check` for the suites above (full `scripts/ship.sh check` before any PR).

## Deploy / replace this module in the Live ERP
See `docs/MODULE-PROMOTION.md`. In short:
1. Copy this whole folder from the Trial ERP over `src/modules/bom/` in Live (replace, do not merge by hand).
2. Diff `index.js`: every name other modules import must still be exported (`npm run build` fails if not).
3. The handlers in `handlers.js` travel with the folder. Run `node scripts/module-check.mjs bom --against <live>`: section 5b lists shell keys, the `createBomHandlers(shell)` line and the `shell.call` registry entries Live's App.jsx still needs (one-time App.jsx step). The checklist-template handlers (settings) still come from App.jsx.
4. Apply any NEW migration the change needs (additive, in number order, BEFORE merging) and redeploy any Edge Function listed above that changed.
5. `npm test`, `npm run build`, the browser suites listed above, then merge; Vercel deploys `main`.
