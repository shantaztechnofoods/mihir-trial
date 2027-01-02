// 2027-01-01 (owner 16:08 IST, part 2 of the fast buttons; migration 125) — ONE server call for Finish & Transfer and
// for Accept: "सर्वर पर 6 से 10 बार की जगह एक ही बार सेव होगा ... बस सब बहुत अच्छे से ऑर्गेनाइज होना चाहिए।"
// Own lazy chunk (loaded by handlers.js, prefetched by fastSave.js). It builds the SAME rows the old path sends one
// by one (the stores' own row mappers), sends them to mt_finish_transfer_v1 / mt_accept_handover_v1 (SECURITY INVOKER:
// the caller's RLS decides, exactly as today), then updates the screen, keeps the local audit copies and offers the
// same "tap to retry" / red "not saved" messages for any follow-up row the database refused.
// Fallback: when the function is missing (migration 125 not applied) the answer is { missing: true }, remembered for
// the session, and handlers.js runs today's request-by-request path unchanged. Unit tests: tests/mtOneSaveRpc.test.mjs.
import { getSupabase } from "../../supabase/client.js";
import { appendAuditWithUser } from "../../auth/auditStore.js";
import { handoverToRow, handoverFromRow, fetchPendingHandoverForMachine, fetchHandoverById } from "../../stores/handoverStore.js";
import { pendingItemToRow, pendingItemFromRow, createPendingItem, fetchPendingItemsForHandover, pendingItemIsOpen } from "../../stores/pendingItemsStore.js";
import { checklistResponseToRow, checklistResponseFromRow, createResponse, fetchResponsesForHandover } from "../../stores/checklistsStore.js";
import { ratingToRow, ratingFromRow } from "../../stores/ratingsStore.js";
import { toAppendUpdates, fetchMachineLockState } from "../../stores/machinesStore.js";
import { isAdoptableHandover, findSameJob, findSameChecklistResponse, runPendingSaves, acceptTiming, keyedPendingJobs, formatDuration, isAcceptOverdue } from "../../utils/handoverLogic.js";
import { computeDepartmentRating } from "../../utils/ratingLogic.js";
import { incompleteChecklistJobs, snapshotResponse } from "../../utils/checklistLogic.js";
import { cleanPendingJobs } from "../pending-jobs/index.js";
import { attemptedSends, staleDepartmentMsg } from "./mtGuards.js";
import { SENT_ELSEWHERE_MSG, RETRY_CANCELLED_TEXT, followUpRetryGate } from "./mtSafety.js";
import { sameId } from "../../utils/sameId.js";
import { isMissingFunctionError } from "../../stores/handoverStore.js";
export { isMissingFunctionError };
import { fmtDate } from "../../shared/format.js";

export const FINISH_RPC = "mt_finish_transfer_v1";
export const ACCEPT_RPC = "mt_accept_handover_v1";

// Function missing → remembered once per session (like appendMachineHistory's 063 fallback).
const missing = { finish: false, accept: false };
export const oneSaveReady = (kind) => !missing[kind];
export function _resetOneSaveCache() { missing.finish = false; missing.accept = false; }

// A definite database answer (the transaction was rolled back) has a SQLSTATE or a PostgREST code. Anything else
// (network error, timeout, thrown fetch) is ambiguous: the call may have committed.
export const isDefiniteDbError = (e) => { const c = String((e && e.code) || ""); return /^[0-9A-Z]{5}$/.test(c) || /^PGRST/.test(c); };

async function callRpc(name, payload) {
  const c = getSupabase(); if (!c) return { noClient: true };
  try {
    const { data, error } = await c.rpc(name, { p: payload });
    return error ? { error } : { data };
  } catch (e) { return { error: e || new Error("no answer") }; }
}

