# Machine Tracker → Google Sheet mirror (MT Sheet Sync)

**What it is.** A one-way, read-only mirror of Machine Tracker data from the ERP database into the
owner's Google Sheet (backup / business continuity). Data flows **ERP → Sheet only**; the Sheet never
writes to the ERP. Nothing in `src/` calls it: the only ERP-side code is SQL.

| Piece | Where |
|---|---|
| DB objects | `supabase/migrations/085_machine_tracker_sheet_sync.sql` (final form), `085d_mt_sheet_recent_details.sql` |
| Rollback (never run without the owner) | `supabase/migrations/085_machine_tracker_sheet_sync_rollback.sql` |
| Apps Script (copy) | `tools/mt-sheet/Code.gs`, `tools/mt-sheet/appsscript.json` |
| Apps Script (running) | owner's Google account, Apps Script project **"SHANTAZ ERP LIVE — MT Sheet Sync"** |
| Backup | `sheet_sync_clients` is in `BACKUP_EXCLUDED_TABLES` (`src/modules/settings/backupData.js`) |

## Security model

* The Apps Script creates a random secret (`SYNC_SECRET`, Script Properties) that never leaves the
  script. Only its sha256 hex — the **pairing code** the Sheet shows — is stored, in
  `public.sheet_sync_clients.key_hash`.
* **No self-registration.** A human approves a Sheet once in the SQL editor:
  `insert into public.sheet_sync_clients(key_hash,label,status,approved_at) values ('<pairing code>','<label>','approved',now());`
  and switches it off with `update public.sheet_sync_clients set status = 'revoked' where id = <n>;`
* `anon` / `authenticated` may execute **only** `mt_sheet_version(text)` and `mt_sheet_export(text, text[])`.
  Both are `SECURITY DEFINER`, `search_path = ''`, and raise `not approved` (42501) unless the key's
  hash is an approved client (internal helper `mt_sheet_auth`, not granted to anyone).
* `sheet_sync_clients`: RLS on, no policies, no grants to anon/authenticated.
* The export never returns signature SVGs / photos, user mobile numbers, audit `ip_address`,
  attachment files / storage paths, or outward `inv` snapshots. The Apps Script uses only the
  **publishable/anon** key and refuses a secret / service_role key.

## Migrations and where they are applied

| File | Content | Trial DB | Live DB |
|---|---|---|---|
| `085` | table, `mt_sheet_auth`, `mt_sheet_version`, `mt_sheet_export` (already the 085c/085d form), index `audit_log_module_id_idx` on `audit_log(module, id desc)` | applied 2026-12-10 | applied 2026-12-10 (SQL editor) |
| `085b` | revoked every grant on the early-draft `mt_sheet_pair(text, text)` (self-pairing, dropped from the design) | applied 2026-12-10 | **not needed** (final 085 never creates `mt_sheet_pair`) |
| `085c` | replaced `mt_sheet_export` (+ added the audit_log index) | applied 2026-12-10 | **not needed** (folded into 085) |
| `085d` | replaces only `mt_sheet_export`: adds the `recent` part (newest 15 MT audit rows, short details) | applied 2026-12-10 | applied 2026-12-10 (SQL editor) |

`085b` and `085c` are **not** in git: they were one-off steps on Trial and cannot be reconstructed
exactly from here (no DB access). Their end state is fully contained in `085` + `085d`. On Trial the
`mt_sheet_pair(text, text)` function still exists with no grants (nobody can call it); the rollback
drops it with `if exists`. On a fresh database, applying `085` then `085d` gives the same objects as
Trial/Live (085d is idempotent with the final 085).

## Tests

The Apps Script engine/transform tests (node:test, no extra dependencies, 30 pass) live with the
Apps Script working copy. They are **not** committed here because their fixture is a real export of
Trial data and this repository is public.
