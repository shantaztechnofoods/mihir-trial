#!/usr/bin/env node
// SHANTAZ ERP — rebuild the backend from surviving files (2026-12-11).
// Procedure: docs/RECOVERY-RUNBOOK.md. Backup format: supabase/functions/_shared/dbBackupCore.js.
//
// Disaster case: the Supabase project (and its own backups) is gone; the source code, the
// Google Sheet and the local backup files (daily dated folders on the office PC) survive.
// This tool rebuilds into a NEW, EMPTY Postgres:
//   --schema         apply every supabase/migrations/NNN_*.sql in number order (rollbacks never)
//   --data <zip>     load every table of a backup ZIP (sha256-checked first), in parent→child order,
//                    in ONE transaction, then reset the id counters
//   --verify <zip>   compare the target with the ZIP: row counts AND every row, field by field
//   --auth-plan <f>  write the list of logins to re-create (id, login e-mail, username, role) — no passwords
//
// It never runs by accident. ALL of these are required, or it refuses (exit 2) before connecting:
//   --target-db <postgres URL>                 the NEW database (password via PGPASSWORD, not in the URL)
//   --i-understand-this-writes-to <dbname>     must equal the database name in --target-db
// and it ALWAYS refuses (no override):
//   * a target that names ERP LIVE (nwjlbrwqwdmrijnqeojy) or MIHIR TRIAL (kneklzurkwayfpawtdvf) —
//     rebuild into a new project, never over a running one
//   * --schema when the target already has tables in schema public
//   * --data when a business table (users, items, machine_log, audit_log, …) already has rows;
//     default rows the migrations insert (roles, settings) are replaced by the backup's rows
// --local-stubs (plain local Postgres only, never Supabase): first creates the Supabase roles/auth/storage
// stubs from tests/db/supabase_stubs.sql and, with --data, a stub auth.users row per ERP user.
// Needs the psql client on PATH (Windows: installed with PostgreSQL). No npm packages.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { verifyBackupZip, fromUtf8, INSTANCES, LIVE_REF } from "../supabase/functions/_shared/dbBackupCore.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PROTECTED_REFS = Object.freeze(Object.values(INSTANCES).map((i) => i.ref));
export const LOGIN_DOMAIN = "erp.shantaz.internal"; // migration 001: {username}@erp.shantaz.internal

export function parseArgs(argv) {
  const a = { targetDb: null, confirm: null, schema: false, data: null, verify: null, authPlan: null, localStubs: false, upTo: null, unknown: [] };
  const take = (i) => (argv[i + 1] != null && !String(argv[i + 1]).startsWith("--") ? argv[i + 1] : "");
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--target-db") { a.targetDb = take(i); i++; }
    else if (x === "--i-understand-this-writes-to") { a.confirm = take(i); i++; }
    else if (x === "--schema") a.schema = true;
    else if (x === "--data") { a.data = take(i); i++; }
    else if (x === "--verify") { a.verify = take(i); i++; }
    else if (x === "--auth-plan") { a.authPlan = take(i); i++; }
    else if (x === "--local-stubs") a.localStubs = true;
    else if (x === "--up-to") { a.upTo = take(i); i++; }
    else a.unknown.push(x);
  }
  return a;
}