// The database writes these audit rows itself; the device keeps only its local copy (no second insert). A row the
// database refused (audit_ok false) is written the usual way (one extra call, only then).
function auditLocal(entry, dbOk, logAudit) {
  if (dbOk === true) appendAuditWithUser(entry, { mirror: false });
  else logAudit(entry);
}
// The audit_log row (same columns as auditStore's insert). user_id / user_name / user_role / ts are stamped by the
// database trigger audit_log_stamp_user (117) for every signed-in caller, so they are not sent.
export function auditRow(e) {
  return { type: e.type || "", module: e.module || "", action: e.action || "", ref: e.ref || null, serial_no: e.serialNo || null,
    item_code: e.itemCode || null, item_name: e.itemName || null, details: e.details ?? null };
}
const withHandoverId = (entry, hid, itemId) => {
  const details = entry.details ? { ...entry.details } : entry.details;
  if (details && "handoverId" in details) details.handoverId = hid;
  if (details && itemId != null && "itemId" in details) details.itemId = itemId;
  return { ...entry, action: String(entry.action || "").replace("{{handoverId}}", String(hid)), details };
};
const tag = (m) => `${m.bomKey}${m.serialNo ? ` [${m.serialNo}]` : ""}`;

// Same messages as createHandover / the link step of the old path.
export function finishErrorText(error, machine) {
  const msg = String((error && (error.message || error)) || "");
  if ((error && error.code === "23505") || /handover_events_one_pending|duplicate key value/i.test(msg)) return SENT_ELSEWHERE_MSG;
  if (/handover_narration_when_over/i.test(msg)) return "Narration required when work time exceeds the configured duration.";
  if (/handover_dept_different/i.test(msg)) return "From and To departments must differ.";
  if (/handover_main_in_worked/i.test(msg)) return "Main Employee must be one of the selected workers.";
  if (/could not be linked/i.test(msg)) return `Could not save — please try again. (${machine.bomKey}${machine.serialNo ? ` · ${machine.serialNo}` : ""}: ${msg})`;
  return msg || "Could not save — please try again.";
}

// An unexpected error in this code never loses a save: before the call → the old path runs instead; after it → the
// screen is refreshed from the database and the user is told to check (the rows may be saved).
async function guarded(fn, a) {
  const sent = { at: false };
  try { return await fn(a, sent); } catch (e) {
    console.error("[mt:oneSave] unexpected", e);
    if (!sent.at) return { missing: true };
    try { a.shell.rtMach(); } catch { /* refresh only */ }
    return { result: { success: false, error: `Saved state unclear — refresh and check the machine card before trying again. (${(e && e.message) || e})` } };
  }
}

