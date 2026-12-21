# ERP backup and restore (since 2026-12-11)

Plain-English guide for the owner. It covers MIHIR TRIAL and ERP LIVE. **No secret value
is ever written in this file, in Git or in a chat.** You type secrets only into the GitHub
or Supabase settings pages.

## What makes a backup

| # | Backup | Where it is saved | Needs a typed secret? | Runs |
|---|---|---|---|---|
| 1 | **Daily database backup inside Supabase** (edge function `db-backup`, migration 095) | private bucket `erp-db-backups` in the same Supabase project, newest **30** kept | **No** | every day 02:17 IST (pg_cron) |
| 2 | **Off-site copy on GitHub** (workflow `db-backup.yml`) | GitHub Actions artifact, **private to the repository**, kept 90 days | Yes: one secret | every day 03:53 IST, plus "Run workflow" |
| 3 | Google Drive backup (workflow `drive-backup.yml`, older) | your Google Drive | Yes: secret + Drive connection | 1 PM and 9 PM IST |
| 4 | "Backup Now" in Settings → Data & Backup | a JSON file on the PC of the person who presses it | No | by hand |

Backup 1 needs nothing from you after it is installed. Backup 2 keeps a copy **outside
Supabase**: if the Supabase project is lost, the GitHub copy still exists. When backup 1 is
missing or older than 26 hours, backup 2 makes a fresh copy by itself and shows a warning.

**What every database backup ZIP holds:** `manifest.json` (project, time, rows and sha256 of each
table), `tables/<table>.json` (every row of every public table), `storage/objects.json` (list of
every stored photo, video, voice note and PDF). The GitHub copy also has a `-media.zip` with the
stored files themselves, up to 400 MB (variable `BACKUP_MEDIA_MAX_MB`).

**Not in a backup (by design):** logins and passwords (`auth.users`); the table `backup_secrets`
(Google Drive token, cron token); the table `sheet_sync_clients` (Google Sheet pairing-key hashes,
also left out of "Backup Now"); WhatsApp / AI keys in Settings (shown as `•••• hidden in backup`).
After a restore, people get new passwords, the keys are typed in again and the Sheet is paired again.

**What each backup covers (logins, photos and files)** (2026-12-11, audit 11-8 / 11-9):

| Backup | ERP tables | Logins (`auth.users`) | Photos, videos, voice notes, PDFs (Storage) |
|---|---|---|---|
| 1 Daily database backup | every public table | **no** | list only (`storage/objects.json`) |
| 2 GitHub off-site copy | every public table | **no** | list + the files in `-media.zip` (up to 400 MB) |
| 3 Google Drive | every public table except `backup_secrets`, `backup_files`, `sheet_sync_clients` | **no** | yes (Drive folders per machine) |
| 4 "Backup Now" (online) | the tables in `BACKUP_TABLES` (`src/modules/settings/backupData.js`), only the rows the signed-in person may see | **no** | **no** (only the rows that point to the files) |
| 4 "Backup Now" (offline / dev mode) | this browser's saved data: the 11 original `erp_*` keys plus Machine Tracker hand-overs, pending items, checklists, ratings, photo list, signatures, archived items and roles | **no** (`erp_users` and sessions are never saved) | **no** |

No backup holds logins or passwords. After any restore, recreate each user with the ERP's
"create user" (`admin-create-user`, same user id where possible) and give a new password
(section D, step 6). Photos and files come back only from backup 2 (`-media.zip`) or backup 3
(Drive); keep at least one of them green.

**Red alert:** when no backup 1 was saved in the last 26 hours, Super Admin sees a red bell
alert, "No database backup in the last 26 hours". It opens Settings. The same check also starts
one backup by itself (at most once every 6 hours).

---

## A. One-time install (done by the developer or coordinator, in this order)

**On MIHIR TRIAL first. On ERP LIVE only after Trial has a green backup and the owner says "haan".**

1. **Apply migration 094** (`supabase/migrations/094_backup_files_admin_read.sql`) in the
   Supabase SQL editor. This fixes "Backup Now" (permission denied for table backup_files).
2. **Apply migration 095** (`supabase/migrations/095_db_backup_schedule.sql`). It adds the
   table `db_backup_runs`, the private bucket `erp-db-backups`, the daily pg_cron job and the
   health check. It turns on the `pg_cron` and `pg_net` extensions if they are off.
   It should print `095: daily db backup scheduled` and `095 db backup schedule OK`.
