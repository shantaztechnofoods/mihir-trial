# Reports (Report Center, machine reports, History & Reports) — `src/modules/reports/`

> Not frozen. Changes must still not alter the frozen production flow.

## What it does
Report Center (KPIs, tables, department scoreboard, exports), the four printable machine reports (Company full A-to-Z, Customer, On hold, Pending jobs) with their shared letterhead / signature / A4 print pieces, and History & Reports (audit history tabs with CSV / Excel / PDF export). Report language strings live in i18n.js.

## Screens
- History & Reports (nav `history`)
- Report Center (`ReportCenterPage`, opened from Machine Tracker / History)
- Machine reports opened from a machine card (printed via printWithTitle)

## Files
| file | lines |
|---|---|
| `AtoZMachineReport.jsx` | 547 |
| `HistoryPage.jsx` | 1205 |
| `history.css` | 10 — History & Reports phone layout (`.hr-page` tabs in one scrolling row, body scrolls with the page), moved verbatim from `src/index.css` (modules/fold-reports-css); imported by `HistoryPage.jsx`. The report-document styles (`.rpt-*`, `.report-area`, `.mr-*`, mostly `@media print`) stay in index.css for now: they interleave with shared print rules, `shared/printFormat.js` uses `.mr-doc` too, and proving them needs a print-mode snapshot with seeded machine data. |
| `MachineReports.jsx` | 240 |
| `ReportCenterPage.jsx` | 780 |
| `i18n.js` | 48 |
| `index.js` | 9 |
| `reportFormat.js` | 324 |
| `reportParts.jsx` | 203 |
| `historyDate.js` | 17 — History filters compare the row's local (IST) day with From/To (`matchDateRange`) |
| `historyExport.js` | 32 — History & Reports CSV / Excel text: CSV starts with a UTF-8 mark (₹ and — read right in Excel); Excel cells are HTML-escaped so "<" / "&" never drop text or split rows (2026-12-07) |
| `poTotals.js` | 79 — Reports Dashboard "Total PO Value" / "Total POs", the Monthly / Vendor-wise Purchase Value charts and the Auto Monthly Report PO totals; rejected / cancelled POs are not spend (analytics `isCountedPO`, 2026-12-11); months oldest → newest and the vendor chart all-time from the POs (owner 11:47) |
| `reportNumbers.js` | 49 — Inward by Month as entries per month (units never added together), monthly-report "Completed" by completedDate, the "(this device)" label for audit counts (owner 2026-12-11 11:47) |
| `reportCenterLogic.js` | 120 — pure Report Center rules: which tabs a role opens (not Report Master), own-department rows for department logins, date-range filters, open pending items, one acceptance clock (`acceptedLate`, `reportScoreboard`) |
| `reportFlow.jsx` | 222 — visual pieces of the Company / Customer machine reports (letterhead, glance tiles, journey ribbon, From → To chips) |
| `reportMaster.js` | 106 — Report Master: which sections each machine report prints and which roles may open it (stored in settings) |
| `combinedReport.js` | pure rules of the Combined report for joined machines (2027-01-02, owner 2027-01-01 09:59): members of a joined set, who may open it (Report Master), the PDF name — the small part the button needs |
| `combinedReportBuild.js` | pure: what the Combined report prints — the joined Trial Certificate printed once (`combinedCertPlan`), the cover facts (`buildCombinedReport`); loads with the report |
| `CombinedMachineReport.jsx` | the Combined Company / Customer report: one letterhead, the machines in the set, each machine's own report part (`groupPart`) on a new A4 page, the joined certificate once |
| `joinedReportButtonLazy.jsx` | loads `JoinedReportButton.jsx` on demand (keeps the shared report chunk in budget) |
| `JoinedReportButton.jsx` | the "Combined report" button in a joined machine's report viewer (Machine Tracker) and its full-screen sheet with Print / PDF; loads the report on demand |
| `combinedReport.css` | Combined report layout + print rules (each part on a new page; the combined sheet prints alone) |

