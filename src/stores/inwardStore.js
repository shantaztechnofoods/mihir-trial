// Inward Log store — public.inward_log (append-only)
import { isSupabaseEnabled } from "../config/env.js";
import { getSupabase } from "../supabase/client.js";
import { fetchAllRows, readLocalJson, markStaleList } from "../utils/fetchAll.js";
import { localIsoDate } from "./localDate.js";
import { sameId } from "../utils/sameId.js";
import { scheduleCacheWrite, dropCacheWrite } from "../utils/idleCache.js";

const LOCAL_KEY = "erp_inward";

function toRow(e) {
  return {
    event_date: e.date ? toIsoDate(e.date) : localIsoDate(),
    vendor:    e.vendor || null,
    item_code: e.code,
    item_name: e.item || e.name,
    unit:      e.unit || null,
    qty:       Number(e.qty) || 0,
    from_po:   e.fromPO || null,
    notes:     e.notes || null,
  };
}
function fromRow(r) {
  return {
    id:     r.id,
    date:   r.event_date,
    vendor: r.vendor || "",
    item:   r.item_name,
    code:   r.item_code,
    unit:   r.unit || "",
    qty:    Number(r.qty) || 0,
    fromPO: r.from_po || "",
    notes:  r.notes || "",
    createdAt: r.created_at || "",
  };
}
function toIsoDate(s) {
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s); if (isNaN(d.getTime())) return null;
  return localIsoDate(d);
}

function getLocal() { return readLocalJson(LOCAL_KEY, []); }
function setLocal(a) { dropCacheWrite(LOCAL_KEY); try { localStorage.setItem(LOCAL_KEY, JSON.stringify(a)); } catch {} }

export async function fetchInward() {
  const mode = isSupabaseEnabled() ? "SUPABASE" : "LOCAL";
  console.info("[inward:load] start", { mode });
  if (!isSupabaseEnabled()) return getLocal();
  const c = getSupabase(); if (!c) return getLocal();
  const { data, error } = await fetchAllRows(() => c.from("inward_log").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }), { tag: "inward:load" });
  if (error) { console.error("[inward:load] failed", error); return markStaleList(getLocal()); }
  const out = (data || []).map(fromRow);
  scheduleCacheWrite(LOCAL_KEY, out);   // 2026-12-17 (scale): cache written when idle
  console.info("[inward:load] supabase ok", { count: out.length });
  return out;
}

export async function createInward(entry) {
  console.info("[inward:create] start", { code: entry.code, qty: entry.qty });
  if (!isSupabaseEnabled()) { setLocal([entry, ...getLocal()]); return { success: true, entry }; }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  const { data, error } = await c.from("inward_log").insert(toRow(entry)).select().single();
  if (error) { console.error("[inward:create] failed", error); return { success: false, error: error.message }; }
  console.info("[inward:create] ok");
  return { success: true, entry: fromRow(data) };
}

// 2026-12-17 (data-safety hunt #4) — duplicate-safe retry for a manual inward row (the stock has
// already moved, this row is the only record of where it came from). latestInwardId() is read once
// before the first try; a retry first looks for a row with the same fields and a HIGHER id (written
// by an earlier try whose answer was lost) and adopts it instead of inserting a second one.
// Ids are a bigserial, so "id > before" needs no clock. { success, id } / { success, found }.
export async function latestInwardId() {
  if (!isSupabaseEnabled()) return { success: true, id: 0 };
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  const { data, error } = await c.from("inward_log").select("id").order("id", { ascending: false }).limit(1);
  if (error) return { success: false, error: error.message };
  return { success: true, id: Array.isArray(data) && data.length ? Number(data[0].id) || 0 : 0 };
}

export async function findInwardRowAfter(entry, afterId) {
  if (!isSupabaseEnabled()) {
    const hit = getLocal().find((e) => e === entry || (e.id != null && sameId(e.id, entry?.id)));
    return { success: true, found: hit || null };
  }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  const row = toRow(entry || {});
  let q = c.from("inward_log").select("*").gt("id", Number(afterId) || 0).eq("item_code", row.item_code).eq("qty", row.qty);
  for (const col of ["event_date", "vendor", "item_name", "unit", "from_po", "notes"]) q = row[col] == null ? q.is(col, null) : q.eq(col, row[col]);
  const { data, error } = await q.order("id", { ascending: true }).limit(1);
  if (error) return { success: false, error: error.message };
  return { success: true, found: Array.isArray(data) && data.length ? fromRow(data[0]) : null };
}

export async function bulkCreateInward(entries) {
  console.info("[inward:bulkCreate] start", { count: entries.length });
  if (!isSupabaseEnabled()) { setLocal([...entries, ...getLocal()]); return { success: true }; }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  const rows = entries.map(toRow);
  const { error } = await c.from("inward_log").insert(rows);
  if (error) { console.error("[inward:bulkCreate] failed", error); return { success: false, error: error.message }; }
  console.info("[inward:bulkCreate] ok");
  return { success: true };
}

export async function deleteInwardByPO(poId) {
  console.info("[inward:deleteByPO] start", { poId });
  if (!isSupabaseEnabled()) { setLocal(getLocal().filter((e) => e.fromPO !== poId)); return { success: true }; }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  // NO zero-row check here, deliberately. This is a PO-delete cascade keyed on
  // from_po, not on a row id: it legitimately deletes MANY rows, and ZERO when
  // the PO was never received against — which is the common case for a PO
  // being deleted. Making that an error would report a failure on most PO
  // deletions.
  const { error } = await c.from("inward_log").delete().eq("from_po", poId);
  if (error) { console.error("[inward:deleteByPO] failed", error); return { success: false, error: error.message }; }
  console.info("[inward:deleteByPO] ok");
  return { success: true };
}

// 2026-12-21 (migration 116) — the same row mapping, for the atomic save (stores/atomicStockStore.js).
export { toRow as inwardToRow, fromRow as inwardFromRow };
