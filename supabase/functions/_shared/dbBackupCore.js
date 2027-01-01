// SHANTAZ ERP — database backup core (2026-12-11).
//
// ONE pure module shared by:
//   * the Supabase Edge Function  supabase/functions/db-backup   (Deno, daily via pg_cron)
//   * the GitHub off-site job     scripts/db-backup/offsite.mjs  (Node, .github/workflows/db-backup.yml)
//   * the restore tool            scripts/restore-from-backup.mjs (Node)
//   * the unit tests              tests/dbBackup.test.mjs
// Only web-standard APIs (fetch, crypto.subtle, CompressionStream, TextEncoder) —
// no node:* and no npm imports, so Deno and Node load the same file.
//
// READ-ONLY on ERP data: dumpProject() only GETs tables and LISTs storage.
// The backup ZIP holds:
//   manifest.json            format, project ref, time, per-table { rows, sha256, file, pk }
//   tables/<table>.json      every row of every public table (JSON array, exact column names)
//   storage/objects.json     list of every stored file (bucket, path, size, type, updated)
//   README.txt               what this is and how to restore it (docs/BACKUP-RESTORE.md)

export const FORMAT = "shantaz-erp-db-backup";
export const FORMAT_VERSION = 1;
export const DB_BACKUP_BUCKET = "erp-db-backups";
export const KEEP_COPIES = 30;
export const STALE_HOURS = 26;
export const PAGE_SIZE = 1000;

// The two known ERP instances. A backup or restore NEVER crosses them by accident:
// checkTarget() refuses a Supabase URL that does not belong to the instance, and a
// repo that does not belong to it.
export const INSTANCES = Object.freeze({
  trial: Object.freeze({ ref: "kneklzurkwayfpawtdvf", repo: "shantaztechnofoods/mihir-trial" }),
  live: Object.freeze({ ref: "nwjlbrwqwdmrijnqeojy", repo: "mihirshantaz-afk/erp-live" }),
});
export const LIVE_REF = INSTANCES.live.ref;

// Never in a backup file, each with the reason recorded in the manifest:
//   backup_secrets      Google Drive refresh token + the cron token
//   sheet_sync_clients  Google Sheet mirror pairing-key hashes (migration 085) — credentials;
//                       also left out of the app's Backup Now (BACKUP_EXCLUDED_TABLES). After a
//                       restore the Sheet client is simply paired again.
export const SKIP_REASONS = Object.freeze({ backup_secrets: "secrets", sheet_sync_clients: "pairing-key hashes" });
export const SKIP_TABLES = Object.freeze(Object.keys(SKIP_REASONS));
// Buckets that hold backups themselves (copying them would grow every backup).
export const SKIP_BUCKETS = Object.freeze(["erp-backups", DB_BACKUP_BUCKET]);

// Every public table the migrations create (minus SKIP_TABLES). The dump FAILS when one
// of these is not readable, so a table can never silently drop out of the backup.
// tests/dbBackup.test.mjs re-derives this list from supabase/migrations and fails when a
// new migration adds a table that is not listed here.
export const EXPECTED_TABLES = Object.freeze([
  "audit_log", "backup_files", "backup_runs", "bom_definitions", "checklist_responses",
  "checklist_templates", "db_backup_runs", "department_ratings", "employee_signatures", "follow_ups",
  "handover_events", "inward_log", "item_history", "items", "machine_attachments", "machine_log",
  "outward_log", "pending_handover_items", "pending_item_fits", "pending_item_receipts", "pending_log",
  "pending_receipt_requests", "mt_emergency_imports",
  "machine_dispatches", "gate_pass_counters",   // 114 (owner 2026-12-18 11:18): dispatch records + gate pass numbers
  "stock_save_requests",   // 116 (owner 2026-12-21 18:36): retry keys of atomic Inward / BOM issue / Pending fulfil
  "item_import_batches", "item_import_batch_rows",   // 122 (owner 2027-01-01 15:37): Item Master sheet imports + previous values (undo)
  "purchase_orders", "roles", "settings", "stock_movements", "users", "vendors",
]);

// Backed up when present, not required: db_backup_runs is created by migration 095, so a
// project where 095 is not applied yet (e.g. ERP LIVE before promotion) still backs up.
// mt_emergency_imports (100): which Google Sheet emergency lines were already imported.
// machine_dispatches / gate_pass_counters (114): optional until 114 is applied (Live before promotion).
// stock_save_requests (116): optional until 116 is applied.
// item_import_batches / item_import_batch_rows (122): optional until 122 is applied.
export const OPTIONAL_TABLES = Object.freeze(["db_backup_runs", "mt_emergency_imports", "machine_dispatches", "gate_pass_counters", "stock_save_requests", "item_import_batches", "item_import_batch_rows"]);
const isRequired = (t) => !OPTIONAL_TABLES.includes(t);