// ── Finish & Transfer ─────────────────────────────────────────────────────────
// Everything finishTransferInner builds after the create, as rows for the one call (handover id filled by the DB).
export function finishRpcPayload(a) {
  const { machine, machineId, fromDepartment, toDepartment, payload, trialCertificate = null, overrunNarration, expectedDurationMinutes, actualDurationMinutes,
    workedBySnapshot, safeWorkedBy = [], mainEmployeeId = null, mainEmployeeSignatureSvg = null, actingMainEmployeeId = null, allUsers, currentUser,
    checklistTemplate, checklistAnswers, owedItems = [], dateStr } = a;
  // Same rule as the old path: the stored signature is refreshed only when the Main Employee is the signed-in user.
  const signatureSvg = mainEmployeeId && mainEmployeeId === currentUser.id && mainEmployeeSignatureSvg ? mainEmployeeSignatureSvg : null;
  const historyNote = `Finished ${fromDepartment} → ${toDepartment} (awaiting accept)`;
  const historyEntry = { stage: machine.stage, date: dateStr, note: historyNote };
  const audits = [];
  if (actingMainEmployeeId) {
    const au = (allUsers || []).find((u) => sameId(u.id, actingMainEmployeeId));
    audits.push({ type: "acting_main_assigned", module: "Machine",
      action: `Acting Main Employee ${au?.fullName || au?.username || actingMainEmployeeId} for ${fromDepartment} → ${toDepartment}: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""}`,
      ref: machine.bomKey, serialNo: machine.serialNo || "",
      details: { handoverId: null, actingMainEmployeeId, assignedBy: currentUser?.id || null, department: fromDepartment } });
  }
  audits.push({ type: "handover_sent", module: "Machine",
    action: `Handover sent: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""}  ${fromDepartment} → ${toDepartment}`,
    ref: machine.bomKey, serialNo: machine.serialNo || "",
    details: { machineId, handoverId: null, fromDepartment, toDepartment, expectedDurationMinutes, actualDurationMinutes,
      overrunMinutes: Math.max(0, actualDurationMinutes - expectedDurationMinutes),
      narration_present: !!(overrunNarration && overrunNarration.trim()),
      workedByCount: safeWorkedBy.length || undefined, workedBySnapshot: workedBySnapshot || undefined,
      mainEmployeeId: mainEmployeeId || undefined, mainEmployeeSigned: !!mainEmployeeSignatureSvg } });
  if (overrunNarration && overrunNarration.trim()) {
    audits.push({ type: "handover_overrun_narrated", module: "Machine", action: "Overrun narration recorded for handover {{handoverId}}",
      ref: machine.bomKey, serialNo: machine.serialNo || "", details: { handoverId: null, narration: overrunNarration.trim() } });
  }
  let checklist = null;
  if (checklistTemplate && Array.isArray(checklistAnswers)) {
    const snap = snapshotResponse({ machineId, handoverId: null, department: fromDepartment, stage: "before_dispatch", bomKey: machine.bomKey,
      template: checklistTemplate, answers: checklistAnswers, submittedBy: currentUser.id });
    const audit = { type: "checklist_submitted_finish", module: "Machine",
      action: `Checklist submitted (Before Dispatch): ${checklistTemplate.name || ""} for ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""} (${fromDepartment})`,
      ref: machine.bomKey, serialNo: machine.serialNo || "",
      details: { handoverId: null, templateId: checklistTemplate.id, items: checklistAnswers.length, unchecked: checklistAnswers.filter((x) => !x.checked).length, stage: "before_dispatch" } };
    checklist = { snap, audit, label: checklistTemplate.name || "Checklist" };
  }
  const checklistJobs = (checklistTemplate && Array.isArray(checklistAnswers)) ? incompleteChecklistJobs(checklistAnswers, "Before Transfer") : [];
  const jobs = [...cleanPendingJobs(owedItems), ...checklistJobs].map((job) => {
    const text = job.description, owedBy = job.assignedDepartment || fromDepartment;
    const spec = { machineId, raisedInHandoverId: null, raisedInDepartment: fromDepartment, assignedDepartment: owedBy, raisedBy: currentUser.id,
      description: text, kind: "owed", itemCode: job.itemCode, itemName: job.itemName, qty: job.qty, reason: job.reason,
      critical: !!job.critical, partSerialNo: job.partSerialNo || "", criticalChecks: job.criticalChecks || null };
    const audit = { type: "pending_item_raised", module: "Machine", action: `Job owed by ${owedBy}: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""}`,
      ref: machine.bomKey, serialNo: machine.serialNo || "",
      details: { machineId, itemId: null, handoverId: null, kind: "owed", assignedDepartment: owedBy, raisedInDepartment: fromDepartment, description: text, itemCode: job.itemCode || undefined, qty: job.qty ?? undefined, reason: job.reason || undefined } };
    return { spec, audit, text, owedBy, job };
  });
  const rpc = {
    machine_id: machineId, from_department: fromDepartment, expected_stage: machine.stage || null,
    handover: handoverToRow(payload), signature_svg: signatureSvg || null, history_entry: historyEntry,
    trial_certificate: trialCertificate || null,
    audits: audits.map(auditRow),
    checklist: checklist ? { row: checklistResponseToRow(checklist.snap), audit: auditRow(checklist.audit) } : null,
    jobs: jobs.map((j) => ({ row: pendingItemToRow(j.spec), audit: auditRow(j.audit) })),
  };
  return { rpc, historyEntry, audits, checklist, jobs };
}

export function transferWhatsApp({ settings, sendWhatsApp, waAlertTime, machine, fromDepartment, toDepartment, actualDurationMinutes, expectedDurationMinutes }) {
  if (!settings.waNotifyTransfer) return;
  const overrun = actualDurationMinutes > expectedDurationMinutes;
  const msg = `${overrun ? "🟡" : "🟢"} Transfer Complete\nMachine: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""}\n${fromDepartment} → ${toDepartment}\nTime: ${formatDuration(actualDurationMinutes)}${overrun ? ` (target ${formatDuration(expectedDurationMinutes)})` : ""}`;
  const params = ["Transfer Complete", `${machine.bomKey}${machine.serialNo ? ` (${machine.serialNo})` : ""}`, `${fromDepartment} to ${toDepartment}`,
    `Took ${formatDuration(actualDurationMinutes)}${overrun ? `, target ${formatDuration(expectedDurationMinutes)}` : ""}`, waAlertTime()];
  if (settings.waOwnerPhone) sendWhatsApp(settings.waOwnerPhone, msg, params);
  if (settings.waGroupNumbers) sendWhatsApp(settings.waGroupNumbers, msg, params);
}