/** Database name and host from a postgres URL, or null. */
export function parseDbUrl(u) {
  try {
    const url = new URL(String(u || ""));
    if (!/^postgres(ql)?:$/.test(url.protocol)) return null;
    return { host: url.hostname, user: decodeURIComponent(url.username || ""), db: decodeURIComponent(url.pathname.replace(/^\//, "")), hasPassword: !!url.password };
  } catch { return null; }
}

/** Decide before anything is read or sent. → { errors[], actions[] } */
export function planRebuild(a) {
  const errors = [];
  const actions = [a.schema && "schema", a.data && "data", a.verify && "verify", a.authPlan && "auth-plan"].filter(Boolean);
  if (a.unknown.length) errors.push(`unknown option(s): ${a.unknown.join(" ")}`);
  if (!actions.length) errors.push("nothing to do: give --schema, --data <zip>, --verify <zip> and/or --auth-plan <file> (see docs/RECOVERY-RUNBOOK.md)");
  if (a.data === "" || a.verify === "" || a.authPlan === "") errors.push("--data / --verify / --auth-plan need a file name");
  const needsDb = a.schema || a.data || a.verify;
  if (needsDb) {
    const db = parseDbUrl(a.targetDb);
    if (!a.targetDb) errors.push("--target-db <postgres URL of the NEW database> is required (refusing)");
    else if (!db) errors.push(`--target-db must be a postgres:// URL, not "${a.targetDb}"`);
    const all = String(a.targetDb || "").toLowerCase();
    for (const ref of PROTECTED_REFS) {
      if (all.includes(ref)) errors.push(`the target names project ${ref} (${ref === LIVE_REF ? "ERP LIVE" : "MIHIR TRIAL"}) — a rebuild goes into a NEW empty project only (refusing, no override)`);
    }
    if (db && db.hasPassword) errors.push("put the password in the PGPASSWORD environment variable, not inside --target-db");
    if (db && !a.confirm) errors.push(`--i-understand-this-writes-to ${db.db || "<dbname>"} is required (refusing)`);
    else if (db && a.confirm !== db.db) errors.push(`--i-understand-this-writes-to "${a.confirm}" does not match the target database "${db.db}"`);
    if (a.localStubs && db && /supabase\.(co|com)$/.test(db.host)) errors.push("--local-stubs is for a plain local Postgres only, never a Supabase project");
  }
  return { errors, actions };
}

/** Migration files to apply, in order, rollbacks excluded. */
export function migrationList(dir, upTo = null) {
  return fs.readdirSync(dir).filter((f) => /^\d{3}[a-z]?_.*\.sql$/.test(f) && !/rollback/i.test(f)).sort()
    .filter((f) => !upTo || f.slice(0, 3) <= String(upTo).padStart(3, "0"));
}

/** One known oddity: migration 036 has an uncommented title line on some copies (same fix as tests/db/build_local_db.sh). */
export const fixMigrationSql = (name, sql) => (name.startsWith("036_") ? sql.replace(/^RELEASE FROM THE RACK/m, "-- RELEASE FROM THE RACK") : sql);

/** Dollar-quote tag that does not occur in the text. */
export function dollarTag(text) {
  for (let i = 0; ; i++) { const t = `$rb${i}$`; if (!text.includes(t)) return t; }
}
const ident = (s) => `"${String(s).replace(/"/g, '""')}"`;

/** SQL that loads one table from its JSON rows (columns: the target's non-generated columns). */
export function insertSql(table, rows, columns) {
  if (!rows.length) return `-- ${table}: 0 rows\n`;
  const json = JSON.stringify(rows);
  const tag = dollarTag(json);
  const cols = columns.map(ident).join(", ");
  return `INSERT INTO public.${ident(table)} (${cols}) OVERRIDING SYSTEM VALUE\n  SELECT ${cols} FROM jsonb_populate_recordset(NULL::public.${ident(table)}, ${tag}${json}${tag}::jsonb);\n`;
}

/**
 * Columns to load = target columns that the backup rows carry. A target column the backup lacks
 * (a newer migration than the backup) gets its default. A backup column the target does not have
 * (generated columns aside, which Postgres recomputes) is an OLD column the migrations no longer
 * create: its values are kept in recovery_extra."<table>__columns" (row key + those values), never lost.
 */
export function columnDrift(rows, targetColumns, generatedColumns = []) {
  const inBackup = new Set(rows.flatMap((r) => Object.keys(r)));
  if (!rows.length) return { load: targetColumns, onlyInTarget: [], onlyInBackup: [] };
  return {
    load: targetColumns.filter((c) => inBackup.has(c)),
    onlyInTarget: targetColumns.filter((c) => !inBackup.has(c)),
    onlyInBackup: [...inBackup].filter((c) => !targetColumns.includes(c) && !generatedColumns.includes(c)).sort(),
  };
}

/** Side-table SQL for old columns: one row per backup row, { key: pk values, data: old columns }. */
export function sideColumnsSql(table, rows, pk, cols) {
  const keyCols = pk.length ? pk : [];
  const recs = rows.map((r, i) => ({ key: keyCols.length ? Object.fromEntries(keyCols.map((c) => [c, r[c]])) : { row: i }, data: Object.fromEntries(cols.map((c) => [c, r[c] ?? null])) }));
  const json = JSON.stringify(recs);
  const tag = dollarTag(json);
  const side = ident(`${table}__columns`);
  return `CREATE TABLE recovery_extra.${side} (key jsonb NOT NULL, data jsonb NOT NULL);\nINSERT INTO recovery_extra.${side} SELECT x->'key', x->'data' FROM jsonb_array_elements(${tag}${json}${tag}::jsonb) x;\n`;
}

/** Stable form of a row list for comparing (sorted by the given key columns; keys sorted inside each row). */
export function canonicalRows(rows, pk = []) {
  const norm = (v) => (Array.isArray(v) ? v.map(norm) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])])) : v);
  const keyOf = (r) => JSON.stringify(pk.length ? pk.map((c) => r[c]) : norm(r));
  return rows.map(norm).sort((x, y) => (keyOf(x) < keyOf(y) ? -1 : keyOf(x) > keyOf(y) ? 1 : 0)).map((r) => JSON.stringify(r));
}