3. **Deploy the edge function `db-backup` with JWT verification OFF** (set in `supabase/config.toml`). The deploy must include
   `supabase/functions/_shared/dbBackupCore.js`:
   `supabase functions deploy db-backup --no-verify-jwt --project-ref <ref>`
   (or the Management API / MCP `deploy_edge_function` with both files `db-backup/index.ts` and
   `_shared/dbBackupCore.js`). This is **not** done by Vercel.
4. Redeploy `drive-backup` too. Its default repository now follows its own project (Live never
   starts Trial's job).
5. **First backup:** a Super Admin opens the ERP. The app tells the database its own Supabase
   address and the first backup starts at once. After that it runs every night by itself.
   The coordinator can also start one in the SQL editor: `select public.db_backup_kick();`

Rollback files (never run on Live without the owner): `094_backup_files_admin_read_rollback.sql`,
`095_db_backup_schedule_rollback.sql`. The 095 rollback stops the schedule and leaves the
bucket and its ZIPs in place.

## B. Owner: add the GitHub secret and variables (about 3 minutes per repository)

GitHub → the repository → **Settings → Secrets and variables → Actions**.

| Repository | Tab "Variables" → New repository variable | Tab "Secrets" → New repository secret |
|---|---|---|
| `shantaztechnofoods/mihir-trial` (Trial) | `BACKUP_INSTANCE` = `trial` · `SUPABASE_URL` = `https://kneklzurkwayfpawtdvf.supabase.co` | `SUPABASE_SERVICE_ROLE_KEY` = Trial project's service-role key |
| `mihirshantaz-afk/erp-live` (Live) | `BACKUP_INSTANCE` = `live` · `SUPABASE_URL` = `https://nwjlbrwqwdmrijnqeojy.supabase.co` | `SUPABASE_SERVICE_ROLE_KEY` = Live project's service-role key |

Where to find the key: Supabase dashboard → that project → **Project Settings → API Keys** →
"service_role" / "secret" key → Copy. Paste it only into the GitHub secret box.

Optional variables: `BACKUP_RETENTION_DAYS` (default 90), `BACKUP_MEDIA_MAX_MB` (default 400).
Trial only, for Google Drive: the same `SUPABASE_URL` variable is now **required** by
`drive-backup.yml` (it no longer falls back to the Trial address).

**Safety:** the job refuses to run (red ❌) when anything is missing, when `SUPABASE_URL` is not the
project of `BACKUP_INSTANCE`, or when the repository does not match (for example Trial settings
copied into the Live repository). A skipped backup is never green.
Until you add these, `db-backup` (and on Trial `drive-backup`) shows red every day. That is on
purpose: red means "no off-site backup".

Storage note: GitHub Free gives a private repository about 500 MB of artifact storage. When the
limit is reached, the upload fails and the run turns red. Lower `BACKUP_RETENTION_DAYS` or
`BACKUP_MEDIA_MAX_MB` if that happens.

## C. Check that a backup really ran (2 minutes)

1. **GitHub copy:** repository → **Actions → db-backup** → newest run must be green ✅. Open it:
   * The **Summary** shows a table of every table with its row count and sha256, and the size.
   * **Artifacts** shows `shantaz-erp-db-<ref>-<date>-<time>Z`. Its size should be similar
     to the day before, never 0. `items`, `machine_log` and `audit_log` must not be 0 rows.
   * The step "Verify the ZIP with the restore tool" must be green. It re-checks every sha256.
   * The line `(Supabase-side backup (x h old))` proves backup 1 works. The text
     `fresh dump by this job` plus a yellow warning means backup 1 did not run; tell the developer.
2. **Supabase copy:** Supabase → Storage → bucket `erp-db-backups` → a `.zip` and a
   `.manifest.json` for every day. Or in the SQL editor:
   `select status, finished_at, file_path, bytes, tables, rows, error from db_backup_runs order by id desc limit 5;`
3. **In the app:** no red "No database backup in the last 26 hours" in the Super Admin bell.

## D. Restore drill (do it once a month; NEVER straight into Live)

The tool is `scripts/restore-from-backup.mjs`. Its default is a **dry run that changes nothing**.

1. Download the artifact (GitHub → Actions → db-backup → run → Artifacts) and unzip it once. Inside
   are `shantaz-erp-db-….zip`, `….manifest.json`, `…-media.zip`, `summary.md`.
2. **Dry run (checks the file, prints row counts):**
   `node scripts/restore-from-backup.mjs shantaz-erp-db-<ref>-<date>.zip`
   It must say `Backup OK … sha256 + row counts verified` and `DRY RUN — nothing was changed`.
3. **Scratch project:** create a new empty Supabase project (or a branch). Apply every file of
   `supabase/migrations` in number order (skip `*_rollback.sql`).
4. **Real restore into the scratch project:** you need **both** flags. The key goes in the
   environment, never on the command line:
   `RESTORE_SERVICE_ROLE_KEY=<scratch key> node scripts/restore-from-backup.mjs <zip> --target-url https://<scratch-ref>.supabase.co --yes-i-am-sure`
   It only **inserts**. Rows whose id already exists are skipped. It never updates or deletes.
   Parents go first (roles, users, items, …) and `audit_log` goes last.
5. Reset the id counters it prints (`select setval(...)`). Compare the row counts with the manifest.
6. Logins: recreate users with the ERP's own "create user" (admin-create-user) and give new
   passwords. `users` rows need their login to exist first. If `users` failed in step 4, run
   step 4 again after the logins exist; it skips what is already there.
7. Files: upload the contents of `-media.zip` (`storage/<bucket>/<path>`) back to the same buckets
   and paths.
8. Type the WhatsApp / AI keys into Settings again.

**Refusals built into the tool (nothing is sent):** `--target-url` without `--yes-i-am-sure` (or the
other way round); a target that is ERP LIVE (`nwjlbrwqwdmrijnqeojy`) without `--live`; **any**
backup that was not taken from Live going into Live, even with `--live`; a target that is not a
Supabase or localhost address; no `RESTORE_SERVICE_ROLE_KEY`. A restore into Live needs the
owner's written "haan" first, and the scratch drill must have passed.

### D2. Quick restore drill on a laptop / dev box (no Supabase project needed, ~1 minute)

`scripts/restore-drill.mjs` (2026-12-21, weak point 3) restores a backup ZIP into a **throw-away local
PostgreSQL database** built from this repo's migrations, then counts every table and compares the
counts with the backup's manifest. It never writes to Trial or Live.

1. A local PostgreSQL 15+ must be running (`service postgresql start`). Run as root (the drill uses
   `su postgres`, like the DB tests) or as a user whose `psql` may create databases.
2. One ZIP (from the GitHub artifact, or Settings → Download):
   `node scripts/restore-drill.mjs shantaz-erp-db-<ref>-<date>.zip`
   Or the newest Supabase-side backup (download only, GET):
   `SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<key> node scripts/restore-drill.mjs --latest`
   (the key goes in the environment, never on the command line or in a file in the repo).
3. It must end with `RESTORE DRILL PASSED — N tables, M rows restored and counted` (exit 0). Every table is
   listed `OK` or `MISMATCH`; a table the migrations do not create is `MISSING TABLE`; any of these = exit 1.
4. The drill database (`erp_restore_drill`) is dropped at the end; `--keep` keeps it to look inside,
   `--db <name>` picks another name.

What it proves: the ZIP is complete (sha256 + manifest), every table fits the current schema, and every
row loads. What it does not cover: logins (auth.users), stored files and secret keys — see steps 6-8 above.

### Backups that skip now turn RED

* `drive-backup.yml`: a missing `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_URL`, Google Drive not connected
  (no token) or any other stop → the run fails with `::error::Drive backup NOT made — <reason>`.
  Since 2026-12-21 a run that finished with problems (a table, a file or the ZIP skipped; status `partial`)
  also fails: `::error::Drive backup only PARTLY made — N problem(s), first: …`.
* `db-backup.yml`: missing or mismatched settings fail in the first step (unchanged).

## E. Files

| File | What |
|---|---|
| `supabase/functions/_shared/dbBackupCore.js` | the backup format: ZIP, manifest, sha256, verify, instance guard, table list (shared by everything below) |
| `supabase/functions/db-backup/index.ts` | daily backup inside Supabase |
| `supabase/migrations/095_db_backup_schedule.sql` | table, bucket, pg_cron job, `db_backup_kick()`, `db_backup_health()` |
| `supabase/migrations/094_backup_files_admin_read.sql` | fixes "Backup Now" |
| `.github/workflows/db-backup.yml`, `scripts/db-backup/offsite.mjs` | off-site GitHub copy |
| `scripts/restore-from-backup.mjs` | dry run / restore |
| `scripts/restore-drill.mjs` | restore drill into a throw-away local PostgreSQL + row-count check (D2) |
| `src/utils/backupHealth.js`, `src/stores/backupHealthStore.js` | red bell alert for Super Admin |
| `tests/dbBackup.test.mjs`, `tests/dbBackupTrial.test.mjs`, `tests/db/095_db_backup_tests.sql` | tests |