// One call for the whole send. Returns { missing: true } (use the old path) or { result } (the handler's answer).
export async function finishOneSave(a) { return guarded(finishOneSaveInner, a); }
async function finishOneSaveInner(a, sent) {
  if (missing.finish) return { missing: true };
  const { shell, machine, machineId, fromDepartment, toDepartment, sendKey, adoptMatch } = a;
  const { currentUser, authCanDo, logAudit, rtMach, saveFailed, setChecklistResponses, setHandovers, setMachineLog, setPendingHandoverItems } = shell;
  const dateStr = fmtDate(new Date());
  const built = finishRpcPayload({ ...a, allUsers: shell.allUsers, currentUser, dateStr });
  if (sendKey) attemptedSends.add(sendKey);
  sent.at = true;
  const ans = await callRpc(FINISH_RPC, built.rpc);
  if (ans.noClient) { if (sendKey) attemptedSends.delete(sendKey); return { missing: true }; }
  if (ans.error && isMissingFunctionError(ans.error)) {
    console.warn("[mt:oneSave] migration 125 not applied — Finish & Transfer uses the request-by-request path");
    missing.finish = true; if (sendKey) attemptedSends.delete(sendKey);
    return { missing: true };
  }
  let data = ans.data;
  let recovered = false;
  if (ans.error) {
    if (isDefiniteDbError(ans.error)) { console.error("[mt:oneSave] finish refused", ans.error); return { result: { success: false, error: finishErrorText(ans.error, machine) } }; }
    // Ambiguous (the answer was lost): did it commit? The hand-over is this send's and the machine links to it.
    const found = await fetchPendingHandoverForMachine(machineId);
    const lock = found.success && isAdoptableHandover(found.handover, adoptMatch) ? await fetchMachineLockState(machineId) : null;
    if (!(lock && found.handover && sameId(lock.pendingHandoverId, found.handover.id))) {
      return { result: { success: false, error: `Could not save — check the connection and try again. (${ans.error.message || "no answer"})` } };
    }
    recovered = true;
    data = { ok: true, handover: null, _handover: found.handover };
  }
  if (!data || data.ok !== true) {
    if (data && data.code === "busy") return { result: { success: false, error: "Another operator just moved this machine. Refresh to see its current stage." } };
    if (data && data.code === "stale") { rtMach(); return { result: { success: false, error: staleDepartmentMsg(data.stage) } }; }
    return { result: { success: false, error: "Could not save — please try again." } };
  }
  const handover = data._handover || handoverFromRow(data.handover);
  const hid = handover.id;
  if (data.signature_id) import("./fastSave.js").then((f) => f.mtSigIdCache.remember(currentUser.id, data.signature_id)).catch(() => {});
  if (data.signature_error) saveFailed("Signature", data.signature_error);
  setMachineLog((prev) => prev.map((m) => sameId(m.id, machineId)
    ? { ...m, pendingHandoverId: hid, history: [...(m.history || []), built.historyEntry], ...(a.trialCertificate ? { trialCertificate: a.trialCertificate } : {}) } : m));
  setHandovers((prev) => [handover, ...prev.filter((h) => !sameId(h.id, hid))]);
  built.audits.forEach((e, i) => auditLocal(withHandoverId(e, hid), recovered ? true : (data.audits || [])[i], logAudit));
  transferWhatsApp({ ...a, settings: shell.settings, sendWhatsApp: shell.sendWhatsApp });

  // Follow-up rows: the ones the database refused become the same "tap to retry" tasks as before.
  const failed = [];
  const chkTask = (snap) => ({ kind: "checklist", label: built.checklist.label, run: async () => {
    const f = await fetchResponsesForHandover(hid);   // a retry first looks for the row (a save whose answer was lost)
    const have = f.success ? findSameChecklistResponse(f.responses, snap) : null;
    const cr = have ? { success: true, response: have } : await createResponse(snap);
    if (cr.success) { setChecklistResponses((prev) => [cr.response, ...prev.filter((x) => !sameId(x.id, cr.response.id))]); logAudit(withHandoverId(built.checklist.audit, hid)); }
    else saveFailed("Transfer checklist", cr.error);
    return cr;
  } });
  const jobTask = (j) => ({ kind: "job", label: j.text, run: async () => {
    const spec = { ...j.spec, raisedInHandoverId: hid };
    const f = await fetchPendingItemsForHandover(hid);
    const have = f.success ? findSameJob(f.items, { ...spec, partSerialNo: spec.partSerialNo || "", reason: spec.reason || "" }) : null;
    const pr = have ? { success: true, item: have } : await createPendingItem(spec);
    if (pr.success) { setPendingHandoverItems((prev) => [pr.item, ...prev.filter((x) => !sameId(x.id, pr.item.id))]); logAudit(withHandoverId(j.audit, hid, pr.item?.id)); return pr; }
    saveFailed("Pending item", pr.error);
    return !authCanDo("machines", "accept") ? { ...pr, error: "your role cannot save pending jobs (it needs the Machines → Accept permission) — ask your admin" } : pr;
  } });
  const jobFailText = (err) => (!authCanDo("machines", "accept") ? "your role cannot save pending jobs (it needs the Machines → Accept permission) — ask your admin" : err);
  if (recovered) {
    // The answer was lost: read back what was saved and offer the rest.
    const [fi, fr] = await Promise.all([fetchPendingItemsForHandover(hid), built.checklist ? fetchResponsesForHandover(hid) : Promise.resolve(null)]);
    if (built.checklist) {
      const snap = { ...built.checklist.snap, handoverId: hid };
      const have = fr && fr.success ? findSameChecklistResponse(fr.responses, snap) : null;
      if (have) { setChecklistResponses((prev) => [have, ...prev.filter((x) => !sameId(x.id, have.id))]); appendAuditWithUser(withHandoverId(built.checklist.audit, hid), { mirror: false }); }
      else failed.push({ ...chkTask(snap), error: "could not check the checklist — check the connection" });
    }
    const used = new Set();
    for (const j of built.jobs) {
      const spec = { ...j.spec, raisedInHandoverId: hid };
      const have = fi.success ? findSameJob(fi.items, { ...spec, partSerialNo: spec.partSerialNo || "", reason: spec.reason || "", excludeIds: used }) : null;
      if (have) { used.add(String(have.id)); setPendingHandoverItems((prev) => [have, ...prev.filter((x) => !sameId(x.id, have.id))]); appendAuditWithUser(withHandoverId(j.audit, hid, have.id), { mirror: false }); }
      else failed.push({ ...jobTask(j), error: "could not check the job — check the connection" });
    }
  } else {
    if (built.checklist) {
      const r = data.checklist || {};
      if (r.ok) {
        const resp = checklistResponseFromRow(r.row);
        setChecklistResponses((prev) => [resp, ...prev.filter((x) => !sameId(x.id, resp.id))]);
        auditLocal(withHandoverId(built.checklist.audit, hid), r.audit_ok, logAudit);
      } else { saveFailed("Transfer checklist", r.error); failed.push({ ...chkTask({ ...built.checklist.snap, handoverId: hid }), error: r.error || "unknown error" }); }
    }
    built.jobs.forEach((j, i) => {
      const r = (data.jobs || [])[i] || {};
      if (r.ok) {
        const item = pendingItemFromRow(r.row);
        setPendingHandoverItems((prev) => [item, ...prev.filter((x) => !sameId(x.id, item.id))]);
        auditLocal(withHandoverId(j.audit, hid, item.id), r.audit_ok, logAudit);
      } else { saveFailed("Pending item", r.error); failed.push({ ...jobTask(j), error: jobFailText(r.error || "unknown error") }); }
    });
  }
  if (!failed.length) return { result: { success: true, handover } };
  const strip = (list) => list.map(({ error: _e, ...t }) => t);
  const retry = async (tasks) => {
    const gate = followUpRetryGate(await fetchHandoverById(hid));
    if (gate === "cancelled") return { success: false, cancelled: true, error: RETRY_CANCELLED_TEXT };
    if (gate === "unknown") return { success: true, failedSaves: tasks.map((t) => ({ ...t, error: "could not check the transfer — check the connection" })), retryFailedSaves: () => retry(tasks) };
    const again = await runPendingSaves(strip(tasks));
    return again.ok ? { success: true } : { success: true, failedSaves: again.failed, retryFailedSaves: () => retry(again.failed) };
  };
  return { result: { success: true, handover, failedSaves: failed, retryFailedSaves: () => retry(failed) } };
}

