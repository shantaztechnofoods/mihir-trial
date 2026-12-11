// SHANTAZ ERP — order-pipeline: which PO status changes are allowed, and which permission each needs.
// Pure (no React, no stores). Unit-tested in tests/hardenPoPending.test.mjs.
//
// Hardening B #7: a PO that is already "received" must never go back to "ordered" / "approved"
// through an edit or a confirm — receive_po would then accept it again and add the stock twice.
// The only way out of "received" is Super Admin's Reverse Receive (handleReverseReceive).

// target status → statuses it may come from (a status not listed here as a target is allowed from
// anything except "received"; the same status as now is never a change).
// Hunt (po-vendors, 2026-12-07): the "back to approval" targets (draft / pending / review) are reached only
// by saving the PO wizard, and the wizard's Edit is offered only on draft / pending / review POs. An
// approved or ordered PO going back to pending through an update left its follow-up behind and skipped the
// order step; it is refused here (a rejected PO may still be re-submitted, as before).
const BACK_TO_APPROVAL = ["pending", "review", "draft", "rejected"];
const ALLOWED_FROM = {
  approved: ["pending", "review", "draft", "rejected"],
  rejected: ["pending", "review", "draft", "approved"],
  ordered:  ["approved"],
  pending:  BACK_TO_APPROVAL,
  review:   BACK_TO_APPROVAL,
  draft:    BACK_TO_APPROVAL,
};

// Statuses a PO can be received from: every Mark Received button is shown only on these
// (Order Pipeline: ordered / overdue; the older Purchase page: approved / ordered).
export const RECEIVABLE_STATUSES = Object.freeze(["approved", "ordered", "overdue"]);
// Owner yes 2026-12-11 11:47 (item 2): a short receive leaves the PO "partial" (partly received); it stays
// open and "Receive rest" receives what is still to come. A partial PO's status changes only through
// Receive (→ received when every line is complete) or Super Admin's Reverse Receive.
export const PARTIAL_STATUS = "partial";
export const RECEIVE_REST_STATUSES = Object.freeze([PARTIAL_STATUS]);

/** { ok: true } or { ok: false, error } for receiving a PO that is now in `status`. */
export function checkPOReceive(status) {
  if (status === "received") return { ok: false, error: "already received" };
  if (RECEIVE_REST_STATUSES.includes(status)) return { ok: true };
  if (!RECEIVABLE_STATUSES.includes(status)) return { ok: false, error: `A ${status || "new"} PO cannot be received — approve and order it first.` };
  return { ok: true };
}

// target status → canDo("pipeline", action)
const PERMISSION_FOR = { approved: "approve", rejected: "reject", ordered: "ordered" };

/** { ok: true } or { ok: false, error } for changing a PO from `from` to `to`. */
export function checkPOStatusChange(from, to) {
  if (to === undefined || to === null || to === from) return { ok: true };
  if (from === "received") return { ok: false, error: "This PO is already received. Use Reverse Receive (Super Admin) to change it." };
  if (to === "received") return { ok: false, error: "Use Receive goods to mark a PO received." };
  if (from === PARTIAL_STATUS) return { ok: false, error: "This PO is partly received. Receive the rest, or use Reverse Receive (Super Admin) to change it." };
  if (to === PARTIAL_STATUS) return { ok: false, error: "Use Receive goods to mark a PO partly received." };
  const allowed = ALLOWED_FROM[to];
  if (allowed && !allowed.includes(from)) return { ok: false, error: `A ${from || "new"} PO cannot be marked ${to}.` };
  return { ok: true };
}

/** The pipeline action a status change needs, or null (no extra permission beyond editing). */
export function permissionForStatus(to) {
  return PERMISSION_FOR[to] || null;
}

/**
 * The follow-up row a reversed PO gets back (2026-12-07). Receive closes the PO's follow-up; when
 * Reverse Receive puts the PO back to "ordered" it is waiting for goods again, and the Order Pipeline
 * board shows ordered POs only through their follow-up (🔔 Follow Up column) — without one the PO was
 * in none of the columns. Returns null when the PO is not going back to "ordered" (no orderedDate →
 * "pending", shown under PO Approval) or when it already has a follow-up.
 */
export function followUpForReversedPO(po, revertStatus, followUps = [], { id = Date.now(), today } = {}) {
  if (!po || revertStatus !== "ordered") return null;
  if ((followUps || []).some((f) => f && f.poId === po.id)) return null;
  return {
    id,
    poId:          po.id,
    vendor:        po.vendor,
    itemNames:     (po.lineItems || []).map((li) => li.name),
    eta:           po.eta || "",
    confirmedDate: po.orderedDate,
    nextFollowUp:  today,
    lastFollowUp:  null,
    frequency:     1,
  };
}
