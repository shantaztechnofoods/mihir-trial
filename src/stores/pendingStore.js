// Pending Log store — public.pending_log
import { isSupabaseEnabled } from "../config/env.js";
import { getSupabase } from "../supabase/client.js";
import { fetchAllRows, readLocalJson, markStaleList } from "../utils/fetchAll.js";
import { localIsoDate } from "./localDate.js";
import { sameId } from "../utils/sameId.js";
import { scheduleCacheWrite, dropCacheWrite } from "../utils/idleCache.js";

const LOCAL_KEY = "erp_pending";

function toRow(p) {
  return {
    issue_id:    p.issueId || null,
    bom_key:     p.bomKey   || null,
    bom_label:   p.bomLabel || null,
    code:        p.code,
    name:        p.name || null,
    category:    p.category || null,
    unit:        p.unit || null,
    pending_qty: Number(p.pendingQty) || 0,
    issue_qty:   Number(p.issueQty)   || 0,
    serial_no:   p.serialNo || null,
    event_date:  p.date ? toIsoDate(p.date) : localIsoDate(),
  };
}
function fromRow(r) {
  return {
    id:         r.id,
    issueId:    r.issue_id || null,
    bomKey:     r.bom_key   || "",
    bomLabel:   r.bom_label || "",
    code:       r.code,
    name:       r.name || "",
    category:   r.category || "",
    unit:       r.unit || "",
    pendingQty: Number(r.pending_qty) || 0,
    issueQty:   Number(r.issue_qty)   || 0,
    serialNo:   r.serial_no || "",
    date:       r.event_date,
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

export async function fetchPending() {
  const mode = isSupabaseEnabled() ? "SUPABASE" : "LOCAL";
  console.info("[pending:load] start", { mode });
  if (!isSupabaseEnabled()) return getLocal();
  const c = getSupabase(); if (!c) return getLocal();
  const { data, error } = await fetchAllRows(() => c.from("pending_log").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }), { tag: "pending:load" });
  if (error) { console.error("[pending:load] failed", error); return markStaleList(getLocal()); }
  const out = (data || []).map(fromRow);
  scheduleCacheWrite(LOCAL_KEY, out);   // 2026-12-17 (scale): cache written when idle
  console.info("[pending:load] supabase ok", { count: out.length });
  return out;
}

// 2026-12-17 (data-safety hunt) — re-read ONE pending row after a compare-and-set conflict
// (utils/pendingCas.js), so the caller recomputes from the qty the database holds now.
// { success, row } — row is null when the line is gone (closed on another device).
export async function fetchPendingRow(id) {
  if (!isSupabaseEnabled()) return { success: true, row: getLocal().find((p) => sameId(p.id, id)) || null };
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  const { data, error } = await c.from("pending_log").select("*").eq("id", id).limit(1);
  if (error) { console.error("[pending:fetchRow] failed", error); return { success: false, error: error.message }; }
  return { success: true, row: Array.isArray(data) && data.length ? fromRow(data[0]) : null };
}

export async function bulkCreatePending(entries) {
  console.info("[pending:bulkCreate] start", { count: entries.length });
  if (!isSupabaseEnabled()) { setLocal([...entries, ...getLocal()]); return { success: true }; }
  if (!entries.length) return { success: true };
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  const rows = entries.map(toRow);
  const { data, error } = await c.from("pending_log").insert(rows).select();
  if (error) { console.error("[pending:bulkCreate] failed", error); return { success: false, error: error.message }; }
  console.info("[pending:bulkCreate] ok");
  return { success: true, entries: (data || []).map(fromRow) };
}