/** Logins to re-create (no passwords): one per ERP user, same id so users.id keeps matching. */
export function authPlan(userRows) {
  return userRows.map((u) => ({ id: u.id, email: `${String(u.username).toLowerCase()}@${LOGIN_DOMAIN}`, username: u.username, full_name: u.full_name, role_key: u.role_key, status: u.status }));
}

// ── psql helpers ──────────────────────────────────────────────────────────
function psql(url, args, input) {
  const r = spawnSync("psql", [url, "-X", "-q", "-v", "ON_ERROR_STOP=1", ...args], { input, encoding: "utf8", maxBuffer: 1 << 30 });
  if (r.error) throw new Error(`cannot run psql: ${r.error.message} (install the PostgreSQL client)`);
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || "psql failed").trim().split("\n").slice(-6).join("\n"));
  return r.stdout;
}
const q = (url, sql) => psql(url, ["-At", "-c", sql]).trim();
function runFile(url, sql, single = true) {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "rebuild-")), "step.sql");
  fs.writeFileSync(f, sql);
  try { return psql(url, [...(single ? ["-1"] : []), "-f", f]); } finally { fs.rmSync(path.dirname(f), { recursive: true, force: true }); }
}
const publicTables = (url) => q(url, "select string_agg(tablename, ',' order by tablename) from pg_tables where schemaname='public'").split(",").filter(Boolean);
const columnsWhere = (url, t, gen) => q(url, `select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='${t.replace(/'/g, "''")}' and is_generated='${gen}'`).split(",").filter(Boolean);
const insertableColumns = (url, t) => columnsWhere(url, t, "NEVER");
const generatedColumns = (url, t) => columnsWhere(url, t, "ALWAYS");

async function readZip(file, out) {
  const v = await verifyBackupZip(fs.readFileSync(file));
  if (!v.ok) { out.error(`INVALID backup ${file}:`); for (const e of v.errors) out.error(`  - ${e}`); return null; }
  return v;
}
/** Tables the migrations never fill: any row in them means the target is not a fresh rebuild. */
export const BUSINESS_TABLES = Object.freeze(["users", "items", "machine_log", "handover_events", "audit_log", "stock_movements", "purchase_orders", "inward_log", "outward_log", "vendors"]);
/** Backup tables that the rebuilt schema does not have (not created by any migration). */
export const extraTables = (manifest, have) => Object.keys(manifest.tables || {}).filter((t) => !have.has(t)).sort();
const rowsOf = (v, t) => JSON.parse(fromUtf8(v.files.get(v.manifest.tables[t].file)));

