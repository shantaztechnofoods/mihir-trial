// Purchase Orders store — public.purchase_orders
import { isSupabaseEnabled } from "../config/env.js";
import { getSupabase } from "../supabase/client.js";
import { fetchAllRows, readLocalJson, markStaleList } from "../utils/fetchAll.js";
import { localIsoDate } from "./localDate.js";
import { scheduleCacheWrite, dropCacheWrite } from "../utils/idleCache.js";

const LOCAL_KEY = "erp_pos";

function toRow(p) {
  return {
    id:            p.id,
    vendor:        p.vendor,
    vendor_id:     p.vendorId || null,
    status:        p.status,
    date:          p.date ? toIsoDate(p.date) : null,
    ordered_date:  p.orderedDate  ? toIsoDate(p.orderedDate)  : null,
    received_date: p.receivedDate ? toIsoDate(p.receivedDate) : null,
    eta:           p.eta || null,
    priority:      p.priority || "normal",
    amount:        p.amount || null,
    gst:           p.gst    || null,
    notes:         p.notes  || null,
    reject_reason: p.rejectReason || null,
    line_items:    p.lineItems   || [],
    activity_log:  p.activityLog || [],
  };
}
function fromRow(r) {
  return {
    id:            r.id,
    vendor:        r.vendor,
    vendorId:      r.vendor_id || null,
    status:        r.status,
    date:          r.date || "",
    orderedDate:   r.ordered_date  || null,
    receivedDate:  r.received_date || null,
    eta:           r.eta      || "",
    priority:      r.priority || "normal",
    amount:        Number(r.amount) || 0,
    gst:           Number(r.gst)    || 0,
    cgst:          Number(r.cgst)   || 0,    // migration 018 — split tax for local
    sgst:          Number(r.sgst)   || 0,    // migration 018
    igst:          Number(r.igst)   || 0,    // migration 018 — interstate
    notes:         r.notes        || "",
    rejectReason:  r.reject_reason || "",
    lineItems:     Array.isArray(r.line_items)   ? r.line_items   : [],
    activityLog:   Array.isArray(r.activity_log) ? r.activity_log : [],
    companyId:     r.company_id || null,     // PO Settings company profile (migration 015)
    template:      r.template   || null,     // PO template preset (migration 015)
    purchaseType:  r.purchase_type || null,  // migration 018 — operator-chosen GST class
    gstType:       r.gst_type      || null,  // migration 018 — local | interstate | …
    poDate:        r.po_date       || r.date || "",  // migration 018 — explicit PO Date
  };
}

// Detect schema-cache / column-missing errors so we can retry without the newest
// optional columns when the migration hasn't been applied in production yet.
// Same pattern as itemsStore.isMissingColumnError — kept local so the import
// graph stays flat (this file already has zero deps besides supabase/env).
function isMissingColumnError(err) {
  if (!err) return false;
  if (err.code === "42703" || err.code === "PGRST204") return true;
  return /column .* does not exist|schema cache|could not find the .* column/i.test(err.message || err.details || err.hint || "");
}
function toIsoDate(s) {
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s); if (isNaN(d.getTime())) return null;
  return localIsoDate(d);
}

function getLocal() { return readLocalJson(LOCAL_KEY, []); }
function setLocal(a) { dropCacheWrite(LOCAL_KEY); try { localStorage.setItem(LOCAL_KEY, JSON.stringify(a)); } catch {} }

export async function fetchPOs() {
  const mode = isSupabaseEnabled() ? "SUPABASE" : "LOCAL";
  console.info("[pos:load] start", { mode });
  if (!isSupabaseEnabled()) { const a = getLocal(); console.info("[pos:load] local ok", { count: a.length }); return a; }
  const c = getSupabase();
  if (!c) return getLocal();
  const { data, error } = await fetchAllRows(() => c.from("purchase_orders").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }), { tag: "pos:load" });
  if (error) { console.error("[pos:load] failed", error); return markStaleList(getLocal()); }
  const out = (data || []).map(fromRow);
  scheduleCacheWrite(LOCAL_KEY, out);   // 2026-12-17 (scale): cache written when idle
  console.info("[pos:load] supabase ok", { count: out.length });
  return out;
}