// ── Accept ────────────────────────────────────────────────────────────────────
export function acceptRpcPayload(a) {
  const { handover, machine, currentUser, storedSigId, acceptedByTeamSnapshot, acceptedByName, signatureSvg, pendingItemsToRaise = [], checklistTemplate = null,
    checklistAnswers = null, stage = null, department = null, holdReason = "", pendingHandoverItems = [], nowMs = Date.now() } = a;
  const handoverId = handover.id;
  const newStage = handover.toDepartment;
  const isComplete = newStage === "Ready";
  const nowIso = new Date(nowMs).toISOString();
  const dateStr = fmtDate(new Date(nowMs));
  const lateNow = isAcceptOverdue(handover, machine, nowMs);
  const historyEntry = { stage: newStage, date: dateStr, by: acceptedByName, department: newStage, at: nowIso, handoverId, signed: true,
    note: `Accepted into ${newStage} by ${acceptedByName}${lateNow ? ` (ON HOLD — accepted late${holdReason ? `: ${holdReason}` : ""})` : ""}` };
  const updates = { stage: newStage, status: isComplete ? "completed" : "active", completedDate: isComplete ? dateStr : machine.completedDate,
    currentDepartment: newStage, departmentEnteredAt: nowIso, pendingHandoverId: null };
  const acceptClock = acceptTiming({ ...handover, status: "accepted", acceptedAt: nowIso }, nowMs, undefined, machine);
  const audit = { type: isComplete ? "machine_completed" : "handover_accepted", module: "Machine",
    action: `Handover accepted: ${handover.bomKey}${handover.serialNo ? ` [${handover.serialNo}]` : ""}  ${handover.fromDepartment} → ${newStage}${acceptClock.late ? " (OVERDUE)" : ""}`,
    ref: handover.bomKey, serialNo: handover.serialNo || "",
    details: { handoverId, machineId: handover.machineId, from: handover.fromDepartment, to: newStage,
      timeToAcceptMin: acceptClock.minutes, wasOverdue: acceptClock.late, acceptTimeoutMinutes: handover.acceptTimeoutMinutes, holdReason: holdReason || undefined } };
  const faultRows = keyedPendingJobs(cleanPendingJobs(pendingItemsToRaise), "fault", { keepDuplicates: true });
  const jobs = faultRows.map(({ key, job }) => ({ key, kind: "fault", desc: job.description,
    spec: { machineId: handover.machineId, raisedInHandoverId: handoverId, raisedInDepartment: handover.fromDepartment, assignedDepartment: handover.fromDepartment,
      kind: "fault", raisedBy: currentUser.id, description: job.description, itemCode: job.itemCode, itemName: job.itemName, qty: job.qty, reason: job.reason,
      critical: !!job.critical, partSerialNo: job.partSerialNo || "", criticalChecks: job.criticalChecks || null },
    audit: { type: "pending_item_raised", module: "Machine", action: `Pending item raised: ${job.description}  (${handover.bomKey}${handover.serialNo ? ` [${handover.serialNo}]` : ""})`,
      ref: handover.bomKey, serialNo: handover.serialNo || "",
      details: { handoverId, machineId: handover.machineId, raisedInDepartment: handover.fromDepartment, itemCode: job.itemCode || undefined, qty: job.qty ?? undefined, reason: job.reason || undefined } } }));
  if (checklistTemplate && Array.isArray(checklistAnswers)) {
    for (const { key, job } of keyedPendingJobs(incompleteChecklistJobs(checklistAnswers, "After Acceptance"), "owed")) {
      jobs.push({ key, kind: "owed", desc: job.description,
        spec: { machineId: handover.machineId, raisedInHandoverId: handoverId, raisedInDepartment: handover.toDepartment, assignedDepartment: handover.fromDepartment,
          kind: "owed", raisedBy: currentUser.id, description: job.description, reason: job.reason },
        audit: { type: "pending_item_raised", module: "Machine", action: `${job.description} — ${handover.bomKey}${handover.serialNo ? ` [${handover.serialNo}]` : ""}`,
          ref: handover.bomKey, serialNo: handover.serialNo || "",
          details: { handoverId, machineId: handover.machineId, kind: "owed", assignedDepartment: handover.fromDepartment, reason: job.reason, source: "checklist_after_acceptance" } } });
    }
  }
  let checklist = null;
  if (checklistTemplate && Array.isArray(checklistAnswers) && checklistAnswers.length) {
    const snap = snapshotResponse({ machineId: handover.machineId, handoverId, department: department || handover.toDepartment, stage: stage || "before_receive",
      bomKey: handover.bomKey || machine?.bomKey || null, template: checklistTemplate, answers: checklistAnswers, submittedBy: currentUser.id });
    checklist = { snap, audit: { type: "checklist_submitted_accept", module: "Machine",
      action: `Checklist submitted (Before Receive): ${checklistTemplate.name || ""} for ${handover.bomKey}${handover.serialNo ? ` [${handover.serialNo}]` : ""} (${department || handover.toDepartment})`,
      ref: handover.bomKey, serialNo: handover.serialNo || "",
      details: { handoverId, templateId: checklistTemplate.id, items: checklistAnswers.length, unchecked: checklistAnswers.filter((x) => !x.checked).length, stage: "before_receive" } } };
  }
  const openPendingItemsCount = pendingHandoverItems.filter((p) => sameId(p.machineId, handover.machineId) && pendingItemIsOpen(p)).length + faultRows.length;
  const calc = computeDepartmentRating({ overrunMinutes: Number(handover.overrunMinutes) || 0, heldMinutes: acceptClock.heldMinutes, pendingItemsOpen: openPendingItemsCount });
  const rating = { spec: { machineId: handover.machineId, department: handover.fromDepartment, handoverId, rating: calc.rating, calculationLog: calc },
    audit: { type: "department_rated", module: "Machine", action: `${handover.fromDepartment} rated ${calc.rating}★ for ${handover.bomKey}${handover.serialNo ? ` [${handover.serialNo}]` : ""}`,
      ref: handover.bomKey, serialNo: handover.serialNo || "", details: { department: handover.fromDepartment, rating: calc.rating, deductions: calc.deductions } } };
  const rpc = {
    handover_id: handoverId,
    accept: { accepted_by: currentUser.id, accepted_by_signature_id: storedSigId || null, accepted_at: nowIso, accepted_by_team_snapshot: acceptedByTeamSnapshot || null,
      accepted_signature_svg: signatureSvg || null, accepted_by_name: acceptedByName || null, accepted_in_department: handover.toDepartment },
    history_entry: historyEntry, machine_updates: toAppendUpdates(updates), audit: auditRow(audit),
    jobs: jobs.map((j) => ({ key: j.key, row: pendingItemToRow(j.spec), audit: auditRow(j.audit) })),
    checklist: checklist ? { row: checklistResponseToRow(checklist.snap), audit: auditRow(checklist.audit) } : null,
    rating: { row: ratingToRow(rating.spec), audit: auditRow(rating.audit) },
  };
  return { rpc, historyEntry, updates, audit, jobs, checklist, rating, dateStr, nowIso, newStage, isComplete };
}

