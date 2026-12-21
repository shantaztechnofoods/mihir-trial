#!/usr/bin/env node
// SHANTAZ ERP — RESTORE DRILL (weak point 3, owner 2026-12-21 18:36).
//
// Proves a database backup can really be restored: it restores the backup ZIP into a
// THROW-AWAY local PostgreSQL database built from this repo's migrations, then counts the
// rows of every table and compares them with the backup's manifest. It never writes to
// Supabase (Trial or Live) — the only network call is the optional --latest download (GET).
//
//   node scripts/restore-drill.mjs <backup.zip>            drill one ZIP (e.g. from the GitHub
//                                                           db-backup artifact or Settings → Download)
//   node scripts/restore-drill.mjs --latest                 download the newest ZIP from the project's
//                                                           private erp-db-backups bucket first; needs
//                                                           SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
//   options: --keep (do not drop the drill database at the end), --db <name> (default erp_restore_drill)
//
// Needs a local PostgreSQL 15+ (service postgresql start). Run as root (the drill then uses
// `su postgres`, like tests/db/build_local_db.sh) or as a user whose psql can CREATE DATABASE
// (PGHOST / PGUSER / PGPASSWORD as usual). Exit 0 = every table's row count matches; 1 = a
// mismatch, a failed insert or an invalid ZIP; 2 = wrong usage. Steps: docs/BACKUP-RESTORE.md
// ("Restore drill").
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL, fileURLToPath } from "node:url";
import { verifyBackupZip, fromUtf8, newestBackup, DB_BACKUP_BUCKET } from "../supabase/functions/_shared/dbBackupCore.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIGRATIONS = path.join(ROOT, "supabase", "migrations");
const STUBS = path.join(ROOT, "tests", "db", "supabase_stubs.sql");
const CHUNK = 1000;

export function parseDrillArgs(argv) {
  const a = { zip: null, latest: false, keep: false, db: "erp_restore_drill", unknown: [] };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--latest") a.latest = true;
    else if (x === "--keep") a.keep = true;
    else if (x === "--db") a.db = String(argv[++i] || "");
    else if (x.startsWith("--")) a.unknown.push(x);
    else if (!a.zip) a.zip = x;
    else a.unknown.push(x);
  }
  return a;
}

export function planDrill(a) {
  const errors = [];
  if (a.unknown.length) errors.push(`unknown option(s): ${a.unknown.join(" ")}`);
  if (!a.zip && !a.latest) errors.push("give a backup ZIP, or --latest");
  if (a.zip && a.latest) errors.push("give a ZIP OR --latest, not both");
  if (!/^[a-z_][a-z0-9_]{2,40}$/.test(a.db || "")) errors.push(`--db must be a plain lower-case name, not "${a.db}"`);
  if (/^(postgres|template[01])$/.test(a.db || "")) errors.push(`refusing to use database "${a.db}"`);
  return errors;
}

// Rows of one table → INSERT statements (chunks), dollar-quoted with a tag the data cannot close.
export function insertSql(table, columns, rows) {
  const cols = columns.map((c) => `"${c.replace(/"/g, '""')}"`).join(", ");
  const out = [];
  for (let i = 0; i < rows.length; i += CHUNK) {
    const json = JSON.stringify(rows.slice(i, i + CHUNK));
    let tag = "drill";
    while (json.includes(`$${tag}$`)) tag += "x";
    out.push(`INSERT INTO public."${table}" (${cols}) OVERRIDING SYSTEM VALUE SELECT ${cols} FROM json_populate_recordset(NULL::public."${table}", $${tag}$${json}$${tag}$::json);`);
  }
  return out;
}

// Compare the manifest's row counts with what the drill database holds. → { ok, lines[] }
export function compareCounts(manifestTables, counted) {
  const lines = []; let ok = true;
  for (const [t, info] of Object.entries(manifestTables || {})) {
    const want = Number(info.rows) || 0;
    const got = counted[t];
    const good = got === want;
    if (!good) ok = false;
    lines.push(`${good ? "OK      " : "MISMATCH"} ${t.padEnd(26)} backup ${String(want).padStart(7)}  restored ${got == null ? "   (missing)" : String(got).padStart(7)}`);
  }
  return { ok, lines };
}

function psqlRunner() {
  const asRoot = typeof process.getuid === "function" && process.getuid() === 0;
  return (db, { sql = null, file = null, tuples = false } = {}) => {
    const args = ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", db];
    if (tuples) args.push("-At");
    if (file) args.push("-f", file);
    const r = asRoot
      ? spawnSync("su", ["postgres", "-c", `psql ${args.map((x) => `'${String(x).replace(/'/g, "'\\''")}'`).join(" ")}`], { input: sql || "", encoding: "utf8", maxBuffer: 1 << 28 })
      : spawnSync("psql", args, { input: sql || "", encoding: "utf8", maxBuffer: 1 << 28 });
    return { ok: r.status === 0, out: (r.stdout || "").trim(), err: (r.stderr || "").trim() };
  };
}

