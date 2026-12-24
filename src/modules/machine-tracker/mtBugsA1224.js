// src/modules/machine-tracker/mtBugsA1224.js — Machine Tracker bug fixes, 2026-12-24
// (owner chat ~15:40: "fix the mistakes as you go"). Pure rules, no screen of their own.
//   1. certModalSeed       — Finish → Ready opens the certificate already saved on the machine.
//   4. cardTimerAt / cardTimerLate — the card timer uses the page's Late-list rule (todayLate).
//   5. pullBackJobsToClose — jobs created by a cancelled hand-over are closed on pull-back / Undo.
import { sameId } from "../../utils/sameId.js";

// ── 1 · Trial certificate seed ──────────────────────────────────────────────────────────────
// The "Certificate" button (editOnly) opens machine.trialCertificate. Finish → Ready used to pass
// null, so a machine that already had a saved certificate (after a pull-back / Undo of Trial → Ready,
// or a joined group that stopped half-way) got a BLANK form. Now Finish → Ready opens the same saved
// record; a joined machine without its own falls back to its group partner's shared certificate.
// Only when none exists is the form a new fill. editOnly stays false for a send, so the video gate,
// the over-target reason and the template rule for a new fill (ttTemplateForFill) are unchanged.
export function finishCertSeed(machine, group = null) {
  if (!machine) return null;
  if (machine.trialCertificate) return machine.trialCertificate;
  const peer = (Array.isArray(group) ? group : []).find((m) => m && !sameId(m.id, machine.id) && m.trialCertificate);
  return peer ? peer.trialCertificate : null;
}

/** initialCert for the certificate modal: a correction keeps today's rule, a send uses finishCertSeed. */
export function certModalSeed(modal, group = null) {
  if (!modal || !modal.machine) return null;
  if (modal.editOnly) return modal.machine.trialCertificate || null;
  return finishCertSeed(modal.machine, group);
}

// ── 4 · Card timer = the Late-list rule ─────────────────────────────────────────────────────
// After Finish & Transfer (and while the machine waits on the rack for release) the sending
// department's work is over: the card shows the time it worked there, frozen at the send.
/** The time the card timer is read at: the hand-over's send time when one is pending, else now. */
export function cardTimerAt(handover, nowMs) {
  const sent = handover && handover.sentAt ? Date.parse(handover.sentAt) : NaN;
  return Number.isFinite(sent) && sent < nowMs ? sent : nowMs;
}

/**
 * Red "late" on the card = exactly the page's todayLate rule (the Late list): with a pending
 * hand-over, late only when the accept window passed (never while waiting for rack release);
 * otherwise late when the department target is passed.
 */
export function cardTimerLate({ handover = null, awaitingRelease = false, acceptLate = false, isOverrun = false } = {}) {
  if (handover) return !awaitingRelease && !!acceptLate;
  return !!isOverrun;
}

// ── 5 · Pull-back / Undo closes the cancelled send's jobs ───────────────────────────────────
export const PULLBACK_JOB_NOTE = "Closed: the hand-over was pulled back — the next Finish & Transfer asks again";

/**
 * The jobs a cancelled hand-over created (owed items + checklist ✗ jobs, raisedInHandoverId) that
 * are still open and untouched (no part received yet). They are CLOSED (status resolved with a
 * note, kept in history) — never deleted. A job someone already acted on is left alone.
 */
export function pullBackJobsToClose(items, handoverId) {
  if (handoverId == null) return [];
  return (Array.isArray(items) ? items : []).filter((p) => p
    && sameId(p.raisedInHandoverId, handoverId)
    && p.status !== "resolved"
    && !p.receivedAt
    && !(Number(p.receivedQty) > 0));
}
