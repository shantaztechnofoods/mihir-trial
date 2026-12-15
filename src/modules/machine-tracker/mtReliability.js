// 2026-12-15 (owner 23:27, "fix the small coding bugs without changing logic") —
// reliability helpers for the locked Machine Tracker. Pure, unit-tested in
// tests/mtReliability.test.mjs + tests/mtReliabilityHandlers.test.mjs. They
// change no rule, no permission and no data shape: a failed / thrown save is
// reported instead of leaving a dialog stuck, the screen goes back to what the
// database kept, one toast's timer never clears another, and a second tap while
// the first save is running is ignored.
import { sameId } from "../../utils/sameId.js";
import { BUSY_RESULT } from "../../utils/inFlight.js";

export { BUSY_RESULT };

// Runs a save and turns a throw into the ordinary failure result, so the
// caller's existing "r.success === false" branch resets its "Saving…" flag
// and shows the error (Hold, Part received, Issue part, Delete, Pull back).
export async function settleSave(fn, fallback = "Could not save.") {
  try {
    return await fn();
  } catch (e) {
    return { success: false, error: (e && e.message) || fallback };
  }
}

// A store call that throws is answered like a refusal ({ success:false }).
export const settleError = (e) => ({ success: false, error: (e && e.message) || String(e) });

// A double-tap answer from the in-flight guard (utils/inFlight.js BUSY_RESULT):
// the first tap is still saving, so the screen keeps showing that save.
export const isBusyResult = (r) => !!(r && r.busy === true);

// Shows `toast` and clears only that same toast after `dur` ms. An older
// toast's timer leaves a newer toast (e.g. the urgent "NOT SAVED") alone.
export function showOwnToast(setToast, toast, dur, later = setTimeout) {
  setToast(toast);
  return later(() => setToast((t) => (t === toast ? null : t)), dur);
}

// Change stage refused / thrown: put the row back on the stage the database
// kept — only while the row still shows this change (a newer change wins).
export function rollbackStageRow(m, before, machineId, newStage) {
  if (!before || !sameId(m.id, machineId) || m.stage !== newStage) return m;
  return { ...m, stage: before.stage, status: before.status, completedDate: before.completedDate, history: before.history, currentDepartment: before.currentDepartment, departmentEnteredAt: before.departmentEnteredAt };
}

// Start Production (Assemble): the machines whose save failed (not stale) go
// back on the rack exactly as they were before the tap.
export function restoreRackRows(prev, results, targets) {
  const back = new Map();
  results.forEach((r, i) => { if (r && !r.success && !r.stale && targets[i]) back.set(String(targets[i].id), targets[i]); });
  return prev.map((m) => {
    const t = m.stage === "Assembly" ? back.get(String(m.id)) : null;
    return t ? { ...m, stage: t.stage, status: t.status, history: t.history, currentDepartment: t.currentDepartment, departmentEnteredAt: t.departmentEnteredAt } : m;
  });
}

// Start Production double tap: machine ids whose start is still saving. Module
// level, so it survives the per-render re-creation of the handlers. Returns the
// release function, or null when one of the machines is already starting.
const startingMachineIds = new Set();
export function claimStart(targets) {
  const keys = targets.map((m) => String(m.id));
  if (keys.some((k) => startingMachineIds.has(k))) return null;
  keys.forEach((k) => startingMachineIds.add(k));
  return () => keys.forEach((k) => startingMachineIds.delete(k));
}
