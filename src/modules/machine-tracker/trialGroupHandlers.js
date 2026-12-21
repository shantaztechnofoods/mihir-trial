// src/modules/machine-tracker/trialGroupHandlers.js — 2026-12-14 (owner 13:48 / 13:54 / 13:57 IST):
// "ट्रायल वाला डिपार्टमेंट दोनों को अलग अलग एक्सेप्ट कर लेगा ... अटैच ... ट्रायल रिपोर्ट भर देगा तो हो जाएगा".
// handleJoinTrialGroup / handleLeaveTrialGroup — Join machine / Unjoin on a machine accepted in Trial.
// Supabase: join_trial_group / leave_trial_group (migration 104) are the authority and write the
// audit row (machine_pair_joined / machine_pair_unjoined) in the same transaction. Local mode: the
// app's own copy changes and the audit row is written here. Same pattern as serialCorrection.js.
// finishTrialWithGroup — the Trial → Ready send of a joined group: ONE certificate, every machine
// sent (one hand-over each, each audited by handleFinishTransfer). A single machine: exactly as before.
import { isSupabaseEnabled } from "../../config/env.js";
import { sameId } from "../../utils/sameId.js";
import { joinTrialGroup, leaveTrialGroup } from "../../stores/machinesStore.js";
import { trialTimeOf } from "../../utils/handoverLogic.js";
import { inTrialAccepted, trialGroupMembers, canJoinTrialGroup, canLeaveTrialGroup, canLeavePartlySentTrialGroup, trialGroupSentToReady, groupCertificate, trialGroupReadyProblem, TRIAL_GROUP_MAX, machineShortLabel, trialGroupUnscoped } from "./trialGroupRules.js";

