# Vendors — `src/modules/vendors/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- Vendor list: add / edit, archive / restore (never deleted), Excel import, WhatsApp link, PO history per vendor.

## Key files
10 tracked files:
`MODULE.json` (60), `README.md` (58), `VendorImportModal.jsx` (221), `VendorModal.jsx` (167), `VendorsPage.jsx` (616), `handlers.js` (188), `index.js` (3), `vendorImport.js` (188), `vendorMatch.js` (40), `vendors.css` (9)

## Pages and handlers
Pages: `VendorsPage` (`src/modules/vendors/VendorsPage.jsx:24`); nav id(s) `vendors`.
`handle*` handlers (defined in this module unless noted):
- `handleAddVendor` — `src/modules/vendors/handlers.js:27`
- `handleEditVendor` — `src/modules/vendors/handlers.js:39`
- `handleDeleteVendor` — `src/modules/vendors/handlers.js:55` — archives; via `guarded.deleteVendor`
- `handleRestoreVendor` — `src/modules/vendors/handlers.js:74` — via `guarded.restoreVendor`
- `handleBulkAddVendors` — `src/modules/vendors/handlers.js:94`
Factory `createVendorsHandlers(shell)`; split out of the former `modules/purchase/` on 2026-11-27 (pure move).

## Stores
From MODULE.json: `src/stores/vendorsStore.js`.

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): `vendors`.
- RPCs: none.
- MODULE.json migrations: `002_master`.
- Edge Functions: none.

## Workflows and business rules
- Delete = archive with Restore (`utils/archive.js`, migration 070).
- Import de-duplicates against the fresh list (c5999ea, 6ad3778).
- POs link to vendors by `vendorId` (c5999ea); vendor extra fields from migration 086.

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: `vendors.add`, `vendors.delete`, `vendors.edit`.
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- Not frozen.
- Logic lock rule (c) (`scripts/logic-lock.mjs`): any removed or changed line in this folder's `handlers.js` (and any `src/stores/*.js`, `*Rules.js`, migration) needs the `owner-approved-logic` label and an `Owner approval:` line. Pure additions pass.

## Unit tests that read this module
- `tests/archive.test.mjs`, `tests/regression.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: `ui-polish-phone`, `perf-budget`, `store-audit`, `po-receive-local`, `po-full-cycle`, `po-reverse-receive`, `stress-fixes`, `item-media`, `po-zero-rate`, `low-stock-drafts`.
- Component rule (`VendorsPage`) adds: `no-delete`, `keyboard-rows-cards`, `vendor-preference`, `import-fresh-dedupe`.
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs
- Edit Vendor with null lead days, PO History search guard, blank contact (00f2a0f).
- Import update must keep a vendor only the fresh list had (6ad3778).

## Common mistakes
- Matching vendors by name instead of id.
- Hard-deleting a vendor.
- Store calls must stay gated by `isSupabaseEnabled()` with the localStorage path kept (local write first, Supabase mirror after).
- A new mutation must call `logAudit({type,…})` and add the type to `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs`.
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.
