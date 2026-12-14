// 2026-12-07 — Machine Tracker regression fixes (fix/mt-regressions).
// Pure helpers, no React, no database. Unit-tested in tests/mtRegressions.test.mjs.

// ── Finish & Transfer: two phones (same login) press Finish at once ────────
// A create refused by the one-pending-per-machine index on the FIRST try means
// another phone / tab sent this machine first: never adopt that row (it would
// write a second history line, audit and WhatsApp). Only a retry of this very
// send may adopt a row its earlier, lost-answer attempt committed.
import { sameId } from "../../utils/sameId.js";   // 2026-12-14 (owner 17:58): one safe id compare — number vs string match, null never matches
export const SENT_ELSEWHERE_MSG = "This machine was just sent from another phone. Refresh to see it.";
export function isDuplicatePendingError(error) {
  return /already in progress|duplicate key|23505|one_pending/i.test(String(error || ""));
}
export function mayAdoptAfterCreateFailure({ retryOfSend = false, error = "" } = {}) {
  if (retryOfSend) return true;
  return !isDuplicatePendingError(error);
}
// An adopted hand-over the machine already links to was finished (history,
// audit, WhatsApp) by the device that created it: do not do it again.
export function adoptedAlreadyLinked(lock, handoverId) {
  return !!(lock && lock.pendingHandoverId != null && sameId(lock.pendingHandoverId, handoverId));
}

// ── "Sent, but N jobs not saved — tap to retry" ────────────────────────────
// Before a Retry the hand-over is read again: after an Undo / pull-back
// (cancelled) nothing is saved; when it cannot be read the toast stays.
export function followUpRetryGate(handover) {
  if (!handover) return "unknown";
  if (handover.status === "cancelled") return "cancelled";
  return "run";
}
export const RETRY_CANCELLED_TEXT = "Not saved — the transfer was taken back (Undo or pull-back). Nothing to retry.";
// Open retry toasts ({ handoverId: toastId }) whose hand-over was taken back.
export function retryToastsToClear(open, handovers) {
  const byId = new Map((handovers || []).filter(Boolean).map((h) => [String(h.id), h]));
  return Object.keys(open || {}).filter((id) => {
    const h = byId.get(String(id));
    return !!h && h.status === "cancelled";
  });
}
// One message, not two: the retry toast carries the failed items and the
// first reason, instead of a separate red toast per item.
export function followUpRetryDescription(failed) {
  const list = Array.isArray(failed) ? failed.filter(Boolean) : [];
  const labels = list.map((t) => t.label).filter(Boolean).slice(0, 3).join(" · ");
  const why = list.map((t) => t.error).find((e) => e && e !== "unknown error");
  return [labels, why].filter(Boolean).join(" — ");
}
// The words before ", but N jobs not saved": an Assembly rack machine goes
// back on its rack, it is not "sent to Mechanical".
export function finishVerb({ bomKey = "", toDepartment = "", backToRack = false, rackLabel = "" } = {}) {
  return backToRack
    ? `${bomKey} · Assembled — back on ${rackLabel || "the rack"}`
    : `${bomKey} sent to ${toDepartment}`;
}

// ── Hold / Resume: the database rule (migrations 058 + 063) ───────────────
// machine_append_history lets a user change a machine only when they are
// unscoped (Admin / Super Admin, or Machines → updateStage / configDept /
// release) or the machine's CURRENT department is one of theirs ("BOM Issued"
// counts as Assembly). A receiving department does not own the machine until
// it accepts it, so it may not Hold / Resume it. A user with no department
// list stays allowed here, as before (the database decides; such a user can
// see no machine there anyway).
export function holdAllowedByDb({ isAdmin = false, canDo = null, departments = [], machine = null } = {}) {
  if (!machine) return false;
  if (isAdmin) return true;
  if (typeof canDo === "function" && ["updateStage", "configDept", "release"].some((a) => canDo("machines", a))) return true;
  const depts = (Array.isArray(departments) ? departments : []).filter(Boolean);
  if (!depts.length) return true;
  const now = machine.currentDepartment || machine.stage || "";
  const eff = now === "BOM Issued" ? "Assembly" : now;
  return !!eff && depts.includes(eff);
}

// ── Accept: the audit after a lost reply ───────────────────────────────────
// A machine move whose answer was lost (timeout) but which did commit is seen
// as "already moved" by the next attempt. When THIS device sent that write,
// the move is ours and its audit entry must still be written.
export function createLostReplyTracker() {
  const sent = new Set();
  return {
    // Wrap one write: remembered until it answers success or stale.
    wrap: (key, write) => async (...args) => {
      const k = String(key);
      sent.add(k);
      const r = await write(...args);
      if (r && (r.success || r.stale)) sent.delete(k);
      return r;
    },
    // The final result of the move: "already moved" by our own lost write is a
    // move by us. A failed move keeps the mark, so a later "Accept again" that
    // finds the machine moved still counts it as ours.
    settle: (key, r) => {
      const k = String(key);
      const ours = sent.has(k);
      if (r && r.success) sent.delete(k);
      if (r && r.success && r.alreadyMoved && ours) return { ...r, alreadyMoved: false, recoveredLostReply: true };
      return r;
    },
    has: (key) => sent.has(String(key)),
  };
}