`index.js` is the public surface — the app shell and other modules import only from it:
`AtoZMachineReport`, `HistoryPage`, `REPORT_LANGS`, `CustomerMachineReport`, `OnHoldReport`, `PendingJobsReport`, `ReportCenterPage`, `machineReportRef`, `printWithTitle`, `RPT_PERIODS`, `rptCompany`, `JoinedReportButton`

## How it plugs into the app
The screens here are presentational: state and every write (handler) still live in the app shell
`src/app/App.jsx` and come in as props. Handlers wired into this module's components:

_No App.jsx handlers are passed in (read-only screens, or the module calls its stores / Edge Function directly)._

Depends on other modules (imported through their `index.js`): `modules/pending-jobs`, `modules/trial-certificate`
Shared code used: `src/shared/components/DebouncedSearchInput.jsx`, `src/shared/components/LazyCharts.jsx`, `src/shared/components/LeadIcon.jsx`, `src/shared/components/MoreRowsNote.jsx`, `src/shared/components/useProgressiveCount.js`, `src/shared/format.js`, `src/shared/loadXlsx.js`, `src/shared/machineStages.js`, `src/shared/printFormat.js`, `src/shared/settingsDefaults.js`, `src/shared/ui/Topbar.jsx`, `src/shared/voice/VoiceNote.jsx`
Lower layers used: `src/stores/`, `src/utils/`
Used by: `app/App.jsx (shell)`, `modules/machine-tracker`, `modules/settings`

## Data: stores, tables, functions
Store functions called (by this module directly, or by the handlers above):
- `src/stores/pendingItemsStore.js` → `pendingItemIsOpen`
- `src/stores/pendingItemsStore.js` → `pendingItemIsPart`
- `src/stores/pendingItemsStore.js` → `pendingItemStage`

Database tables touched through those stores: `pending_handover_items`, `pending_item_receipts`
Database functions (RPC): `receive_pending_part`
Migrations this module relies on (by file name in `supabase/migrations/`): `004_audit (reads audit_log)`, `no tables of its own — it reads what the other modules write`
Edge Functions / serverless: _none_

## Permissions (`canDo(module, action)` keys checked here or in its handlers)
_none checked inside the module — page access is gated by `canView(<nav id>)` in the app shell_
The database (RLS policies) is the real enforcer; the UI gates only hide buttons.

## Audit event types (written by this module or its handlers)
_none_
Every audit type is also listed in `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs` when it must never disappear.

## Tests
Unit / static tests that read this module: `tests/rackSlots.test.mjs`, `tests/staffMode.test.mjs`, `tests/workCalendar.test.mjs`; plus `tests/regression.test.mjs` (inventory + size floor for this folder).
Browser suites (`tests/e2e/`): `reports-pdf`, `reports-v2`, `trial-signature-report`

## How to verify it
Open History & Reports, switch tabs, export CSV / Excel / PDF; open a machine's Company and Customer reports and print preview them on A4.

Automated: `npm test && npm run build`, then `E2E_ONLY=<suite> scripts/ship.sh check` for the suites above (full `scripts/ship.sh check` before any PR).

## Deploy / replace this module in the Live ERP
See `docs/MODULE-PROMOTION.md`. In short:
1. Copy this whole folder from the Trial ERP over `src/modules/reports/` in Live (replace, do not merge by hand).
2. Diff `index.js`: every name other modules import must still be exported (`npm run build` fails if not).
3. If the Trial change also touched the handlers listed above, copy those handler changes in `src/app/App.jsx` too (handlers are not inside the folder yet).
4. Apply any NEW migration the change needs (additive, in number order, BEFORE merging) and redeploy any Edge Function listed above that changed.
5. `npm test`, `npm run build`, the browser suites listed above, then merge; Vercel deploys `main`.
