// src/modules/machine-tracker/lateMachines.js — ONE "late" list for every late count on
// Machine Tracker (owner 2026-12-18 11:04: "the 'late' count will be the same everywhere").
//
// Before: one admin screen showed four different late numbers — the Today chip counted the
// On HOLD list (manual hold + accept overdue), the Today line used its own loop, the delay
// card added manual holds, and My work counted its own rows. Now every counter reads
// lateMachines().length and the "late" chip filter lists exactly these machines.
//
// What makes ONE machine late is NOT changed here — the page passes its existing rule as
// isLate (the card's own late text): a hand-over waiting to be accepted past its accept
// deadline ("ON HOLD — accept deadline passed"), otherwise over the department target
// ("⏰ Late by …", closed days paused). This file only decides WHICH machines are counted:
//   - not finished, not on the rack (stage "BOM Issued"),
//   - not on a manual ON HOLD (its timer is paused; it is counted as "on hold" instead,
//     the same rule the Today line and My work already used),
//   - in scope: depts = null → every machine (admin); else the department that must act now —
//     the receiving department while a hand-over waits to be accepted, otherwise the machine's
//     current department.
// 2026-12-31 (bug hunt A, owner rule 53): the department that must act now is ownerDeptOf (src/utils/ownerDept.js),
// the same owner as the Today line (mtUx todayCounts), the department buttons and the Dashboard: a hand-over to the
// next WORKING department belongs to the receiver; Trial → Ready and a hand-over parked on the rack stay with the
// sender. Before, a late Trial → Ready hand-over counted for "Ready" (no such department login) and was missing
// from Trial's late count while Trial's Today line showed it.
// Pure: no React, no DOM, no database.
import { ownerDeptOf } from "../../utils/ownerDept.js";

export function lateMachines({ machines = [], depts = null, isLate = () => false, handoverOf = () => null, isParked = () => false } = {}) {
  const all = !Array.isArray(depts);
  const mine = new Set(all ? [] : depts);
  return (Array.isArray(machines) ? machines : []).filter((m) => {
    if (!m || m.status === "completed" || m.stage === "BOM Issued" || m.holdActive) return false;
    if (!all) {
      const h = handoverOf(m);
      const dept = ownerDeptOf(m, h, isParked);
      if (!mine.has(dept)) return false;
    }
    return !!isLate(m);
  });
}

// Set of machine ids (as strings) for quick "is this machine in the late list" checks.
export function lateIdSet(list) {
  return new Set((list || []).map((m) => String(m && m.id)));
}
