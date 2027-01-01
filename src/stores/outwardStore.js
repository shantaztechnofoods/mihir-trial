// Outward Log store — public.outward_log (append-only)
import { isSupabaseEnabled } from "../config/env.js";
import { getSupabase } from "../supabase/client.js";
import { fetchAllRows, readLocalJson, markStaleList } from "../utils/fetchAll.js";
import { cleanRows } from "../utils/safeList.js";
import { localIsoDate } from "./localDate.js";
import { scheduleCacheWrite, dropCacheWrite } from "../utils/idleCache.js";

const LOCAL_KEY = "erp_outward";

function toRow(e) {
  return {
    event_date: e.date ? toIsoDate(e.date) : localIsoDate(),
    type:       e.type,
    ref:        e.ref || "",
    label:      e.label || null,
    units:      Number(e.units) || null,
    dept:       e.dept || null,
    serial_no:  e.serialNo || null,
    issue_id:   e.id || e.issueId || null,
    items:      e.items || [],
    note:       e.note || null,
  };
}
function fromRow(r) {
  return {
    id:       r.issue_id || r.id,
    date:     r.event_date,
    type:     r.type,
    ref:      r.ref,
    label:    r.label || "",
    units:    Number(r.units) || 0,
    dept:     r.dept || "",
    serialNo: r.serial_no || "",
    items:    Array.isArray(r.items) ? r.items : [],
    note:     r.note || "",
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

export async function fetchOutward() {
  const mode = isSupabaseEnabled() ? "SUPABASE" : "LOCAL";
  console.info("[outward:load] start", { mode });
  if (!isSupabaseEnabled()) return getLocal();
  const c = getSupabase(); if (!c) return getLocal();
  // No row cap. The old `.limit(500)` silently dropped the oldest issues once
  // the log grew past 500 rows, so Remove From Rack could not find a
  // machine's outward entry and reports under-counted. Paged by id ascending
  // (deterministic) in 1000-row pages until a short page comes back.
  const PAGE = 1000;
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await c.from("outward_log").select("*").order("id", { ascending: true }).range(from, from + PAGE - 1);
    if (error) { console.error("[outward:load] failed", error); return markStaleList(getLocal()); }
    const page = data || [];
    rows.push(...cleanRows(page));   // 2026-12-09 (H2): own pager, so drop null rows here too
    if (page.length < PAGE) break;
  }
  // Newest first for the UI, as before.
  const out = rows.map(fromRow).reverse();
  scheduleCacheWrite(LOCAL_KEY, out);   // 2026-12-17 (scale): cache written when idle
  console.info("[outward:load] supabase ok", { count: out.length });
  return out;
}

export async function updateOutwardRef(oldRef, newRef, newLabel) {
  console.info("[outward:updateRef] start", { oldRef, newRef });
  if (!isSupabaseEnabled()) {
    setLocal(getLocal().map((e) => e.ref !== oldRef ? e : { ...e, ref: newRef, label: newLabel }));
    return { success: true };
  }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  // NO zero-row check here, deliberately. This is a BOM-rename cascade keyed
  // on ref, not on a row id: it legitimately updates MANY rows, and ZERO when
  // the renamed BOM has never been issued. Treating that as an error would
  // make every rename of a never-issued BOM report a failure.
  const { data, error } = await c.from("outward_log").update({ ref: newRef, label: newLabel }).eq("ref", oldRef).select("id");
  if (error) { console.error("[outward:updateRef] failed", error); return { success: false, error: error.message }; }
  // 2026-12-07 (hunt) — zero rows is still fine for a never-issued BOM, but
  // outward_log has no UPDATE policy (006_rls.sql: SELECT + INSERT only), so an
  // issued BOM's rows are visible yet never change: the rename "succeeded"
  // while every outward row kept the old ref. Tell the two apart with a read:
  // rows still visible under the old ref means the write was refused.
  if (Array.isArray(data) && data.length === 0) {
    try {
      const probe = await c.from("outward_log").select("id").eq("ref", oldRef).limit(1);
      if (!probe?.error && Array.isArray(probe?.data) && probe.data.length > 0) {
        const msg = `outward entries for BOM ${oldRef} were not renamed — not allowed for this user (no UPDATE policy on outward_log)`;
        console.error("[outward:updateRef] matched no rows", { oldRef, newRef });
        return { success: false, error: msg, noRows: true };
      }
    } catch (e) { console.warn("[outward:updateRef] zero-row check failed", e); }
  }
  console.info("[outward:updateRef] ok");
  return { success: true };
}

export async function createOutward(entry) {
  console.info("[outward:create] start", { ref: entry.ref, type: entry.type });
  if (!isSupabaseEnabled()) { setLocal([entry, ...getLocal()]); return { success: true, entry }; }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  const { data, error } = await c.from("outward_log").insert(toRow(entry)).select().single();
  if (error) { console.error("[outward:create] failed", error); return { success: false, error: error.message }; }
  console.info("[outward:create] ok");
  return { success: true, entry: fromRow(data) };
}

// 2026-12-07 (guard, hunt finding 1) — has this outward row already been
// saved? Used before every RETRY of createOutward (a try whose insert
// committed but whose answer was lost must not be inserted twice). Matches
// issue_id + ref + type. { success, found } — found is the entry or null.
export async function findOutwardRow(entry) {
  const issueId = entry && (entry.id || entry.issueId);
  if (!isSupabaseEnabled()) {
    const hit = getLocal().find((e) => String(e.id) === String(issueId) && (e.ref || "") === (entry.ref || "") && e.type === entry.type);
    return { success: true, found: hit || null };
  }
  if (issueId == null) return { success: false, error: "no issue id to look the outward row up by" };
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  const { data, error } = await c.from("outward_log").select("*")
    .eq("issue_id", issueId).eq("ref", entry.ref || "").eq("type", entry.type).limit(1);
  if (error) return { success: false, error: error.message };
  return { success: true, found: Array.isArray(data) && data.length ? fromRow(data[0]) : null };
}

// Feature 3: delete an outward entry by its issue_id. Used when cancelling a
// rack build — the App layer reverses stock first, then deletes the outward
// row so reports don't double-count the issued qty.
export async function deleteOutwardByIssueId(issueId) {
  console.info("[outward:deleteByIssueId] start", { issueId });
  if (!isSupabaseEnabled()) {
    setLocal(getLocal().filter((e) => String(e.id) !== String(issueId) && String(e.issueId) !== String(issueId)));
    return { success: true };
  }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  // Zero rows IS an error here, unlike the ref cascade above. issue_id
  // identifies one issue event, the caller only reaches this line when
  // machine.issueId is set, and that id came from the outward row itself — so
  // nothing matching means the row is gone from Postgres while local state
  // still showed it, or RLS is hiding it. A silent no-op leaves the issued qty
  // in the outward log after the stock has already been reversed, which
  // double-counts the material in every report.
  const { data, error } = await c.from("outward_log").delete().eq("issue_id", issueId).select("id");
  if (error) { console.error("[outward:deleteByIssueId] failed", error); return { success: false, error: error.message }; }
  if (!Array.isArray(data) || data.length === 0) {
    const msg = `outward entry for issue ${issueId} was not deleted — no such row, or it is not visible to this user`;
    console.error("[outward:deleteByIssueId] matched no rows", { issueId });
    return { success: false, error: msg, noRows: true };
  }
  console.info("[outward:deleteByIssueId] ok");
  return { success: true };
}

// 2026-12-10 (owner 14:35 IST) — Super Admin corrects one critical serial in
// the record it was written to (BOM issue row, pending-part receipt or a
// pending job's part serial). Migration 084: correct_critical_serial is the
// only path and the authority (active super_admin, duplicate check, audit row
// in the same transaction). Local mode needs no call: the caller updates its
// own copy, which the app saves to localStorage as before.
export async function correctCriticalSerial({ machineId, source, recordId, itemCode, oldSerial, newSerial, reason }) {
  if (!isSupabaseEnabled()) return { success: true, local: true };
  const c = getSupabase(); if (!c) return { success: false, error: "Not connected to the database." };
  let data, error;
  try {
    ({ data, error } = await c.rpc("correct_critical_serial", {
      p_machine_id: Number(machineId), p_source: source, p_record_id: Number(recordId), p_item_code: itemCode,
      p_old_serial: oldSerial, p_new_serial: newSerial, p_reason: reason,
    }));
  } catch (e) { error = e; }
  if (error) { console.error("[outward:correctCriticalSerial] failed", error); return { success: false, error: error.message || "Correction failed" }; }
  return { success: true, result: data || null };
}

// 2026-12-14 11:49 IST (owner): Admin / Super Admin records a missing critical serial
// (DB add_critical_serial, migration 103) and changes a machine's MAIN serial
// (DB change_machine_serial, migration 103). Both write their audit row in the DB.
export async function addCriticalSerial({ machineId, recordId, itemCode, newSerial, reason }) {
  if (!isSupabaseEnabled()) return { success: true, local: true };
  const c = getSupabase(); if (!c) return { success: false, error: "Not connected to the database." };
  let data, error;
  try {
    ({ data, error } = await c.rpc("add_critical_serial", {
      p_machine_id: Number(machineId), p_record_id: Number(recordId), p_item_code: itemCode, p_new_serial: newSerial, p_reason: reason,
    }));
  } catch (e) { error = e; }
  if (error) { console.error("[outward:addCriticalSerial] failed", error); return { success: false, error: error.message || "Serial not saved" }; }
  return { success: true, result: data || null };
}
// 2027-01-01 (owner 10:34): may this login (the store) correct / add PART serials? Asks the database function
// store_part_serial_editor (migration 119). true / false = the database answer; null = the function is missing
// (119 not applied) or the call failed — the store desk then keeps the serial sheet read-only with a note.
// Local mode: true (the app's own rule, isStorePartSerialEditor, already decided).
export async function storePartSerialEditReady() {
  if (!isSupabaseEnabled()) return true;
  const c = getSupabase(); if (!c) return null;
  try {
    const { data, error } = await c.rpc("store_part_serial_editor");
    if (error) return null;
    return data === true;
  } catch { return null; }
}
export async function changeMachineSerial({ machineId, oldSerial, newSerial, reason }) {
  if (!isSupabaseEnabled()) return { success: true, local: true };
  const c = getSupabase(); if (!c) return { success: false, error: "Not connected to the database." };
  let data, error;
  try {
    ({ data, error } = await c.rpc("change_machine_serial", {
      p_machine_id: Number(machineId), p_old_serial: oldSerial, p_new_serial: newSerial, p_reason: reason,
    }));
  } catch (e) { error = e; }
  if (error) { console.error("[outward:changeMachineSerial] failed", error); return { success: false, error: error.message || "Serial not changed" }; }
  return { success: true, result: data || null };
}

// 2026-12-21 (migration 116) — the same row mapping, for the atomic save (stores/atomicStockStore.js).
export { toRow as outwardToRow, fromRow as outwardFromRow };
