// SHANTAZ ERP — the ON HOLD rule shared by Machine Tracker, Trial Certificate
// and Outward (rack remove). Pure: no React, no store. Unit-tested in
// tests/mtHoldReleaseOnly.test.mjs.
// ── 2026-12-09 owner rule: a machine ON HOLD allows ONLY Release ──────────
// Owner, 2026-12-09 09:48 IST: a held machine can only be taken off hold, the
// release needs a written reason, and every user may release. Start
// production, Change stage, Finish & Transfer, Accept, rack fill / remove /
// send, pull back and the Trial Certificate are all refused while it is held.
export const HOLD_BLOCK_MSG = "Machine is on hold — release it first";
export const RELEASE_REASON_MIN = 3;
// The refusal text for an action on this machine, or "" when it is not held.
export function holdBlockMsg(machine) {
  return machine && machine.holdActive ? HOLD_BLOCK_MSG : "";
}
// "" when the release reason is fine; otherwise the message to show.
export function releaseReasonError(reason) {
  const t = String(reason == null ? "" : reason).trim();
  if (!t) return "Write why the hold is being released.";
  if (t.length < RELEASE_REASON_MIN) return `Write at least ${RELEASE_REASON_MIN} letters for the release reason.`;
  return "";
}
// Release is open to every logged-in user who sees the machine: no role,
// permission or department check (the database may still refuse; see the PR).
export function mayReleaseHold(user, machine) {
  return !!(user && user.id && machine && machine.holdActive && machine.status !== "completed");
}
