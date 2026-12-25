# Dashboard — `src/modules/dashboard/`

> Not frozen. Changes must still not alter the frozen production flow.

## What it does
Home page: stock / PO / machine KPIs, recent stock movements, charts and quick links into the other modules.

**Production line today** (2026-11-05, top of the page, only for logins that may open Machine Tracker —
`canView("machines")`): six stages Rack → Assembly → Mechanical → Electrical → Trial → Ready with counts,
On time / Near limit / Late / On hold in icon + words (never colour alone), a legend line, "Ready today: N",
small machine cards per department and "See all in Machine Tracker". The "Needs attention" list (max 5: late or
ON HOLD) was removed 2026-12-09 at the owner's request. Read-only, from `machineLog` + `handovers` already in
state; rules in `productionLine.js` (pure). Tapping a stage opens Machine Tracker on its existing filter
(Rack → On rack, departments → Active, Ready → Completed) — Machine Tracker has no per-department filter
and is frozen, so none was added.

Each department stage shows its head under the name ("Assembly · Sonu bhai") when one is set in
Settings → Department Workflow → Department heads (`settings.departmentHeads`, via
`src/utils/departmentHeads.js`). Display only — hidden when not set; grants no rights.

**Owner Brief** (2026-12-10, Super Admin / Admin only — App passes `ownerBriefUid` only to them): a compact
card above the page body with 5 lines (Ready today, Late now + worst department, Critical / Low stock, POs to approve /
receive + ₹, ₹ received this week vs last week), each opening its page. `OwnerBrief.jsx`; maths in
`src/utils/ownerBrief.js` (reuses `productionOverview`, `readyAtOf`, Analytics `isCountedPO` / `poAmount`). Display only.

**Dashboard v2** (owner 2026-12-17, approved preview): layout and look only, plus one plain summary sentence under
the greeting built from the same numbers. Order: summary sentence → Owner Brief (admins) → Production line (Line first;
a track with one node per department above the columns) → Data health → Production Overview (Delayed / On Hold /
Awaiting acceptance / Open pending jobs, stage counts, In Production / Machines Ready) → Critical Stock (with Total SKUs /
Critical Stock / Pending Materials) and Pending PO Approvals (with Pending Approvals / Pending POs / Open PO Value / In
Follow Up) → Materials Blocking and Active Machines → Recent Movements (table on a laptop, cards on a phone). Every
count comes from `dashCounts.js`.

## Screens
- Dashboard (nav `dashboard`)

## Files
| file | lines |
|---|---|
| `DashboardPage.jsx` | 566 |
| `ProductionLinePanel.jsx` | 117 |
| `productionLine.js` | 213 |
| `index.js` | 4 |
| `dashboard.css` | 223 — Admin Dashboard tiles (`.dash-tile*`, `.dash-stage*`) and the Production line (`.dash-line*`, `.f3-poster*`, `.f3-ring`), moved verbatim from `src/world-ui.css` (modules/fold-dashboard-css), plus the later dashboard-only motion lines of world-ui's MOTION v2 blocks, kept after them in the same order. Imported by `DashboardPage.jsx`. Still global: `glass.css` overrides (`html body .app-shell .dash-*`, higher specificity), the `.slide-pill, .dash-line-arrow, …` reduced-motion line (shared selector), `.dash-line-views[data-line-views]` 44px touch rule in index.css. |
| `LinePoster.jsx` | 36 — instant plain-HTML stand-in shown while the 3D view loads (no three.js) |
| `dashboardStats.js` | 80 — pure Dashboard counts: `productionOverview` (same hold/delay rules as `productionLine.js`), `blockingMaterialRows` |
| `gpuCheck.js` | 58 — can this device draw the 3D view? WebGL / weak-GPU probe and load timeout (`decide3d`); otherwise back to Line with a note |
| `dashCounts.js` | 150 — Dashboard v2 (2026-12-17): ONE count selector `dashboardCounts` — every number on the page (summary sentence, Owner Brief late list, Production line, production tiles, stage chips, stock / PO cards, Active machines) is read from it; plus the 7-day series (`readySeries`, `receivedSeries`, real data only), `sparkPath` and the summary sentence (`summaryParts`). Pure, tested in `tests/dashCounts.test.mjs` |
| `Spark.jsx` | 25 — Dashboard v2 7-day sparkline (aria-hidden SVG + a screen-reader line), drawn only from real history |
| `dashboard-v2.css` | 210 — Dashboard v2 look (approved preview `notes/dash-preview-v2`): summary sentence, cards, KPI strips, Production overview, rows, movements table / phone cards, Owner Brief v2, the Production line track (rail + subtle glow, paused while the tab is hidden), the one orchestrated load; reduced motion / `html.wu-lite`: no motion |
| `flow-dashboard.css` | Flow look for the Dashboard (2026-12-24), loaded after `dashboard.css` and `dashboard-v2.css`: points their colour tokens at the Flow tokens inside `#dv2`, headline sentence, flat cards with an identity square, big Archivo numbers, the four "act now" tiles as solid colour blocks, row wipe on hover, staggered rise / pop / grow on load; reduced motion / `html.wu-lite`: no motion. Look only |
| `lineSlide.js` | 70 — Production line card slide (display only): which machine moved stage by id (`diffMoves`), the +1 / −1 count chips, the FLIP offset; off under reduced motion / `html.wu-lite` |

