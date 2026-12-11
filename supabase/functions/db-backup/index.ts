// db-backup — daily database backup INSIDE Supabase (2026-12-11). No owner-typed secret.
//
// Called once a day by pg_cron (migration 093: cron job "shantaz-db-backup-daily" →
// public.db_backup_kick() → pg_net POST here with header x-backup-token). It:
//   1. reads EVERY public table (except backup_secrets) and the list of stored files,
//      with this project's own auto-injected SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
//      (so it can only ever back up the project it runs in — Trial backs up Trial,
//      Live backs up Live; there is no URL to get wrong),
//   2. writes a dated ZIP + manifest (rows and sha256 per table) into the PRIVATE
//      bucket erp-db-backups, keeps the newest 30 copies, deletes older ones,
//   3. records the run in public.db_backup_runs (ok / failed) — the app's bell shows
//      Super Admin a red alert when no ok run exists in the last 26 hours.
// Read-only on ERP data. Writes only: bucket erp-db-backups, db_backup_runs,
// backup_secrets key db_backup_function_url.
//
// Deploy with JWT verification OFF (pg_cron sends no user JWT):
//   supabase functions deploy db-backup --no-verify-jwt
// Auth: header x-backup-token = backup_secrets.db_backup_cron_token (made by migration
// 093, never leaves the database), or Authorization: Bearer <service-role key>.
// Format + helpers: ../_shared/dbBackupCore.js (shared with the restore tool + tests).
import {
  DB_BACKUP_BUCKET, KEEP_COPIES, dumpProject, pruneList, refFromUrl, utf8,
} from "../_shared/dbBackupCore.js";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "");
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

const hdr = (extra: Record<string, string> = {}) => ({
  apikey: SERVICE_KEY, ...(SERVICE_KEY.startsWith("sb_") ? {} : { Authorization: `Bearer ${SERVICE_KEY}` }), ...extra,
});
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SUPABASE_URL}${path}`, { ...init, headers: hdr((init.headers as Record<string, string>) || {}) });
  if (!r.ok) throw new Error(`${init.method || "GET"} ${path.split("?")[0]} → ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r;
}

async function getSecret(key: string): Promise<string | null> {
  const r = await rest(`/rest/v1/backup_secrets?select=value&key=eq.${encodeURIComponent(key)}`);
  const rows = await r.json();
  return rows?.[0]?.value ?? null;
}

function sameText(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

async function authorised(req: Request) {
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (bearer && sameText(bearer, SERVICE_KEY)) return "service";
  const token = req.headers.get("x-backup-token") || "";
  if (token) {
    const expected = await getSecret("db_backup_cron_token");
    if (expected && sameText(token, expected)) return "cron";
  }
  return null;
}

async function runBackup(source: string) {
  const started = new Date();
  const ins = await rest("/rest/v1/db_backup_runs", {
    method: "POST", headers: { "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ source, status: "running", started_at: started.toISOString() }),
  });
  const runId = (await ins.json())[0].id;
  const finish = (patch: Record<string, unknown>) =>
    rest(`/rest/v1/db_backup_runs?id=eq.${runId}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ finished_at: new Date().toISOString(), ...patch }),
    });
  try {
    const { zip, manifest, name } = await dumpProject({ url: SUPABASE_URL, key: SERVICE_KEY, source, now: started });
    const up = (path: string, body: Uint8Array, type: string) =>
      rest(`/storage/v1/object/${DB_BACKUP_BUCKET}/${path}`, { method: "POST", headers: { "Content-Type": type, "x-upsert": "true" }, body: new Blob([body as BlobPart]) });
    await up(name, zip, "application/zip");
    await up(name.replace(/\.zip$/, ".manifest.json"), utf8(JSON.stringify(manifest, null, 1)), "application/json");
    // keep the newest KEEP_COPIES
    const list = await (await rest(`/storage/v1/object/list/${DB_BACKUP_BUCKET}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefix: "", limit: 1000, sortBy: { column: "name", order: "asc" } }),
    })).json();
    const old = pruneList((list || []).filter((o: { id: unknown }) => o.id).map((o: { name: string }) => o.name), KEEP_COPIES);
    if (old.length) {
      await rest(`/storage/v1/object/${DB_BACKUP_BUCKET}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: old }) });
    }
    // pruned = number of backup ZIPs deleted (an integer; each ZIP's .manifest.json goes with it)
    const prunedZips = old.filter((n: string) => n.endsWith(".zip")).length;
    await finish({ status: "ok", file_path: name, bytes: zip.length, tables: manifest.table_count, rows: manifest.row_count, storage_objects: manifest.storage.objects, pruned: prunedZips });
    console.log("db-backup ok", name, zip.length, "bytes", manifest.table_count, "tables", manifest.row_count, "rows");
  } catch (e) {
    const msg = String((e as Error)?.message || e).slice(0, 1000);
    console.error("db-backup failed", msg);
    await finish({ status: "failed", error: msg }).catch(() => {});
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "POST only" });
  if (!SUPABASE_URL || !SERVICE_KEY) return json(500, { error: "function environment incomplete" });
  const who = await authorised(req).catch(() => null);
  if (!who) return json(401, { error: "not allowed" });
  // Remember this function's public URL so pg_cron can call it (only a real project URL).
  if (refFromUrl(SUPABASE_URL)) {
    await rest("/rest/v1/backup_secrets?on_conflict=key", {
      method: "POST", headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({ key: "db_backup_function_url", value: `${SUPABASE_URL}/functions/v1/db-backup`, updated_at: new Date().toISOString() }),
    }).catch(() => {});
  }
  const job = runBackup(who === "cron" ? "cron" : "manual");
  // Answer at once (pg_net gives up after a few seconds); the backup keeps running.
  if (typeof EdgeRuntime !== "undefined" && EdgeRuntime?.waitUntil) {
    EdgeRuntime.waitUntil(job);
    return json(202, { started: true });
  }
  await job;
  return json(200, { done: true });
});
