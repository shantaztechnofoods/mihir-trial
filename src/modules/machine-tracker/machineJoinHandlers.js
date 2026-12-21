// src/modules/machine-tracker/machineJoinHandlers.js — 2026-12-21 (owner 2026-12-18 19:08 + 2026-12-21 11:38 IST).
// handleJoinMachines — "Join machine" for Active Builds machines of UNPAIRED BOMs in any department.
//   When both machines (and the group) are accepted in Trial it is exactly the existing Trial join
//   (the Trial join passed in as trial.join / join_trial_group, migration 104 — works before migration 115 is applied).
//   Otherwise: local write first, then the Supabase mirror join_machine_group (migration 115).
// handleLeaveMachineGroup — "Unjoin". The Trial rules first (the Trial unjoin, trial.leave, unchanged);
//   a group not all in Trial uses leave_machine_group (nothing sent to Ready yet).
// handleAutoJoinPaired — a machine of a PAIRED BOM joins the partner BOM's machine with the same serial
//   (pairedAutoJoinPlan). Local write first, then auto_join_paired_machine (the DB re-checks the rule).
// Every mutation is audited: by the database in Supabase mode (same transaction), here in local mode.
// If the database refuses, the local change is put back and the error is returned.
import { isSupabaseEnabled } from "../../config/env.js";
import { sameId } from "../../utils/sameId.js";
import { joinMachineGroup, leaveMachineGroup, autoJoinPairedMachine } from "../../stores/machineJoinStore.js";
import { inTrialAccepted, trialGroupMembers, canJoinTrialGroup, canLeaveTrialGroup, canLeavePartlySentTrialGroup, TRIAL_GROUP_MAX, trialGroupUnscoped } from "./trialGroupRules.js";
import { isActiveBuildForJoin, isPairedMachine, canLeaveMachineGroup, pairedAutoJoinPlan, machineJoinLabel, effGroupOf } from "./machineJoinRules.js";

