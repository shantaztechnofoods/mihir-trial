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
// The refusal of an action on a held machine ({ success: false, error }), or
// null when the machine is not held. `notify(msg)` runs before the refusal
// (e.g. the Change-stage flash); `named` puts the serial (or BOM) in front.
export function refuseIfHeld(machine, notify = null, named = false) {
  const msg = holdBlockMsg(machine);
  if (!msg) return null;
  if (typeof notify === "function") notify(msg);
  return { success: false, error: named ? `${machine.serialNo || machine.bomKey}: ${msg}` : msg };
}
// The release checks (owner 2026-12-09): on hold, a written reason of 3+
// letters, a logged-in user, not finished. No role, permission or department
// check. Returns the refusal, or null when the release may go ahead.
export function releaseRefusal(machine, user, reason) {
  if (!machine || !machine.holdActive) return { success: false, error: "This machine is not on hold." };
  const relErr = releaseReasonError(String(reason || "").trim());
  if (relErr) return { success: false, error: relErr };
  if (!mayReleaseHold(user, machine)) return { success: false, error: "A finished machine cannot be released." };
  return null;
}