// Parents before children, for a restore (rows reference these by id).
export const RESTORE_FIRST = Object.freeze([
  "roles", "users", "items", "vendors", "bom_definitions", "checklist_templates", "purchase_orders",
  "inward_log", "outward_log", "pending_log", "stock_movements", "item_history", "machine_log",
  "handover_events", "pending_handover_items", "pending_item_receipts", "pending_item_fits",
  "checklist_responses", "department_ratings", "machine_attachments", "employee_signatures", "follow_ups",
]);
export const RESTORE_LAST = Object.freeze(["audit_log"]);

export function restoreOrder(names) {
  const set = new Set(names);
  const first = RESTORE_FIRST.filter((t) => set.has(t));
  const last = RESTORE_LAST.filter((t) => set.has(t));
  const mid = [...set].filter((t) => !first.includes(t) && !last.includes(t)).sort();
  return [...first, ...mid, ...last];
}

// ── instance safety ─────────────────────────────────────────────────────────
export function refFromUrl(url) {
  const m = /^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(String(url || "").trim());
  return m ? m[1] : null;
}

/**
 * Refuses unless every setting is present and they all point at the SAME instance.
 * { instance, url, repo, hasKey } → { ok, errors[], ref }
 */
export function checkTarget({ instance, url, repo, hasKey } = {}) {
  const errors = [];
  const inst = String(instance || "").trim().toLowerCase();
  if (!inst) errors.push("variable BACKUP_INSTANCE is not set (trial or live)");
  else if (!INSTANCES[inst]) errors.push(`variable BACKUP_INSTANCE must be "trial" or "live", not "${instance}"`);
  if (!String(url || "").trim()) errors.push("variable SUPABASE_URL is not set");
  if (!hasKey) errors.push("secret SUPABASE_SERVICE_ROLE_KEY is not set");
  const ref = refFromUrl(url);
  if (String(url || "").trim() && !ref) errors.push(`SUPABASE_URL must look like https://<project-ref>.supabase.co, not "${url}"`);
  if (INSTANCES[inst] && ref && ref !== INSTANCES[inst].ref) {
    errors.push(`SUPABASE_URL belongs to project ${ref}, but BACKUP_INSTANCE=${inst} is project ${INSTANCES[inst].ref} — refusing to back up the wrong ERP`);
  }
  if (INSTANCES[inst] && repo && repo !== INSTANCES[inst].repo) {
    errors.push(`this repository is ${repo}, but BACKUP_INSTANCE=${inst} belongs to ${INSTANCES[inst].repo} — refusing`);
  }
  return { ok: errors.length === 0, errors, ref };
}

