// src/modules/machine-tracker/pullBackJobs.js — pull-back / Undo closes the cancelled send's jobs
// (2026-12-24, owner chat ~15:40: "fix the mistakes as you go"; MT-25 handover-flow finding 2).
// Finish & Transfer raises the owed jobs and the Before Transfer checklist ✗ jobs with
// raisedInHandoverId = the new hand-over. A pull-back or sender Undo cancelled the hand-over but left
// those jobs open, so a re-send created them again and the duplicates blocked Trial → Ready.
// Called by handlePullBackHandover (handlers.js) AFTER the cancel succeeded: every job of that
// hand-over that is still open and untouched (pullBackJobsToClose) is CLOSED — resolved with a note,
// kept in history and in the audit trail, never deleted. A job with a part already received is left
// alone. A failed close only warns (saveFailed); the pull-back itself already succeeded.
import { isSupabaseEnabled } from "../../config/env.js";
import { resolvePendingItem, fetchPendingItemsForHandover } from "../../stores/pendingItemsStore.js";
import { sameId } from "../../utils/sameId.js";
import { pullBackJobsToClose, PULLBACK_JOB_NOTE } from "./pullBackRule.js";

/** Close the jobs the cancelled hand-over created. → ids of the jobs closed. */
export async function closePullBackJobs({ handoverId, h, machine, shell }) {
  const { currentUser, logAudit, pendingHandoverItems, saveFailed, setPendingHandoverItems } = shell || {};
  if (!h || !currentUser?.id) return [];
  let list = pendingHandoverItems || [];
  if (isSupabaseEnabled()) {
    // a fresh read: jobs saved by the send may not be in this render's copy yet
    const fr = await fetchPendingItemsForHandover(handoverId).catch(() => null);
    if (fr && fr.success && Array.isArray(fr.items)) list = [...fr.items, ...list.filter((x) => !fr.items.some((y) => sameId(y.id, x.id)))];
  }
  const closed = [];
  for (const job of pullBackJobsToClose(list, handoverId)) {
    const resolvedInDepartment = h.fromDepartment || null;
    const r = await resolvePendingItem(job.id, { resolvedBy: currentUser.id, resolvedInDepartment, notes: PULLBACK_JOB_NOTE })
      .catch((e) => ({ success: false, error: e?.message || String(e) }));
    if (!r || !r.success) { if (saveFailed) saveFailed("Pull back — close job", (r && r.error) || "not saved"); continue; }
    closed.push(job.id);
    const resolvedAt = new Date().toISOString();
    if (setPendingHandoverItems) setPendingHandoverItems((prev) => prev.map((x) => sameId(x.id, job.id)
      ? { ...x, status: "resolved", resolvedBy: currentUser.id, resolvedAt, resolvedInDepartment, resolutionNotes: PULLBACK_JOB_NOTE } : x));
    if (logAudit) logAudit({
      type: "pending_item_closed_by_pullback", module: "Machine",
      action: `Job closed — hand-over pulled back: ${job.description || ""}${machine ? ` (${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""})` : ""}`,
      ref: machine?.bomKey || h.bomKey || "", serialNo: machine?.serialNo || h.serialNo || "",
      details: { itemId: job.id, handoverId, machineId: h.machineId, from: h.fromDepartment, to: h.toDepartment, kind: job.kind || undefined, description: job.description || "" },
    });
  }
  return closed;
}