// Fresh single-row status read for a PO, straight from the DB. Used as a
// cross-user race guard before receiving: another operator may have received
// this PO a moment ago (status already "received" in the DB) while our
// optimistic copy still shows it open. Null in local mode / on error → caller
// falls back to the optimistic status check.
export async function fetchPOStatus(id) {
  if (!isSupabaseEnabled()) return null;
  const c = getSupabase(); if (!c) return null;
  try {
    const { data, error } = await c.from("purchase_orders").select("status").eq("id", id).single();
    if (error) return null;
    return data?.status ?? null;
  } catch {
    return null;
  }
}

// 074 — PO number from the database (sequence public.po_number_seq via the
// next_po_number() RPC), so two buyers creating a PO at the same moment never
// get the same number. Local mode: null → caller keeps its max+1 numbering.
export async function nextPONumber() {
  if (!isSupabaseEnabled()) return { success: false, localOnly: true };
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  const { data, error } = await c.rpc("next_po_number");
  if (error || typeof data !== "string" || !data) {
    console.warn("[pos:nextNumber] RPC failed", error);
    return { success: false, error: error?.message || "no number returned" };
  }
  return { success: true, id: data };
}

// 074 — receive a PO in ONE database transaction (receive_po RPC): flips the
// status to received only if it is not received yet, adds the stock for each
// line and writes the inward rows. A second receive (another device, a retry)
// is refused with "already received" and adds nothing.
//   lines: [{ code, qty }] — stock to add per line (net of auto-fulfilled pending)
export async function receivePO(id, { lines, receivedDate, activityLog } = {}) {
  console.info("[pos:receive] start", { id, lines: (lines || []).length });
  if (!isSupabaseEnabled()) return { success: true, localOnly: true };
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  const { data, error } = await c.rpc("receive_po", {
    p_po_id:         id,
    p_lines:         lines || null,
    p_received_date: receivedDate ? toIsoDate(receivedDate) : null,
    p_activity_log:  activityLog || null,
  });
  if (error) {
    const alreadyReceived = error.hint === "already_received" || /already received/i.test(error.message || "");
    console.error("[pos:receive] RPC failed", { code: error.code, message: error.message, alreadyReceived });
    return { success: false, error: error.message, alreadyReceived };
  }
  console.info("[pos:receive] ok", data);
  return { success: true, ...(data || {}) };
}

// dev-audit #4 — the PO number is made in the browser, so two buyers at once
// can pick the same "PO-n". The insert then fails on the primary key (23505);
// the caller retries with the next number instead of dropping the order.
export function isUniqueViolation(r) {
  if (!r || r.success) return false;
  return r.code === "23505" || /duplicate key|unique constraint|already exists/i.test(String(r.error || ""));
}

export async function createPO(po) {
  console.info("[pos:create] start", { id: po.id, purchaseType: po.purchaseType });
  if (!isSupabaseEnabled()) { setLocal([po, ...getLocal()]); return { success: true, po }; }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  const baseRow = toRow(po);
  // 015 columns
  const with015 = { ...baseRow, company_id: po.companyId || null, template: po.template || null };
  // 018 columns — purchase type, GST split, explicit PO date
  const fullRow = {
    ...with015,
    purchase_type: po.purchaseType || null,
    gst_type:      po.gstType      || null,
    po_date:       po.poDate ? toIsoDate(po.poDate) : (po.date ? toIsoDate(po.date) : null),
    cgst:          po.cgst || null,
    sgst:          po.sgst || null,
    igst:          po.igst || null,
  };
  let { data, error } = await c.from("purchase_orders").insert(fullRow).select().single();

  // Three-tier retry mirrors the way migrations have rolled out:
  //   018 missing → drop purchase_type / gst_type / po_date / cgst / sgst / igst
  //   015 missing → drop company_id / template too
  if (error && isMissingColumnError(error)) {
    console.warn("[pos:create] migration 018 columns missing — retrying without purchase_type/gst_type/po_date/cgst/sgst/igst");
    ({ data, error } = await c.from("purchase_orders").insert(with015).select().single());
  }
  if (error && isMissingColumnError(error)) {
    console.warn("[pos:create] migration 015 columns missing — retrying without company_id/template");
    ({ data, error } = await c.from("purchase_orders").insert(baseRow).select().single());
  }
  if (error) { console.error("[pos:create] failed", error); return { success: false, error: error.message, code: error.code || null }; }
  const out = fromRow(data);
  console.info("[pos:create] ok");
  return { success: true, po: out };
}

