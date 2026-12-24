// src/modules/machine-tracker/pullBackRule.js — which jobs a pull-back / Undo closes (2026-12-24,
// owner chat ~15:40: "fix the mistakes as you go"; MT-25 handover-flow finding 2). Pure; used by pullBackJobs.js.
import { sameId } from "../../utils/sameId.js";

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
