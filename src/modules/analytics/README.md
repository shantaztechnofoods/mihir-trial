# Analytics — `src/modules/analytics/`

> Not frozen. Changes must still not alter the frozen production flow.

## What it does
Charts of purchases, stock and spend (recharts).

## Screens
- Analytics (nav `analytics`)

## Files
| file | lines |
|---|---|
| `AnalyticsPage.jsx` | 231 |
| `flow-analytics.css` | Flow look for Analytics (2026-12-24): lead sentence, flat chart cards with a helper line, big Archivo figures, chart inks from the Flow tokens (set in CSS, light and dark), staggered rise; reduced motion / `html.wu-lite`: no motion. Look only |
| `index.js` | 4 |
| `poAnalytics.js` | 59 — pure PO maths for the page: rejected/cancelled POs are not spend, PO value by year-month (`countedPOs`, `monthlyPOValue`) |
| `chartColors.js` | display-only colours for the charts: `categoryColors` gives every PO category its own colour, fixed by name (only "Other" is grey); order checked with the dataviz palette validator (2026-12-16) |

`index.js` is the public surface — the app shell and other modules import only from it:
`AnalyticsPage`

## How it plugs into the app
The screens here are presentational: state and every write (handler) still live in the app shell
`src/app/App.jsx` and come in as props. Handlers wired into this module's components:

_No App.jsx handlers are passed in (read-only screens, or the module calls its stores / Edge Function directly)._

Depends on other modules (imported through their `index.js`): _none_
Shared code used: `src/shared/components/LazyCharts.jsx`, `src/shared/components/LeadIcon.jsx`, `src/shared/format.js`, `src/shared/settingsDefaults.js`, `src/shared/ui/Topbar.jsx`, `src/shared/ui/primitives.jsx`
Lower layers used: _none_
Used by: `app/App.jsx (shell)`

## Data: stores, tables, functions
Store functions called (by this module directly, or by the handlers above):
_none_

Database tables touched through those stores: _none_
Database functions (RPC): _none_
Migrations this module relies on (by file name in `supabase/migrations/`): _none of its own_
Edge Functions / serverless: _none_

## Permissions (`canDo(module, action)` keys checked here or in its handlers)
_none checked inside the module — page access is gated by `canView(<nav id>)` in the app shell_
The database (RLS policies) is the real enforcer; the UI gates only hide buttons.

## Audit event types (written by this module or its handlers)
_none_
Every audit type is also listed in `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs` when it must never disappear.

## Tests
Unit / static tests that read this module: `tests/settingsAuditAnalyticsAi.test.mjs`, `tests/dashAnalyticsAuditHarden.test.mjs` (null / partial data renders, figures unchanged); plus `tests/regression.test.mjs` (inventory + size floor for this folder).
Browser suites (`tests/e2e/`): _none specific — covered by the page smoke check_

## How to verify it
Open Analytics; every chart renders without a console error.

Automated: `npm test && npm run build`, then `E2E_ONLY=<suite> scripts/ship.sh check` for the suites above (full `scripts/ship.sh check` before any PR).

## Deploy / replace this module in the Live ERP
See `docs/MODULE-PROMOTION.md`. In short:
1. Copy this whole folder from the Trial ERP over `src/modules/analytics/` in Live (replace, do not merge by hand).
2. Diff `index.js`: every name other modules import must still be exported (`npm run build` fails if not).
3. If the Trial change also touched the handlers listed above, copy those handler changes in `src/app/App.jsx` too (handlers are not inside the folder yet).
4. Apply any NEW migration the change needs (additive, in number order, BEFORE merging) and redeploy any Edge Function listed above that changed.
5. `npm test`, `npm run build`, the browser suites listed above, then merge; Vercel deploys `main`.