export async function main(argv = process.argv.slice(2), env = process.env, out = console) {
  const a = parseArgs(argv);
  const plan = planRebuild(a);
  if (plan.errors.length) { for (const e of plan.errors) out.error(`REFUSED: ${e}`); return 2; }
  const url = a.targetDb;
  const zipFile = a.data || a.verify || null;
  const v = zipFile ? await readZip(zipFile, out) : null;
  if (zipFile && !v) return 1;
  if (v) out.log(`Backup OK: project ${v.manifest.project_ref} (${v.manifest.instance || "?"}), made ${v.manifest.created_at}: ${v.manifest.table_count} tables, ${v.manifest.row_count} rows (sha256 checked)`);

  if (a.authPlan) {
    if (!v && !a.data) { out.error("REFUSED: --auth-plan needs the backup too: add --verify <zip> or --data <zip>"); return 2; }
    const users = v.manifest.tables.users ? rowsOf(v, "users") : [];
    fs.writeFileSync(a.authPlan, JSON.stringify(authPlan(users), null, 1));
    out.log(`auth plan: ${users.length} logins to re-create → ${a.authPlan} (no passwords; each user gets a reset link)`);
  }

  if (a.schema) {
    const existing = publicTables(url);
    if (existing.length) { out.error(`REFUSED: the target already has ${existing.length} table(s) in public (${existing.slice(0, 5).join(", ")}…) — rebuild into an EMPTY database`); return 2; }
    if (a.localStubs) { runFile(url, fs.readFileSync(path.join(ROOT, "tests/db/supabase_stubs.sql"), "utf8")); out.log("local stubs: Supabase roles, auth, storage created"); }
    const dir = path.join(ROOT, "supabase/migrations");
    const files = migrationList(dir, a.upTo);
    for (const f of files) {
      try { runFile(url, fixMigrationSql(f, fs.readFileSync(path.join(dir, f), "utf8"))); }
      catch (e) { out.error(`FAILED at migration ${f}:\n${e.message}`); return 1; }
    }
    out.log(`schema: ${files.length} migrations applied (${files[0]} … ${files[files.length - 1]}); tables, functions, triggers, RLS policies and grants come from these files`);
  }

  if (a.data) {
    const m = v.manifest;
    const have = new Set(publicTables(url));
    if (!["users", "machine_log", "audit_log"].every((t) => have.has(t))) { out.error("REFUSED: the target has no ERP schema — run --schema first"); return 2; }
    const extra = extraTables(m, have);
    const full = Object.keys(m.tables).filter((t) => !extra.includes(t) && Number(q(url, `select count(*) from public.${ident(t)}`)) > 0);
    const real = full.filter((t) => BUSINESS_TABLES.includes(t));
    if (real.length) { out.error(`REFUSED: table(s) already hold business rows: ${real.join(", ")} — load only into a freshly rebuilt database`); return 2; }
    let sql = "SET session_replication_role = replica; -- load as-is: no triggers, no FK order problems (audit rows are restored, not re-written)\n";
    if (full.length) {
      // Only default rows that the migrations themselves insert (e.g. roles, settings): the backup's rows replace them.
      sql += full.map((t) => `DELETE FROM public.${ident(t)};\n`).join("");
      out.log(`default rows written by the migrations are replaced by the backup in: ${full.join(", ")}`);
    }
    if (extra.length) {
      // Tables in the backup that no migration creates (hand-made one-off copies, e.g. cleanup_backup_20261031):
      // kept, never dropped — each row as jsonb in schema recovery_extra, outside the app's reach.
      sql += "CREATE SCHEMA IF NOT EXISTS recovery_extra; REVOKE ALL ON SCHEMA recovery_extra FROM PUBLIC;\n";
      for (const t of extra) {
        const json = JSON.stringify(rowsOf(v, t));
        const tag = dollarTag(json);
        sql += `CREATE TABLE recovery_extra.${ident(t)} (row jsonb NOT NULL);\nINSERT INTO recovery_extra.${ident(t)} SELECT x FROM jsonb_array_elements(${tag}${json}${tag}::jsonb) x;\n`;
      }
      out.log(`not in the migrations, kept as jsonb rows in schema recovery_extra: ${extra.join(", ")}`);
    }
    if (a.localStubs && m.tables.users) {
      const plan = authPlan(rowsOf(v, "users"));
      if (plan.length) sql += `INSERT INTO auth.users (id, email) SELECT id, email FROM jsonb_to_recordset(${dollarTag(JSON.stringify(plan))}${JSON.stringify(plan)}${dollarTag(JSON.stringify(plan))}::jsonb) AS x(id uuid, email text) ON CONFLICT (id) DO NOTHING;\n`;
    }
    const kept = [];
    for (const t of (m.restore_order || Object.keys(m.tables)).filter((x) => !extra.includes(x))) {
      const rows = rowsOf(v, t);
      const d = columnDrift(rows, insertableColumns(url, t), generatedColumns(url, t));
      if (d.onlyInTarget.length) out.log(`  ${t}: column(s) ${d.onlyInTarget.join(", ")} not in the backup → their migration default is used`);
      if (d.onlyInBackup.length) {
        if (!extra.length && !kept.length) sql += "CREATE SCHEMA IF NOT EXISTS recovery_extra; REVOKE ALL ON SCHEMA recovery_extra FROM PUBLIC;\n";
        sql += sideColumnsSql(t, rows, m.tables[t].pk || [], d.onlyInBackup);
        kept.push(`${t}(${d.onlyInBackup.join(", ")})`);
      }
      sql += insertSql(t, rows, d.load);
    }
    if (kept.length) out.log(`  old columns no migration creates, kept in recovery_extra.<table>__columns: ${kept.join("; ")}`);
    sql += `DO $seq$ DECLARE r record; BEGIN
  FOR r IN SELECT s.relname seq, t.relname tbl, a.attname col FROM pg_class s JOIN pg_depend d ON d.objid = s.oid AND d.deptype IN ('a','i')
    JOIN pg_class t ON t.oid = d.refobjid JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid
    JOIN pg_namespace n ON n.oid = s.relnamespace WHERE s.relkind = 'S' AND n.nspname = 'public' LOOP
    EXECUTE format('SELECT setval(%L, GREATEST(COALESCE((SELECT max(%I) FROM public.%I), 0), 1), (SELECT count(*) > 0 FROM public.%I))', 'public.' || r.seq, r.col, r.tbl, r.tbl);
  END LOOP; END $seq$;\nSET session_replication_role = origin;\n`;
    try { runFile(url, sql); } catch (e) { out.error(`FAILED loading data (nothing was kept — one transaction):\n${e.message}`); return 1; }
    out.log(`data: ${m.row_count} rows loaded into ${Object.keys(m.tables).length} tables in one transaction; id counters reset`);
  }

  if (a.verify || a.data) {
    const m = v.manifest;
    const extra = extraTables(m, new Set(publicTables(url)));
    let bad = 0;
    out.log(`${"table".padEnd(30)} ${"manifest".padStart(8)} ${"target".padStart(8)}  rows identical`);
    for (const t of m.restore_order || Object.keys(m.tables)) {
      const rel = extra.includes(t) ? `recovery_extra.${ident(t)}` : `public.${ident(t)}`;
      const n = Number(q(url, `select count(*) from ${rel}`));
      const pk = m.tables[t].pk || [];
      let got = JSON.parse(q(url, extra.includes(t) ? `select coalesce(json_agg(row), '[]') from ${rel}` : `select coalesce(json_agg(x), '[]') from ${rel} x`) || "[]");
      const side = q(url, `select to_regclass('recovery_extra.${ident(`${t}__columns`).replace(/'/g, "''")}') is not null`) === "t";
      if (side && pk.length) { // put the kept old columns back next to their row before comparing
        const byKey = new Map(JSON.parse(q(url, `select coalesce(json_agg(json_build_array(key, data)), '[]') from recovery_extra.${ident(`${t}__columns`)}`)).map(([k, d]) => [JSON.stringify(pk.map((c) => k[c])), d]));
        got = got.map((r) => ({ ...r, ...(byKey.get(JSON.stringify(pk.map((c) => r[c]))) || {}) }));
      }
      const want = rowsOf(v, t);
      const keys = new Set(want.flatMap((r) => Object.keys(r))); // compare the backup's columns (newer columns hold defaults)
      const proj = got.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !want.length || keys.has(k))));
      const same = JSON.stringify(canonicalRows(proj, pk)) === JSON.stringify(canonicalRows(want, pk));
      if (n !== m.tables[t].rows || !same) bad++;
      out.log(`${t.padEnd(30)} ${String(m.tables[t].rows).padStart(8)} ${String(n).padStart(8)}  ${same ? "yes" : "NO"}`);
    }
    out.log(bad ? `VERIFY FAILED: ${bad} table(s) differ` : `VERIFY OK: all ${Object.keys(m.tables).length} tables match the manifest, row for row`);
    if (bad) return 1;
  }
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().then((c) => process.exit(c), (e) => { console.error(e.message || e); process.exit(1); });
}
