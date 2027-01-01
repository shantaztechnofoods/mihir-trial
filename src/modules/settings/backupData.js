// src/modules/settings/backupData.js — fresh, read-only data for Settings → Data & Backup.
//
// 2026-12-06 — in Supabase mode "Backup Now" and "Export Excel" used to read the
// localStorage cache, which is only what THIS browser last loaded (stale, and
// empty for screens the user never opened). They now read every table straight
// from the database first: SELECT only, paged 1000 rows at a time
// (utils/fetchAll.js fetchAllRows, the same pager the stores use). The store
// fetch functions themselves fall back to the local cache on an error, which
// would hide a failed table, so the reads are done here where a failure is
// reported. A file is built only when EVERY table read succeeded — never a
// "Downloaded" message over partial data.
// No React, so tests/settingsBackup.test.mjs runs it in node with a fake client.
import { fetchAllRows, PAGE_SIZE, MAX_PAGES } from "../../utils/fetchAll.js";
import { recomputeStatus } from "../../shared/format.js";

// Every app table in supabase/migrations (2026-12-06 review: the first cut read
// only 10 of 25 and missed all Machine Tracker workflow history). Left out:
//  * backup_secrets — Google Drive tokens, never in a downloaded file;
//  * settings       — read through get_org_settings() below, which strips the
//                     WhatsApp / AI secret keys.
// The original 10 keep their erp_* names, so old and new files read the same way.
export const BACKUP_TABLES = [
  { key: "erp_items",     table: "items",            label: "Items" },
  { key: "erp_pos",       table: "purchase_orders",  label: "Purchase orders" },
  { key: "erp_vendors",   table: "vendors",          label: "Vendors" },
  { key: "erp_bomdefs",   table: "bom_definitions",  label: "BOMs", id: "key" },
  { key: "erp_outward",   table: "outward_log",      label: "Outward" },
  { key: "erp_inward",    table: "inward_log",       label: "Inward" },
  { key: "erp_pending",   table: "pending_log",      label: "Pending stock" },
  { key: "erp_followups", table: "follow_ups",       label: "Follow-ups" },
  { key: "erp_machines",  table: "machine_log",      label: "Machines" },
  { key: "erp_audit",     table: "audit_log",        label: "Audit trail" },
  { key: "item_history",           table: "item_history",           label: "Item history" },
  { key: "stock_movements",        table: "stock_movements",        label: "Stock movements" },
  { key: "item_import_batches",    table: "item_import_batches",    label: "Item sheet imports" },      // 122 (owner 2027-01-01)
  { key: "item_import_batch_rows", table: "item_import_batch_rows", label: "Item sheet import rows" },
  { key: "handover_events",        table: "handover_events",        label: "Machine hand-overs" },
  { key: "pending_handover_items", table: "pending_handover_items", label: "Hand-over pending items" },
  { key: "pending_item_receipts",  table: "pending_item_receipts",  label: "Pending item receipts" },
  { key: "pending_item_fits",      table: "pending_item_fits",      label: "Pending part fits" },
  { key: "checklist_templates",    table: "checklist_templates",    label: "Checklist templates" },
  { key: "checklist_responses",    table: "checklist_responses",    label: "Checklist answers" },
  { key: "department_ratings",     table: "department_ratings",     label: "Department ratings" },
  { key: "employee_signatures",    table: "employee_signatures",    label: "Signatures" },
  { key: "machine_attachments",    table: "machine_attachments",    label: "Machine photos / files" },
  { key: "users",                  table: "users",                  label: "Users" },
  { key: "roles",                  table: "roles",                  label: "Roles", id: "key" },
  { key: "backup_runs",            table: "backup_runs",            label: "Drive backup runs" },
  { key: "backup_files",           table: "backup_files",           label: "Drive backup files", id: "src" },
];
// Tables that must never be in a downloaded file.
// sheet_sync_clients (085): Google Sheet mirror pairing-code hashes; no grants to
// anon/authenticated, so a backup read would fail and the rows are credentials.
// db_backup_runs (095, 2026-12-11): the daily server backup's own log, not ERP data;
// kept out so Backup Now also works on a database where 095 is not applied yet.
// pending_receipt_requests (090): retry keys of "Part received" dialogs; no grants to
// anon/authenticated (only receive_pending_part_once reads it), so a backup read would
// fail. The receipts themselves are backed up in pending_item_receipts.
// mt_emergency_imports (100, 2026-12-11): Super Admin read only, and missing on a database
// where 100 is not applied yet; the daily server backup (dbBackupCore) keeps it.
// machine_dispatches / gate_pass_counters (114, 2026-12-18): gate_pass_counters has no grants to app users, and both are
// missing on a database where 114 is not applied yet; the daily server backup (dbBackupCore) keeps them. The active
// dispatch of each machine is also in machine_log.dispatch, which this download keeps.
export const BACKUP_EXCLUDED_TABLES = ["backup_secrets", "settings", "sheet_sync_clients", "pending_receipt_requests", "db_backup_runs", "mt_emergency_imports", "machine_dispatches", "gate_pass_counters", "stock_save_requests"];   // 116: retry keys, no app grant (in the database backup)

// 2026-12-11 (fix/backup-residuals, audit 11-7) — offline (localStorage) mode:
// "Backup Now" saved only the first 11 erp_* keys and left out the Machine
// Tracker workflow history kept on this device (hand-overs, pending items,
// checklists, ratings, photos list, signatures) and the archived items.
// These are the extra DATA keys the stores write in local mode. Never added:
// sessions (erp_session, erp_supabase_session) and erp_users (local logins).
export const LOCAL_BACKUP_EXTRA_KEYS = [
  "erp_handovers", "erp_pending_handover_items", "erp_checklist_templates", "erp_checklist_responses",
  "erp_dept_ratings", "erp_attachments", "erp_items_archived", "erp_roles",
];
// Per-employee signatures are saved one key each (erp_signature_<id>).
const LOCAL_BACKUP_PREFIXES = ["erp_signature_"];
const LOCAL_BACKUP_NEVER = new Set(["erp_session", "erp_supabase_session", "erp_users"]);