// ── migrations → table list (used by the test that keeps EXPECTED_TABLES honest) ──
export function parseMigrationTables(files) {
  // files: [{ name, sql }] — rollback files are ignored; statements applied in order.
  const tables = new Set();
  const sorted = [...files].filter((f) => !/rollback/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name));
  const re = /\b(create|drop)\s+(?:unlogged\s+)?table\s+(?:if\s+(?:not\s+)?exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?\s*(\(|;|cascade|$)/gim;
  for (const f of sorted) {
    const sql = f.sql.replace(/--[^\n]*/g, "");
    for (const m of sql.matchAll(re)) {
      const name = m[2].toLowerCase();
      if (m[1].toLowerCase() === "create") tables.add(name); else tables.delete(name);
    }
  }
  return [...tables].sort();
}

// ── secrets in settings ─────────────────────────────────────────────────────
// Same rule as the Drive backup (scripts/drive-backup/lib.mjs): WhatsApp / AI keys
// inside settings.value are replaced, everything else is kept.
const SECRET_KEY = /(api.?key|token|secret|password|passwd|credential|^(wa|gemini|anthropic|openai|google|github|sentry).*key$)/i;
const isSecretKey = (k, v) => SECRET_KEY.test(k) || (/[a-z]Key$/.test(k) && typeof v === "string" && v.length >= 16);
export const HIDDEN = "•••• hidden in backup";
export function redact(value, depth = 0) {
  if (depth > 20 || value == null) return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (typeof value === "object") {
    const o = {};
    for (const [k, v] of Object.entries(value)) {
      o[k] = isSecretKey(k, v) && v != null && v !== "" && typeof v !== "boolean" ? HIDDEN : redact(v, depth + 1);
    }
    return o;
  }
  return value;
}
export const redactRows = (table, rows) => (table === "settings" ? rows.map((r) => ({ ...r, value: redact(r.value) })) : rows);

// ── bytes helpers ───────────────────────────────────────────────────────────
const enc = new TextEncoder();
const dec = new TextDecoder();
export const utf8 = (s) => enc.encode(s);
export const fromUtf8 = (b) => dec.decode(b);

export async function sha256Hex(bytes) {
  const d = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function viaStream(bytes, stream) {
  const out = await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer();
  return new Uint8Array(out);
}
const deflateRaw = (b) => viaStream(b, new CompressionStream("deflate-raw"));
const inflateRaw = (b) => viaStream(b, new DecompressionStream("deflate-raw"));

// ── ZIP (standard PKZIP; stored or deflated; no ZIP64 → max 4 GB) ───────────
function dosTime(d) {
  const t = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2);
  const day = ((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
  return [t & 0xffff, day & 0xffff];
}

/** entries: [{ name, data: Uint8Array }] → Uint8Array (ZIP). */
export async function zipWrite(entries, { date = new Date(), compress = true } = {}) {
  const [time, day] = dosTime(date);
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = utf8(e.name);
    const raw = e.data;
    const crc = crc32(raw);
    let method = 0;
    let body = raw;
    if (compress && raw.length > 64) {
      const z = await deflateRaw(raw);
      if (z.length < raw.length) { method = 8; body = z; }
    }
    if (offset + body.length > 0xfffffff0) throw new Error("backup ZIP larger than 4 GB is not supported");
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(8, method, true); lh.setUint16(10, time, true); lh.setUint16(12, day, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, body.length, true); lh.setUint32(22, raw.length, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    locals.push(new Uint8Array(lh.buffer), name, body);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, method, true); ch.setUint16(12, time, true); ch.setUint16(14, day, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, body.length, true); ch.setUint32(24, raw.length, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    centrals.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + body.length;
  }
  const cdSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const parts = [...locals, ...centrals, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((n, b) => n + b.length, 0));
  let p = 0;
  for (const b of parts) { out.set(b, p); p += b.length; }
  return out;
}

/** Uint8Array (ZIP) → Map(name → Uint8Array). Throws on a damaged file (CRC checked). */
export async function zipRead(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("not a ZIP file (no end-of-central-directory record)");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("damaged ZIP central directory");
    const method = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true);
    const xlen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = fromUtf8(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (dv.getUint32(lho, true) !== 0x04034b50) throw new Error(`damaged ZIP entry ${name}`);
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    const body = u8.subarray(start, start + csize);
    let data;
    if (method === 0) data = body.slice();
    else if (method === 8) data = await inflateRaw(body);
    else throw new Error(`ZIP entry ${name}: compression method ${method} not supported`);
    if (crc32(data) !== crc) throw new Error(`ZIP entry ${name}: CRC mismatch (file is damaged)`);
    if (!name.endsWith("/")) out.set(name, data);
  }
  return out;
}

// ── build / verify a backup ZIP ─────────────────────────────────────────────
export function backupFileName(ref, date = new Date()) {
  const iso = date.toISOString();
  return `shantaz-erp-db-${ref || "unknown"}-${iso.slice(0, 10).replace(/-/g, "")}-${iso.slice(11, 16).replace(":", "")}Z.zip`;
}

const README = `SHANTAZ ERP — database backup
manifest.json         what is inside: project, time, rows and sha256 per table
tables/<table>.json   every row of every public table (exact column names)
storage/objects.json  list of every stored file (photos, videos, voice notes, PDFs)
Secret keys in settings are hidden ("${HIDDEN}"); logins (auth.users) are not in a backup.
Check it:   node scripts/restore-from-backup.mjs <this file>          (dry run, changes nothing)
Restore:    see docs/BACKUP-RESTORE.md (never straight into Live)
`;

/**
 * tables: { name: { rows: [...], pk: [..] } }, storageObjects: [...], meta: { ref, instance, source, createdAt, skipped }
 * → { zip: Uint8Array, manifest, name }
 */
export async function buildBackupZip({ tables, storageObjects = [], meta = {} }) {
  const createdAt = meta.createdAt ? new Date(meta.createdAt) : new Date();
  const entries = [];
  const mt = {};
  for (const name of Object.keys(tables).sort()) {
    const data = utf8(JSON.stringify(tables[name].rows));
    const file = `tables/${name}.json`;
    entries.push({ name: file, data });
    mt[name] = { rows: tables[name].rows.length, sha256: await sha256Hex(data), file, pk: tables[name].pk || [] };
  }
  const sdata = utf8(JSON.stringify(storageObjects));
  entries.push({ name: "storage/objects.json", data: sdata });
  const manifest = {
    format: FORMAT, version: FORMAT_VERSION,
    created_at: createdAt.toISOString(),
    project_ref: meta.ref || null,
    instance: meta.instance || null,
    source: meta.source || null,
    tables: mt,
    table_count: Object.keys(mt).length,
    row_count: Object.values(mt).reduce((n, t) => n + t.rows, 0),
    storage: { file: "storage/objects.json", objects: storageObjects.length, bytes: storageObjects.reduce((n, o) => n + (Number(o.size) || 0), 0), sha256: await sha256Hex(sdata) },
    skipped: meta.skipped || [],
    redacted: ["settings: secret keys hidden"],
    not_included: ["auth.users (logins / passwords)", "storage file contents (see the -media ZIP of the GitHub copy)", ...SKIP_TABLES.map((t) => `${t} (${SKIP_REASONS[t]})`)],
    restore_order: restoreOrder(Object.keys(mt)),
  };
  entries.unshift({ name: "manifest.json", data: utf8(JSON.stringify(manifest, null, 1)) });
  entries.push({ name: "README.txt", data: utf8(README) });
  const zip = await zipWrite(entries, { date: createdAt });
  return { zip, manifest, name: backupFileName(meta.ref, createdAt) };
}

/** Checks a backup ZIP end to end. → { ok, errors[], manifest, counts, files } (never throws). */
export async function verifyBackupZip(bytes) {
  const errors = [];
  let files;
  try { files = await zipRead(bytes); } catch (e) { return { ok: false, errors: [String(e.message || e)], manifest: null, counts: {} }; }
  let manifest = null;
  try { manifest = JSON.parse(fromUtf8(files.get("manifest.json") || utf8(""))); } catch { /* below */ }
  if (!manifest || manifest.format !== FORMAT) return { ok: false, errors: ["manifest.json missing or not a SHANTAZ ERP database backup"], manifest: null, counts: {} };
  const counts = {};
  for (const [name, t] of Object.entries(manifest.tables || {})) {
    const data = files.get(t.file);
    if (!data) { errors.push(`${name}: file ${t.file} missing`); continue; }
    const sha = await sha256Hex(data);
    if (sha !== t.sha256) { errors.push(`${name}: sha256 mismatch (file changed or damaged)`); continue; }
    let rows;
    try { rows = JSON.parse(fromUtf8(data)); } catch { errors.push(`${name}: not valid JSON`); continue; }
    if (!Array.isArray(rows)) { errors.push(`${name}: not a list of rows`); continue; }
    if (rows.length !== t.rows) errors.push(`${name}: manifest says ${t.rows} rows, file has ${rows.length}`);
    counts[name] = rows.length;
  }
  for (const t of EXPECTED_TABLES.filter(isRequired)) if (!(t in (manifest.tables || {}))) errors.push(`${t}: expected table missing from this backup`);
  const s = files.get("storage/objects.json");
  if (!s) errors.push("storage/objects.json missing");
  else if (manifest.storage?.sha256 && (await sha256Hex(s)) !== manifest.storage.sha256) errors.push("storage/objects.json: sha256 mismatch");
  return { ok: errors.length === 0, errors, manifest, counts, files };
}

// ── read a live project (GET / LIST only) ───────────────────────────────────
export function tablesFromOpenApi(spec) {
  const defs = spec?.definitions || {};
  const tables = [];
  const skipped = [];
  for (const [name, def] of Object.entries(defs)) {
    if (SKIP_TABLES.includes(name)) { skipped.push(`${name} (${SKIP_REASONS[name]})`); continue; }
    if (name.startsWith("v_")) { skipped.push(`${name} (view)`); continue; }
    const pk = Object.entries(def.properties || {}).filter(([, p]) => /<pk\/>/.test(p?.description || "")).map(([c]) => c);
    tables.push({ name, pk, columns: Object.keys(def.properties || {}) });
  }
  tables.sort((a, b) => a.name.localeCompare(b.name));
  return { tables, skipped };
}

function headersFor(key, extra = {}) {
  return { apikey: key, ...(String(key).startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` }), ...extra };
}

async function getJson(fetchFn, url, key, extra) {
  const r = await fetchFn(url, { headers: headersFor(key, extra) });
  if (!r.ok) throw new Error(`GET ${url.replace(/\?.*/, "")} → ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r;
}

/** All rows of one table, ordered by its primary key, with an exact-count check. */
export async function dumpTable(fetchFn, base, key, { name, pk = [], columns = [] }) {
  const orderCols = pk.length ? pk : columns.includes("id") ? ["id"] : columns.slice(0, 1);
  const order = orderCols.length ? `&order=${orderCols.map((c) => `${encodeURIComponent(c)}.asc`).join(",")}` : "";
  const rows = [];
  let total = null;
  for (let from = 0; ; from += PAGE_SIZE) {
    const r = await getJson(fetchFn, `${base}/rest/v1/${encodeURIComponent(name)}?select=*${order}&offset=${from}&limit=${PAGE_SIZE}`, key,
      from === 0 ? { Prefer: "count=exact" } : {});
    if (from === 0) {
      const m = /\/(\d+)$/.exec(r.headers.get("content-range") || "");
      total = m ? Number(m[1]) : null;
    }
    const page = await r.json();
    if (!Array.isArray(page)) throw new Error(`${name}: unexpected answer`);
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  if (total != null && total !== rows.length) throw new Error(`${name}: read ${rows.length} rows but the table has ${total} — rows changed during the read or paging failed`);
  return rows;
}

async function listBucket(fetchFn, base, key, bucket, prefix = "") {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const r = await fetchFn(`${base}/storage/v1/object/list/${encodeURIComponent(bucket)}`, {
      method: "POST", headers: headersFor(key, { "Content-Type": "application/json" }),
      body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: "name", order: "asc" } }),
    });
    if (!r.ok) throw new Error(`list ${bucket}/${prefix} → ${r.status}`);
    const items = await r.json();
    for (const it of items) {
      const full = prefix ? `${prefix}/${it.name}` : it.name;
      if (it.id == null) out.push(...(await listBucket(fetchFn, base, key, bucket, full)));
      else out.push({ bucket, path: full, size: it.metadata?.size ?? null, mime: it.metadata?.mimetype || "", updated_at: it.updated_at || null });
    }
    if (items.length < 1000) break;
  }
  return out;
}

export async function listStorage(fetchFn, base, key) {
  const r = await getJson(fetchFn, `${base}/storage/v1/bucket`, key);
  const buckets = (await r.json()).map((b) => b.id).filter((id) => !SKIP_BUCKETS.includes(id)).sort();
  const all = [];
  for (const b of buckets) all.push(...(await listBucket(fetchFn, base, key, b)));
  return all;
}

/**
 * Read the whole project (tables + storage list) and build the backup ZIP.
 * { url, key, fetch, source, instance, log, now } → { zip, manifest, name }
 * Throws when an expected table is missing or a read fails — a partial backup is never "ok".
 */
export async function dumpProject({ url, key, fetch: fetchFn = fetch, source = "edge", instance = null, log = () => {}, now = new Date() }) {
  const base = String(url || "").replace(/\/$/, "");
  if (!base || !key) throw new Error("dumpProject: url and key are required");
  const spec = await (await getJson(fetchFn, `${base}/rest/v1/`, key, { Accept: "application/openapi+json" })).json();
  const { tables, skipped } = tablesFromOpenApi(spec);
  const have = new Set(tables.map((t) => t.name));
  const missing = EXPECTED_TABLES.filter((t) => isRequired(t) && !have.has(t));
  if (missing.length) throw new Error(`these tables are not readable with the service key, so the backup would be incomplete: ${missing.join(", ")}`);
  const out = {};
  for (const t of tables) {
    out[t.name] = { rows: redactRows(t.name, await dumpTable(fetchFn, base, key, t)), pk: t.pk };
    log(`read ${t.name}: ${out[t.name].rows.length}`);
  }
  const storageObjects = await listStorage(fetchFn, base, key);
  log(`storage objects: ${storageObjects.length}`);
  return buildBackupZip({ tables: out, storageObjects, meta: { ref: refFromUrl(base), instance, source, createdAt: now, skipped } });
}

/** Names in the bucket that fall outside the newest `keep` backups (zip + its manifest). */
export function pruneList(names, keep = KEEP_COPIES) {
  const zips = names.filter((n) => /^shantaz-erp-db-.+\.zip$/.test(n)).sort().reverse();
  const old = zips.slice(keep);
  return old.flatMap((z) => [z, z.replace(/\.zip$/, ".manifest.json")]).filter((n) => names.includes(n));
}

/** Newest backup ZIP name in a bucket listing, or null. Names sort by time. */
export const newestBackup = (names) => names.filter((n) => /^shantaz-erp-db-.+\.zip$/.test(n)).sort().pop() || null;

/** Time encoded in a backup file name. */
export function backupTimeFromName(name) {
  const m = /-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})Z\.zip$/.exec(name || "");
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null;
}