export async function updatePO(id, updates) {
  console.info("[pos:update] start", { id, fields: Object.keys(updates) });
  if (!isSupabaseEnabled()) {
    setLocal(getLocal().map((p) => p.id === id ? { ...p, ...updates } : p));
    return { success: true };
  }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  const row = toRow({ id, ...updates }); delete row.id;
  Object.keys(row).forEach((k) => updates[mapCamel(k)] === undefined && updates[k] === undefined && delete row[k]);
  // Layer the 015 + 018 columns on top — only when the caller actually touched them.
  if (updates.companyId !== undefined) row.company_id = updates.companyId || null;
  if (updates.template  !== undefined) row.template   = updates.template  || null;
  if (updates.purchaseType !== undefined) row.purchase_type = updates.purchaseType || null;
  if (updates.gstType      !== undefined) row.gst_type      = updates.gstType      || null;
  if (updates.poDate       !== undefined) row.po_date       = updates.poDate ? toIsoDate(updates.poDate) : null;
  if (updates.cgst         !== undefined) row.cgst          = updates.cgst || null;
  if (updates.sgst         !== undefined) row.sgst          = updates.sgst || null;
  if (updates.igst         !== undefined) row.igst          = updates.igst || null;

  // `.select("id")` is load-bearing: without it PostgREST answers an UPDATE
  // that matched ZERO rows with no error and no data, and this function
  // reported success for a write that never happened. Zero rows means either
  // no such id or an RLS policy hiding the row from this user — both are
  // failures the caller must see. Same trap as machinesStore.updateMachine.
  //
  // Every tier of the strip-and-retry below carries the .select() too: the
  // retry is the call that actually lands on a pre-018 / pre-015 schema, so
  // dropping it there would reintroduce the silent-success bug for exactly
  // the operators running an unmigrated database.
  let { data, error } = await c.from("purchase_orders").update(row).eq("id", id).select("id");
  if (error && isMissingColumnError(error)) {
    console.warn("[pos:update] migration 018 columns missing — stripping purchase_type/gst_type/po_date/cgst/sgst/igst");
    delete row.purchase_type; delete row.gst_type; delete row.po_date;
    delete row.cgst; delete row.sgst; delete row.igst;
    ({ data, error } = await c.from("purchase_orders").update(row).eq("id", id).select("id"));
  }
  if (error && isMissingColumnError(error)) {
    console.warn("[pos:update] migration 015 columns missing — stripping company_id/template");
    delete row.company_id; delete row.template;
    ({ data, error } = await c.from("purchase_orders").update(row).eq("id", id).select("id"));
  }
  if (error) { console.error("[pos:update] failed", error); return { success: false, error: error.message }; }
  if (!Array.isArray(data) || data.length === 0) {
    const msg = `PO ${id} was not updated — no such row, or it is not visible to this user`;
    console.error("[pos:update] matched no rows", { id });
    return { success: false, error: msg, noRows: true };
  }
  console.info("[pos:update] ok");
  return { success: true };
}
function mapCamel(snake) {
  return snake.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
}

export async function deletePO(id) {
  console.info("[pos:delete] start", { id });
  if (!isSupabaseEnabled()) { setLocal(getLocal().filter((p) => p.id !== id)); return { success: true }; }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  // Same zero-row trap as updatePO: a DELETE matching nothing is not an error
  // to PostgREST. The App layer cascades the follow-up and inward cleanups off
  // this call, so a silent no-op would strip a PO's children and leave the PO.
  const { data, error } = await c.from("purchase_orders").delete().eq("id", id).select("id");
  if (error) { console.error("[pos:delete] failed", error); return { success: false, error: error.message }; }
  if (!Array.isArray(data) || data.length === 0) {
    const msg = `PO ${id} was not deleted — no such row, or it is not visible to this user`;
    console.error("[pos:delete] matched no rows", { id });
    return { success: false, error: msg, noRows: true };
  }
  console.info("[pos:delete] ok");
  return { success: true };
}
