// Vendors store — public.vendors CRUD with local fallback.
import { isSupabaseEnabled } from "../config/env.js";
import { getSupabase } from "../supabase/client.js";
import { fetchAllRows, readLocalJson, markStaleList } from "../utils/fetchAll.js";

const LOCAL_KEY = "erp_vendors";

// Archive sentinel — when a vendor has POs / items, deleteVendor sets status='archived'
// (encoded in the notes payload since the vendors table has no dedicated archive column,
// and adding one requires a migration we can't run from this client). Archived vendors
// are filtered out of the active list by the UI but preserved for PO/item history joins.
const ARCHIVED_MARKER = "__archived__";

// Migration 086: a blank / non-numeric Lead Days or On-time % is stored as null, never NaN.
function vendorNum(x) {
  if (x === "" || x == null) return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
}
function toRow(v) {
  return {
    id:             v.id || undefined,
    name:           v.name,
    category:       v.category       || null,
    contact_person: v.contactPerson  || null,
    phone:          v.phone          || null,
    email:          v.email          || null,
    gst:            v.gst            || null,
    address:        v.address        || null,
    city:           v.city           || null,
    // Migration 086 (owner 2026-12-11 10:19): the Vendor form fields that had no column.
    location:       v.location       || null,
    payment_terms:  v.paymentTerms   || null,
    status:         v.status         || null,
    priority:       v.priority       || null,
    lead_days:      vendorNum(v.leadDays),
    performance:    vendorNum(v.performance),
    notes:          v.archived
                      ? `${ARCHIVED_MARKER} ${v.notes || ""}`.trim()
                      : (v.notes || null),
  };
}
function fromRow(r) {
  const notes = r.notes || "";
  const archived = notes.startsWith(ARCHIVED_MARKER);
  return {
    id:            r.id,
    name:          r.name,
    category:      r.category       || "",
    contactPerson: r.contact_person || "",
    phone:         r.phone          || "",
    email:         r.email          || "",
    gst:           r.gst            || "",
    address:       r.address        || "",
    city:          r.city           || "",
    // Migration 086 — read the Vendor form fields back (old rows: blank, as before).
    location:      r.location       || "",
    paymentTerms:  r.payment_terms  || "",
    status:        r.status         || "",
    priority:      r.priority       || "",
    leadDays:      r.lead_days   == null ? null : Number(r.lead_days),
    performance:   r.performance == null ? null : Number(r.performance),
    notes:         archived ? notes.slice(ARCHIVED_MARKER.length).trim() : notes,
    archived,
  };
}

function getLocal() {
  return readLocalJson(LOCAL_KEY, []);
}
function setLocal(list) {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(list)); } catch {}
}

export async function listVendors() {
  const mode = isSupabaseEnabled() ? "SUPABASE" : "LOCAL";
  console.info("[vendors:list] start", { mode });
  if (!isSupabaseEnabled()) {
    const list = getLocal();
    console.info("[vendors:list] local ok", { count: list.length });
    return list;
  }
  const c = getSupabase();
  if (!c) { console.warn("[vendors:list] client null, local fallback"); return getLocal(); }
  const { data, error } = await fetchAllRows(() => c.from("vendors").select("*").order("name", { ascending: true }).order("id", { ascending: true }), { tag: "vendors:list" });
  if (error) { console.error("[vendors:list] supabase error", error); return markStaleList(getLocal()); }
  const list = (data || []).map(fromRow);
  setLocal(list);
  console.info("[vendors:list] supabase ok", { count: list.length });
  return list;
}

export async function createVendor(v) {
  console.info("[vendors:create] start", { name: v.name });
  if (!isSupabaseEnabled()) {
    const id = v.id || `v_${Date.now()}_${Math.random().toString(36).slice(2,7)}`;
    const newV = { ...v, id };
    setLocal([...getLocal(), newV]);
    console.info("[vendors:create] local ok", { id });
    return { success: true, vendor: newV };
  }
  const c = getSupabase();
  if (!c) return { success: false, error: "Supabase not configured" };
  const row = toRow(v); delete row.id;
  const { data, error } = await c.from("vendors").insert(row).select().single();
  if (error) { console.error("[vendors:create] failed", error); return { success: false, error: error.message }; }
  const newV = fromRow(data);
  setLocal([...getLocal(), newV]);
  console.info("[vendors:create] supabase ok", { id: newV.id });
  return { success: true, vendor: newV };
}

