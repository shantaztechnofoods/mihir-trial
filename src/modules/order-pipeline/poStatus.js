// SHANTAZ ERP — order-pipeline: which PO status changes are allowed, and which permission each needs.
// Pure (no React, no stores). Unit-tested in tests/hardenPoPending.test.mjs.
//
// Hardening B #7: a PO that is already "received" must never go back to "ordered" / "approved"
// through an edit or a confirm — receive_po would then accept it again and add the stock twice.
// The only way out of "received" is Super Admin's Reverse Receive (handleReverseReceive).

// target status → statuses it may come from (a status not listed here as a target is allowed from
// anything except "received"; the same status as now is never a change).
const ALLOWED_FROM = {
  approved: ["pending", "review", "draft", "rejected"],
  rejected: ["pending", "review", "draft", "approved"],
  ordered:  ["approved"],
};

// target status → canDo("pipeline", action)
const PERMISSION_FOR = { approved: "approve", rejected: "reject", ordered: "ordered" };

/** { ok: true } or { ok: false, error } for changing a PO from `from` to `to`. */
export function checkPOStatusChange(from, to) {
  if (to === undefined || to === null || to === from) return { ok: true };
  if (from === "received") return { ok: false, error: "This PO is already received. Use Reverse Receive (Super Admin) to change it." };
  if (to === "received") return { ok: false, error: "Use Receive goods to mark a PO received." };
  const allowed = ALLOWED_FROM[to];
  if (allowed && !allowed.includes(from)) return { ok: false, error: `A ${from || "new"} PO cannot be marked ${to}.` };
  return { ok: true };
}

/** The pipeline action a status change needs, or null (no extra permission beyond editing). */
export function permissionForStatus(to) {
  return PERMISSION_FOR[to] || null;
}
