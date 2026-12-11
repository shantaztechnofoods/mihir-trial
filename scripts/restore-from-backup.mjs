#!/usr/bin/env node
// SHANTAZ ERP — check or restore a database backup ZIP (format: supabase/functions/_shared/dbBackupCore.js).
//
// DRY RUN (default, changes nothing, needs no key):
//   node scripts/restore-from-backup.mjs <backup.zip>
//     → checks the ZIP (sha256 + row count of every table) and prints the row counts.
//
// REAL RESTORE (insert-only: rows whose id already exists are skipped, nothing is updated
// or deleted). Needs BOTH flags, and the key in the environment (never on the command line):
//   RESTORE_SERVICE_ROLE_KEY=… node scripts/restore-from-backup.mjs <backup.zip> \
//       --target-url https://<scratch-project>.supabase.co --yes-i-am-sure [--tables a,b]
// Refusals (exit 2, nothing is sent):
//   * --target-url without --yes-i-am-sure, or --yes-i-am-sure without --target-url
//   * the target is ERP LIVE (nwjlbrwqwdmrijnqeojy) without --live
//   * the target is ERP LIVE and the backup was not taken from ERP LIVE (never, even with --live)
//   * a target that is not https://<ref>.supabase.co or a local http://localhost / 127.0.0.1 URL
//   * no RESTORE_SERVICE_ROLE_KEY
// Always restore into a scratch project or a Supabase branch first: docs/BACKUP-RESTORE.md.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { verifyBackupZip, refFromUrl, LIVE_REF, fromUtf8 } from "../supabase/functions/_shared/dbBackupCore.js";

export function parseArgs(argv) {
  const a = { zip: null, targetUrl: null, yes: false, live: false, tables: null, unknown: [] };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--target-url") a.targetUrl = argv[++i] ?? "";
    else if (x.startsWith("--target-url=")) a.targetUrl = x.slice(13);
    else if (x === "--yes-i-am-sure") a.yes = true;
    else if (x === "--live") a.live = true;
    else if (x === "--tables") a.tables = String(argv[++i] || "").split(",").filter(Boolean);
    else if (x.startsWith("--")) a.unknown.push(x);
    else if (!a.zip) a.zip = x;
    else a.unknown.push(x);
  }
  return a;
}

const isLocal = (u) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(String(u || ""));

/** Decide what to do before anything is read or sent. → { mode: "dry"|"restore", errors[] } */
export function planRestore(args, { hasKey = false } = {}) {
  const errors = [];
  if (!args.zip) errors.push("give the backup ZIP file: node scripts/restore-from-backup.mjs <backup.zip>");
  if (args.unknown.length) errors.push(`unknown option(s): ${args.unknown.join(" ")}`);
  const wantsRestore = args.targetUrl != null || args.yes;
  if (!wantsRestore) {
    if (args.live) errors.push("--live only makes sense with --target-url and --yes-i-am-sure");
    return { mode: "dry", errors };
  }
  if (args.targetUrl == null || args.targetUrl === "") errors.push("a real restore needs --target-url <project URL> (refusing)");
  if (!args.yes) errors.push("a real restore needs --yes-i-am-sure as well (refusing; without both flags this tool only checks the ZIP)");
  const ref = refFromUrl(args.targetUrl);
  if (args.targetUrl && !ref && !isLocal(args.targetUrl)) errors.push(`--target-url must be https://<ref>.supabase.co or a local http://localhost URL, not "${args.targetUrl}"`);
  if (ref === LIVE_REF && !args.live) errors.push("the target is ERP LIVE — refusing without --live (restore into a scratch project first)");
  if (!hasKey) errors.push("set RESTORE_SERVICE_ROLE_KEY (service-role key of the TARGET project) in the environment");
  return { mode: "restore", errors, targetRef: ref };
}

/** Checks that need the manifest (after the ZIP is read). */
export function planAgainstManifest(plan, manifest) {
  const errors = [];
  if (plan.mode === "restore" && plan.targetRef === LIVE_REF && manifest?.project_ref !== LIVE_REF) {
    errors.push(`this backup is from project ${manifest?.project_ref || "unknown"}, not ERP LIVE — it can never be restored into Live`);
  }
  return errors;
}

async function insertRows(base, key, table, rows, pk) {
  const hdr = { apikey: key, ...(key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }), "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates,return=minimal" };
  const conflict = pk && pk.length ? `?on_conflict=${pk.map(encodeURIComponent).join(",")}` : "";
  for (let i = 0; i < rows.length; i += 500) {
    const r = await fetch(`${base}/rest/v1/${encodeURIComponent(table)}${conflict}`, { method: "POST", headers: hdr, body: JSON.stringify(rows.slice(i, i + 500)) });
    if (!r.ok) throw new Error(`${table}: insert rows ${i + 1}-${Math.min(i + 500, rows.length)} → ${r.status} ${(await r.text()).slice(0, 300)}`);
  }
}

export async function main(argv = process.argv.slice(2), env = process.env, out = console) {
  const args = parseArgs(argv);
  const plan = planRestore(args, { hasKey: !!env.RESTORE_SERVICE_ROLE_KEY });
  if (plan.errors.length) { for (const e of plan.errors) out.error(`REFUSED: ${e}`); return 2; }
  let bytes;
  try { bytes = fs.readFileSync(args.zip); } catch (e) { out.error(`cannot read ${args.zip}: ${e.message}`); return 1; }
  const v = await verifyBackupZip(bytes);
  if (!v.ok) { out.error(`INVALID backup ${args.zip}:`); for (const e of v.errors) out.error(`  - ${e}`); return 1; }
  const m = v.manifest;
  const more = planAgainstManifest(plan, m);
  if (more.length) { for (const e of more) out.error(`REFUSED: ${e}`); return 2; }
  out.log(`Backup OK: project ${m.project_ref} (${m.instance || "?"}), made ${m.created_at}, source ${m.source || "?"}`);
  out.log(`${m.table_count} tables, ${m.row_count} rows, ${m.storage?.objects ?? 0} stored files listed. sha256 + row counts verified.`);
  const order = (m.restore_order || Object.keys(m.tables)).filter((t) => !args.tables || args.tables.includes(t));
  for (const t of order) out.log(`  ${t.padEnd(26)} ${String(m.tables[t].rows).padStart(8)}`);
  if (plan.mode === "dry") { out.log("DRY RUN — nothing was changed. To restore, see docs/BACKUP-RESTORE.md."); return 0; }

  const base = args.targetUrl.replace(/\/$/, "");
  out.log(`RESTORING (insert-only, existing ids skipped) into ${base} …`);
  let failed = 0;
  for (const t of order) {
    const rows = JSON.parse(fromUtf8(v.files.get(m.tables[t].file)));
    try { await insertRows(base, env.RESTORE_SERVICE_ROLE_KEY, t, rows, m.tables[t].pk); out.log(`  restored ${t}: ${rows.length}`); }
    catch (e) { failed++; out.error(`  FAILED ${e.message}`); }
  }
  out.log("Next: reset id counters in the SQL editor for each table with an id column:");
  out.log("  select setval(pg_get_serial_sequence('public.<table>','id'), coalesce(max(id),1)) from public.<table>;");
  out.log("Logins (auth.users) and stored files are NOT in this ZIP — see docs/BACKUP-RESTORE.md steps 6-7.");
  return failed ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main().then((code) => process.exit(code), (e) => { console.error(e); process.exit(1); });
}