const newLocalGroupId = () => `tg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function createTrialGroupHandlers(shell) {
  const { currentUser, machineLog, setMachineLog, logAudit, canDo } = shell;
  const who = () => canJoinTrialGroup({ currentUser, canDo, myDepartments: (currentUser && currentUser.departments) || [], unscoped: trialGroupUnscoped(canDo) });
  const find = (id) => (machineLog || []).find((x) => x && sameId(x.id, id));
  const label = (m) => `${m.bomKey} ${machineShortLabel(m)}`;

  const handleJoinTrialGroup = async ({ machineId, partnerId }) => {
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    if (!who()) return { success: false, error: "Only Trial (Finish & Transfer), Admin or Super Admin can join machines." };
    const a = find(machineId), b = find(partnerId);
    if (!a || !b) return { success: false, error: "Machine not found" };
    if (sameId(a.id, b.id)) return { success: false, error: "Pick another machine to join." };
    for (const m of [a, b]) if (!inTrialAccepted(m)) return { success: false, error: `${label(m)} is not waiting in Trial — accept it in Trial first.` };
    if (a.trialGroupId && b.trialGroupId) return { success: false, error: sameId(a.trialGroupId, b.trialGroupId) ? "These machines are already joined." : "Both machines are already joined with other machines — unjoin one first." };
    const gid0 = a.trialGroupId || b.trialGroupId;
    const size = gid0 ? (machineLog || []).filter((x) => x && sameId(x.trialGroupId, gid0)).length + 1 : 2;
    if (size > TRIAL_GROUP_MAX) return { success: false, error: `At most ${TRIAL_GROUP_MAX} machines can be joined for one trial.` };

    let gid = gid0;
    if (isSupabaseEnabled()) {
      const r = await joinTrialGroup(a.id, b.id);
      if (!r.success) return { success: false, error: r.error || "Could not join the machines" };
      gid = r.trialGroupId || gid0;
    } else {
      gid = gid0 || newLocalGroupId();
    }
    setMachineLog((prev) => prev.map((m) => (sameId(m.id, a.id) || sameId(m.id, b.id) ? { ...m, trialGroupId: gid } : m)));
    if (!isSupabaseEnabled()) {
      const members = [...(machineLog || []).filter((x) => x && gid0 && sameId(x.trialGroupId, gid0)), ...[a, b].filter((x) => !x.trialGroupId)];
      logAudit({
        type: "machine_pair_joined", module: "Machine",
        action: `Trial machines joined: ${members.map(label).join(" + ")}`,
        ref: a.bomKey, serialNo: a.serialNo || "", newValue: { trialGroupId: gid },
        details: { trialGroupId: gid, machineId: a.id, partnerId: b.id, machineIds: members.map((x) => x.id), serials: members.map((x) => x.serialNo || "") },
      });
    }
    return { success: true, trialGroupId: gid };
  };

  const handleLeaveTrialGroup = async ({ machineId }) => {
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    if (!who()) return { success: false, error: "Only Trial (Finish & Transfer), Admin or Super Admin can unjoin machines." };
    const m = find(machineId);
    if (!m) return { success: false, error: "Machine not found" };
    if (!m.trialGroupId) return { success: false, error: "This machine is not joined." };
    // 2026-12-15: a half-finished group send (one machine already sent to Ready) — Admin may unjoin this one.
    const partly = !canLeaveTrialGroup(machineLog, m) && canLeavePartlySentTrialGroup(machineLog, m, currentUser);
    if (!canLeaveTrialGroup(machineLog, m) && !partly) return { success: false, error: "Already sent on from Trial — the join can no longer be removed." };
    const gid = m.trialGroupId;
    const members = trialGroupMembers(machineLog, m);
    if (isSupabaseEnabled()) {
      const r = await leaveTrialGroup(m.id);
      if (!r.success) return { success: false, error: r.error || "Could not unjoin the machine" };
    }
    const dissolve = members.length <= 2 && !partly;   // one left on its own: single again (same as the database); partly sent: only this machine leaves
    setMachineLog((prev) => prev.map((x) => ((dissolve ? sameId(x.trialGroupId, gid) : sameId(x.id, m.id)) ? { ...x, trialGroupId: null } : x)));
    if (!isSupabaseEnabled()) {
      logAudit({
        type: "machine_pair_unjoined", module: "Machine",
        action: `Trial machine unjoined: ${label(m)} (group was ${members.map(label).join(" + ")})`,
        ref: m.bomKey, serialNo: m.serialNo || "", oldValue: { trialGroupId: gid },
        details: { trialGroupId: gid, machineId: m.id, machineIds: members.map((x) => x.id), serials: members.map((x) => x.serialNo || "") },
      });
    }
    return { success: true };
  };

  return { handleJoinTrialGroup, handleLeaveTrialGroup };
}

export { trialTimeOf };   // 2026-12-16: each joined machine's own Trial time (lives in utils/handoverLogic.js)

/**
 * Trial → Ready for the machine the certificate was filled on. Joined group: the SAME certificate
 * (with the group block listing every machine) goes on every machine and each one is sent to Ready
 * through the normal Finish & Transfer (its own hand-over and audit), checked first so a problem on
 * one machine stops the send before anything moves. Single machine: one call, exactly as before.
 * @returns the first machine's result, plus { group: n, sent: [...ids] } for a group.
 */
export async function finishTrialWithGroup(onFinishTransfer, machineLog, machine, payload, readyBlock = () => "", timeFor = null) {
  const fresh = (machineLog || []).find((x) => x && sameId(x.id, machine.id)) || machine;
  const members = trialGroupMembers(machineLog, fresh);
  if (members.length < 2) return onFinishTransfer(payload);
  // A machine of the group already sent to Ready (an earlier send stopped half-way) is skipped;
  // the others are sent now with the same certificate.
  // 2026-12-15: also skipped once Ready has accepted it (it was stuck "not waiting in Trial any more").
  const toSend = [fresh, ...members.slice(1).filter((x) => !trialGroupSentToReady(x))];
  const problem = trialGroupReadyProblem(toSend, readyBlock);
  if (problem) return { success: false, error: problem };
  // 2026-12-16: the certificate's machine keeps the time the popup showed; every other machine its own.
  const owns = new Map(toSend.map((m) => [m, timeFor && m !== fresh ? timeFor(m) : null]));
  // The DB refuses an over-target hand-over with no reason (021 handover_narration_when_over):
  // stop before anything moves (the certificate asks for the reason when any joined machine is over).
  const lateNoReason = String(payload.overrunNarration || "").trim() ? null
    : toSend.find((m) => { const o = owns.get(m); return o && o.actualDurationMinutes > o.expectedDurationMinutes; });
  if (lateNoReason) return { success: false, error: `${lateNoReason.bomKey || "Machine"}${lateNoReason.serialNo ? ` · S/N ${lateNoReason.serialNo}` : ""}: Trial took longer than the target — write the reason to continue.` };
  const cert = groupCertificate(payload.trialCertificate, members);
  const sent = [];
  let first = null;
  for (const m of toSend) {
    const own = owns.get(m);
    const res = await onFinishTransfer({ ...payload, ...(own ? { expectedDurationMinutes: own.expectedDurationMinutes, actualDurationMinutes: own.actualDurationMinutes } : {}), machineId: m.id, trialCertificate: cert });
    if (!first) first = res;
    if (res && res.success === false) {
      if (!sent.length) return res;
      const left = toSend.filter((x) => !sent.includes(x.id)).map(machineShortLabel).join(", ");
      return { success: false, error: `${sent.length} of ${toSend.length} joined machines were sent to Ready. Not sent: ${left} — ${res.error || "unknown error"}. Press Finish on that machine to send it with the same certificate.`, partial: true, sent };
    }
    sent.push(m.id);
  }
  return { ...(first || { success: true }), group: sent.length, sent };
}

export { createMachineJoinHandlers, PairedAutoJoin } from "./machineJoinLazy.js";   // 2026-12-21 (owner 12-18 19:08 / 12-21 11:38): re-exported for handlers.js (at its line cap); machineJoinLazy.js loads machineJoinHandlers.js on first use (size budget)
