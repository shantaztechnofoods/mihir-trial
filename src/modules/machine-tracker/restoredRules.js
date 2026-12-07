// SHANTAZ ERP — Machine Tracker rules restored on the owner's yes (2026-12-07 17:29:
// "the features that were removed to make it look nice should be brought back, in
// Trial and Live"; and "yes" to Ready being blocked while jobs are pending).
// Pure helpers (no React; only the store's pure pendingItemIsOpen), unit-tested in tests/restoredMtFeatures.test.mjs.
// Each one is the ORIGINAL logic, taken back from git history:
//   * readyBlockedError        — c118611 / PR #43 removed it (App.jsx, 2026-10-30 gate)
//   * finishTeamProblem /
//     finishTeamPayload        — be7af20 / PR #52 + 3ff54f7 / PR #58 removed the worker
//                                picker, Main Employee, Acting Main and the signature
//   * manualCriticalNeedsSerial — be7af20 / 95abbc2 made the serial of a manually raised
//                                critical part optional

import { pendingItemIsOpen } from "../../stores/pendingItemsStore.js";

// ── Item 1: no READY while a pending / owed job is open ─────────────────────
// A machine is never Ready while a pending job on it is open (a part still to
// be received, work still to be completed). Every path to Ready — Finish &
// Transfer (Trial → Ready) and Accept into Ready — asks this. Faults and owed
// jobs alike, judged by the store's own pendingItemIsOpen: a PART that is fully
// received is done even while its status is still "open" (a Stores-only
// receiver cannot resolve it — pending-jobs/handlers.js), so it never blocks.
export const openJobsBlockingReady = (pendingItems, machineId) =>
  (pendingItems || []).filter((p) => p && String(p.machineId) === String(machineId) && pendingItemIsOpen(p));

const jobLabel = (p) => {
  const what = String(p.itemName || p.itemCode || p.description || "Pending job").trim();
  const qty = p.qty != null && p.qty !== "" ? ` × ${p.qty}` : "";
  return `${what}${qty}${p.assignedDepartment ? ` (${p.assignedDepartment})` : ""}`;
};

// null when the machine may become Ready, otherwise the message that names
// every open job, so the worker knows exactly what is left.
export function readyBlockedError(pendingItems, machineId) {
  const open = openJobsBlockingReady(pendingItems, machineId);
  if (open.length === 0) return null;
  return `Cannot be Ready — ${open.length} pending job${open.length === 1 ? "" : "s"} still open: ${open.map(jobLabel).join("; ")}. Complete them in Pending Jobs first.`;
}

// ── Items 2 + 3: Finish & Transfer workers, Main Employee, signature ───────
// Everyone who may be recorded as having worked in a department: ERP logins
// assigned to it, plus the factory workers from Settings → Employees.
export function finishTeamPeople(allUsers, employeeMembers, dept) {
  const logins = (allUsers || []).filter((u) => u && u.status !== "disabled" && Array.isArray(u.departments) && u.departments.includes(dept))
    .map((u) => ({ id: u.id, name: u.fullName || u.username || u.id, login: true }));
  const workers = (employeeMembers || []).filter((m) => m && m.active && Array.isArray(m.departments) && m.departments.includes(dept))
    .map((m) => ({ id: `emp:${m.id}`, name: m.name, login: false }));
  return [...logins, ...workers];
}

// The first thing still missing on the Finish & Transfer team block, or null.
// field = the data- selector that turns red; title / message = the original texts.
export function finishTeamProblem({ workedBy, mainEmployeeId, mainSigSvg, actingMainId = null, isAdmin = false, fromDepartment = "" }) {
  const list = Array.isArray(workedBy) ? workedBy : [];
  if (list.length === 0) return { field: "[data-team-picker]", title: "Workers required", message: `Pick at least one worker from ${fromDepartment}.` };
  if (!mainEmployeeId || !list.includes(mainEmployeeId)) return { field: "[data-team-picker]", title: "Main Employee required", message: "Pick the Main / Responsible Employee." };
  if (!mainSigSvg || !String(mainSigSvg).trim()) return { field: "[data-finish-sign]", title: "Signature required", message: "The Main Employee must sign to confirm this department's work." };
  if (actingMainId && (!isAdmin || actingMainId !== mainEmployeeId)) return { field: "[data-team-picker]", title: "Acting Main Employee", message: "Only an admin can assign an Acting Main Employee, and they must be the Main Employee who signs." };
  return null;
}

// What the hand-over records: only real login ids go into the DB's worked_by
// uuid[] column; the snapshot keeps every name (logins and factory workers).
export function finishTeamPayload({ workedBy, mainEmployeeId, actingMainId = null, allUsers = [], employeeMembers = [], currentUser = null }) {
  const list = Array.isArray(workedBy) ? workedBy : [];
  const authWorkedBy = list.filter((id) => !String(id).startsWith("emp:"));
  const workedBySnapshot = list.map((id) => {
    if (String(id).startsWith("emp:")) {
      const empId = id.slice(4);
      const m = (employeeMembers || []).find((x) => x.id === empId);
      return { id, type: "emp", name: m?.name || empId, main: id === mainEmployeeId || undefined };
    }
    const u = (allUsers || []).find((x) => x.id === id);
    const entry = { id, type: "auth", fullName: u?.fullName || null, username: u?.username || null, main: id === mainEmployeeId || undefined };
    if (actingMainId && id === actingMainId) {
      entry.acting = true;
      entry.actingAssignedBy = currentUser?.id || null;
      entry.actingAssignedByName = currentUser?.fullName || currentUser?.username || null;
    }
    return entry;
  });
  const mainIsLogin = !!mainEmployeeId && !String(mainEmployeeId).startsWith("emp:");
  const main = workedBySnapshot.find((w) => w.id === mainEmployeeId) || {};
  return {
    workedBy: authWorkedBy,
    workedBySnapshot,
    mainEmployeeId: mainIsLogin ? mainEmployeeId : null,
    mainEmployeeRef: mainEmployeeId || null,
    mainEmployeeName: main.name || main.fullName || main.username || null,
  };
}

// The crew remembered for the next machine: an acting Main Employee is a one-off.
export const finishCrewToRemember = ({ workedBy, mainEmployeeId, actingMainId = null }) => ({
  members: actingMainId ? (workedBy || []).filter((x) => x !== actingMainId) : (workedBy || []),
  mainId: actingMainId && mainEmployeeId === actingMainId ? null : mainEmployeeId,
});

// ── Item 14: serial of a manually raised critical part ──────────────────────
// A part the Item Master already rules on (critical serial / checkbox item)
// keeps the Item Master's rule. A part the operator raised as Critical = Yes
// with "Serial Number" or "Both" needs one serial per received unit again.
export function manualCriticalNeedsSerial(p, inv) {
  if (!p || !p.critical) return false;
  if (inv && inv.isCritical) return false;
  const mode = (p.criticalChecks && p.criticalChecks.mode) || p.criticalMode || "both";
  return mode !== "checks";
}
