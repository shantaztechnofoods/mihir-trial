# Recovery runbook: rebuild the ERP backend from surviving files

Written 2026-12-11. Owner spec sections 9 and 11. Companion to `docs/BACKUP-RESTORE.md`, which covers
day-to-day backups and restore drills.

**The disaster this covers:** the Supabase project is gone, including its own backups. What survives
is the source code (GitHub), the Machine Tracker Google Sheet, and the dated backup folders on the
office PC. With those, a developer or an AI agent can rebuild the backend and load the data, following
this file and nothing else.

**Never point any step at ERP LIVE (`nwjlbrwqwdmrijnqeojy`) or MIHIR TRIAL (`kneklzurkwayfpawtdvf`).**
A rebuild always goes into a new, empty project. `scripts/rebuild-from-recovery.mjs` refuses both refs
and has no override.

---

## 1. For the owner (one page)

**Every day, with nothing to do:** about 23:00 IST the Machine Tracker Sheet saves a dated folder into
Google Drive, under `SHANTAZ ERP Backups (PC copy)/2026-12-11/`. Google Drive for desktop copies that
folder onto the office PC as real files. If the PC was off, the missed days download when it comes back
online.

| File in the dated folder | What it is | Opens with |
|---|---|---|
| `MT-Sheet-<date>.xlsx` | the whole Sheet, every tab | Excel, offline |
| `recovery/mt-sheet-export.json` + `recovery/csv/*.csv` | the exact Machine Tracker data from the ERP, with ids | Excel (CSV) / developer (JSON) |
| `recovery/emergency-entries.json` | every row typed in the Emergency entry and Notes tabs | developer |
| `db/shantaz-erp-db-….zip` | full database backup: all tables, with sha256 (when one is in Drive, see section 2.3) | developer |
| `manifest.json` | the size and sha256 of every file. **No manifest means the folder is incomplete.** | developer |

**If the ERP is lost:** give a developer or an AI agent three things: this repository, the newest
dated folder from the PC, and access to the Google Sheet. Tell them: *"Follow docs/RECOVERY-RUNBOOK.md
and rebuild into a NEW Supabase project."* After that, you only need to do these things:
1. create the new Supabase project (free plan is fine) and give them its URL;
2. type the secrets from section 6 into the Supabase and GitHub settings pages yourself (never in chat);
3. send each person the password-reset link the developer gives you.

**Once a month:** copy the newest dated folder onto a USB disk and keep it away from the PC.

---

## 2. How the backup reaches the office PC: what was chosen and why

### 2.1 Options compared

| | **A. Apps Script → Google Drive → Drive for desktop (chosen)** | B. PowerShell + Task Scheduler pulls the GitHub artifact | C. PowerShell pulls the Supabase bucket `erp-db-backups` |
|---|---|---|---|
| Secret on the PC | **none** | GitHub token (Actions: read) | Supabase **service-role key**: full access to the whole ERP |
| Excel copy | yes (`.xlsx` of the Sheet) | no (JSON only) | no |
| PC was off | Drive catches up by itself | "Run task as soon as possible after a missed start" catches up, but only to the newest artifact | same as B |
| Works when Supabase is down | yes for the Sheet copy (the last good sync is in the Sheet) | yes (GitHub keeps 90 days) | **no** |
| Owner effort | install Drive for desktop once | install a script, store a token, keep it renewed | install a script, store the most dangerous key |
| Reuses what exists | the Sheet, its `dailyBackup` pattern, the owner's Drive | `db-backup.yml` | `db-backup` edge function |

**Choice: A.** It is the only option with no secret on the PC. It produces the human-readable Excel
file the owner asked for, it catches up after the PC was off without any scheduler, and it keeps
working when Supabase itself is down. B and C would put a credential on an office PC that other
people use. With C, that credential could read and change every table.

### 2.2 One-time PC setup (about 10 minutes)
1. Install **Google Drive for desktop** (google.com/drive/download) and sign in with the account that
   owns the Apps Script project.
2. Pick one:
   * **Mirror files** (Drive for desktop → Settings → Google Drive → "Mirror files"): all of My Drive is
     kept on the disk. This is the simplest option when My Drive is small.
   * Or keep **Stream files** and right-click `SHANTAZ ERP Backups (PC copy)` → *Offline access* →
     *Available offline*. Only this folder is kept on the disk.
