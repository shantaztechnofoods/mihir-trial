// SHANTAZ ERP — Trial → Ready is refused while the machine has an open pending job.
// Owner's yes in chat, 2026-12-09 12:14 IST: a machine may cross every other stage with
// pending jobs open, but NOT the step from Trial to Ready (no machine is Ready without its parts).
// Pure helpers (no React; only the store's pure pendingItemIsOpen), unit-tested in
// tests/readyPendingJobs.test.mjs. Prior art: draft PR #532 item 1 (openJobsBlockingReady).
// Every path to Ready asks trialToReadyBlock: the card's Trial → Ready button
// (MachinePage openFinishModal), Finish & Transfer Trial → Ready and Accept into Ready
// (handlers.js). Change stage never reaches Ready (refused there already).

import { sameId } from "../../utils/sameId.js";   // 2026-12-14 (owner 17:58): one safe id compare — number vs string match, null never matches
import { pendingItemIsOpen } from "../../stores/pendingItemsStore.js";

// The open pending jobs on this machine: faults and owed jobs alike, judged by the
// store's own pendingItemIsOpen (a PART that is fully received is done even while its
// status is still "open", so it never blocks).
export const openJobsBlockingReady = (pendingItems, machineId) =>
  (pendingItems || []).filter((p) => p && sameId(p.machineId, machineId) && pendingItemIsOpen(p));

const jobLabel = (p) => {
  const what = String(p.itemName || p.itemCode || p.description || "Pending job").trim();
  const qty = p.qty != null && p.qty !== "" ? ` × ${p.qty}` : "";
  return `${what}${qty}${p.assignedDepartment ? ` (${p.assignedDepartment})` : ""}`;
};

// null when the machine may become Ready, otherwise the message that names every open job.
export function readyPendingJobsError(pendingItems, machineId) {
  const open = openJobsBlockingReady(pendingItems, machineId);
  if (open.length === 0) return null;
  return `Cannot move to Ready — ${open.length} pending job${open.length === 1 ? "" : "s"} still open: ${open.map(jobLabel).join("; ")}. Complete them in Pending Jobs first.`;
}

// Only the Trial → Ready step is gated; every other stage move returns null (pending
// jobs stay tracking there, exactly as before).
export function trialToReadyBlock({ fromDepartment, toDepartment, pendingItems, machineId }) {
  if (fromDepartment !== "Trial" || toDepartment !== "Ready") return null;
  return readyPendingJobsError(pendingItems, machineId);
}

// 2026-12-09 14:08 IST (owner, follows rule 10): accepting INTO Ready never raises a NEW
// pending job — a Ready machine never gets a new open job at accept. The Accept screen hides
// "Anything still pending from Trial?" for it (MachinePage) and handleAcceptHandover refuses
// any row sent anyway. Every other Accept keeps the box exactly as before.
export const acceptMayRaisePending = (toDepartment) => toDepartment !== "Ready";

// null when the accept may go ahead, otherwise the English refusal. `rows` are the cleaned
// rows the receiver wants to raise (empty rows never count).
export function readyAcceptNewJobsError(toDepartment, rows) {
  if (acceptMayRaisePending(toDepartment) || !(rows || []).filter(Boolean).length) return null;
  return "A machine accepted into Ready cannot get a new pending job. Close or raise the job before Trial sends it to Ready.";
}
