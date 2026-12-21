// src/stores/machineJoinStore.js — 2026-12-21 (owner 2026-12-18 19:08 + 2026-12-21 11:38 IST), migration 115.
// RPC wrappers for: BOM "Always joins with BOM" (bom_set_join_pair), joining Active Builds machines of
// unpaired BOMs in any department (join_machine_group / leave_machine_group) and the automatic join of
// paired-BOM machines with the same serial (auto_join_paired_machine). The database functions check who
// may and write the audit row in the same transaction. Local mode: no database — each call answers
// { success: true, local: true } and the handler changes the app's own copy (localStorage path).
import { isSupabaseEnabled } from "../config/env.js";
import { getSupabase } from "../supabase/client.js";

async function rpc(tag, fn, args) {
  if (!isSupabaseEnabled()) return { success: true, local: true };
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  let data, error;
  try { ({ data, error } = await c.rpc(fn, args)); } catch (e) { error = e; }
  if (error) {
    console.warn(`[machine-join:${tag}] failed`, error);
    return { success: false, error: error.message || String(error), code: error.code || "" };
  }
  return { success: true, data: data ?? null };
}

/** BOM key pairs with partner ("" = remove the pairing). Returns { success, pairGroup }. */
export async function setBomJoinPair(key, partner) {
  const r = await rpc("bom-pair", "bom_set_join_pair", { p_key: key, p_partner: partner || null });
  return r.success ? { success: true, local: !!r.local, pairGroup: r.data || null } : r;
}

/** Join two Active Builds machines (any department). Returns { success, trialGroupId }. */
export async function joinMachineGroup(machineId, partnerId) {
  const r = await rpc("join", "join_machine_group", { p_machine_id: machineId, p_partner_id: partnerId });
  return r.success ? { success: true, local: !!r.local, trialGroupId: r.data || null } : r;
}

/** Take one machine out of its group (any department, nothing sent to Ready yet). */
export async function leaveMachineGroup(machineId) {
  const r = await rpc("leave", "leave_machine_group", { p_machine_id: machineId });
  return r.success ? { success: true, local: !!r.local, cleared: Number(r.data) || 0 } : r;
}

/** Join a paired-BOM machine with its partner of the same serial. trialGroupId null = nothing to join. */
export async function autoJoinPairedMachine(machineId) {
  const r = await rpc("auto", "auto_join_paired_machine", { p_machine_id: machineId });
  return r.success ? { success: true, local: !!r.local, trialGroupId: r.data || null } : r;
}