const NOT_PENDING_TEXT = "Handover is no longer pending (someone else may have accepted it).";

export async function acceptOneSave(a) { return guarded(acceptOneSaveInner, a); }
async function acceptOneSaveInner(a, sent) {
  if (missing.accept) return { missing: true };
  const { shell, handover, machine, undoFast } = a;
  const { currentUser, logAudit, rtMach, saveFailed, flashSaveError, setHandovers, setMachineLog, setPendingHandoverItems, setChecklistResponses, setDeptRatings, stuckRepairDoneRef } = shell;
  const handoverId = handover.id;
  const built = acceptRpcPayload({ ...a, currentUser, pendingHandoverItems: shell.pendingHandoverItems || [] });
  sent.at = true;
  const ans = await callRpc(ACCEPT_RPC, built.rpc);
  if (ans.noClient) return { missing: true };
  if (ans.error && isMissingFunctionError(ans.error)) {
    console.warn("[mt:oneSave] migration 125 not applied — Accept uses the request-by-request path");
    missing.accept = true;
    return { missing: true };
  }
  const undo = () => { if (undoFast) undoFast(); };
  let data = ans.data;
  if (ans.error) {
    if (isDefiniteDbError(ans.error)) { console.error("[mt:oneSave] accept refused", ans.error); undo(); return { result: { success: false, error: ans.error.message || "Could not accept." } }; }
    const h = await fetchHandoverById(handoverId);
    if (h && h.status === "accepted" && sameId(h.acceptedBy, currentUser.id)) {
      // It committed; only the answer was lost. Show the database truth (realtime brings the rows too).
      setHandovers((prev) => prev.map((x) => (sameId(x.id, handoverId) ? h : x)));
      stuckRepairDoneRef.current.add(handoverId);
      rtMach();
      return { result: { success: true, raisedJobs: built.jobs.filter((j) => j.kind === "fault").length } };
    }
    undo();
    return { result: { success: false, error: h ? `Could not reach the server — the handover has not been accepted. Check the connection and try again. (${ans.error.message || "no answer"})`
      : `Could not confirm the acceptance — check the connection. If the card still shows it waiting, press Accept again. (${ans.error.message || "no answer"})` } };
  }
  if (!data || data.ok !== true) { undo(); return { result: { success: false, error: data && data.code === "not_pending" ? NOT_PENDING_TEXT : "Could not accept — please try again." } }; }

  const accepted = handoverFromRow(data.handover);
  setHandovers((prev) => prev.map((h) => (sameId(h.id, handoverId) ? accepted : h)));
  stuckRepairDoneRef.current.add(handoverId);
  if (data.already_moved) { setMachineLog((prev) => prev.map((m) => (sameId(m.id, handover.machineId) ? machine : m))); rtMach(); }
  else {
    setMachineLog((prev) => prev.map((m) => sameId(m.id, handover.machineId)
      ? { ...m, stage: built.newStage, status: built.isComplete ? "completed" : "active", completedDate: built.isComplete ? built.dateStr : m.completedDate,
          history: [...(m.history || []), built.historyEntry], currentDepartment: built.newStage, departmentEnteredAt: built.nowIso, pendingHandoverId: null } : m));
    auditLocal(built.audit, data.audit_ok, logAudit);
  }
  const label = `${handover.bomKey}${handover.serialNo ? ` · ${handover.serialNo}` : ""}`;
  let raisedJobs = 0;
  built.jobs.forEach((j, i) => {
    const r = (data.jobs || [])[i] || {};
    if (r.ok) {
      const item = pendingItemFromRow(r.row);
      if (j.kind === "fault") raisedJobs += 1;
      setPendingHandoverItems((prev) => [item, ...prev.filter((x) => !sameId(x.id, item.id))]);
      auditLocal(j.audit, r.audit_ok, logAudit);
    } else if (j.kind === "fault") {
      saveFailed("Pending item", r.error);
      flashSaveError("Pending item not saved", `${label}: "${j.desc}" — ${r.error || "unknown error"}. Raise it again from the machine card.`);
    } else {
      saveFailed("Pending job", r.error);
      flashSaveError("Pending job not saved", `${label}: "${j.desc}" — ${r.error || "unknown error"}. Raise it again from the machine card.`);
    }
  });
  if (built.checklist) {
    const r = data.checklist || {};
    if (r.ok) {
      const resp = checklistResponseFromRow(r.row);
      setChecklistResponses((prev) => [resp, ...prev.filter((x) => !sameId(x.id, resp.id))]);
      auditLocal(built.checklist.audit, r.audit_ok, logAudit);
    } else {
      saveFailed("Accept checklist", r.error);
      flashSaveError("Checklist not saved", `${label}: the Before Receive checklist (${a.checklistTemplate?.name || ""}) was not recorded — ${r.error || "unknown error"}`);
    }
  }
  const rr = data.rating || {};
  if (rr.ok) {
    setDeptRatings((prev) => [ratingFromRow(rr.row), ...prev]);
    auditLocal(built.rating.audit, rr.audit_ok, logAudit);
  } else {
    saveFailed("Department rating", rr.error);
    flashSaveError("Department rating not saved", `${handover.fromDepartment} for ${label}: ${rr.error || "unknown error"}`);
  }
  return { result: { success: true, raisedJobs } };
}
