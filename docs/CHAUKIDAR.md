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