const newLocalGroupId = () => `tg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function createMachineJoinHandlers(shell, trial = {}) {
  const { currentUser, machineLog, setMachineLog, logAudit, canDo, bomDefs } = shell;
  const who = () => canJoinTrialGroup({ currentUser, canDo, myDepartments: (currentUser && currentUser.departments) || [], unscoped: trialGroupUnscoped(canDo) });
  const find = (id) => (machineLog || []).find((x) => x && sameId(x.id, id));
  const label = (m) => machineJoinLabel(m, bomDefs);
  // Local write + the way back (each machine's trialGroupId before the write).
  const setGroup = (ids, gid) => {
    const before = new Map((machineLog || []).filter((x) => x && ids.some((i) => sameId(i, x.id))).map((x) => [String(x.id), x.trialGroupId || null]));
    setMachineLog((prev) => prev.map((m) => (ids.some((i) => sameId(i, m.id)) ? { ...m, trialGroupId: gid } : m)));
    return () => setMachineLog((prev) => prev.map((m) => (before.has(String(m.id)) ? { ...m, trialGroupId: before.get(String(m.id)) } : m)));
  };

  const handleJoinMachines = async ({ machineId, partnerId }) => {
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    if (!who()) return { success: false, error: "Only Trial (Finish & Transfer), Admin or Super Admin can join machines." };
    const a = find(machineId), b = find(partnerId);
    if (!a || !b) return { success: false, error: "Machine not found" };
    if (sameId(a.id, b.id)) return { success: false, error: "Pick another machine to join." };
    for (const m of [a, b]) {
      if (isPairedMachine(bomDefs, m)) return { success: false, error: `${label(m)} joins its paired BOM automatically — it cannot be joined by hand.` };
      if (!isActiveBuildForJoin(m)) return { success: false, error: `${label(m)} is not in Active Builds any more — refresh the page.` };
    }
    const ga = effGroupOf(machineLog, a), gb = effGroupOf(machineLog, b);   // a group of one is not joined
    if (ga && gb) return { success: false, error: sameId(ga, gb) ? "These machines are already joined." : "Both machines are already joined with other machines — unjoin one first." };
    const gid0 = ga || gb;
    const group0 = gid0 ? (machineLog || []).filter((x) => x && sameId(x.trialGroupId, gid0)) : [];
    if ((gid0 ? group0.length + 1 : 2) > TRIAL_GROUP_MAX) return { success: false, error: `At most ${TRIAL_GROUP_MAX} machines can be joined.` };
    // All in Trial: the existing Trial join, unchanged.
    if (trial.join && !(a.trialGroupId && !ga) && !(b.trialGroupId && !gb) && [a, b, ...group0].every(inTrialAccepted)) return trial.join({ machineId, partnerId });   // a lone old group id goes through join_machine_group

    let gid = gid0 || newLocalGroupId();
    const undo = setGroup([a.id, b.id], gid);   // local write first
    if (isSupabaseEnabled()) {
      const r = await joinMachineGroup(a.id, b.id);
      if (!r.success) { undo(); return { success: false, error: r.error || "Could not join the machines", code: r.code }; }
      if (r.trialGroupId && !sameId(r.trialGroupId, gid)) { setGroup([a.id, b.id], r.trialGroupId); gid = r.trialGroupId; }
    } else {
      const members = [...group0, ...[a, b].filter((x) => !sameId(x.trialGroupId, gid0))];
      logAudit({
        type: "machine_pair_joined", module: "Machine",
        action: `Machines joined: ${members.map(label).join(" + ")}`,
        ref: a.bomKey, serialNo: a.serialNo || "", newValue: { trialGroupId: gid },
        details: { trialGroupId: gid, machineId: a.id, partnerId: b.id, machineIds: members.map((x) => x.id), serials: members.map((x) => x.serialNo || ""), anyDepartment: true },
      });
    }
    return { success: true, trialGroupId: gid };
  };

  const handleLeaveMachineGroup = async ({ machineId }) => {
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    if (!who()) return { success: false, error: "Only Trial (Finish & Transfer), Admin or Super Admin can unjoin machines." };
    const m = find(machineId);
    if (!m) return { success: false, error: "Machine not found" };
    if (!m.trialGroupId) return { success: false, error: "This machine is not joined." };
    if (isPairedMachine(bomDefs, m)) return { success: false, error: "This machine joins its paired BOM automatically. Remove “Always joins with BOM” in BOM edit first." };
    // The Trial rules (all in Trial, or a half-finished group send): the existing Unjoin, unchanged.
    if (trial.leave && (canLeaveTrialGroup(machineLog, m) || canLeavePartlySentTrialGroup(machineLog, m, currentUser))) return trial.leave({ machineId });
    if (!canLeaveMachineGroup(machineLog, m, bomDefs)) return { success: false, error: "Already sent on to Ready — the join can no longer be removed." };
    const gid = m.trialGroupId;
    const members = trialGroupMembers(machineLog, m);
    const ids = members.length <= 2 ? members.map((x) => x.id) : [m.id];   // one left on its own: single again
    const undo = setGroup(ids, null);   // local write first
    if (isSupabaseEnabled()) {
      const r = await leaveMachineGroup(m.id);
      if (!r.success) { undo(); return { success: false, error: r.error || "Could not unjoin the machine", code: r.code }; }
    } else {
      logAudit({
        type: "machine_pair_unjoined", module: "Machine",
        action: `Machine unjoined: ${label(m)} (group was ${members.map(label).join(" + ")})`,
        ref: m.bomKey, serialNo: m.serialNo || "", oldValue: { trialGroupId: gid },
        details: { trialGroupId: gid, machineId: m.id, machineIds: members.map((x) => x.id), serials: members.map((x) => x.serialNo || ""), anyDepartment: true },
      });
    }
    return { success: true };
  };

  /** Join one paired pair { a, b } from pairedAutoJoinPlan (called by PairedAutoJoin). */
  const handleAutoJoinPaired = async ({ machineId, partnerId }) => {
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    const plan = pairedAutoJoinPlan(machineLog, bomDefs).find((p) => (sameId(p.a.id, machineId) && sameId(p.b.id, partnerId)) || (sameId(p.a.id, partnerId) && sameId(p.b.id, machineId)));
    if (!plan) return { success: false, error: "These machines are not a paired BOM with the same serial any more." };
    const { a, b } = plan;
    let gid = newLocalGroupId();
    const undo = setGroup([a.id, b.id], gid);   // local write first
    if (isSupabaseEnabled()) {
      const r = await autoJoinPairedMachine(a.id);
      if (!r.success || !r.trialGroupId) { undo(); return { success: false, error: (r && r.error) || "The database did not join the machines", code: r && r.code }; }
      // The database answered with a's OWN existing group: a is already joined (its partner is hidden from this
      // user by department RLS) and nothing was joined — put the screen back.
      if (a.trialGroupId && sameId(r.trialGroupId, a.trialGroupId)) { undo(); return { success: false, error: "Already joined.", alreadyJoined: true }; }
      if (!sameId(r.trialGroupId, gid)) { setGroup([a.id, b.id], r.trialGroupId); gid = r.trialGroupId; }
    } else {
      logAudit({
        type: "machine_pair_auto_joined", module: "Machine",
        action: `Paired machines joined automatically: ${label(a)} + ${label(b)}`,
        ref: a.bomKey, serialNo: a.serialNo || "", newValue: { trialGroupId: gid },
        details: { trialGroupId: gid, machineId: a.id, partnerId: b.id, machineIds: [a.id, b.id], serials: [a.serialNo || "", b.serialNo || ""], bomKeys: [a.bomKey, b.bomKey] },
      });
    }
    return { success: true, trialGroupId: gid };
  };

  return { handleJoinMachines, handleLeaveMachineGroup, handleAutoJoinPaired };
}

export { PairedAutoJoin } from "./PairedAutoJoin.js";   // re-exported so the app shell imports one file