3. Check it: open the folder in File Explorer, take the PC offline (Wi-Fi off), and open the newest
   `.xlsx`. It must open.
4. Drive for desktop starts with Windows by default. Leave it on.

**Note:** when the script moves a folder older than the keep period to the Drive trash, Drive for
desktop removes it from the PC too. To keep everything forever, set the Script property
`PC_BACKUP_KEEP_DAYS` to `0`, or copy folders to the USB disk monthly.

### 2.3 Apps Script side (`backup.gs` in the Sheet's Apps Script project, v5)
* Add `backup.gs` next to `Code.gs` and run **`startPcBackup`** once. It checks every hour and makes
  one folder per day after `PC_BACKUP_HOUR` (default 23 IST). When the last good folder is older
  than 26 hours, it makes one at once. `pcBackupStatus` shows the last run and the last error.
* The script only reads from the ERP. It uses the existing pairing secret and the read RPC
  `mt_sheet_export`, and it adds no new secret anywhere.
* It never overwrites anything. A second run on the same day makes `2026-12-11 (2)`, and files are
  only ever created.
* It never deletes the owner's files. It only trashes folders that are both in its own ledger and
  carry its mark (`shantaz-mt-pc-backup`), and only when they are older than `PC_BACKUP_KEEP_DAYS`
  (default 90). Trashed folders can be restored for 30 days. Nothing is deleted permanently.
* **DB ZIP and attachment files:** the Sheet cannot read the private database bucket, and it should
  not be able to. Its export holds the Machine Tracker data and the attachment *list*, not the full
  database or the attachment files. The script copies any `shantaz-erp-db-<ref>-<date>Z.zip` (and its
  `-media.zip`) that is less than 48 hours old in the owner's Drive into `db/`. **Today nothing puts
  that ZIP into Drive.** The next step needs the owner's yes: the `db-backup` edge function would
  upload its daily ZIP through the existing "Connect Google Drive" link (`drive-backup`, scope
  `drive.file`, refresh token already kept in `backup_secrets`). That still puts no secret on the PC.
  Until then, the full-database copies are the Supabase bucket (lost in this disaster) and the
  GitHub artifact (`db-backup.yml`), so download the newest GitHub artifact by hand once a week.

---

## 3. What each piece of the backend comes from

| Backend piece | Rebuilt from | Step |
|---|---|---|
| Tables, columns, ids, foreign keys, indexes | `supabase/migrations/NNN_*.sql`, in number order (never `*_rollback.sql`) | 4.2 |
| Functions (SECURITY DEFINER RPCs), triggers | the same migrations | 4.2 |
| **RLS policies, grants, permissions** | the same migrations (for example 006_rls, 053+, 073, 094) | 4.2 |
| Storage buckets `item-media`, `machine-attachments`, `erp-backups`, `erp-db-backups` and their policies | migrations (`insert into storage.buckets …`) | 4.2 |
| Daily backup cron job + its token | migration 095 makes a new random token and schedules pg_cron on Supabase | 4.2 |
| Data: all rows with their original ids | `db/shantaz-erp-db-….zip` (all tables), or the GitHub artifact | 4.3 |
| Machine Tracker data when no DB ZIP survives | `recovery/mt-sheet-export.json` (machines, handovers, pending items, receipts, BOM issues, checklists, attachment list, activity, users, BOMs) | 4.6 |
| Emergency transactions typed during the outage | `recovery/emergency-entries.json`, and the Sheet itself | 4.6 |
| Logins | new auth users with the **same ids**; people set new passwords from a reset link | 4.4 |
| Attachment files (photos, voice notes, PDFs) | the `-media.zip` of the GitHub artifact (or `db/…-media.zip` once 2.3 is done) | 4.5 |
| Edge functions | `supabase/functions/*` + `supabase/config.toml` | 4.7 |
| Secrets | **not in any backup.** The owner types them again (names in section 6) | 6 |
| Front end | Vercel builds from GitHub. Set the env vars in section 6 to the new project | 4.8 |

Not in any backup, by design: passwords, the `backup_secrets` table (Drive token, cron token), the
`sheet_sync_clients` table (Sheet pairing hashes), and the keys inside `settings` (stored as
`•••• hidden in backup`).

