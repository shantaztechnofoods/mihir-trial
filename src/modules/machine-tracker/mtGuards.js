// 2026-12-07 — Machine Tracker safety guards (fix/mt-outward-guards, audit
// /hunt/outward-bom-mt.md findings 3, 5 and 8). Pure guards: a valid flow
// behaves exactly as before. No React. The database access is injected, so
// every helper is unit-tested in tests/mtOutwardGuards.test.mjs.
import { sameId } from "../../utils/sameId.js";   // 2026-12-14 (owner 17:58): one safe id compare — number vs string match, null never matches
import { acceptScopeOk } from "../../utils/handoverLogic.js";
import { isAdminUser } from "../../utils/stockEntryUndo.js";
import { createLostReplyTracker } from "./mtSafety.js";
export { trialToReadyBlock } from "./readyRules.js";   // 2026-12-09 (owner): Trial → Ready refused while a pending job is open

// ── Finding 5: Ready with no Trial Certificate ─────────────────────────────
// The certificate is linked to the machine in a second write after the
// Trial → Ready hand-over is created. When that write is lost, the hand-over
// waits with no certificate behind it, and accepting it made the machine
// Ready without one. The Ready accept re-reads the machine and refuses.
export const READY_NO_CERT_MSG = "The Trial Certificate of this machine is not saved — it cannot become READY. Ask an admin to pull it back to Trial, then Trial fills the certificate and sends it again.";
export const READY_CERT_UNREAD_MSG = "Could not check the Trial Certificate — check the connection and try again. The machine has not been accepted.";
export function hasTrialCertificate(cert) {
  return !!cert && typeof cert === "object" && Object.keys(cert).length > 0;
}
// `lock` is a fresh read ({ trialCertificate }) in Supabase mode, or null when
// the read failed; `localMachine` is used in local mode (no database).
export function readyCertificateCheck({ supabase = false, lock = null, localMachine = null } = {}) {
  if (supabase) {
    if (!lock) return { ok: false, error: READY_CERT_UNREAD_MSG };
    return hasTrialCertificate(lock.trialCertificate) ? { ok: true } : { ok: false, error: READY_NO_CERT_MSG };
  }
  return hasTrialCertificate(localMachine && localMachine.trialCertificate) ? { ok: true } : { ok: false, error: READY_NO_CERT_MSG };
}

// ── Finding 8: a second person accepting through the resume path ───────────
// "Accept again" (resume) finishes a half-saved Accept. When someone ELSE
// already accepted the hand-over, this user only finishes moving the machine:
// their rating, checklist and jobs are not saved a second time.
export function isOtherAcceptorResume(resumeAccept, handover, user) {
  if (!resumeAccept || !handover || !user || !user.id) return false;
  return handover.acceptedBy != null && String(handover.acceptedBy) !== String(user.id);
}
export function alreadyAcceptedText(handover) {
  const who = (handover && handover.acceptedByName) || "someone else";
  return `Already accepted by ${who} — the machine was moved; nothing else was saved again.`;
}

// ── Finding 3: a half-failed pull-back leaves the machine stuck ────────────
// The pull-back cancels the hand-over first and clears the machine's link in a
// second write. When that write is lost, the machine points at a CANCELLED
// hand-over for good: Finish, stage change and a second pull-back are all
// refused. Like findStuckAccepts, only links older than `minAgeMs` count, so a
// realtime update still on its way is not mistaken for one.
export function findStuckCancelled(machines, handovers, nowMs = Date.now(), minAgeMs = 60000) {
  const byId = new Map((handovers || []).filter(Boolean).map((h) => [String(h.id), h]));
  const out = [];
  for (const m of machines || []) {
    if (!m || m.pendingHandoverId == null) continue;
    const h = byId.get(String(m.pendingHandoverId));
    if (!h || h.status !== "cancelled") continue;
    if (!sameId(h.machineId, m.id)) continue;
    const at = Date.parse(h.cancelledAt || "");
    if (Number.isFinite(at) && nowMs - at < minAgeMs) continue;
    out.push({ machine: m, handover: h });
  }
  return out;
}

// Who repairs it: a user the database lets write that machine — an admin, or
// a user with a Machines write right whose scope covers the sending department
// (the machine is still there).
export function mayRepairCancelledLink(user, handover, canDoFn) {
  if (!user || !user.id || !handover) return false;
  if (isAdminUser(user)) return true;
  if (typeof canDoFn !== "function") return false;
  if (!["finishTransfer", "updateStage", "accept", "release"].some((a) => canDoFn("machines", a))) return false;
  return acceptScopeOk(user, handover.fromDepartment, canDoFn);
}

// The repair itself. Only after a fresh read confirms BOTH halves: the
// hand-over is cancelled AND the machine still points at it. The unlink is a
// compare-and-set on the stage just read (same write the pull-back uses).
// Returns { repaired } | { skipped: reason } | { success: false, error }.
export async function repairCancelledLink({ machine, handover, readLock, readHandover, write, note }) {
  const [lock, fresh] = await Promise.all([readLock(machine.id), readHandover(handover.id)]);
  if (!lock || !fresh) return { skipped: "unread" };
  if (fresh.status !== "cancelled") return { skipped: "not-cancelled" };
  if (lock.pendingHandoverId == null || !sameId(lock.pendingHandoverId, handover.id)) return { skipped: "not-linked" };
  const entry = { stage: lock.stage || machine.stage, date: note.date, note: note.text };
  const r = await write(machine.id, {
    entries: [entry],
    fullHistory: [...(machine.history || []), entry],
    expectedStage: lock.stage || machine.stage || null,
    updates: { pendingHandoverId: null },
  });
  if (!r || !r.success) return { success: false, error: (r && r.error) || "machine not updated", stale: !!(r && r.stale) };
  return { success: true, repaired: true, entry };
}

// 2026-12-09 (owner) — a held machine allows only Release: the shared rule lives in utils/holdRule.js.
export { refuseIfHeld, releaseRefusal } from "../../utils/holdRule.js";

// 2026-12-09 — moved verbatim from handlers.js (pure move, to make room under the 1500-line cap).
export const staleDepartmentMsg = (dept) => `This machine is now in ${dept || "another department"} — please refresh`;   // 2026-12-09 stale sender
// 2026-12-06 (weak-wifi safety) — Finish & Transfer send keys already tried
// on this device (module scope: survives re-renders of the handlers).
export const attemptedSends = new Set();
// 2026-12-07 — Accept machine moves sent from this device whose answer was
// lost: a later "already moved" is then this device's move, and is audited.
export const acceptMoveReplies = createLostReplyTracker();
export const acceptHistoryEntry = (handover, byName, noteSuffix, dateStr, nowIso) => ({ stage: handover.toDepartment, date: dateStr,
    by: byName, department: handover.toDepartment, at: nowIso, handoverId: handover.id, signed: true,
    note: `Accepted into ${handover.toDepartment} by ${byName}${noteSuffix}` });