// 2026-12-07 (data-safety C-6) — opts.expectedPendingQty: compare-and-set. The row is
// written only while its pending_qty is still the qty this screen read (no migration:
// a plain conditional UPDATE / DELETE ... WHERE id = ? AND pending_qty = expected); zero rows then
// means another device already gave against it → { success:false, conflict:true }.
// Without opts the call is exactly as before.
export const PENDING_CONFLICT_MSG = "Already given on another device — refresh and check the line.";
const hasExpected = (opts) => !!opts && typeof opts.expectedPendingQty === "number" && Number.isFinite(opts.expectedPendingQty);
// A tiny window, not exact equality: a screen value can carry float noise (0.7 - 0.4 is
// 0.29999999999999993 in JS) while the numeric column holds 0.3. Any real give (>= 0.0001,
// the roundQty step) is far outside it.
const PENDING_QTY_EPS = 0.00005;
const whereExpected = (q, opts) => (hasExpected(opts)
  ? q.gte("pending_qty", opts.expectedPendingQty - PENDING_QTY_EPS).lte("pending_qty", opts.expectedPendingQty + PENDING_QTY_EPS)
  : q);

export async function updatePending(id, updates, opts) {
  console.info("[pending:update] start", { id });
  if (!isSupabaseEnabled()) { setLocal(getLocal().map((p) => p.id === id ? { ...p, ...updates } : p)); return { success: true }; }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  const row = {};
  if (updates.pendingQty != null) row.pending_qty = updates.pendingQty;
  if (updates.issueQty   != null) row.issue_qty   = updates.issueQty;
  // `.select("id")` is load-bearing: without it PostgREST answers an UPDATE
  // that matched ZERO rows with no error and no data, and this function
  // reported success for a write that never happened. Zero rows means either
  // no such id or an RLS policy hiding the row from this user — both are
  // failures the caller must see. Same trap as machinesStore.updateMachine.
  let uq = c.from("pending_log").update(row).eq("id", id);
  uq = whereExpected(uq, opts);
  const { data, error } = await uq.select("id");
  if (error) { console.error("[pending:update] failed", error); return { success: false, error: error.message }; }
  if ((!Array.isArray(data) || data.length === 0) && hasExpected(opts)) {
    console.error("[pending:update] conflict — pending_qty changed on another device", { id, expected: opts.expectedPendingQty });
    return { success: false, error: PENDING_CONFLICT_MSG, noRows: true, conflict: true };
  }
  if (!Array.isArray(data) || data.length === 0) {
    const msg = `pending entry ${id} was not updated — no such row, or it is not visible to this user`;
    console.error("[pending:update] matched no rows", { id });
    return { success: false, error: msg, noRows: true };
  }
  console.info("[pending:update] ok");
  return { success: true };
}

export async function updatePendingBomKey(oldKey, newKey, newLabel) {
  console.info("[pending:updateBomKey] start", { oldKey, newKey });
  if (!isSupabaseEnabled()) {
    setLocal(getLocal().map((p) => p.bomKey !== oldKey ? p : { ...p, bomKey: newKey, bomLabel: newLabel }));
    return { success: true };
  }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  // NO zero-row check here, deliberately. This is a BOM-rename cascade keyed
  // on bom_key, not on a row id: it legitimately updates MANY rows, and ZERO
  // when the renamed BOM has no pending entries yet. Treating that as an error
  // would make every rename of a fresh BOM report a failure.
  const { error } = await c.from("pending_log").update({ bom_key: newKey, bom_label: newLabel }).eq("bom_key", oldKey);
  if (error) { console.error("[pending:updateBomKey] failed", error); return { success: false, error: error.message }; }
  console.info("[pending:updateBomKey] ok");
  return { success: true };
}

// 074 — Inward auto-fulfil in ONE database transaction
// (fulfil_pending_on_inward RPC): takes the total out of stock once and
// updates / removes the pending rows, all or nothing.
//   fulfilments: [{ id, qty }] — pending_log ids (rows already saved)
export async function fulfilPendingOnInward(itemCode, fulfilments) {
  console.info("[pending:fulfilOnInward] start", { itemCode, rows: (fulfilments || []).length });
  if (!isSupabaseEnabled()) return { success: true, localOnly: true };
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  const { data, error } = await c.rpc("fulfil_pending_on_inward", { p_item_code: itemCode, p_fulfilments: fulfilments });
  if (error) { console.error("[pending:fulfilOnInward] RPC failed", { code: error.code, message: error.message }); return { success: false, error: error.message }; }
  console.info("[pending:fulfilOnInward] ok", data);
  return { success: true, ...(data || {}) };
}

