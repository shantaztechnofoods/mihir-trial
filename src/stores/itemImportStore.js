// SHANTAZ ERP — Item Master sheet import batches (migration 122, owner 2027-01-01 15:16–15:37).
// Supabase: rows are staged in chunks (item_import_stage, retry-safe) and applied in ONE transaction
// (item_import_commit) — never half-applied; undo in one transaction (item_import_undo, 24 hours).
// Local mode (VITE_USE_SUPABASE=false): the batch (with previous values) is kept in localStorage so the
// same Undo works offline; the caller applies the item changes to its own state.
import { isSupabaseEnabled } from "../config/env.js";
import { getSupabase } from "../supabase/client.js";
import { readLocalJson } from "../utils/fetchAll.js";
import { sameId } from "../utils/sameId.js";

const STAGE_CHUNK = 2000;   // item_import_stage takes at most 2000 rows per call
const chunk = (list, size) => { const out = []; for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size)); return out; };
const LOCAL_BATCHES_KEY = "erp_item_import_batches";
const TEMPLATES_KEY = "erp_item_export_templates";

const rpc = async (fn, args) => {
  const c = getSupabase();
  if (!c) return { success: false, error: "no database connection" };
  try {
    const { data, error } = await c.rpc(fn, args);
    if (error) return { success: false, error: error.message || String(error), code: error.code };
    return { success: true, data };
  } catch (e) { return { success: false, error: (e && e.message) || String(e) }; }
};

export function newBatchId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => { const r = (Math.random() * 16) | 0; return (ch === "x" ? r : (r & 0x3) | 0x8).toString(16); });
}

// Stage every chunk (each retried once), then commit. onProgress(done, total).
export async function commitItemImport(batchId, meta, rpcRows, onProgress = () => {}) {
  if (!isSupabaseEnabled()) return { success: false, error: "database mode is off" };
  const parts = chunk(rpcRows, STAGE_CHUNK);
  let done = 0;
  for (const part of parts) {
    let res = await rpc("item_import_stage", { p_batch_id: batchId, p_meta: meta, p_rows: part });
    if (!res.success && !res.code) res = await rpc("item_import_stage", { p_batch_id: batchId, p_meta: meta, p_rows: part });
    if (!res.success) return { success: false, error: `Nothing was applied — could not send the rows (${res.error})` };
    done += part.length; onProgress(done, rpcRows.length);
  }
  let res = await rpc("item_import_commit", { p_batch_id: batchId });
  if (!res.success && !res.code) res = await rpc("item_import_commit", { p_batch_id: batchId });   // idempotent: an applied batch answers {already:true}
  if (!res.success) return { success: false, error: res.error, stale: /STALE/.test(res.error || ""), code: res.code };
  return { success: true, ...(res.data || {}) };
}

export async function undoItemImport(batchId) {
  if (!isSupabaseEnabled()) return { success: false, error: "database mode is off" };
  const res = await rpc("item_import_undo", { p_batch_id: batchId });
  if (!res.success) return { success: false, error: res.error, changed: /CHANGED/.test(res.error || "") };
  return { success: true, ...(res.data || {}) };
}

// Recent imports (Supabase: RLS lets only Super Admin / Admin read them; local: this browser).
export async function listItemImports(limit = 10) {
  if (!isSupabaseEnabled()) return listLocalBatches().slice(0, limit);
  const c = getSupabase();
  if (!c) return [];
  const { data, error } = await c.from("item_import_batches").select("id, created_by_name, created_at, file_name, status, created_count, updated_count, stock_count, applied_at, undone_at")
    .order("created_at", { ascending: false }).limit(limit);
  if (error) { console.warn("[item-import] list failed", error.message); return []; }
  return (data || []).filter((b) => b.status !== "staged").map((b) => ({
    id: b.id, user: b.created_by_name || "", fileName: b.file_name || "", status: b.status, appliedAt: b.applied_at, undoneAt: b.undone_at,
    counts: { created: b.created_count, updated: b.updated_count, stock: b.stock_count },
  }));
}

// ── local mode ──
export function listLocalBatches() {
  const v = readLocalJson(LOCAL_BATCHES_KEY, []);
  return Array.isArray(v) ? v : [];
}
export function saveLocalBatch(batch) {
  const list = [batch, ...listLocalBatches().filter((b) => !sameId(b.id, batch.id))].slice(0, 20);
  try { localStorage.setItem(LOCAL_BATCHES_KEY, JSON.stringify(list)); } catch (e) { console.warn("[item-import] local batch not saved", e); return false; }
  return true;
}
export function getLocalBatch(id) { return listLocalBatches().find((b) => sameId(b.id, id)) || null; }
export function markLocalBatchUndone(id, at = new Date().toISOString()) {
  const b = getLocalBatch(id); if (!b) return false;
  return saveLocalBatch({ ...b, status: "undone", undoneAt: at });
}

// ── saved export templates (this browser) ──
export function listExportTemplates() {
  const v = readLocalJson(TEMPLATES_KEY, []);
  return Array.isArray(v) ? v.filter((t) => t && t.name && Array.isArray(t.keys)) : [];
}
export function saveExportTemplate(name, keys, withData = true) {
  const n = String(name || "").trim().slice(0, 60);
  if (!n) return listExportTemplates();
  const list = [{ name: n, keys, withData }, ...listExportTemplates().filter((t) => t.name.toLowerCase() !== n.toLowerCase())].slice(0, 30);
  try { localStorage.setItem(TEMPLATES_KEY, JSON.stringify(list)); } catch {}
  return list;
}
export function removeExportTemplate(name) {
  const list = listExportTemplates().filter((t) => t.name !== name);
  try { localStorage.setItem(TEMPLATES_KEY, JSON.stringify(list)); } catch {}
  return list;
}