`index.js` is the public surface — the app shell and other modules import only from it:
`DashboardPage`

## How it plugs into the app
The screens here are presentational: state and every write (handler) still live in the app shell
`src/app/App.jsx` and come in as props. Handlers wired into this module's components:

| component | prop | App.jsx handler(s) |
|---|---|---|
| `<DashboardPage>` | `onNavigate` | `goToPage` |
| `<DashboardPage>` | `canView` | `canOpenPage` |
| `<DashboardPage>` | `onOpenMachines` | inline: `goToPage("machines")` + `setMtFilterReq({ filter, n })` |

Depends on other modules (imported through their `index.js`): _none_
Shared code used: `src/shared/components/LeadIcon.jsx`, `src/shared/format.js`, `src/shared/settingsDefaults.js`, `src/shared/ui/Topbar.jsx`, `src/shared/ui/primitives.jsx`
Lower layers used: `src/stores/`, `src/utils/`
Used by: `app/App.jsx (shell)`

## Data: stores, tables, functions
Store functions called (by this module directly, or by the handlers above):
- `src/auth/AuthContext.jsx` → `useAuth`
- `src/stores/pendingItemsStore.js` → `pendingItemIsOpen`
- `src/stores/stockMovementsStore.js` → `MOVEMENT_META`
- `src/stores/stockMovementsStore.js` → `fetchRecentMovements`

Database tables touched through those stores: `pending_handover_items`, `pending_item_receipts`, `stock_movements`
Database functions (RPC): `receive_pending_part`, `record_stock_movement`
Migrations this module relies on (by file name in `supabase/migrations/`): `012_stock_movements (recent movements)`
Edge Functions / serverless: _none_

## Permissions (`canDo(module, action)` keys checked here or in its handlers)
_none checked inside the module — page access is gated by `canView(<nav id>)` in the app shell_
The database (RLS policies) is the real enforcer; the UI gates only hide buttons.

## Audit event types (written by this module or its handlers)
_none_
Every audit type is also listed in `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs` when it must never disappear.

## Tests
Unit / static tests that read this module: `tests/purchaseAudit2.test.mjs`, `tests/dashboardLine.test.mjs`, `tests/dashAnalyticsAuditHarden.test.mjs` (null / partial / very large data renders, On Hold once per machine, pending hand-over lookup); plus `tests/regression.test.mjs` (inventory + size floor for this folder).
Browser suites (`tests/e2e/`): `mobile-sweep`, `dashboard-line`

## How to verify it
Log in and check every tile shows a number and its link opens the right page.

Automated: `npm test && npm run build`, then `E2E_ONLY=<suite> scripts/ship.sh check` for the suites above (full `scripts/ship.sh check` before any PR).

## Deploy / replace this module in the Live ERP
See `docs/MODULE-PROMOTION.md`. In short:
1. Copy this whole folder from the Trial ERP over `src/modules/dashboard/` in Live (replace, do not merge by hand).
2. Diff `index.js`: every name other modules import must still be exported (`npm run build` fails if not).
3. If the Trial change also touched the handlers listed above, copy those handler changes in `src/app/App.jsx` too (handlers are not inside the folder yet).
4. Apply any NEW migration the change needs (additive, in number order, BEFORE merging) and redeploy any Edge Function listed above that changed.
5. `npm test`, `npm run build`, the browser suites listed above, then merge; Vercel deploys `main`.

## 3D view (2026-11-06)
"Production line today" always opens on **Line**; **3D view** is an optional tap (never remembered,
hidden below 420 px). `Line3DView.jsx` + `line3d.js` (three.js) + `photoCutout.js` + `line3d.css` load
only via `React.lazy` / dynamic `import()` when tapped. Data = `buildProductionLine().onLine` (same rules
and words as the strip) + `bomDefs[bomKey].photoUrl`. Click → the same `onOpenMachines(filter)` the Line
view uses. Scene renders only while visible, disposes on Line / unmount; no WebGL → back to Line with a note.
