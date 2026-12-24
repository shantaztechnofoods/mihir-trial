# Inward — `src/modules/inward/`

> Not frozen.

## What it does
Inward: receive stock into the store (manual inward), with automatic fulfilment of open Pending Stock shortfalls for the received item.

## Screens
- Inward (nav `inward`)

## Files
| file | lines |
|---|---|
| `InwardPage.jsx` | 276 |
| `handlers.js` | 83 |
| `index.js` | 3 |
| `inwardLog.js` | 62 — pure Inward Log display + Excel export helpers (one date format, ISO in export, Status column for undone rows; PO-receive rows get a createdAt so they sort newest first) |
| `inwardVendor.js` | 15 — pure vendor pre-fill (`inwardPrefillVendor`): by preference: 1st (Preferred) → 2nd (Approved) → 3rd (Backup) link, else the item vendorId / legacy name (2026-12-07) |
| `inwardDraft.js` | 56 — pure Inward form draft (2026-12-07): kept per user for a day, restored after a refresh, cleared on Submit / Clear |
| `inwardAttempt.js` | 30 — pure Inward form-fill attempt id (2026-12-24, fix/stock-retry-keys-1224): one retry key per unsaved entry, kept next to the draft; new after a confirmed save, Clear or an emptied form |

`index.js` is the public surface — the app shell imports only from it: `InwardPage`.

`inward.css` holds the Inward-only style (the green "GRN" pill, `.sp-pill-green`, light + dark), moved from
`src/index.css` / `src/world-ui.css` (modules/inward-css) and imported by `InwardPage.jsx`.

## How it plugs into the app
Moved here from `src/modules/inventory/` as a pure move (modules/inward, owner/handler yes 27 Nov 2026, 17:43;
proven by `node scripts/split-accounting.mjs`: 0 missing, 0 extra).
The write `handleInwardComplete` lives in this folder's `handlers.js` — `createInwardHandlers(shell)`; App.jsx
calls the factory and passes it as `<InwardPage onInwardComplete>` exactly as before. The manual-inward
`onAddInward` arrow is still inline in App.jsx (turning it into a named handler would not be a pure move; Phase D).
Shell keys used: `handleUpdateStock`, `items`, `logAudit`, `notSaved`, `notifyMachineComplete`, `pendingLog`, `reconcileItems`, `setPendingLog`
(`requiresShell` 3). Lower layers: `src/stores/pendingStore.js`, `src/stores/inwardStore.js` (via App.jsx),
`src/shared/*` (see MODULE.json).

## Data
Tables: `inward_log`, `items`, `item_history`, `stock_movements`, `pending_log`, `audit_log`. Migrations: see MODULE.json.
Database functions (RPC): `record_stock_movement`; `fulfil_pending_on_inward` (074 — with Supabase the auto-fulfil
stock-out and the pending rows are one transaction; local mode is unchanged).
Edge Functions / serverless: _none_

## Permissions
`inward.submit` (page id `inward`).

## Audit event types
`inward_manual`, `pending_fulfilled` (auto-fulfil on receipt)

## Tests
`tests/regression.test.mjs` (size floor for this folder). Browser suites: `store-audit`, `part-received-completes`. DB: `tests/db/074_dev_audit_safety_tests.sql`.

## Replace this module in the Live ERP
Copy this whole folder over `src/modules/inward/` in Live. If Live's App.jsx already calls
`createInwardHandlers(shell)` with the same names, nothing else is needed.
