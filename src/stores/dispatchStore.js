// Machine dispatch store — 2026-12-18 (owner 11:18 IST, item 11): Dispatch + gate pass after Ready.
// Supabase (migration 114): dispatch_machine() / undo_machine_dispatch() are the authority — they check the
// permission (machines.dispatch; undo = Admin / Super Admin), lock the machine row, give the next gate pass
// number of the year under a row lock (no duplicates, ever), write public.machine_dispatches and
// machine_log.dispatch in one transaction. Local mode (no database): the handler changes the app's own copy and
// keeps the record list here in localStorage; every call below returns { success: true, local: true }.
import { isSupabaseEnabled } from "../config/env.js";
import { getSupabase } from "../supabase/client.js";
const DISPATCH_LOCAL_LOG_KEY = "erp_machine_dispatches";   // same key as machine-tracker/dispatch.js

const readLocal = () => { try { const a = JSON.parse(localStorage.getItem(DISPATCH_LOCAL_LOG_KEY) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };
const writeLocal = (a) => { try { localStorage.setItem(DISPATCH_LOCAL_LOG_KEY, JSON.stringify(a)); } catch { /* storage full: the machine row still carries the record */ } };

/** Local mode: keep every dispatch record (with its photo) — undone ones too, like machine_dispatches. */
export function saveLocalDispatchRecord(record, photo) {
  if (isSupabaseEnabled()) return;
  writeLocal([{ ...record, photo: photo || null }, ...readLocal()]);
}
export function markLocalDispatchUndone(id, { at, by, reason }) {
  if (isSupabaseEnabled()) return;
  writeLocal(readLocal().map((r) => (String(r.id) === String(id) ? { ...r, undoneAt: at, undoneBy: by, undoReason: reason } : r)));
}

export async function dispatchMachineRpc(machineId, details, photo) {
  if (!isSupabaseEnabled()) return { success: true, local: true };
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  let data, error;
  try { ({ data, error } = await c.rpc("dispatch_machine", { p_machine_id: machineId, p_details: details, p_photo: photo || null })); } catch (e) { error = e; }
  if (error) { console.error("[machines:dispatch] failed", error); return { success: false, error: error.message || String(error) }; }
  return { success: true, record: data || null };
}

export async function undoDispatchRpc(machineId, reason) {
  if (!isSupabaseEnabled()) return { success: true, local: true };
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  let data, error;
  try { ({ data, error } = await c.rpc("undo_machine_dispatch", { p_machine_id: machineId, p_reason: reason })); } catch (e) { error = e; }
  if (error) { console.error("[machines:dispatch] undo failed", error); return { success: false, error: error.message || String(error) }; }
  return { success: true, record: data || null };
}

/** The dispatch photo (data URL) — read only when someone opens it, so machine lists stay light. */
export async function fetchDispatchPhoto(dispatchId) {
  if (!dispatchId) return null;
  if (!isSupabaseEnabled()) { const r = readLocal().find((x) => String(x.id) === String(dispatchId)); return (r && r.photo) || null; }
  const c = getSupabase(); if (!c) return null;
  const { data, error } = await c.from("machine_dispatches").select("photo").eq("id", dispatchId).maybeSingle();
  if (error) { console.warn("[machines:dispatch] photo read failed", error); return null; }
  return (data && data.photo) || null;
}