export async function deletePending(id, opts) {
  console.info("[pending:delete] start", { id });
  if (!isSupabaseEnabled()) { setLocal(getLocal().filter((p) => p.id !== id)); return { success: true }; }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  // Same zero-row trap as updatePending: a DELETE matching nothing is not an
  // error to PostgREST. handleRemoveRackMachine reverses stock before calling
  // this, so a silent no-op leaves the pending row behind still claiming the
  // material is owed.
  let dq = c.from("pending_log").delete().eq("id", id);
  dq = whereExpected(dq, opts);
  const { data, error } = await dq.select("id");
  if (error) { console.error("[pending:delete] failed", error); return { success: false, error: error.message }; }
  // 102 — the database lets a Give Material user (pending.fulfill without
  // pending.clear) delete only a row already at pending_qty 0. For that user
  // the direct delete above matches zero rows, so set the row to 0 first
  // (same compare-and-set on the qty this screen read), then delete it. If the
  // delete still fails, put the qty back so stock and shortfall stay in step.
  if ((!Array.isArray(data) || data.length === 0) && hasExpected(opts)) {
    const z = await whereExpected(c.from("pending_log").update({ pending_qty: 0 }).eq("id", id), opts).select("id");
    if (z.error) { console.error("[pending:delete] zero-first failed", z.error); return { success: false, error: z.error.message }; }
    if (Array.isArray(z.data) && z.data.length > 0) {
      const d2 = await c.from("pending_log").delete().eq("id", id).lte("pending_qty", PENDING_QTY_EPS).select("id");
      if (d2.error || !Array.isArray(d2.data) || d2.data.length === 0) {
        console.error("[pending:delete] delete after zero failed — restoring qty", { id, error: d2.error && d2.error.message });
        await c.from("pending_log").update({ pending_qty: opts.expectedPendingQty }).eq("id", id).lte("pending_qty", PENDING_QTY_EPS).select("id");
        return { success: false, error: (d2.error && d2.error.message) || `pending entry ${id} was not deleted — not allowed for this user` };
      }
      console.info("[pending:delete] ok (zero-first)");
      return { success: true };
    }
  }
  if ((!Array.isArray(data) || data.length === 0) && hasExpected(opts)) {
    console.error("[pending:delete] conflict — pending_qty changed on another device", { id, expected: opts.expectedPendingQty });
    return { success: false, error: PENDING_CONFLICT_MSG, noRows: true, conflict: true };
  }
  if (!Array.isArray(data) || data.length === 0) {
    const msg = `pending entry ${id} was not deleted — no such row, or it is not visible to this user`;
    console.error("[pending:delete] matched no rows", { id });
    return { success: false, error: msg, noRows: true };
  }
  console.info("[pending:delete] ok");
  return { success: true };
}

export async function clearAllPending() {
  console.info("[pending:clearAll] start");
  if (!isSupabaseEnabled()) { setLocal([]); return { success: true }; }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  // NO zero-row check here, deliberately. This is a "clear the whole log"
  // sweep; an already-empty pending log matches zero rows and that is the
  // correct, successful outcome.
  const { error } = await c.from("pending_log").delete().not("id", "is", null);
  if (error) { console.error("[pending:clearAll] failed", error); return { success: false, error: error.message }; }
  console.info("[pending:clearAll] ok");
  return { success: true };
}

// 2026-12-21 (migration 116) — the same row mapping, for the atomic save (stores/atomicStockStore.js).
export { toRow as pendingToRow, fromRow as pendingFromRow };