---

## 4. Rebuild procedure (developer or AI agent)

Tools: Node 22, the `psql` client (on Windows, install PostgreSQL; on Linux, `apt install postgresql-client`),
the Supabase CLI. Work from a fresh clone of this repository.

### 4.1 Pick the backup and check it (changes nothing)
```
node scripts/restore-from-backup.mjs "<dated folder>/db/shantaz-erp-db-<ref>-<date>Z.zip"
```
This checks the sha256 and row count of every table. Use the newest folder that has a `manifest.json`.
If the newest DB ZIP is older than the code, read `git log -- supabase/migrations` and, when in doubt,
check out the commit of the backup date (`git checkout $(git rev-list -1 --before="<date>" main)`).

### 4.2 Schema: every migration, in order
Create a **new** Supabase project. Then take its connection string (Dashboard → Connect → "Session
pooler" or "Direct"), drop the password from it, and put the password in `PGPASSWORD`:
```
export PGPASSWORD='<typed by the owner, never pasted in chat>'
node scripts/rebuild-from-recovery.mjs --schema \
  --target-db "postgresql://postgres.<new-ref>@<pooler-host>:5432/postgres" \
  --i-understand-this-writes-to postgres
```
The script refuses Live and Trial, a password inside the URL, a database that already has tables in
`public`, and any run without both flags. It applies every forward migration in number order, each
in its own transaction, and stops at the first error (it prints the file name). On a plain local
Postgres (for a drill), add `--local-stubs`: that creates the Supabase roles, `auth.users` and
`storage` stubs from `tests/db/supabase_stubs.sql`. Never use `--local-stubs` on Supabase.

### 4.3 Data: load the backup and verify every row
```
node scripts/rebuild-from-recovery.mjs --data "<folder>/db/<file>.zip" \
  --target-db "<same URL>" --i-understand-this-writes-to postgres --auth-plan auth-plan.json
```
What it does, all in **one transaction** (a failure keeps nothing):
* refuses when a business table (users, items, machine_log, audit_log, …) already has rows;
* `session_replication_role = replica`: rows are loaded exactly as saved. Triggers do not fire, so
  audit rows are restored, not written again;
* default rows that the migrations insert (roles, settings) are replaced by the backup's rows;
* a column the backup lacks (added by a newer migration) gets its migration default;
* **nothing is lost:** a table that no migration creates (one-off copies such as
  `cleanup_backup_20261031`) goes to schema `recovery_extra` as jsonb rows, and an old column that no
  migration creates any more goes to `recovery_extra."<table>__columns"` (row key + values);
* id counters (sequences) are reset to the highest id;
* then it **verifies**: the row count per table equals the manifest, **and every row is identical
  field by field** (`VERIFY OK` / `VERIFY FAILED`). You can run the check again at any time with
  `--verify <zip>`.

### 4.4 Logins (no passwords anywhere)
`public.users.id` references `auth.users.id`, so each login must be re-created with **its old id**.
`auth-plan.json` lists `id`, login e-mail (`<username>@erp.shantaz.internal`), username, name, role.
For each entry, with the new project's service-role key in an environment variable (owner types it):
```
curl -X POST "https://<new-ref>.supabase.co/auth/v1/admin/users" \
  -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" -H "Content-Type: application/json" \
  -d '{"id":"<id>","email":"<email>","email_confirm":true}'
```
Then give each person a new password: Super Admin uses **User & Role Management → Reset password**
(edge function `admin-reset-password`), or the owner sends a recovery link from Dashboard →
Authentication → Users → "Send password recovery". Leave public sign-up OFF (Authentication →
Providers → Email).

### 4.5 Attachment files
Unzip the `-media.zip` (GitHub artifact). It has one folder per bucket (`item-media/…`,
`machine-attachments/…`) and keeps the original paths. Upload each folder into the bucket of the same
name, keeping the paths (Dashboard → Storage → upload a folder, or the Supabase CLI storage commands;
check `supabase storage --help`). `storage/objects.json` in the DB ZIP lists every file, so you can
compare. The rows in `machine_attachments` and `items.photo` / `design_file` point at those paths.

### 4.6 When there is no DB ZIP, only the Sheet folder
`recovery/mt-sheet-export.json` holds the Machine Tracker tables with their original ids and field names:
`machines` → `machine_log`, `handovers` → `handover_events`, `pending_items` →
`pending_handover_items`, `receipts` → `pending_item_receipts` (rows marked `_synthetic` are derived,
not stored), `bom_issues` → `outward_log`, `checklists` → `checklist_responses`, `boms` →
`bom_definitions` (partial columns), `users` (partial, no mobile), `activity` → `audit_log` (newest
rows only). Load them with SQL `jsonb_populate_recordset`, as `insertSql()` in
`scripts/rebuild-from-recovery.mjs` does. This is a **partial** recovery: Item Master stock, POs,
vendors, inward and stock movements are **not** in the Sheet. Say so to the owner.
Emergency entries (`recovery/emergency-entries.json` and the Sheet tabs) are **not** loaded
automatically. A person checks each one and enters it in the rebuilt ERP through the normal screens,
so stock and machine-state rules still apply.

### 4.7 Edge functions
Deploy each folder with the Supabase CLI (not Vercel): `supabase link --project-ref <new-ref>`, then
`supabase functions deploy <name>` for:

| Function | What it does | Notes |
|---|---|---|
| `admin-create-user` | Super Admin creates a login | |
| `admin-deactivate-user` | disable a login | |
| `admin-delete-user` | delete a login | |
| `admin-reset-password` | new password for a user | |
| `ai-assistant` | AI Assistant (Gemini) | needs `GEMINI_API_KEY` |
| `db-backup` | daily DB backup ZIP into `erp-db-backups` | `verify_jwt = false` (config.toml); called by pg_cron with the token from migration 095 |
| `drive-backup` | Google Drive connection + backup control | `verify_jwt = false`; needs the Google + GitHub secrets |
| `trial-video` | Trial video upload to Google Drive ("Trial Videos" folder, resumable upload, link sharing) before the Trial Certificate (2026-12-14) | `verify_jwt = true`; reuses the Drive connection of `drive-backup` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` + the stored refresh token) |
| `privacy` | Public Privacy Policy (`/privacy`) and Terms (`/privacy/terms`) as plain text for the Google OAuth consent screen (2026-12-15; deployed by hand on Live first) | `verify_jwt = false`; static text, no secrets |
| `voice-transcribe` | voice notes to text | needs `GEMINI_API_KEY` |
| `whatsapp-agent`, `whatsapp-send` | WhatsApp relay | API key + plugin id are typed in WhatsApp Settings (kept in `settings`, hidden in backups) |

The `_shared` folder is imported by the functions and is not deployed on its own. After deploying,
open the app as Super Admin. The backup bell must not show "No database backup in the last 26 hours"
for more than one day, and **Settings → Data & Backup** must show a run.

### 4.8 Front end and Sheet
* Vercel project: set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the new project's
  **publishable** key) and redeploy. Keep `VITE_ERP_INSTANCE`, `VITE_ENABLED_MODULES`,
  `VITE_USE_SUPABASE` and `VITE_SENTRY_*` as before.
* Google Sheet: in the Apps Script project, set `SUPABASE_URL` and `SUPABASE_KEY` (publishable) to the
  new project, run `setup`, and approve the printed pairing code with the SQL it prints.

### 4.9 Acceptance checks
`VERIFY OK` from 4.3 · log in as Super Admin · Machine Tracker shows the same machines, stages and
holds as the newest `MT-Sheet-<date>.xlsx` · Item Master stock equals the backup · one test
hand-over: send, then accept, on a test machine · `node scripts/restore-from-backup.mjs` dry run on
the new project's first own backup.

---

## 5. Recovery drill (run 2026-12-11; isolated, nothing written to Live or Trial)

* **Environment:** local PostgreSQL 16 in a disposable container, database `erp_recovery_demo`.
* **Schema:** `rebuild-from-recovery.mjs --schema --local-stubs` applied 92 forward migrations
  (`001` … `096`) in 3.5 s. Review found that this drill skipped the two letter-suffixed migrations
  `079b_advisor_indexes.sql` and `085d_mt_sheet_recent_details.sql`; the script now includes them
  (94 forward migrations), and a test fails if any forward migration is left out. Result: 30 tables (RLS on for all 30), 158 functions, 80 policies,
  52 triggers.
* **Data:** a service key cannot be used here, so the real ZIP
  `shantaz-erp-db-kneklzurkwayfpawtdvf-20261211-0756Z.zip` could not be downloaded from the private
  bucket. An equivalent ZIP was made instead. The **unchanged** `dumpProject()` of
  `supabase/functions/_shared/dbBackupCore.js` was run against rows read with **read-only** SQL
  (`set transaction read only`) through the Supabase MCP. The result was 30 tables, 4,481 rows and
  31 stored files. That is **exactly** what the real 07:56Z run recorded in `db_backup_runs`
  (30 / 4,481 / 31). `restore-from-backup.mjs` dry run: sha256 + counts OK. Settings keys were hidden
  (2 values). The raw read files were shredded after the ZIP was built.
* **Restore:** `--data … --local-stubs` loaded the ZIP in one transaction in 6 s. **VERIFY OK: all
  30 tables match the manifest, row for row** (for example audit_log 2913/2913, machine_log 2/2,
  handover_events 7/7, stock_movements 318/318, vendors 136/136).
* **Refusals tested:** a second `--data` (business rows present), `--schema` on a non-empty DB, no
  action, no target, and an ERP LIVE pooler URL. Each one was refused before anything changed.
* **Drift found:** MIHIR TRIAL differs from the migrations, and the rebuild handled it without loss:
  * `items.is_active`, `deactivated_at` and `deactivated_by` (migration 008) do **not** exist on Trial,
    so the rebuild used their defaults;
  * `item_history` on Trial still has the legacy columns `event_date`, `event`, `change` and
    `qty_after`, which no migration creates. They were kept in `recovery_extra."item_history__columns"`;
  * `cleanup_backup_20261031` and `demo_cleanup_backup_20261102` are hand-made tables with no
    migration. They were kept in `recovery_extra`.

  This is why the rebuild verifies every row instead of trusting the migrations alone.

---

## 6. Secrets the owner must type again (names only; values are never in Git, the Sheet or a chat)

| Where | Name | What |
|---|---|---|
| Supabase → Edge Functions → Secrets | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | set by Supabase itself on a new project |
| Supabase → Edge Functions → Secrets | `GEMINI_API_KEY`, `GEMINI_MODEL` (optional) | AI Assistant, voice notes |
| Supabase → Edge Functions → Secrets | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Drive backup (Google Cloud OAuth client; add the new redirect URL `https://<new-ref>.supabase.co/functions/v1/drive-backup`) |
| Supabase → Edge Functions → Secrets | `GITHUB_BACKUP_TOKEN`, `GITHUB_REPO` (optional), `APP_URL` (optional) | Drive backup → GitHub job |
| ERP → Settings → Data & Backup | "Connect Google Drive" | stores a new Drive refresh token in `backup_secrets` |
| ERP → WhatsApp Settings | API key, plugin id, phone number id | kept in `settings` |
| GitHub → repo → Settings → Secrets and variables → Actions | secret `SUPABASE_SERVICE_ROLE_KEY`; variables `SUPABASE_URL`, `BACKUP_INSTANCE` | off-site job `db-backup.yml` (see BACKUP-RESTORE.md B) |
| Vercel → project → Environment Variables | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SENTRY_DSN` | front end |
| Apps Script → Project Settings → Script properties | `SUPABASE_URL`, `SUPABASE_KEY` (publishable only) | the Sheet; `SYNC_SECRET` is made by the script |
| — | the database password of the new project | only in `PGPASSWORD` while rebuilding |

**Separate secure arrangement needed:** the owner keeps the Google account (Drive, Sheet, Apps Script),
the GitHub account and the Vercel account recoverable: 2-step verification, backup codes stored on
paper. Those three accounts are what make the backup reachable.

---

## 7. Files
* `scripts/rebuild-from-recovery.mjs`: schema + data + verify + auth plan (tests:
  `tests/rebuildFromRecovery.test.mjs`).
* `scripts/restore-from-backup.mjs`: check a ZIP (dry run), or insert-only restore through PostgREST.
* `supabase/functions/_shared/dbBackupCore.js`: the backup format (manifest, sha256, ZIP).
* Apps Script `backup.gs` (v5, Sheet project): the daily dated Drive folder for the PC.
* `docs/BACKUP-RESTORE.md`: daily backups, monthly drill.
