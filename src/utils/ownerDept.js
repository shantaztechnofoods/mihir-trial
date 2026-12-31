// src/utils/ownerDept.js — WHICH department owns a machine right now, for every count, list and
// responsibility (owner 2026-12-31 10:13: "एक डिपार्टमेंट अगर ट्रांसफर कर दिया है तो जिसने ट्रांसफर कर दिया
// उसकी जिम्मेदारी खत्म हो गई है ... वो लॉजिक से काम करना चाहिए" — owner rule 53).
//
// The rule:
//   * Once a department has done Finish & Transfer, the machine belongs to the RECEIVING department
//     (hand-over.toDepartment) while that hand-over waits to be accepted: it is the receiver's "waiting to
//     accept" (incoming) machine, and when the accept window passes it is the RECEIVER's ON HOLD (rule 33),
//     never the sender's. The sender's own timer already stopped at send.
//   * Ownership moves only between the WORKING departments (Assembly · Mechanical · Electrical · Trial). A machine
//     sent Trial → Ready stays Trial's until the admin accepts it into Ready (Ready is reached only through the
//     Trial Certificate and its accept, rules 10 / 12 / 15); it still shows "+1 coming" on Ready as before.
//   * A hand-over parked on the rack (release required, not released yet) has not reached the receiver:
//     nothing changes for it (it stays with the department / rack that holds it, as before).
//   * No pending hand-over (never sent, accepted, or pulled back by an admin): the machine's current
//     department, as before. Pull-back therefore returns it to the sender with no extra code.
// Pure: no React, no store, no database. The database still enforces who may act (RLS); this file only
// decides where a machine is COUNTED and LISTED. Tested by tests/ownerDept.test.mjs.

const sid = (x) => (x == null ? "" : String(x));

/** A hand-over parked on the rack: sent, but a production head has not released it yet. */
export const isParkedOnRack = (h) => !!(h && h.status === "pending" && h.releaseRequired && !h.releasedAt);

/** The machine's pending hand-over (matched by pendingHandoverId, or by machine id for legacy rows), or null. */
export function pendingHandoverOf(m, handovers) {
  if (!m) return null;
  const list = Array.isArray(handovers) ? handovers : [];
  const pid = sid(m.pendingHandoverId);
  const mid = sid(m.id);
  return list.find((h) => h && h.status === "pending" && ((pid && sid(h.id) === pid) || (mid && sid(h.machineId) === mid))) || null;
}

/** Where the machine physically is (the department that sent it, while a hand-over waits). */
export const currentDeptOf = (m) => String((m && (m.currentDepartment || m.stage)) || "");

/** The departments that can own a machine in production (Ready is not one: it is reached only by accept). */
export const OWNER_DEPTS = Object.freeze(["Assembly", "Mechanical", "Electrical", "Trial"]);

/**
 * True while the machine has been sent to the next WORKING department and is waiting there to be accepted
 * (not parked on the rack, not bound for Ready): ownership has moved to h.toDepartment.
 */
export function isSentAhead(h, isParked = isParkedOnRack) {
  return !!(h && h.status === "pending" && OWNER_DEPTS.includes(String(h.toDepartment || "")) && !isParked(h));
}

/**
 * The department that owns the machine for counting, listing and responsibility.
 * h = its pending hand-over (pendingHandoverOf), or null. isParked lets a page pass its own rack rule.
 */
export function ownerDeptOf(m, h = null, isParked = isParkedOnRack) {
  if (isSentAhead(h, isParked)) return String(h.toDepartment);
  return currentDeptOf(m);
}

/** A resolver (m) => owner department over one hand-over list; the same answer as ownerDeptOf everywhere. */
export function ownerDeptResolver(handovers, isParked = isParkedOnRack, fallback = "") {
  return (m) => ownerDeptOf(m, pendingHandoverOf(m, handovers), isParked) || fallback;
}

/**
 * The sender no longer owns the machine: it was sent from one of `depts` and is waiting in another department.
 * Used to keep a sent machine out of the sender's working / late / hold counts.
 */
export function sentAwayFrom(m, h, depts, isParked = isParkedOnRack) {
  if (!isSentAhead(h, isParked)) return false;
  const mine = new Set((Array.isArray(depts) ? depts : []).map(String));
  return !mine.has(String(h.toDepartment));
}