async function downloadLatest(env, log) {
  const base = String(env.SUPABASE_URL || "").replace(/\/$/, "");
  const key = env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!base || !key) throw new Error("--latest needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment");
  const hdr = { apikey: key, ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }) };
  const r = await fetch(`${base}/storage/v1/object/list/${DB_BACKUP_BUCKET}`, { method: "POST", headers: { ...hdr, "Content-Type": "application/json" }, body: JSON.stringify({ prefix: "", limit: 1000 }) });
  if (!r.ok) throw new Error(`list ${DB_BACKUP_BUCKET} → ${r.status}`);
  const name = newestBackup((await r.json()).map((o) => o.name));
  if (!name) throw new Error(`no backup ZIP in ${DB_BACKUP_BUCKET}`);
  const d = await fetch(`${base}/storage/v1/object/${DB_BACKUP_BUCKET}/${encodeURIComponent(name)}`, { headers: hdr });
  if (!d.ok) throw new Error(`download ${name} → ${d.status}`);
  const file = path.join(os.tmpdir(), name);
  fs.writeFileSync(file, Buffer.from(await d.arrayBuffer()), { mode: 0o600 });
  log(`downloaded newest backup ${name}`);
  return file;
}

export async function main(argv = process.argv.slice(2), env = process.env, out = console) {
  const a = parseDrillArgs(argv);
  const errs = planDrill(a);
  if (errs.length) { for (const e of errs) out.error(`REFUSED: ${e}`); return 2; }
  let zipFile = a.zip;
  try { if (a.latest) zipFile = await downloadLatest(env, out.log); } catch (e) { out.error(`DRILL FAILED: ${e.message}`); return 1; }
  let bytes;
  try { bytes = fs.readFileSync(zipFile); } catch (e) { out.error(`cannot read ${zipFile}: ${e.message}`); return 1; }
  const v = await verifyBackupZip(bytes);
  if (!v.ok) { out.error(`DRILL FAILED: invalid backup ${zipFile}`); for (const e of v.errors) out.error(`  - ${e}`); return 1; }
  const m = v.manifest;
  out.log(`Backup OK: project ${m.project_ref} (${m.instance || "?"}), made ${m.created_at}, ${m.table_count} tables, ${m.row_count} rows`);

  const psql = psqlRunner();
  const db = a.db;
  // 1. a fresh throw-away database with this repo's schema (stubs + every migration, rollbacks skipped)
  let r = psql("postgres", { sql: `DROP DATABASE IF EXISTS ${db};\nCREATE DATABASE ${db};\n` });
  if (!r.ok) { out.error(`DRILL FAILED: cannot create database ${db}: ${r.err}`); return 1; }
  const files = fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql") && !f.includes("rollback")).sort();
  for (const f of [STUBS, ...files.map((x) => path.join(MIGRATIONS, x))]) {
    let file = f;
    if (path.basename(f).startsWith("036")) {   // same patch as tests/db/build_local_db.sh (a no-op since 2026-11-04)
      file = path.join(os.tmpdir(), "erp_drill_036.sql");
      fs.writeFileSync(file, fs.readFileSync(f, "utf8").replace(/^RELEASE FROM THE RACK/m, "-- RELEASE FROM THE RACK"), { mode: 0o644 });
    }
    r = psql(db, { file });
    if (!r.ok) { out.error(`DRILL FAILED: schema step ${path.basename(f)}: ${r.err.split("\n").slice(-3).join(" | ")}`); return 1; }
  }
  out.log(`schema built in ${db} (${files.length} migrations)`);

  // 2. load every table in restore order, triggers / foreign keys off (session_replication_role = replica)
  let failed = 0;
  const order = m.restore_order || Object.keys(m.tables);
  for (const t of order) {
    const info = m.tables[t];
    const rows = JSON.parse(fromUtf8(v.files.get(info.file)));
    const c = psql(db, { tuples: true, sql: `SELECT string_agg(column_name, E'\\n' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = '${t.replace(/'/g, "''")}' AND is_generated <> 'ALWAYS';` });
    const cols = c.ok && c.out ? c.out.split("\n") : [];
    if (!cols.length) { failed++; out.error(`  MISSING TABLE ${t} — the repo's migrations do not create it`); continue; }
    if (!rows.length) continue;
    // The migrations seed a few rows (roles, settings); the backup's rows replace them. This
    // only ever touches the drill database created above, never a Supabase project.
    const sql = ["SET session_replication_role = replica;", `DELETE FROM public."${t}";`, ...insertSql(t, cols, rows)].join("\n");
    r = psql(db, { sql });
    if (!r.ok) { failed++; out.error(`  FAILED ${t}: ${r.err.split("\n").slice(-2).join(" | ")}`); }
  }

  // 3. count and compare
  const counted = {};
  for (const t of Object.keys(m.tables)) {
    const c = psql(db, { tuples: true, sql: `SELECT count(*) FROM public."${t.replace(/"/g, '""')}";` });
    if (c.ok) counted[t] = Number(c.out);
  }
  const cmp = compareCounts(m.tables, counted);
  for (const l of cmp.lines) out.log(`  ${l}`);
  if (!a.keep) psql("postgres", { sql: `DROP DATABASE IF EXISTS ${db};` });
  else out.log(`kept database ${db} (drop it later: DROP DATABASE ${db};)`);
  if (failed || !cmp.ok) { out.error(`RESTORE DRILL FAILED — ${failed} table(s) did not load, ${cmp.lines.filter((l) => l.startsWith("MISMATCH")).length} count mismatch(es)`); return 1; }
  out.log(`RESTORE DRILL PASSED — ${Object.keys(m.tables).length} tables, ${m.row_count} rows restored and counted`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().then((code) => process.exit(code), (e) => { console.error(e); process.exit(1); });
}