export async function updateVendor(v) {
  console.info("[vendors:update] start", { id: v.id });
  if (!isSupabaseEnabled()) {
    setLocal(getLocal().map((x) => x.id === v.id ? v : x));
    console.info("[vendors:update] local ok");
    return { success: true, vendor: v };
  }
  const c = getSupabase();
  if (!c) return { success: false, error: "Supabase not configured" };
  const row = toRow(v); const id = row.id; delete row.id;
  const { data, error } = await c.from("vendors").update(row).eq("id", id).select().single();
  if (error) { console.error("[vendors:update] failed", error); return { success: false, error: error.message }; }
  const updated = fromRow(data);
  setLocal(getLocal().map((x) => x.id === updated.id ? updated : x));
  console.info("[vendors:update] supabase ok");
  return { success: true, vendor: updated };
}

// Owner rule (2026-11-05): a vendor is never deleted. deleteVendor is kept as
// a name (regression inventory) and now ARCHIVES the vendor (the database
// refuses DELETE on vendors — migration 070). Pass the vendor object; an id
// alone is looked up in the local cache.
export async function deleteVendor(idOrVendor) {
  const v = idOrVendor && typeof idOrVendor === "object" ? idOrVendor : getLocal().find((x) => x.id === idOrVendor);
  if (!v) return { success: false, error: "vendor not found" };
  return archiveVendor(v);
}

// Restore an archived vendor (clears the archived marker).
export async function restoreVendor(vendor) {
  console.info("[vendors:restore] start", { id: vendor?.id, name: vendor?.name });
  const restored = { ...vendor, archived: false };
  if (!isSupabaseEnabled()) {
    setLocal(getLocal().map((v) => v.id === restored.id ? restored : v));
    return { success: true, vendor: restored };
  }
  const c = getSupabase();
  if (!c) return { success: false, error: "Supabase not configured" };
  const row = toRow(restored); const rid = row.id; delete row.id;
  const { data, error } = await c.from("vendors").update(row).eq("id", rid).select().single();
  if (error) { console.error("[vendors:restore] failed", error); return { success: false, error: error.message }; }
  const updated = fromRow(data);
  setLocal(getLocal().map((v) => v.id === updated.id ? updated : v));
  console.info("[vendors:restore] supabase ok");
  return { success: true, vendor: updated };
}

// Archive a vendor (keeps the row so PO history / item-link references stay intact,
// but the vendor disappears from active selectors). Implemented as an update of the
// notes column with a marker prefix — see toRow/fromRow.
export async function archiveVendor(vendor) {
  console.info("[vendors:archive] start", { id: vendor?.id, name: vendor?.name });
  const archived = { ...vendor, archived: true };
  if (!isSupabaseEnabled()) {
    setLocal(getLocal().map((v) => v.id === archived.id ? archived : v));
    console.info("[vendors:archive] local ok");
    return { success: true, vendor: archived };
  }
  const c = getSupabase();
  if (!c) return { success: false, error: "Supabase not configured" };
  const row = toRow(archived); const rid = row.id; delete row.id;
  const { data, error } = await c.from("vendors").update(row).eq("id", rid).select().single();
  if (error) { console.error("[vendors:archive] failed", error); return { success: false, error: error.message }; }
  const updated = fromRow(data);
  setLocal(getLocal().map((v) => v.id === updated.id ? updated : v));
  console.info("[vendors:archive] supabase ok");
  return { success: true, vendor: updated };
}

export async function bulkCreateVendors(arr) {
  console.info("[vendors:bulkCreate] start", { count: arr.length });
  if (!isSupabaseEnabled()) {
    const out = arr.map((v) => ({ ...v, id: v.id || `v_${Date.now()}_${Math.random().toString(36).slice(2,7)}` }));
    setLocal([...getLocal(), ...out]);
    console.info("[vendors:bulkCreate] local ok");
    return { success: true, vendors: out };
  }
  const c = getSupabase();
  if (!c) return { success: false, error: "Supabase not configured" };
  const rows = arr.map((v) => { const r = toRow(v); delete r.id; return r; });
  const { data, error } = await c.from("vendors").insert(rows).select();
  if (error) { console.error("[vendors:bulkCreate] failed", error); return { success: false, error: error.message }; }
  const out = (data || []).map(fromRow);
  setLocal([...getLocal(), ...out]);
  console.info("[vendors:bulkCreate] supabase ok", { count: out.length });
  return { success: true, vendors: out };
}
