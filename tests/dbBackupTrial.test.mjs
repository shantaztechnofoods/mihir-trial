// Database backup — MIHIR TRIAL-only parts (2026-12-11, notes 11-backup; owner 10:40 + 11:01):
//   * drive-backup.yml: a missing secret / URL is RED (it used to exit 0 = fake green), no Trial default
//   * migrations 094 (Backup Now can read backup_files) / 095 (daily Supabase-side backup): additive
//   * edge function db-backup: own project only, token or service key, private bucket, keeps 30
//   * drive-backup function: repo / app defaults follow its own project
//   * bell: Super Admin red alert when no ok backup in 26 h
// The portable core / restore / workflow tests are in tests/dbBackup.test.mjs (also run in ERP LIVE).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { INSTANCES, STALE_HOURS, DB_BACKUP_BUCKET } from "../supabase/functions/_shared/dbBackupCore.js";
import { isBackupStale, backupAlert, BACKUP_STALE_HOURS } from "../src/utils/backupHealth.js";
import { notifPage } from "../src/app/layout/notifAccess.js";

const ROOT = new URL("../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, ROOT), "utf8");

test("workflows: drive-backup turns RED when the secret or URL is missing (was exit 0 = fake green)", () => {
  const wf = read(".github/workflows/drive-backup.yml");
  assert.ok(!wf.includes("kneklzurkwayfpawtdvf"), "no default to the Trial URL");
  assert.match(wf, /SUPABASE_URL: \$\{\{ vars\.SUPABASE_URL \}\}/);
  assert.match(wf, /::error::Drive backup NOT made/);
  assert.match(wf, /exit 1/);
  assert.ok(!/skipped\."\s*\n\s*exit 0/.test(wf));
});

test("migration 094: Backup Now can read backup_files (SELECT only, RLS decides rows)", () => {
  const sql = read("supabase/migrations/094_backup_files_admin_read.sql");
  assert.match(sql, /GRANT SELECT ON public\.backup_files TO authenticated/);
  assert.match(sql, /FOR SELECT TO authenticated/);
  assert.match(sql, /role_key IN \('super_admin', 'Admin'\)/);
  assert.ok(!/GRANT (INSERT|UPDATE|DELETE|ALL)/i.test(sql));
  assert.ok(!/\b(DROP TABLE|TRUNCATE|DELETE FROM)\b/i.test(sql));
  assert.ok(fs.existsSync(new URL("supabase/migrations/094_backup_files_admin_read_rollback.sql", ROOT)));
  assert.ok(fs.existsSync(new URL("tests/db/095_db_backup_tests.sql", ROOT)), "local DB role tests exist");
});

test("migration 095: additive, private bucket, service-side kick, daily cron, Super Admin health", () => {
  const sql = read("supabase/migrations/095_db_backup_schedule.sql");
  assert.ok(!/\b(DROP TABLE|TRUNCATE|DELETE FROM|ALTER TABLE public\.(?!db_backup_runs))/i.test(sql), "additive only");
  assert.match(sql, /'erp-db-backups', 'erp-db-backups', false/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.db_backup_kick\(\) FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /REVOKE ALL ON public\.db_backup_runs FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /IF NOT public\.is_super_admin\(\) THEN\s+RETURN NULL/);
  assert.match(sql, /cron\.schedule\('shantaz-db-backup-daily', '47 20 \* \* \*'/);
  assert.match(sql, /x-backup-token/);
  assert.match(sql, /\^https:\/\/\[a-z0-9\]\{20\}\\\.supabase\\\.co\$/, "only a real project URL is stored");
  assert.match(sql, /interval '26 hours'/);
  for (const ref of [INSTANCES.trial.ref, INSTANCES.live.ref]) assert.ok(!sql.includes(ref), "no project baked in");
  const rb = read("supabase/migrations/095_db_backup_schedule_rollback.sql");
  assert.match(rb, /cron\.unschedule/); assert.match(rb, /LEFT IN PLACE/);
});

test("edge function db-backup: own project only, token or service key, private bucket, keeps 30", () => {
  const fn = read("supabase/functions/db-backup/index.ts");
  assert.match(fn, /Deno\.env\.get\("SUPABASE_URL"\)/);
  assert.match(fn, /Deno\.env\.get\("SUPABASE_SERVICE_ROLE_KEY"\)/);
  for (const ref of [INSTANCES.trial.ref, INSTANCES.live.ref]) assert.ok(!fn.includes(ref), "no project baked in");
  assert.match(fn, /db_backup_cron_token/);
  assert.match(fn, /return json\(401/);
  assert.match(fn, /EdgeRuntime\.waitUntil/);
  assert.match(fn, /pruneList\(/); assert.match(fn, /KEEP_COPIES/);
  assert.ok(!/old\.length \/ 2/.test(fn), "pruned is a count of deleted ZIPs, never a fraction");
  assert.match(fn, /pruned: prunedZips/);
  const cfg = read("supabase/config.toml");
  assert.match(cfg, /\[functions\.db-backup\]\s*\nverify_jwt = false/, "pg_cron sends no user JWT");
  // the app's Backup Now and the server backup leave out the same credential tables
  const app = read("src/modules/settings/backupData.js");
  assert.match(app, /BACKUP_EXCLUDED_TABLES = \[[^\]]*"sheet_sync_clients"/);
  assert.match(fn, /status: "failed"/);
  assert.match(fn, /from "\.\.\/_shared\/dbBackupCore\.js"/);
  assert.equal(DB_BACKUP_BUCKET, "erp-db-backups");
  // writes: only db_backup_runs, backup_secrets(function URL), the backup bucket
  const writes = [...fn.matchAll(/rest\(`?"?([^`",]+)[`"]?,\s*\{\s*method:\s*"(POST|PATCH|DELETE)"/g)].map((m) => m[1]);
  assert.ok(writes.length >= 4);
  for (const w of writes) assert.ok(/^\/rest\/v1\/(db_backup_runs|backup_secrets)|^\/storage\/v1\/object\/(list\/)?\$\{DB_BACKUP_BUCKET\}/.test(w), `unexpected write: ${w}`);
});

test("drive-backup function: repo / app defaults follow its own project, never Trial for Live", () => {
  const fn = read("supabase/functions/drive-backup/index.ts");
  assert.ok(!/GITHUB_REPO"\) \|\| "shantaztechnofoods\/mihir-trial"/.test(fn), "old Trial default removed");
  assert.match(fn, /nwjlbrwqwdmrijnqeojy: \{ repo: "mihirshantaz-afk\/erp-live"/);
  assert.match(fn, /refusing to guess which repository/);
});

// ── bell ────────────────────────────────────────────────────────────────────
test("bell: Super Admin gets a red alert when no ok backup in 26 h; none when fresh or unknown", () => {
  const now = Date.parse("2026-12-11T06:00:00Z");
  assert.equal(BACKUP_STALE_HOURS, STALE_HOURS);
  assert.equal(isBackupStale(null, now), true);
  assert.equal(isBackupStale("2026-12-10T05:00:00Z", now), false);
  assert.equal(isBackupStale("2026-12-10T03:00:00Z", now), true);
  assert.equal(backupAlert(null, now), null, "not Super Admin / offline / RPC missing → nothing");
  assert.equal(backupAlert({ last_ok_at: "2026-12-11T00:00:00Z" }, now), null);
  const a = backupAlert({ last_ok_at: null, last_status: "failed", last_error: "machine_log unreadable" }, now);
  assert.equal(a.type, "backup_stale");
  assert.equal(a.id, "backup_stale-2026-12-11", "dismiss lasts one IST day");
  assert.match(a.title, /No database backup in the last 26 hours/);
  assert.match(a.desc, /No database backup has been saved yet/);
  assert.match(a.desc, /machine_log unreadable/);
  assert.match(backupAlert({ last_ok_at: "2026-12-09T20:47:00Z" }, now).desc, /Last good backup/);
  assert.equal(notifPage("backup_stale"), "settings");
});

test("bell: wired for Super Admin only, online only, shown in red; store gated by isSupabaseEnabled", () => {
  const app = read("src/app/App.jsx");
  assert.match(app, /const backupWatch = !!currentUser && currentUser\.role === "super_admin" && isSupabaseEnabled\(\);/);
  assert.match(app, /\.\.\.\(backupNotif \? \[backupNotif\] : \[\]\),/);
  const panel = read("src/app/layout/NotificationPanel.jsx");
  assert.match(panel, /backup_stale:\s+\{ label: "Backup missing",\s+icon: "🛑", color: "#b91c1c"/);
  const store = read("src/stores/backupHealthStore.js");
  assert.match(store, /if \(!isSupabaseEnabled\(\)\) return null;/);
  assert.match(store, /rpc\("db_backup_health"/);
});
