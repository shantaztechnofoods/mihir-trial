# Chaukidar — bug-class guard tests

Static scans that keep the bug classes found by the 2026-12-06 audit from coming back.
Each check fails only on a NEW hit; hits that already existed are in that check's
allowlist (`"file::key": "reason"`). When you fix one, delete its allowlist line in the same PR.
A stale line shows up as a test diagnostic, not a failure. Run with `CHAUKIDAR_PRINT=1`
to print every hit and its key.

| # | Where | Prevents | How to fix a hit |
|---|---|---|---|
| 1 | `tests/chaukidar.test.mjs` | A "Saved/Updated/Issued…" toast shown right after an `on*`/`handle*` save call that is not awaited, so the worker sees success even when the save fails. | `await` the call (or toast in its `.then`/on its result) and show the error toast on failure. |
| 2 | `tests/chaukidar.test.mjs` | An Enter-key `onKeyDown` that runs a submit whose button is gated by `canDo(...)`, so a role without the right can still submit. | Gate the key handler with the same `canDo` check, or check `canDo` inside the submit function. |
| 3 | `tests/deadButtons.test.mjs` | `<button>`/`<Btn>`/`role="button"` with no `onClick`, `type="submit"`, `href`, `disabled` or spread props: a button that does nothing. | Wire it to a real handler, or remove/hide it until the feature exists. |
| 4 | `tests/chaukidar.test.mjs` | A `.from("table")` query naming a column that `supabase/migrations` does not create (e.g. `audit_log.created_at`; the column is `ts`). | Use the real column name, or add the column with a new additive migration. |
| 5 | `tests/chaukidar.test.mjs` | Chronological sort with `localeCompare`/`<` on display date strings (`createdDate`, `date`, `completedDate`…), which sorts alphabetically. | Sort on a timestamp (`ts`/`createdAt`) or on `parseDate(...)` values. |
| 6 | `tests/bugClassGuards.test.mjs` | Calendar dates from `toISOString().slice(0,10)` (UTC) or raw `getDay()`/`getDate()` (device time zone) instead of the IST helpers. | Use `localIsoDate()` from `src/stores/localDate.js` or an IST `Intl.DateTimeFormat`. |
| 7 | `tests/chaukidar.test.mjs` | Excel exports and backups (`XLSX`/`writeFile`/`download`) that read `localStorage` directly, so in Supabase mode they ship stale or empty data. | Build the export from in-memory state/stores, or gate the read with `!isSupabaseEnabled()`. |
| 8 | `tests/chaukidar.test.mjs` | Notifications, search results or dashboard links that call `goToPage`/`onNavigate` in a file that never checks `canOpenPage`/`canView`, which opens a module that is off or not allowed. | Filter the targets with `canOpenPage` (module ON and role may view) before showing the link. |
| 9 | `tests/chaukidar.test.mjs` + `tests/helpers/tdz.mjs` | A `const`/`let` read before its declaration in code that runs at render or module load (e.g. `canDo` used in a `useMemo` / deps array above `const canDo = ...` in `App.jsx`): `ReferenceError` on first render, white screen at login. | Move the declaration above its first render-time read. |
| 10 | `tests/chaukidar.test.mjs` | A table in `supabase/migrations` that the full backup does not read, or a backup table no migration creates (the whole backup then fails). | Add it to `BACKUP_TABLES` in `src/modules/settings/backupData.js`, or to `BACKUP_EXCLUDED_TABLES` if it holds secrets. |
| 11 | `tests/chaukidar.test.mjs` | A `tests/*.test.mjs` file that `npm test` (`scripts/run-tests.mjs --list`) does not run exactly once, or a `mock.module` test outside the `--experimental-test-module-mocks` (mocks) group. | Put the file directly in `tests/` (the runner globs it); remove it from `EXCLUDE` in `scripts/run-tests.mjs` if listed there. |
| 12 | `tests/chaukidar.test.mjs` | A `tests/e2e/*.mjs` suite in no `scripts/e2e-pick.py` map (skipped on every feature push), a map entry naming a missing suite, or a full run that drops a suite. | Add the suite to a `COMPONENT_MAP`/`PATH_MAP` entry, or to `E2E_FULL_ONLY` in the test with a reason. |
| 13 | `tests/chaukidar.test.mjs` | Drift of the timer words workers read ("1h 40m left", "Late by 20m", "2 days 5 h", time ring, report durations). | Change the snapshot only with the owner's OK. |
| 14 | `tests/chaukidar.test.mjs` | Fill Rack is never hidden because of stock: a short or unknown part must not disable Fill Rack (rack face, rack panel, `handleFillRack`) or block the BOM issue; the shortfall becomes a "Part not issued at BOM Outward" pending job (Stores, owed). | Gate Fill Rack on `bomFillCheck(...).fillable`, never `.ok`; route the shortfall through the not-issued pending path. |
| 14 | `tests/moduleGuards.test.mjs` | A module/shared file importing `src/app`, `src/shared` importing a module, or a module reaching into another module's file instead of its `index.js` (static, dynamic `import()` and CSS `@import`). Runs in `npm test`, so ERP LIVE CI enforces it too. | Import through `../<module>/index.js`; move shared code to `src/shared`. |
| 15 | `tests/moduleGuards.test.mjs` | A `.js`/`.jsx`/`.mjs` file in `src/modules/<m>/` that its README does not name. | Add a row for the file to the module README. |
| 16 | `tests/moduleGuards.test.mjs` | A module/shared file over 1500 lines, or one of the listed big files growing past its cap. | Move a sub-component into its own file (pure-move PR for frozen modules). |
| 17 | `tests/moduleGuards.test.mjs` | A new copy of the pending-fulfil reducer (stock math) or of a minutes-to-text formatter. | Use the shared helper / `formatDuration` (`utils/handoverLogic.js`). |
| 18 | `tests/moduleGuards.test.mjs` | A module with no regression floor, no FEATURE-MAP section or no `MODULE.json`. | Add all three in the PR that adds the module. |
| 18b | `tests/moduleGuards.test.mjs` | A `*Page`/`*Modal`/`*Sheet`/`*Drawer`/`*Popup`/`*Rows`/`*History` exported by a module's `index.js` but missing from `PAGE_COMPONENTS` in `tests/regression.test.mjs`. | Add the name to `PAGE_COMPONENTS`. |
| 19 | `tests/moduleGuards.test.mjs` | A file in `src/modules` or `src/shared` that nothing imports (dead code). | Wire it in or delete it. |
| 20 | `tests/moduleGuards.test.mjs` | A `lazy()` chunk in a module without `importWithReload` and an error boundary (stale chunk after deploy = blank page). | Use `lazy(() => importWithReload(...))` inside a `SafeBoundary`. |
| 21 | `tests/moduleGuards.test.mjs` | A new inline `role === "super_admin" \|\| role === "Admin"` check. | Import `isAdminUser`. |
| 22 | `tests/qtyInputGuard.test.mjs` | `parseFloat(e.target.value)` / `Number(e.target.value)` in screen code: a typed `-5` stored, a cleared box became 0, no 4-decimal cap. | Read the box with `safeQty(e.target.value)` from `src/shared/num.js`. |
| 23 | `tests/inFlightProps.test.mjs` | A saving handler handed to a page (`on*` prop in App.jsx) with no in-flight lock: a double tap writes twice. | Use `guarded.<x>` in App.jsx, or define it as `(...) => locked(key, () => body(...))` in its handlers.js; else list it in `ALLOW` with the reason. |
| 24 | `tests/hardenH3Helpers.test.mjs` | A new local copy of the store-result `settle()`. | Import `settle` from `src/utils/settle.js`. |
| 25 | `tests/idCompareRatchet.test.mjs` | A file gaining raw `.xId === ` comparisons (number vs string ids never match). Ratchet: counts may only fall. | Compare with `sameId(a, b)` from `src/utils/sameId.js`; lower the file's BASELINE when you convert some. |
