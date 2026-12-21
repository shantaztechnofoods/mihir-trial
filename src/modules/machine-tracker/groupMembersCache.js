// src/modules/machine-tracker/groupMembersCache.js — 2026-12-21 (watcher on #717, owner 13:36): department RLS hides a
// join partner that is in another department, so a Trial user's machine list has only one member of the group.
// This cache reads the group through trial_group_members(machine_id) (migration 115, SECURITY DEFINER, caller and
// scope checked) and gives the screen the missing members for "Joined with: … — now in Mechanical", the group
// Trial → Ready wait message and the merged card. Read only. Local mode: nothing to read (the whole list is local).
import { useEffect, useReducer } from "react";
import { isSupabaseEnabled } from "../../config/env.js";
import { sameId } from "../../utils/sameId.js";
import { fetchTrialGroupMembers } from "../../stores/machineJoinStore.js";

const FRESH_MS = 30000;
const cache = new Map();        // group id → { at, rows }
const inFlight = new Map();     // group id → promise
const listeners = new Set();

const toMachine = (r) => ({
  id: r.id, bomKey: r.bom_key || "", bomLabel: r.bom_label || "", serialNo: r.serial_no || "", stage: r.stage, status: r.status,
  currentDepartment: r.current_department || null, pendingHandoverId: r.pending_handover_id || null,
  holdActive: r.hold_active === true, trialGroupId: r.trial_group_id || null, fromGroupRead: true,
});

/** True when the group of `machine` was read in the last 30 s (or there is nothing to read). */
export function hasFreshGroup(machine) {
  if (!machine || !machine.trialGroupId || !isSupabaseEnabled()) return true;
  const c = cache.get(String(machine.trialGroupId));
  return !!c && Date.now() - c.at < FRESH_MS;
}

/** Read the group of `machine` (once at a time per group). Never throws; a failed read is remembered as empty. */
export function ensureGroupMembers(machine) {
  if (!machine || !machine.trialGroupId || !isSupabaseEnabled()) return Promise.resolve([]);
  const gid = String(machine.trialGroupId);
  if (inFlight.has(gid)) return inFlight.get(gid);
  const p = fetchTrialGroupMembers(machine.id)
    .then((r) => (r && r.success && Array.isArray(r.rows) ? r.rows.map(toMachine) : []))
    .catch(() => [])
    .then((rows) => { cache.set(gid, { at: Date.now(), rows }); inFlight.delete(gid); listeners.forEach((f) => f()); return rows; });
  inFlight.set(gid, p);
  return p;
}

/** machineLog plus the members of machine's group that the list does not have (read from the database). */
export function withGroupMembers(machineLog, machine) {
  const log = machineLog || [];
  if (!machine || !machine.trialGroupId) return log;
  const c = cache.get(String(machine.trialGroupId));
  if (!c || !c.rows.length) return log;
  const extra = c.rows.filter((r) => sameId(r.trialGroupId, machine.trialGroupId) && !log.some((x) => x && sameId(x.id, r.id)));
  return extra.length ? [...log, ...extra] : log;
}

/** React: withGroupMembers for one card, reading the group when it is not fresh. */
export function useGroupMembers(machineLog, machine) {
  const [, bump] = useReducer((n) => n + 1, 0);
  const gid = machine && machine.trialGroupId ? String(machine.trialGroupId) : "";
  const dept = machine ? `${machine.currentDepartment || machine.stage}|${machine.pendingHandoverId || ""}` : "";
  useEffect(() => {
    if (!gid || !isSupabaseEnabled()) return undefined;
    listeners.add(bump);
    if (!hasFreshGroup(machine)) ensureGroupMembers(machine);
    return () => { listeners.delete(bump); };
  }, [gid, dept]);   // eslint-disable-line react-hooks/exhaustive-deps
  return withGroupMembers(machineLog, machine);
}

/** Test helper: forget every read group. */
export function clearGroupMembersCache() { cache.clear(); inFlight.clear(); }
