# Pending Stock — `src/modules/pending-stock/`

> Not frozen. (The Pending Jobs of Machine Tracker are a different, frozen module: `src/modules/pending-jobs/`.)

## What it does
Pending Stock: the shortfalls left when a BOM was issued without enough stock — list, fulfil one line, fulfil a whole issue, clear all.

## Screens
- Pending Stock (nav `pending`)

## Files
| file | lines |
|---|---|
| `PendingPage.jsx` | 685 |
| `handlers.js` | 154 |
| `index.js` | 3 |
| `pendingAllocation.js` | 42 — pure helpers: share live stock across pending lines in screen order (`allocateStock`), line keys, whole units per serial |
| `partsArrivedIssue.js` | pure, read-only (2026-12-16): Stores-owed part jobs whose part is in stock again (`partsArrivedForIssue`) + the `parts_arrived_issue` bell rows (`partsArrivedIssueBell`) |
| `PartsArrivedPanel.jsx` | "Parts arrived for machines" panel on Pending Stock; Issue now calls the existing `handleIssuePendingPart` (`onIssuePendingPart` prop) behind `canDo("outward","bom")` |
| `StoreToGive.jsx` + `storeToGive.js` | 2026-12-31 (owner 10:16) the store's "To give" list: every open part owed by Stores on a machine (oldest first, ready when stock covers it after older jobs), existing Issue now behind `canDo("outward","bom")`; on Pending Stock and the Machine Tracker store desk (exported in `index.js`) |
| `StoreFreeParts.jsx` | 2026-12-31 (owner 17:21 / 17:23) "Part missing — no item code": open jobs assigned to Stores without an Item Master code, with who / from / when / machine; Give / Close = the existing Part received (`handleReceivePendingItem`) for a stock-inward login; loaded on demand from `StoreToGive.jsx` through `storeFreePartsLazy.jsx` (React.lazy + importWithReload + SafeBoundary; kept out of the app shell) |
| `toastTone.js` | pure (2026-12-21, owner 17:53): `toastIsBad(type)` — the page toast draws "error", "urgent" and "warning" as the red ⚠️ error look; only a real success stays green ✅ |

`index.js` is the public surface — the app shell imports only from it: `PendingPage`.

`pendingPhone.css` (2026-12-31, owner 09:46 mobile-friendly; imported by `PendingPage.jsx`) draws the missing-items table as cards on a phone and gives the machine name its own row with 48 px Give All / View BOM; desktop unchanged.
`pending-stock.css` holds the Pending Stock-only styles (the three summary tiles `.pending-kpi` and the empty-state glyph
`.empty-glyph`), moved from `src/shared/ui/glass.css` (modules/pending-stock-css) and imported by `PendingPage.jsx`. The
grouped `:is(… .pending-kpi …)` tabular-numbers rule stays shared in glass.css.

## How it plugs into the app
Moved here from `src/modules/inventory/` as a pure move (modules/pending-stock, owner/handler yes 27 Nov 2026, 17:43;
proven by `node scripts/split-accounting.mjs`: 0 missing, 0 extra).
Writes in this folder's `handlers.js` — `createPendingStockHandlers(shell)`: `handleClearPending`,
`handleFulfillPending`, `handleFulfillGroup`. App.jsx calls the factory and wires them exactly as before:
`<PendingPage onFulfillPending={guarded.fulfillPending} onFulfillGroup onClearPending>`, Order Pipeline
`onFulfillPending`, and `handleClearPending` in the Outward props.
Shell keys used: `flashStockError`, `handleUpdateStock`, `items`, `logAudit`, `notifyMachineComplete`, `pendingLog`,
`setPendingLog` (`requiresShell` 3). Lower layers: `src/stores/pendingStore.js`, `src/shared/*` (see MODULE.json).

## Data
Tables: `pending_log`, `items`, `item_history`, `stock_movements`, `audit_log`. Migrations: see MODULE.json.
Edge Functions / serverless: _none_

## Permissions
`pending.fulfill`, `pending.clear` (page id `pending`).

## Audit event types
`pending_fulfilled`, `pending_cleared`

## Tests
`tests/regression.test.mjs` (size floor for this folder). Browser suites: `bom-unselected`, `part-received-completes`, `store-audit`.

## Replace this module in the Live ERP
Copy this whole folder over `src/modules/pending-stock/` in Live. If Live's App.jsx already calls
`createPendingStockHandlers(shell)` with the same names, nothing else is needed.
