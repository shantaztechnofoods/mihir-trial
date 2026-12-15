// 2026-12-15 (owner 23:27, "fix the small coding bugs without changing logic") —
// reliability helpers for the locked Machine Tracker. Pure, unit-tested in
// tests/mtReliability.test.mjs. They change no rule, no permission and no data
// shape: they only make sure a failed / thrown save is reported instead of
// leaving a dialog stuck, and that one toast's timer never clears another.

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

// A double-tap answer from the in-flight guard (utils/inFlight.js BUSY_RESULT):
// the first tap is still saving, so the screen keeps showing that save.
export const isBusyResult = (r) => !!(r && r.busy === true);

// Shows `toast` and clears only that same toast after `dur` ms. An older
// toast's timer leaves a newer toast (e.g. the urgent "NOT SAVED") alone.
export function showOwnToast(setToast, toast, dur, later = setTimeout) {
  setToast(toast);
  return later(() => setToast((t) => (t === toast ? null : t)), dur);
}