/** Extra localStorage keys for the offline "Backup Now" file, beyond `base`
 *  (the original 11). Pure except for reading key names from `storage`. */
export function extraLocalBackupKeys(storage, base = []) {
  const have = new Set(base);
  const out = [];
  const push = (k) => { if (k && !have.has(k) && !LOCAL_BACKUP_NEVER.has(k)) { have.add(k); out.push(k); } };
  LOCAL_BACKUP_EXTRA_KEYS.forEach(push);
  try {
    const n = storage && typeof storage.length === "number" ? storage.length : 0;
    const found = [];
    for (let i = 0; i < n; i += 1) {
      const k = storage.key(i);
      if (k && LOCAL_BACKUP_PREFIXES.some((p) => k.startsWith(p))) found.push(k);
    }
    found.sort().forEach(push);
  } catch { /* storage blocked: the fixed list is still saved */ }
  return out;
}

// Backup Now is open to every role that can open Settings (the Data & Backup
// tab is only reachable from the Settings page), as it was before #406. The
// owner restored this on 2026-12-07 (regression-hunt 13 #3). In Supabase mode
// the rows read are still limited by each table's RLS, and every attempt is
// still written to the audit log. Only a signed-in user may run it.
export function canBackupData(user) {
  return !!user;
}

const errText = (e) => String(e?.message || e?.details || e || "read failed");

// Read one table, all rows, ordered by its primary key. { rows } or { error }.
// fetchAllRows stops quietly at its safety cap (MAX_PAGES × PAGE_SIZE rows);
// for a backup that would be a silent partial file, so hitting the cap is an error.
export async function readTable(client, { table, id = "id", label }, opts = {}) {
  const pageSize = opts.pageSize || PAGE_SIZE;
  const maxPages = opts.maxPages || MAX_PAGES;
  let pages = 0;
  let lastLen = 0;
  const makeQuery = () => {
    pages += 1;
    const q = client.from(table).select("*").order(id, { ascending: true });
    const range = q.range.bind(q);
    q.range = (a, z) => Promise.resolve(range(a, z)).then((res) => {
      lastLen = Array.isArray(res?.data) ? res.data.length : 0;
      return res;
    });
    return q;
  };
  try {
    const { data, error } = await fetchAllRows(makeQuery, { key: id, tag: `backup:${table}`, ...opts, pageSize, maxPages });
    if (error) return { error: errText(error) };
    if (pages >= maxPages && lastLen >= pageSize) {
      return { error: `more than ${(pageSize * maxPages).toLocaleString("en-IN")} rows in ${label || table} — the backup stopped at the safety limit` };
    }
    return { rows: data || [] };
  } catch (e) {
    return { error: errText(e) };
  }
}

// Org settings through get_org_settings() (secret keys stripped — they must
// not land in a downloaded file).
export async function readSettings(client) {
  try {
    const { data, error } = await client.rpc("get_org_settings");
    if (error) return { error: errText(error) };
    return { rows: data ?? null };
  } catch (e) {
    return { error: errText(e) };
  }
}

// Every table, one after another. onProgress({ done, total, label }).
// Resolves { ok: true, backup } or { ok: false, failed: [{ label, error }] }.
export async function collectSupabaseBackup(client, { onProgress, fetchOpts } = {}) {
  if (!client) return { ok: false, failed: [{ label: "Database", error: "not connected" }] };
  const steps = [...BACKUP_TABLES, { key: "erp_settings", label: "Settings", settings: true }];
  const data = {};
  const failed = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    onProgress?.({ done: i, total: steps.length, label: s.label });
    const r = s.settings ? await readSettings(client) : await readTable(client, s, fetchOpts);
    if (r.error) failed.push({ label: s.label, error: r.error });
    else data[s.key] = r.rows;
  }
  onProgress?.({ done: steps.length, total: steps.length, label: "" });
  if (failed.length) return { ok: false, failed };
  const counts = Object.fromEntries(BACKUP_TABLES.map((t) => [t.key, (data[t.key] || []).length]));
  return {
    ok: true,
    backup: { exportedAt: new Date().toISOString(), version: "2.0", source: "supabase", counts, data },
  };
}

// Items for the Excel export, read fresh (active items only, like Item Master).
export async function readActiveItems(client, opts = {}) {
  const r = await readTable(client, { table: "items" }, opts);
  if (r.error) return r;
  return { rows: r.rows.filter((row) => row.is_active !== false) };
}

// DB item rows → the same CSV rows the local export writes.
export function itemRowsToCsvRows(rows) {
  return (rows || []).map((r) => {
    const stock = Number(r.stock) || 0;
    const min = Number(r.min_stock) || 0;
    return [r.category || "", r.code || "", r.name || "", stock, min, r.unit || "", recomputeStatus(stock, min), Number(r.last_purchase_rate) || 0, r.location || ""];
  });
}

export function failureText(failed) {
  const list = failed || [];
  const names = list.map((f) => f.label).join(", ");
  const capped = list.filter((f) => /safety limit/.test(f.error || ""));
  if (capped.length) {
    return `Backup stopped: ${capped.map((f) => f.label).join(", ")} has too many rows for one file (${capped[0].error}). Nothing was downloaded — ask the developer.`;
  }
  return `Could not read: ${names}. Nothing was downloaded — check the internet and try again.`;
}
