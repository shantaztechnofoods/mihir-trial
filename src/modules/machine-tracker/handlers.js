// SHANTAZ ERP — Machine Tracker module writes (folder-replace Phase C, docs/SHELL-CONTEXT.md).
// Moved verbatim from src/app/App.jsx; App.jsx calls createMachineTrackerHandlers(shell) every
// render, right after it builds the shell object, and wires the returned handlers into the
// pages exactly as before. FROZEN, and LOCKED in ERP LIVE: change only with the owner's yes.
// acceptHistoryEntry / promoteAcceptedMachine are also returned: App.jsx's stuck-accept
// repair (repairStuckAcceptRef, run from an effect) calls them.
import { appendAuditWithUser } from "../../auth/auditStore.js"; import { sameId } from "../../utils/sameId.js";   // 2026-12-14 (owner 17:58): safe id compare
import { isSupabaseEnabled } from "../../config/env.js";
import { getSupabase } from "../../supabase/client.js";
import { fetchMachines, updateMachine as machineUpdate, deleteMachine as machineDelete, fetchMachineLockState, fetchMachineLockStateWithCertificate, appendMachineHistory as machineAppendHistory, releaseMachineHold as machineReleaseHold, STALE_MACHINE_MSG } from "../../stores/machinesStore.js";
import { createHandover as handoverCreate, acceptHandover as handoverAccept, releaseHandover, adminCancelHandover, fetchHandoverById, fetchPendingHandoverForMachine } from "../../stores/handoverStore.js";
import { getMySignature, saveMySignature, reauthenticateByPassword } from "../../stores/signaturesStore.js"; const loadFast = () => import("./fastSave.js"); const runPendingSaves = (t) => (t && t.together ? loadFast().then((f) => f.runSaves(t, runPendingSavesOneByOne), () => runPendingSavesOneByOne(t)) : runPendingSavesOneByOne(t)); const loadOneSave = () => import("./oneSave.js");   // 2027-01-01 (owner 16:08): a list marked together (a first send) saves at the same time (fastSave.js); else one by one as before   // 2027-01-01 (owner 16:08): fast buttons (fastSave.js, own chunk) — same rows, saved sooner (signature id read once per user; card accepted at once)   // 2027-01-01 (owner 16:08, migration 125): ONE server call for Accept / Finish & Transfer (oneSave.js, own chunk); function missing → the old request-by-request path
import { readDeptWorkflowSettings, isHoldOverdue, handoverClockStart, RACK_RELEASE_HOPS, canAcceptHandover, READY_ACCEPT_DENIED_TEXT, canFinishTransfer, canStartAssembly, senderUndoState, saveWithRetry, pendingHandoverForMachine, runPendingSaves as runPendingSavesOneByOne, canResumeAccept, isAdoptableHandover, findSameJob, idempotentSave, moveAcceptedMachineOnce, acceptTiming, keyedPendingJobs, findSameChecklistResponse, formatDuration, isAcceptOverdue } from "../../utils/handoverLogic.js";
import { createResponse, fetchResponsesForHandover } from "../../stores/checklistsStore.js";
import { createPendingItem, pendingItemIsOpen, fetchPendingItemsForHandover } from "../../stores/pendingItemsStore.js";
import { uploadAttachment, deleteAttachment } from "../../stores/attachmentsStore.js";
import { createRating, overrideRating } from "../../stores/ratingsStore.js";
import { computeDepartmentRating } from "../../utils/ratingLogic.js";
import { incompleteChecklistJobs, snapshotResponse } from "../../utils/checklistLogic.js";
import { rackOfBom, firstFreeSlot, canAssignSlot, slotLabel, rackViewLog, bomFillCheck, tierOfSlot } from "../../utils/rackSlots.js";
import { cleanPendingJobs } from "../pending-jobs/index.js";
import { acceptExtrasDone, markAcceptExtrasDone } from "./mtDraft.js";
import { mayAdoptAfterCreateFailure, adoptedAlreadyLinked, SENT_ELSEWHERE_MSG, followUpRetryGate, RETRY_CANCELLED_TEXT, holdAllowedByDb } from "./mtSafety.js";
import { readyCertificateCheck, isOtherAcceptorResume, alreadyAcceptedText, mayRepairCancelledLink, repairCancelledLink, refuseIfHeld, releaseRefusal, staleDepartmentMsg, attemptedSends, acceptMoveReplies, acceptHistoryEntry, trialToReadyBlock } from "./mtGuards.js"; import { readyAcceptNewJobsError } from "./readyRules.js"; import { isDirectIssueAccept } from "../../utils/directIssue.js";
export { findStuckCancelled } from "./mtGuards.js";   // for the App.jsx stuck-repair effect (finding 3)
import { waAlertTime } from "../whatsapp/index.js";
import { fmtDate } from "../../shared/format.js"; import { BUSY_RESULT, settleError, rollbackStageRow, restoreRackRows, claimStart } from "./mtReliability.js";   // 2026-12-15 (owner 23:27): reliability fixes, no logic change

export function createMachineTrackerHandlers(shell) {
  // 2026-12-06 — Hold / Change stage double tap: the same inFlight lock as
  // Accept (shell.inFlightRef, made once by App.jsx, so it survives the
  // per-render re-creation of these handlers). Own "mt-" keys, so it also
  // covers any caller that reaches the raw handler without App's guard.
  const mtHoldStageLocks = shell.inFlightRef?.current || { run: (_key, fn) => fn() };
  const { allUsers, attachments, authCanDo, bomDefs, currentUser, flashSaveError, handovers, items, logAudit, machineLog, notSaved, pendingHandoverItems, rackSlotReservationRef, releaseBusyRef, rtMach, saveFailed, sendWhatsApp, setAttachments, setBomOpenRequest, setChecklistResponses, setDeptRatings, setHandovers, setMachineLog, setPendingHandoverItems, settings, stuckRepairDoneRef, transferringRef } = shell;

  const handleUpdateMachineStage = async (machineId, newStage) => {
    return mtHoldStageLocks.run(`mt-stage:${machineId}`, () => updateMachineStageOnce(machineId, newStage));
  };
  const updateMachineStageOnce = async (machineId, newStage) => {
    const dateStr = fmtDate(new Date());
    const nowIso = new Date().toISOString();
    const machine = machineLog.find((m) => sameId(m.id, machineId)); const heldStage = refuseIfHeld(machine, (msg) => flashSaveError("Stage not changed", `${machine.bomKey || ""}${machine.serialNo ? ` · ${machine.serialNo}` : ""}: ${msg}`)); if (heldStage) return heldStage;   // 2026-12-09 (owner): a held machine allows only Release (utils/holdRule.js)
    const isComplete = newStage === "Ready";
    // 2026-11-02 — an admin override never cuts across an open hand-over: the
    // receiving department would accept into a stage the machine has already
    // left, and the handover row would point at the wrong department.
    const openHandover = !!(machine && machine.pendingHandoverId)
      || (handovers || []).some((h) => h && h.status === "pending" && sameId(h.machineId, machineId));
    if (openHandover) {
      const msg = "This machine has a hand-over awaiting acceptance. Accept it, or pull it back, before changing the stage.";
      flashSaveError("Stage not changed", `${machine?.bomKey || ""}${machine?.serialNo ? ` · ${machine.serialNo}` : ""}: ${msg}`);
      return { success: false, error: msg };
    }
    // 2026-10-30 — READY is final: a Ready machine never changes stage again
    // (and so can never go back to the rack). READY itself is reached only by
    // the Trial Certificate hand-over, not by this admin shortcut.
    if (machine && (machine.status === "completed" || machine.stage === "Ready")) {
      const msg = "This machine is READY — READY is the final stage and cannot be changed.";
      flashSaveError("Stage not changed", `${machine.bomKey}${machine.serialNo ? ` · ${machine.serialNo}` : ""}: ${msg}`);
      return { success: false, error: msg };
    }
    if (isComplete || newStage === "BOM Issued") {
      const msg = isComplete
        ? "READY is set only by completing the Trial Certificate and accepting the machine into Ready."
        : "A machine in production cannot be sent back to the rack.";
      flashSaveError("Stage not changed", `${machine?.bomKey || ""}${machine?.serialNo ? ` · ${machine.serialNo}` : ""}: ${msg}`);
      return { success: false, error: msg };
    }
    // 2026-12-06 — the hand-over may have been sent from another phone after
    // this screen last refreshed: re-read the machine row from the database
    // and refuse while it still points at a waiting hand-over.
    if (isSupabaseEnabled() && machine) {
      const lock = await fetchMachineLockState(machineId);
      if (lock && lock.pendingHandoverId) {
        const msg = "A transfer is waiting — accept or pull it back first.";
        flashSaveError("Stage not changed", `${machine.bomKey || ""}${machine.serialNo ? ` · ${machine.serialNo}` : ""}: ${msg}`);
        rtMach();
        return { success: false, error: msg };
      }
    }
    const stageAuditEntry = { type: isComplete ? "machine_completed" : "machine_stage", module: "Machine", action: `${machine?.bomKey || ""} [${machine?.serialNo || ""}] → ${newStage}`, ref: machine?.bomKey || "", serialNo: machine?.serialNo || "", details: { from: machine?.stage, to: newStage, bomLabel: machine?.bomLabel } };
    // 063: when the database already wrote the audit row in the same
    // transaction, keep the local entry only (mirror:false — no duplicate).
    const auditStage = (dbAudited) => appendAuditWithUser(stageAuditEntry, dbAudited ? { mirror: false } : undefined);
    setMachineLog((prev) => prev.map((m) => {
      if (!sameId(m.id, machineId)) return m;
      return {
        ...m,
        stage:         newStage,
        status:        isComplete ? "completed" : "active",
        completedDate: isComplete ? dateStr : m.completedDate,
        history:       [...(m.history || []), { stage: newStage, date: dateStr }],   // 2026-12-15: old local data may have no history
        // Phase A: reset the department clock on every stage transition.
        currentDepartment:   newStage,
        departmentEnteredAt: nowIso,
      };
    }));
    let dbAudited = false;
    if (isSupabaseEnabled() && machine) {
      // Awaited: the audit entry and the caller's success toast follow the
      // database answer. A refused write rolls the optimistic row back to
      // the DB truth (refetch) and is reported.
      // 063: append-only + compare-and-set on the stage the operator saw.
      const entry = { stage: newStage, date: dateStr };
      const r = await machineAppendHistory(machineId, {
        entries: [entry],
        fullHistory: [...(machine.history || []), entry],
        expectedStage: machine.stage,
        updates: {
          stage: newStage,
          status: isComplete ? "completed" : "active",
          completedDate: isComplete ? dateStr : machine.completedDate,
          currentDepartment:   newStage,
          departmentEnteredAt: nowIso,
        },
        audit: stageAuditEntry,
      }).catch(settleError); if (r.stale || !r.success) setMachineLog((prev) => prev.map((m) => rollbackStageRow(m, machine, machineId, newStage)));   // 2026-12-15: a refused / thrown save puts the screen back on the stage the database kept
      if (r.stale) {
        flashSaveError("Stage not changed", `${machine.bomKey}${machine.serialNo ? ` · ${machine.serialNo}` : ""}: ${STALE_MACHINE_MSG}`);
        rtMach();
        return { success: false, error: STALE_MACHINE_MSG, stale: true };
      }
      if (!r.success) {
        saveFailed("Machine stage", r.error);
        flashSaveError(`stage change to ${newStage}`,
          `${machine.bomKey}${machine.serialNo ? ` · ${machine.serialNo}` : ""}: ${r.error || "unknown error"}`);
        rtMach();
        return { success: false, error: r.error || "Stage not saved" };
      }
      dbAudited = !!r.audited;
    }
    auditStage(dbAudited);
    return { success: true };
  };

  // SERIAL-BASED start production. Takes the specific rack-machine id(s) the operator
  // selected and promotes ONLY those from "BOM Issued" (rack) → "Assembly" (active build).
  // The machine now leaves the rack and appears in the Machine Tracker.
  const handleStartProduction = (machineIds) => {
    if (!canStartAssembly(authCanDo, Array.isArray(currentUser?.departments) ? currentUser.departments.filter(Boolean) : [])) return { success: false, error: "Only the Assembly department (or an admin) can start assembly." };
    const idArr  = Array.isArray(machineIds) ? machineIds : [machineIds];
    const idSet  = new Set(idArr);
    const targets = machineLog.filter((m) => idSet.has(m.id) && m.stage === "BOM Issued");
    if (targets.length === 0) return { success: false, error: "Select at least one machine on the rack" }; const heldStart = refuseIfHeld(targets.find((m) => m.holdActive), null, true); if (heldStart) return heldStart; const releaseStart = claimStart(targets); if (!releaseStart) return BUSY_RESULT;   // 2026-12-09 (owner): a held machine allows only Release (utils/holdRule.js) | 2026-12-15: a second tap while the first start is saving is ignored
    const dateStr = fmtDate(new Date());
    const nowIso  = new Date().toISOString();
    setMachineLog((prev) => prev.map((m) => {
      if (!idSet.has(m.id) || m.stage !== "BOM Issued") return m;
      return {
        ...m,
        stage:   "Assembly",
        status:  "active",
        history: [...(m.history || []), { stage: "Assembly", date: dateStr, note: m.rackSlot ? `Started assembly from rack ${slotLabel(m.rackSlot)}` : "Started production from rack" }],
        // Phase A: Assembly clock starts here for rack-origin machines.
        currentDepartment:   "Assembly",
        departmentEnteredAt: nowIso,
      };
    }));
    if (isSupabaseEnabled()) {
      Promise.all(targets.map((m) => {
        const entry = { stage: "Assembly", date: dateStr, note: m.rackSlot ? `Started assembly from rack ${slotLabel(m.rackSlot)}` : "Started production from rack" };
        // 063: append-only; refused as stale if someone already moved it off the rack.
        return machineAppendHistory(m.id, {
          entries: [entry],
          fullHistory: [...(m.history || []), entry],
          expectedStage: "BOM Issued",
          updates: { stage: "Assembly", status: "active", currentDepartment: "Assembly", departmentEnteredAt: nowIso },
        }).catch((e) => ({ success: false, error: e?.message || String(e) })); // hardening 2026-12-14: a throw shows "not saved", never a silent loss
      })).then((results) => {
        if (results.some((r) => r.stale)) {
          flashSaveError("Start Production", STALE_MACHINE_MSG);
          rtMach();
        }
        // This is the exact call that lost a Start Production on 2026-10-29:
        // the UI moved the machine to Assembly, Postgres kept it at BOM Issued,
        // and the only trace was a console.warn nobody was watching — in fact
        // not even that, because updateMachine was reporting success for an
        // UPDATE that matched no rows. Both halves are fixed now; this half
        // makes sure the operator is told.
        const failed = results.filter((r) => !r.success && !r.stale);
        if (failed.length) { setMachineLog((prev) => restoreRackRows(prev, results, targets)); rtMach();   // 2026-12-15: the database kept these on the rack — show them there again, then refetch
          saveFailed("Start production", failed);
          failed.forEach((r, i) => {
            const m = targets[results.indexOf(r)] || targets[i];
            flashSaveError("Start Production",
              `${m?.serialNo || m?.bomKey || "machine"}: ${r.error || "unknown error"}`);
          });
        }
      }).finally(releaseStart);
    } else setTimeout(releaseStart, 0);
    const serials = targets.map((m) => m.serialNo).filter(Boolean);
    logAudit({
      type: "production_started", module: "Machine",
      action: `Production Started: ${targets[0].bomKey} — ${serials.join(", ") || `${targets.length} machine(s)`}`,
      ref: targets[0].bomKey,
      serialNo: serials[0] || "",
      qty: targets.length,
      oldValue: { stage: "BOM Issued" },
      newValue: { stage: "Assembly", started: targets.length },
      details: { serialNos: serials },
    });
    return { success: true, count: targets.length, serials };
  };

  // 2026-10-31 — rack slots (brief §14).
  // A Fill action reserves an empty slot for the next BOM set of that model;
  // consumed by handleCreateMachine (Save To Rack) and dropped otherwise.
  // (rackSlotReservationRef is declared with the other hooks near the top of
  // App — hooks must run before the login early-return.)
  const handleReserveRackSlot = (slotId, bomKey) => { rackSlotReservationRef.current = slotId ? { slotId, bomKey: bomKey || null } : null; };

  // Fill Rack: reserve the exact slot for that rack's BOM and open the BOM
  // (serial number first). Only the rack's own BOM is ever opened.
  // 2026-10-31 — Fill Rack on an empty unit (M or R alike — the units are
  // independent): reserve that exact unit and open that rack's OWN BOM
  // (serial first). After the issue the new machine goes into that unit.
  const handleFillRack = (slotId, bomKey) => {
    if (!slotId || !bomKey) return { success: false, error: "No BOM is mapped to this rack" };
    if (!authCanDo("outward", "bom")) return { success: false, error: "You do not have permission to issue a BOM" };
    const r = rackOfBom(bomKey);
    if (!r || r.legacy) return { success: false, error: `${bomKey} is not a rack BOM` };
    if (tierOfSlot(slotId) !== r.tier) return { success: false, error: `${slotLabel(slotId)} takes the ${r.tier}-${r.family.label} BOM only` };
    const stockOf = (code) => { for (const list of Object.values(items || {})) { const f = (list || []).find((i) => i && i.code === code); if (f) return f; } return undefined; };
    const chk = bomFillCheck(bomKey, bomDefs, stockOf);
    // 2026-12-07 — short stock never refuses a fill (chk.fillable); the BOM
    // screen issues what is in stock and records the rest as pending jobs.
    if (!chk.fillable) return { success: false, error: chk.why };
    const awaiting = new Set((handovers || []).filter((h) => h && h.status === "pending" && h.releaseRequired && !h.releasedAt).map((h) => String(h.machineId)));
    if (firstFreeSlot(bomKey, rackViewLog(machineLog, handovers), awaiting, slotId) !== slotId) return { success: false, error: `${slotLabel(slotId)} already holds a machine` };
    rackSlotReservationRef.current = { slotId, bomKey };
    setBomOpenRequest({ key: bomKey, slotId, mode: "set", n: Date.now() });
    return { success: true };
  };

  // Pin one rack machine to one exact slot. Refuses a taken slot, a slot of
  // another model's rack, or a machine that is not on the rack.
  const handleAssignRackSlot = async (machineId, slotId) => {
    const machine = machineLog.find((m) => sameId(m.id, machineId)); const heldSlot = refuseIfHeld(machine); if (heldSlot) return heldSlot;   // 2026-12-09 (owner): a held machine allows only Release (utils/holdRule.js)
    const awaiting = new Set((handovers || []).filter((h) => h && h.status === "pending" && h.releaseRequired && !h.releasedAt).map((h) => String(h.machineId)));
    const chk = canAssignSlot(machine, slotId, rackViewLog(machineLog, handovers), awaiting);
    if (!chk.ok) return { success: false, error: chk.error };
    const prevSlot = machine.rackSlot || null;
    setMachineLog((prev) => prev.map((m) => (sameId(m.id, machineId) ? { ...m, rackSlot: slotId } : m)));
    if (isSupabaseEnabled()) {
      const r = await machineUpdate(machine.id, { rackSlot: slotId });
      if (!r.success) {
        setMachineLog((prev) => prev.map((m) => (sameId(m.id, machineId) ? { ...m, rackSlot: prevSlot } : m)));
        return { success: false, error: r.error || "Could not save the slot" };
      }
    } else {
      machineUpdate(machine.id, { rackSlot: slotId });
    }
    logAudit({
      type: "rack_slot_assigned", module: "Machine",
      action: `Placed on rack ${slotLabel(slotId)}: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""}${prevSlot ? ` (moved from ${slotLabel(prevSlot)})` : ""}`,
      ref: machine.bomKey, serialNo: machine.serialNo || "",
      oldValue: { slotId: prevSlot }, newValue: { slotId },
      details: { machineId: machine.id, how: "fill" },
    });
    return { success: true };
  };

  // The slot is freed when the assembled machine leaves the rack (release),
  // or when the set is removed from the rack.
  const clearRackSlot = async (machine, why) => {
    if (!machine || !machine.rackSlot) return { success: true, noop: true };
    const slotId = machine.rackSlot;
    setMachineLog((prev) => prev.map((m) => (sameId(m.id, machine.id) ? { ...m, rackSlot: null } : m)));
    const r = await machineUpdate(machine.id, { rackSlot: null });
    if (!r.success) notSaved(`Rack slot clear (${machine.bomKey}${machine.serialNo ? ` · ${machine.serialNo}` : ""})`, r.error);
    logAudit({
      type: "rack_slot_released", module: "Machine",
      action: `Rack ${slotLabel(slotId)} is empty again: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""} — ${why}`,
      ref: machine.bomKey, serialNo: machine.serialNo || "",
      oldValue: { slotId }, newValue: { slotId: null },
      details: { machineId: machine.id, why, persisted: !!r.success },
    });
    return r;
  };
  const handleTakeFromRack = async (id) => (await import("./takeFromRack.js")).createTakeFromRack(shell, { clearRackSlot })(id);   // 2027-01-01 (owner 09:43, migration 119): own chunk, loaded on the first Take from rack
  //
  // Finish & Transfer creates a handover_events row with status='pending' and
  // writes machine_log.pending_handover_id. The machine stays in its current
  // stage until the receiving-dept operator Accepts (handleAcceptHandover).
  //
  // Narration gate is enforced at UI + DB (CHECK constraint). The actual stage
  // promotion happens at accept time, mirroring handleUpdateMachineStage so
  // all downstream reports (history, audit) stay consistent.
  // 2026-12-06 (weak-wifi safety) — a failed transfer frees the double-submit
  // guard at once (not after 3 s), so the worker's retry is not refused.
  const handleFinishTransfer = async (args = {}) => {
    const guard = { added: false };
    let out;
    try {
      out = await finishTransferInner(guard, args);
    } catch (e) {
      if (guard.added) transferringRef.current.delete(args.machineId);
      throw e;
    }
    if (guard.added && (!out || out.success === false)) transferringRef.current.delete(args.machineId);
    // 2026-12-09 — freed 3 s after a SUCCESS (was 3 s after the start, mid-create).
    else if (guard.added) setTimeout(() => transferringRef.current.delete(args.machineId), 3000);
    return out;
  };

  const finishTransferInner = async (guard, finishArgs) => { const {   // 2027-01-01 (migration 125): args kept whole so a missing one-call function can re-run the old path
    machineId, fromDepartment, toDepartment,
    expectedDurationMinutes, actualDurationMinutes, overrunNarration,
    // Phase B — optional checklist attached at Finish time.
    checklistTemplate, checklistAnswers,
    // Migration 029 — department-wise employees + Main Employee signature.
    workedBy = [], mainEmployeeId = null, mainEmployeeSignatureSvg = null,
    // 2026-10-31 — Main Employee reference for a Settings employee without a
    // login ("emp:<id>") plus the display name; mainEmployeeId is null then.
    mainEmployeeRef = null, mainEmployeeName = null,
    // Feature 3/4 — pre-built snapshot from submitFinishTransfer that includes
    // both auth users and emp-member display names. If absent, compute from allUsers.
    workedBySnapshot: workedBySnapshotArg = null,
    // Migration 032 — Trial Certificate JSON payload (optional; only for Trial→Ready).
    trialCertificate = null,
    // Phase 1 — jobs fromDepartment still owes on this machine after handing
    // it over (a part on order, say). The machine moves; these follow it and
    // stop it reaching Ready until they are resolved.
    owedItems = [],
    // 2026-10-30 — admin-assigned Acting Main Employee (regular one unavailable).
    actingMainEmployeeId = null,
    // 2026-12-06 (weak-wifi safety) — one key per send, reused by every retry
    // of it (kept on the open popup). A retry of an attempted send first
    // looks for the hand-over the earlier attempt may have committed.
    sendKey = null, onStarted = null,   // onStarted: 2027-01-01 (owner 16:08) fast buttons — called once every check on this device passed, before the first database call
  } = finishArgs;
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    if (!canFinishTransfer(authCanDo)) return { success: false, error: "You do not have permission to finish and transfer (Machines → Finish & Transfer)." };
    const machine = machineLog.find((m) => sameId(m.id, machineId));
    if (!machine) return { success: false, error: "Machine not found" };
    // 2026-12-09 — a Finish popup left open while the machine moved on: refuse.
    const machineDeptNow = machine.currentDepartment || machine.stage;
    if (fromDepartment !== machineDeptNow) {
      rtMach();
      return { success: false, error: staleDepartmentMsg(machineDeptNow) };
    }
    if (machine.pendingHandoverId) return { success: false, error: "Handover already in progress for this machine." };
    // 2026-11-05 — also look for a pending hand-over by machine id: if the
    // machine link was the half that failed, the link field is empty but the
    // hand-over row exists, and a retry must not open a second one.
    const adoptMatch = { machineId, fromDepartment, toDepartment, userId: currentUser.id };
    const retryOfSend = !!(sendKey && attemptedSends.has(sendKey));
    let adopt = null;
    const localPending = pendingHandoverForMachine(handovers, machineId);
    if (localPending) {
      // A retry of this very send whose first create did commit: adopt it.
      if (retryOfSend && isAdoptableHandover(localPending, adoptMatch)) adopt = localPending;
      else return { success: false, error: "A hand-over for this machine is already waiting. Use Undo (or ask an admin to pull it back) before sending it again." };
    }
    if (machine.holdActive) return { success: false, error: "This machine is ON HOLD — release the hold before transferring it." };
    if (machine.status === "completed" || machine.stage === "Ready") {
      return { success: false, error: "This machine is READY — READY is the final stage." };
    }
    if (toDepartment === "Ready") {
      // READY only after Trial completion: the Trial → Ready hop, carrying the
      // Trial Certificate, and no mandatory pending job left open.
      if (fromDepartment !== "Trial" || !trialCertificate) {
        return { success: false, error: "READY needs the Trial Certificate — finish Trial first." };
      }
      const openJobsMsg = trialToReadyBlock({ fromDepartment, toDepartment, pendingItems: pendingHandoverItems, machineId }); if (openJobsMsg) return { success: false, error: openJobsMsg };   // 2026-12-09 12:14 (owner): open pending jobs block Trial → Ready (readyRules.js)
    }
    // Race guard: a second click within the same tick still sees
    // pendingHandoverId as null. The ref flips synchronously, so the duplicate
    // is rejected here.
    if (transferringRef.current.has(machineId)) {
      return { success: false, error: "Transfer already in progress for this machine." };
    }
    transferringRef.current.add(machineId);
    guard.added = true; if (typeof onStarted === "function") { try { onStarted(); } catch { /* display only */ } }   // 2027-01-01 (owner 16:08): the Finish sheet closes now, the send runs on
    // 2026-12-09 — no timed release here: handleFinishTransfer frees it.

    // Cross-user race guard: another operator on another device may have opened
    // a handover on this machine a moment ago — their write is in the DB even
    // though our optimistic copy still shows it free. A fresh single-row read
    // catches that before we create a duplicate handover. Null (local mode or
    // read error) falls through to the optimistic check above.
    const oneSave = !retryOfSend && !adopt && !finishArgs.oldPath && isSupabaseEnabled() ? await loadOneSave().then((m) => (m.oneSaveReady("finish") ? m : null), () => null) : null; const lockState = oneSave ? null : await fetchMachineLockState(machineId);   // 2027-01-01 (migration 125): a first send goes in ONE call (this lock check runs inside it)
    if (lockState && lockState.pendingHandoverId) {
      transferringRef.current.delete(machineId);
      return { success: false, error: "Another operator just moved this machine. Refresh to see its current stage." };
    }
    // 2026-12-09 — the fresh read shows the stage moved on: stale sender.
    if (lockState && lockState.stage && lockState.stage !== fromDepartment && lockState.stage !== machine.stage) {
      transferringRef.current.delete(machineId);
      rtMach();
      return { success: false, error: staleDepartmentMsg(lockState.stage) };
    }

    const workflow = readDeptWorkflowSettings(settings);

    // Migration 029 — snapshot the workers + Main Employee so future user
    // renames / deactivations never corrupt historical reads.
    const safeWorkedBy = Array.isArray(workedBy) ? workedBy.filter(Boolean) : [];
    const workedBySnapshot = workedBySnapshotArg
      ? workedBySnapshotArg
      : (safeWorkedBy.length
          ? safeWorkedBy.map((uid) => {
              const u = (allUsers || []).find((x) => x.id === uid) || null;
              return { id: uid, fullName: u?.fullName || null, username: u?.username || null };
            })
          : null);

    // When the Main Employee IS the current user, their signature is also
    // persisted to employee_signatures (keeps the user's stored sig fresh);
    // otherwise we rely on the inline SVG snapshot. Both are stored on the
    // handover row either way (one of _id / _svg is enough; usually both).
    let mainSigId = null;
    if (!oneSave && mainEmployeeId && mainEmployeeId === currentUser.id && mainEmployeeSignatureSvg) {   // 2027-01-01 (migration 125): the one call saves it
      try {
        const sr = await saveMySignature(currentUser.id, mainEmployeeSignatureSvg);
        if (sr && sr.success && sr.signature) mainSigId = sr.signature.id || null; if (mainSigId) loadFast().then((f) => f.mtSigIdCache.remember(currentUser.id, mainSigId)).catch(() => {});   // 2027-01-01: the cached id follows a new save
      } catch (e) { saveFailed("Signature", e); }
    }

    const payload = {
      machineId,
      bomKey:   machine.bomKey,
      serialNo: machine.serialNo,
      fromDepartment,
      toDepartment,
      sentBy:   currentUser.id,
      expectedDurationMinutes,
      actualDurationMinutes,
      overrunNarration: overrunNarration || null,
      acceptTimeoutMinutes: workflow.accept_timeout_minutes,
      status: "pending",
      // Migration 029 fields — snapshot + attribution.
      workedBy:                 safeWorkedBy,
      workedBySnapshot,
      mainEmployeeId:           mainEmployeeId || null,
      mainEmployeeRef:          mainEmployeeRef || mainEmployeeId || null,
      mainEmployeeName:         mainEmployeeName || null,
      mainEmployeeSignatureId:  mainSigId,
      mainEmployeeSignatureSvg: mainEmployeeSignatureSvg || null,
    };

    // Migration 036 — the rack hop. Assembly puts the assembled machine back
    // on the rack and it waits there until a production head releases it, so
    // this handover is created parked rather than pushed. Which hop that is
    // comes from settings, defaulting to the one Shantaz described.
    // 2026-10-31 — only a machine that holds a rack set is parked for the
    // release. Direct Production / R&D machines (no rack slot) go straight to
    // the receiving department's acceptance.
    payload.releaseRequired = !!machine.rackSlot && RACK_RELEASE_HOPS.some(
      (hop) => hop.from === fromDepartment && hop.to === toDepartment
    );

    if (actingMainEmployeeId) {
      const isAdmin = currentUser?.role === "super_admin" || currentUser?.role === "Admin";
      if (!isAdmin) return { success: false, error: "Only an admin can assign an Acting Main Employee." };
      if (actingMainEmployeeId !== mainEmployeeId) return { success: false, error: "The Acting Main Employee must be the Main Employee who signs." };
    }
    if (oneSave) { const one = await oneSave.finishOneSave({ ...finishArgs, shell, machine, adoptMatch, payload, workedBySnapshot, safeWorkedBy, waAlertTime }); if (!one.missing) return one.result; transferringRef.current.delete(machineId); guard.added = false; return finishTransferInner(guard, { ...finishArgs, onStarted: null, oldPath: true }); }   // 2027-01-01 (owner 16:08, migration 125): ONE server call — hand-over + machine link + audit rows + checklist + owed jobs in one transaction (oneSave.js); function missing → this send re-runs on the old path below
    // 2026-12-06 (weak-wifi safety) — idempotent create. A retry of an
    // attempted send looks first (fresh DB read) and adopts its own pending
    // hand-over; a read error refuses rather than risk a second row. A create
    // that fails (timeout after commit, or the one-pending-per-machine index)
    // looks once more and adopts the row if it is this send's.
    if (retryOfSend && !adopt) {
      const found = await fetchPendingHandoverForMachine(machineId);
      if (!found.success) return { success: false, error: `Could not check whether the first try was saved — check the connection and try again. (${found.error || "no answer"})` };
      if (found.handover) {
        if (!isAdoptableHandover(found.handover, adoptMatch)) return { success: false, error: "A hand-over for this machine is already waiting. Use Undo (or ask an admin to pull it back) before sending it again." };
        adopt = found.handover;
      }
    }
    if (sendKey) attemptedSends.add(sendKey);
    let res = adopt ? { success: true, handover: adopt, adopted: true } : await handoverCreate(payload);
    if (!res.success) {
      // 2026-12-07 — on a FIRST try, "already in progress" means another phone
      // (same login too) sent it first: never adopt its row (no second history
      // line, audit or WhatsApp). Only a timeout-like failure, or a retry of
      // this same send, may adopt.
      if (!mayAdoptAfterCreateFailure({ retryOfSend, error: res.error })) return { success: false, error: SENT_ELSEWHERE_MSG };
      const found = await fetchPendingHandoverForMachine(machineId);
      if (found.success && isAdoptableHandover(found.handover, adoptMatch)) res = { success: true, handover: found.handover, adopted: true };
      else return res;
    }
    // 2026-12-07 — an adopted row the machine already links to was finished by
    // the device that created it (this send's own earlier link is caught by the
    // lock read above): stop here, no duplicate history / audit / WhatsApp.
    if (res.adopted && isSupabaseEnabled()) {
      const linked = await fetchMachineLockState(machineId);
      if (adoptedAlreadyLinked(linked, res.handover.id)) {
        setHandovers((prev) => [res.handover, ...prev.filter((h) => !sameId(h.id, res.handover.id))]);
        rtMach();
        return { success: false, error: SENT_ELSEWHERE_MSG };
      }
    }

    // Attach pending_handover_id to the machine, append a history annotation.
    // 2026-11-05 — the link is awaited and retried; if it still fails the
    // hand-over just created is cancelled again (same store call as pull-back)
    // so the machine is exactly as before and the user can simply retry.
    const dateStr = fmtDate(new Date());
    const historyNote = `Finished ${fromDepartment} → ${toDepartment} (awaiting accept)`;
    setMachineLog((prev) => prev.map((m) =>
      sameId(m.id, machineId)
        ? { ...m, pendingHandoverId: res.handover.id,
            history: [...(m.history || []), { stage: m.stage, date: dateStr, note: historyNote }],
            ...(trialCertificate ? { trialCertificate } : {}) }
        : m
    ));
    if (isSupabaseEnabled()) {
      const machUpd = { pendingHandoverId: res.handover.id };
      if (trialCertificate) machUpd.trialCertificate = trialCertificate;
      // 063: append-only (no stage check — the hand-over row is already committed).
      const sentEntry = { stage: machine.stage, date: dateStr, note: historyNote };
      const link = await saveWithRetry(async (attempt) => {
        // A retry first checks whether the previous attempt did save (only
        // its answer was lost), so the history line is not written twice.
        if (attempt > 0) {
          const fresh = await fetchMachineLockState(machineId);
          if (fresh && sameId(fresh.pendingHandoverId, res.handover.id)) return { success: true };
        }
        return machineAppendHistory(machineId, { entries: [sentEntry], fullHistory: [...(machine.history || []), sentEntry], updates: machUpd });
      });
      if (!link.success) {
        saveFailed("Finish & Transfer", link.error);
        const label = `${machine.bomKey}${machine.serialNo ? ` · ${machine.serialNo}` : ""}`;
        const undo = await adminCancelHandover(res.handover.id, "Auto-cancelled: the machine could not be linked to this hand-over (save failed)");
        // Put the screen back the way it was (the optimistic link above).
        setMachineLog((prev) => prev.map((m) =>
          sameId(m.id, machineId) && sameId(m.pendingHandoverId, res.handover.id)
            ? { ...m, pendingHandoverId: machine.pendingHandoverId || null, history: machine.history || [],
                ...(trialCertificate ? { trialCertificate: machine.trialCertificate } : {}) }
            : m
        ));
        if (undo.success) {
          setHandovers((prev) => [undo.handover, ...prev.filter((h) => !sameId(h.id, res.handover.id))]);
          transferringRef.current.delete(machineId);
          return { success: false, error: `Could not save — please try again. (${label}: ${link.error || "machine not updated"})` };
        }
        // The cancel failed too: the hand-over row stays pending, so show it
        // (the duplicate check above then blocks a second one) and say so.
        setHandovers((prev) => [res.handover, ...prev.filter((h) => !sameId(h.id, res.handover.id))]);
        rtMach();
        flashSaveError("Finish & Transfer",
          `${label}: the hand-over was recorded but the machine was not linked to it, and it could not be cancelled automatically — ${link.error || "unknown error"}. Use Undo or ask an admin to pull it back, then send again.`);
        return { success: false, error: "Could not save — please try again after the hand-over is pulled back (Undo / admin)." };
      }
    }

    if (actingMainEmployeeId) {
      const au = (allUsers || []).find((u) => u.id === actingMainEmployeeId);
      logAudit({
        type: "acting_main_assigned", module: "Machine",
        action: `Acting Main Employee ${au?.fullName || au?.username || actingMainEmployeeId} for ${fromDepartment} → ${toDepartment}: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""}`,
        ref: machine.bomKey, serialNo: machine.serialNo || "",
        details: { handoverId: res.handover.id, actingMainEmployeeId, assignedBy: currentUser?.id || null, department: fromDepartment },
      });
    }

    // Refresh handovers list locally — realtime will catch up but immediate
    // UI feedback matters more.
    setHandovers((prev) => [res.handover, ...prev.filter((h) => !sameId(h.id, res.handover.id))]);

    logAudit({
      type: "handover_sent", module: "Machine",
      action: `Handover sent: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""}  ${fromDepartment} → ${toDepartment}`,
      ref: machine.bomKey, serialNo: machine.serialNo || "",
      details: {
        machineId, handoverId: res.handover.id, fromDepartment, toDepartment,
        expectedDurationMinutes, actualDurationMinutes,
        overrunMinutes: Math.max(0, actualDurationMinutes - expectedDurationMinutes),
        narration_present: !!(overrunNarration && overrunNarration.trim()),
        // Migration 029 — attribution snapshot.
        workedByCount: safeWorkedBy.length || undefined,
        workedBySnapshot: workedBySnapshot || undefined,
        mainEmployeeId: mainEmployeeId || undefined,
        mainEmployeeSigned: !!mainEmployeeSignatureSvg,
      },
    });

    // ── WhatsApp trigger: transfer complete ──
    if (settings.waNotifyTransfer) {
      const overrun = actualDurationMinutes > expectedDurationMinutes;
      const msg = `${overrun ? "🟡" : "🟢"} Transfer Complete\nMachine: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""}\n${fromDepartment} → ${toDepartment}\nTime: ${formatDuration(actualDurationMinutes)}${overrun ? ` (target ${formatDuration(expectedDurationMinutes)})` : ""}`;
      const params = [
        "Transfer Complete",
        `${machine.bomKey}${machine.serialNo ? ` (${machine.serialNo})` : ""}`,
        `${fromDepartment} to ${toDepartment}`,
        `Took ${formatDuration(actualDurationMinutes)}${overrun ? `, target ${formatDuration(expectedDurationMinutes)}` : ""}`,
        waAlertTime(),
      ];
      if (settings.waOwnerPhone) sendWhatsApp(settings.waOwnerPhone, msg, params);
      if (settings.waGroupNumbers) sendWhatsApp(settings.waGroupNumbers, msg, params);
    }

    if (overrunNarration && overrunNarration.trim()) {
      logAudit({
        type: "handover_overrun_narrated", module: "Machine",
        action: `Overrun narration recorded for handover ${res.handover.id}`,
        ref: machine.bomKey, serialNo: machine.serialNo || "",
        details: { handoverId: res.handover.id, narration: overrunNarration.trim() },
      });
    }

    // Phase B / migration 028 — snapshot the Before-Dispatch checklist
    // response (fire-and-forget mirror). stage+bomKey land on the row for
    // Reports to filter without joining machine_log.
    // 2026-12-06 (weak-wifi safety) — each follow-up save is a task; the ones
    // that fail are returned (with their data) so the screen can say "Sent,
    // but 2 jobs not saved — tap to retry" and retry exactly those.
    const followUps = []; followUps.together = !res.adopted;   // 2027-01-01 (owner 16:08): a first send saves its checklist + jobs at the same time (an adopted retry stays one by one)
    if (checklistTemplate && Array.isArray(checklistAnswers)) {
      const snap = snapshotResponse({
        machineId, handoverId: res.handover.id, department: fromDepartment,
        stage: "before_dispatch", bomKey: machine.bomKey,
        template: checklistTemplate, answers: checklistAnswers,
        submittedBy: currentUser.id,
      });
      // 2026-12-06 — a Retry first looks for the checklist on the hand-over
      // (a save whose answer was lost may have committed): no duplicate row.
      const saveChk = saveChecklistOnce(snap, !!res.adopted);
      followUps.push({ kind: "checklist", label: checklistTemplate.name || "Checklist", run: async () => {
      const cr = await saveChk();
      if (cr.success) {
        setChecklistResponses((prev) => [cr.response, ...prev.filter((x) => x.id !== cr.response.id)]);
        logAudit({
          type: "checklist_submitted_finish", module: "Machine",
          action: `Checklist submitted (Before Dispatch): ${checklistTemplate.name || ""} for ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""} (${fromDepartment})`,
          ref: machine.bomKey, serialNo: machine.serialNo || "",
          details: { handoverId: res.handover.id, templateId: checklistTemplate.id, items: checklistAnswers.length, unchecked: checklistAnswers.filter((a) => !a.checked).length, stage: "before_dispatch" },
        });
      } else {
        // 2026-12-07 — one message: the "tap to retry" toast names it (no
        // second red toast for the same item).
        saveFailed("Transfer checklist", cr.error);
      }
      return cr;
      } });
    }

    // Phase 1 — record the jobs this department still owes. Raised against
    // fromDepartment (the department that owes the work), kind 'owed' so the
    // machine can still move between departments but cannot reach Ready.
    // 2026-10-30 — an unticked Before Transfer checklist item (its reason is
    // mandatory) is not a blocker: it follows the machine as a pending job
    // owed by this department, with the reason the operator wrote.
    const checklistJobs = (checklistTemplate && Array.isArray(checklistAnswers))
      ? incompleteChecklistJobs(checklistAnswers, "Before Transfer") : [];
    for (const job of [...cleanPendingJobs(owedItems), ...checklistJobs]) {
      const text = job.description, owedBy = job.assignedDepartment || fromDepartment;   // 2026-12-31 (owner 17:23): Add pending may name another department or Stores; empty = this department (as before)
      // 2026-12-06 — a Retry first looks for this job on the hand-over (a save
      // whose answer was lost may have committed) and adopts it: no duplicate.
      const saveJob = idempotentSave({
        checkFirst: !!res.adopted,
        find: async () => {
          const r = await fetchPendingItemsForHandover(res.handover.id);
          return r.success ? { success: true, found: findSameJob(r.items, { machineId, raisedInHandoverId: res.handover.id, description: text, kind: "owed", assignedDepartment: owedBy, partSerialNo: job.partSerialNo || "", reason: job.reason || "" }) } : r;
        },
        create: () => createPendingItem({
        machineId,
        raisedInHandoverId: res.handover.id,
        raisedInDepartment: fromDepartment,
        assignedDepartment: owedBy,
        raisedBy: currentUser.id,
        description: text,
        kind: "owed",
        itemCode: job.itemCode, itemName: job.itemName, qty: job.qty, reason: job.reason,
        critical: !!job.critical, partSerialNo: job.partSerialNo || "", criticalChecks: job.criticalChecks || null,
      }),
      });
      followUps.push({ kind: "job", label: text, run: async () => {
      const saved1 = await saveJob();
      const pr = saved1.adopted ? { success: true, item: saved1.found } : saved1;
      if (pr.success) {
        setPendingHandoverItems((prev) => [pr.item, ...prev.filter((x) => !sameId(x.id, pr.item.id))]);
        logAudit({
          type: "pending_item_raised", module: "Machine",
          action: `Job owed by ${owedBy}: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""}`,
          ref: machine.bomKey, serialNo: machine.serialNo || "",
          details: { machineId, itemId: pr.item?.id, handoverId: res.handover.id, kind: "owed", assignedDepartment: owedBy, raisedInDepartment: fromDepartment, description: text, itemCode: job.itemCode || undefined, qty: job.qty ?? undefined, reason: job.reason || undefined },
        });
      } else {
        saveFailed("Pending item", pr.error);
        // 2026-11-05 — saving a pending job needs Machines → Accept (database
        // rule, migration 058). A sender with only Finish & Transfer used to get
        // a raw database error; tell them plainly who can fix it.
        // 2026-12-07 — one message: the reason goes into the "tap to retry"
        // toast instead of a second red toast per job.
        const noAccept = !authCanDo("machines", "accept");
        if (noAccept) return { ...pr, error: "your role cannot save pending jobs (it needs the Machines → Accept permission) — ask your admin" };
      }
      return pr;
      } });
    }

    const saved = await runPendingSaves(followUps);
    if (!saved.ok) {
      const retry = async (tasks) => {
        // 2026-12-07 — read the hand-over again first: after an Undo / pull-back
        // nothing is saved against the cancelled hand-over; when it cannot be
        // read, the same items stay offered.
        const gate = followUpRetryGate(await fetchHandoverById(res.handover.id));
        if (gate === "cancelled") return { success: false, cancelled: true, error: RETRY_CANCELLED_TEXT };
        if (gate === "unknown") return { success: true, failedSaves: tasks.map((t) => ({ ...t, error: "could not check the transfer — check the connection" })), retryFailedSaves: () => retry(tasks) };
        const again = await runPendingSaves(tasks);
        return again.ok ? { success: true } : { success: true, failedSaves: again.failed, retryFailedSaves: () => retry(again.failed) };
      };
      return { success: true, handover: res.handover, failedSaves: saved.failed, retryFailedSaves: () => retry(saved.failed) };
    }

    return { success: true, handover: res.handover };
  };

  // Accept flow: verify password via secondary Supabase client (does NOT touch
  // main session), attach the operator's signature, flip status to accepted,
  // promote the machine to the new department. Password re-auth is required
  // by design — a saved signature alone is not proof of authorization.
  // 2026-11-05 — the machine half of Accept: move the machine into the
  // receiving department and clear its pending_handover_id. Awaited and
  // retried; a retry first re-reads the machine so an attempt whose answer was
  // lost (but which did save) is not applied twice. On failure the optimistic
  // move is dropped and the database truth is reloaded.
  // 2026-12-06 — a checklist save that is safe to retry (Finish "Retry",
  // "Accept again"): a retry first looks for the same response on the
  // hand-over and adopts it instead of inserting a second one.
  const saveChecklistOnce = (snap, checkFirst = false) => {
    const save = idempotentSave({
      checkFirst,
      find: async () => {
        const f = await fetchResponsesForHandover(snap.handoverId);
        return f.success ? { success: true, found: findSameChecklistResponse(f.responses, snap) } : f;
      },
      create: () => createResponse(snap),
    });
    return async () => {
      const r = await save();
      return r.adopted ? { success: true, response: r.found, adopted: true } : r;
    };
  };

  const promoteAcceptedMachine = async (handover, machine, { historyEntry, dateStr, nowIso }) => {
    const handoverId = handover.id;
    const newStage = handover.toDepartment;
    const isComplete = newStage === "Ready";
    setMachineLog((prev) => prev.map((m) =>
      sameId(m.id, handover.machineId)
        ? {
            ...m,
            stage:               newStage,
            status:              isComplete ? "completed" : "active",
            completedDate:       isComplete ? dateStr : m.completedDate,
            history:             [...(m.history || []), historyEntry],
            currentDepartment:   newStage,
            departmentEnteredAt: nowIso,
            pendingHandoverId:   null,
          }
        : m
    ));
    if (!isSupabaseEnabled()) return { success: true };
    // 2026-12-06 (review #2) — idempotent: EVERY attempt (the first too) re-reads
    // the machine and skips when it no longer points at this hand-over (another
    // device, the repair or "Accept again" already moved it); the 063 append is
    // a compare-and-set on the stage just read, so two devices cannot both move it.
    // 2026-12-07 — a move this device sent whose answer was lost, seen as
    // "already moved" by the next attempt or by "Accept again", is this
    // device's move: settle() turns it back into a normal success so the
    // acceptance audit entry is still written.
    const r = acceptMoveReplies.settle(handoverId, await moveAcceptedMachineOnce({
      handoverId, toDepartment: newStage,
      readLock: () => fetchMachineLockState(handover.machineId),
      write: acceptMoveReplies.wrap(handoverId, (expectedStage) => machineAppendHistory(handover.machineId, {
        entries: [historyEntry],
        fullHistory: [...(machine.history || []), historyEntry],
        expectedStage: expectedStage || machine.stage || null,
        updates: {
          stage: newStage,
          status: isComplete ? "completed" : "active",
          completedDate: isComplete ? dateStr : machine.completedDate,
          currentDepartment:   newStage,
          departmentEnteredAt: nowIso,
          pendingHandoverId:   null,
        },
      })),
    }));
    if (r.success && r.alreadyMoved) {
      // Our optimistic line was never written — show the database truth.
      setMachineLog((prev) => prev.map((m) => sameId(m.id, handover.machineId) ? machine : m));
      rtMach();
      return r;
    }
    if (!r.success) {
      // 2026-12-06 (weak-wifi safety) — put the machine back as it was
      // (still pointing at the accepted hand-over) so "Press Accept again"
      // can finish it even when the refetch below also fails. (This may briefly
      // hide a realtime change to that machine until rtMach() answers; low
      // risk — the machine is locked by its pending hand-over meanwhile.)
      setMachineLog((prev) => prev.map((m) => sameId(m.id, handover.machineId) ? machine : m));
      rtMach();   // show the DB truth when it can be read
    }
    return r;
  };

  const handleAcceptHandover = async ({ handoverId, password, pendingItemsToRaise = [], checklistTemplate = null, checklistAnswers = null, stage = null, department = null, acceptTeamMembers = [], signatureSvg = null, holdReason = "", onStarted = null }) => {   // onStarted: 2027-01-01 (owner 16:08) fast buttons
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    const handover = handovers.find((h) => sameId(h.id, handoverId));
    if (!handover) return { success: false, error: "Handover not found" };
    // 2026-11-05 — "try again" after a half-saved accept: the hand-over is
    // already accepted (the database never lets that row change again) but the
    // machine still points at it. Skip the accept write and finish the rest.
    // 2026-12-06 — only the user who accepted it may finish it this way.
    // 2026-12-07 — again anyone allowed to accept into that department (or an
    // admin) may finish it, as before: a half-saved Accept into Ready was
    // otherwise stuck until the accepter's own device came back.
    const resumeAccept = canResumeAccept(handover, machineLog.find((m) => sameId(m.id, handover.machineId)), currentUser, authCanDo);
    if (handover.status !== "pending" && !resumeAccept) return { success: false, error: "This handover is no longer pending." };
    // 2026-12-07 (guard, audit finding 8) — someone ELSE already accepted it:
    // this press only finishes moving the machine (no second rating,
    // checklist or jobs, and the history keeps the real acceptor's name).
    const otherAcceptor = isOtherAcceptorResume(resumeAccept, handover, currentUser);
    if ((machineLog.find((m) => sameId(m.id, handover.machineId)) || {}).holdActive) return { success: false, error: "This machine is ON HOLD — release the hold before accepting it." };
    // Migration 036 — a machine parked on the rack is not anyone's to accept
    // until a production head releases it. The Accept button is no longer
    // shown for it; this refuses any other path that would skip the release.
    if (handover.releaseRequired && !handover.releasedAt) {
      return { success: false, error: "This machine is on the rack — a production head must release it first." };
    }
    if (handover.toDepartment === "Ready") {
      if (handover.fromDepartment !== "Trial") {
        return { success: false, error: "READY can only be accepted from Trial." };
      }
    }

    // Permission check (receiving dept role; auto-mapped from updateStage).
    if (!canAcceptHandover(authCanDo, handover.toDepartment)) {
      return { success: false, error: handover.toDepartment === "Ready" ? READY_ACCEPT_DENIED_TEXT : "You don't have permission to accept into this department." };   // 2026-12-15 16:01 (owner): Accept into Ready permission
    }
    // 2026-12-07 (guard, audit finding 5) — READY needs the Trial Certificate
    // on the machine itself: re-read it (the link step after the Trial → Ready
    // send can be lost) and refuse before anything is written.
    if (handover.toDepartment === "Ready") {
      const sb = isSupabaseEnabled();
      const cert = readyCertificateCheck({ supabase: sb, lock: sb ? await fetchMachineLockStateWithCertificate(handover.machineId) : null,
        localMachine: machineLog.find((m) => sameId(m.id, handover.machineId)) || null });
      if (!cert.ok) return { success: false, error: cert.error };
      const newJobsMsg = readyAcceptNewJobsError(handover.toDepartment, cleanPendingJobs(pendingItemsToRaise)); if (newJobsMsg) return { success: false, error: newJobsMsg };   // 2026-12-09 14:08 (owner): no new pending job at Accept into Ready (readyRules.js)
      const openJobsMsg = handover.status === "pending" ? trialToReadyBlock({ fromDepartment: handover.fromDepartment, toDepartment: handover.toDepartment, pendingItems: pendingHandoverItems, machineId: handover.machineId }) : null; if (openJobsMsg) return { success: false, error: openJobsMsg };   // 2026-12-09 (owner): a job opened after the send still blocks Ready; a half-saved accept is only finished
    }

    // Step 1: re-authenticate — ONLY when the admin has opted into the
    // require_password_at_accept setting. Default (2026-10-19 UX pass) is OFF:
    // the authenticated session + canAcceptHandover + saved signature + audit
    // log is sufficient proof chain for routine factory acceptance. Admins
    // can re-enable password re-prompt via Settings → Department Workflow
    // Settings for higher-security environments.
    const workflow = readDeptWorkflowSettings(settings);
    if (workflow.require_password_at_accept) {
      const authEmail = currentUser.email || `${currentUser.username}@users.shantaz.local`;
      const reauth = await reauthenticateByPassword(authEmail, password);
      if (!reauth.success) return reauth;
    }

    // Step 2 (2026-11-02): the digital signature is drawn on EVERY acceptance
    // and snapshotted on the hand-over row. The stored per-user signature is
    // not required (and never overwritten here); its id is kept as a reference.
    if (!signatureSvg || !String(signatureSvg).includes("<svg")) {
      return { success: false, error: "A digital signature is required to accept a handover." };
    }
    const storedSigId = await loadFast().then((f) => f.mtSigIdCache.get(currentUser.id), () => getMySignature(currentUser.id).then((r) => (r?.success && r.signature ? r.signature.id : null)));   // 2027-01-01 (owner 16:08): read once per user and kept (was getMySignature on every Accept); chunk not loadable → the old read

    // Step 2b (2026-11-02): find the machine BEFORE flipping the handover. A
    // tablet whose machine list is stale (slept through the realtime event,
    // or the machine was created on another device a moment ago) used to
    // mark the handover accepted and then skip the promote because
    // `machine` was undefined — the handover was gone and the machine never
    // moved. Refetch once; if it is still missing, refuse before any write.
    let machine = machineLog.find((m) => sameId(m.id, handover.machineId));
    if (!machine && isSupabaseEnabled()) {
      const fresh = await fetchMachines();
      // 2026-12-06 (weak-wifi safety) — a failed refetch returns the old
      // cache (flagged stale): never overwrite the live list with it.
      if (Array.isArray(fresh) && fresh.stale) {
        return { success: false, error: "Could not reach the server to load this machine — check the connection and try again. The handover has not been accepted." };
      }
      if (Array.isArray(fresh)) {
        setMachineLog(() => fresh);   // 2026-12-09 — functional form
        machine = fresh.find((m) => sameId(m.id, handover.machineId)) || null;
      }
    }
    if (!machine) {
      return { success: false, error: `Machine #${handover.machineId} (${handover.bomKey}${handover.serialNo ? ` · ${handover.serialNo}` : ""}) was not found — refresh the page and try again. The handover has not been accepted.` };
    }

    // 2026-12-09 — a stale hand-over (the machine left its sending department)
    // is refused before any write; finishing a half-saved accept is not.
    if (!resumeAccept && handover.fromDepartment !== (machine.currentDepartment || machine.stage) && !isDirectIssueAccept(handover, machine)) {   // 2026-12-31 (owner 16:56, migration 118): a Direct Production machine waits in Assembly for its BOM Issued → Assembly accept
      rtMach();
      return { success: false, error: staleDepartmentMsg(machine.currentDepartment || machine.stage) };
    }

    // Step 3: atomic UPDATE to status='accepted' (RLS: status='pending' guard).
    // Feature 5 — include accept-team snapshot (nullable; migration 031).
    const acceptedByTeamSnapshot = Array.isArray(acceptTeamMembers) && acceptTeamMembers.length > 0
      ? acceptTeamMembers.map((name) => ({ name }))
      : null;
    // Who received the machine: the selected employees, else the logged-in user.
    const acceptedByName = otherAcceptor ? (handover.acceptedByName || "another user") : ((acceptedByTeamSnapshot ? acceptedByTeamSnapshot.map((t) => t.name).join(", ") : "")
      || currentUser.fullName || currentUser.username || "");
    const undoFast = !resumeAccept && typeof onStarted === "function" ? await loadFast().then((f) => f.startOptimisticAccept({ handover, machine, setHandovers, setMachineLog, onStarted, acceptedBy: currentUser.id, acceptedByName, signatureSvg, team: acceptedByTeamSnapshot }), () => null) : null;   if (!resumeAccept && isSupabaseEnabled()) { const one = await loadOneSave().then((m) => m.acceptOneSave({ handoverId, pendingItemsToRaise, checklistTemplate, checklistAnswers, stage, department, signatureSvg, holdReason, shell, handover, machine, undoFast, storedSigId, acceptedByTeamSnapshot, acceptedByName }), () => ({ missing: true })); if (!one.missing) return one.result; }   // 2027-01-01 (owner 16:08): card accepted at once, sheet closes; put back if refused (chunk not loadable → the old waiting sheet)   // 2027-01-01 (owner 16:08, migration 125): ONE call — accept + move + audit + jobs + checklist + rating (oneSave.js); function missing → the old path below
    const accRes = resumeAccept
      ? { success: true, handover }
      : await handoverAccept(handoverId, {
          acceptedBy: currentUser.id,
          acceptedBySignatureId: storedSigId,
          acceptedByTeamSnapshot,
          acceptedSignatureSvg: signatureSvg,
          acceptedByName,
          acceptedInDepartment: handover.toDepartment,
        });
    if (!accRes.success) { if (undoFast) undoFast(); return accRes; }

    // Step 4: promote the machine (awaited + retried — see promoteAcceptedMachine).
    const newStage = handover.toDepartment;
    const isComplete = newStage === "Ready";
    const lateNow = isAcceptOverdue(handover, machine, Date.now());   // 2026-12-11 (owner, J3): ON HOLD time is not counted
    // Refresh handovers list locally (the accepted row is the database truth
    // whether or not the machine half below succeeds).
    setHandovers((prev) => prev.map((h) => sameId(h.id, handoverId) ? accRes.handover : h));
    // While this device is finishing it, the automatic repair leaves it alone.
    stuckRepairDoneRef.current.add(handoverId);
    const dateStr = fmtDate(new Date());
    const nowIso  = new Date().toISOString();
    const historyEntry = { stage: newStage, date: dateStr,
      // 2026-11-02 — name, department, time and a link to the signed hand-over.
      by: acceptedByName, department: newStage, at: nowIso, handoverId, signed: true,
      note: `Accepted into ${newStage} by ${acceptedByName}${lateNow ? ` (ON HOLD — accepted late${holdReason ? `: ${holdReason}` : ""})` : ""}${otherAcceptor ? ` (machine moved by ${currentUser.fullName || currentUser.username || "another user"} after an earlier save failed)` : ""}` };
    const promote = await promoteAcceptedMachine(handover, machine, { historyEntry, dateStr, nowIso });
    // 2026-12-06 (review #4) — the same working-minutes clock as the late
    // check above (closed days do not count), not the wall clock.
    const acceptClock = acceptTiming(accRes.handover, Date.now(), undefined, machine);   // 2026-12-11 (J3): minus ON HOLD time
    const timeToAcceptMin = acceptClock.minutes;
    const wasOverdue = acceptClock.late;
    // alreadyMoved: another device / the repair already moved it and logged it.
    if (promote.success && !promote.alreadyMoved) {
      logAudit({
        type: isComplete ? "machine_completed" : "handover_accepted",
        module: "Machine",
        action: `Handover accepted: ${handover.bomKey}${handover.serialNo ? ` [${handover.serialNo}]` : ""}  ${handover.fromDepartment} → ${newStage}${wasOverdue ? " (OVERDUE)" : ""}`,
        ref: handover.bomKey, serialNo: handover.serialNo || "",
        details: {
          handoverId, machineId: handover.machineId,
          from: handover.fromDepartment, to: newStage,
          timeToAcceptMin, wasOverdue, acceptTimeoutMinutes: accRes.handover.acceptTimeoutMinutes,
          holdReason: holdReason || undefined,
        },
      });
    }

    // 2026-12-06 (weak-wifi safety) — each follow-up write is remembered as
    // done only when it succeeded (per part, on this device), so "press
    // Accept again" retries exactly the parts that failed. A job retried on a
    // resume first looks for itself on the hand-over (a save whose answer was
    // lost may have committed) instead of inserting a duplicate.
    const extrasStore = (() => { try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; } })();
    const partKey = (k) => `${handoverId}:${k}`;
    const partDone = (k) => acceptExtrasDone(extrasStore, partKey(k));
    const markPart = (k) => markAcceptExtrasDone(extrasStore, partKey(k));
    // Rows already adopted in this save, so one saved row never stands for two.
    const adoptedJobIds = new Set();
    const createJobOnce = async (key, spec) => {
      const r = await idempotentSave({
        checkFirst: resumeAccept,
        find: async () => {
          const f = await fetchPendingItemsForHandover(handoverId);
          return f.success ? { success: true, found: findSameJob(f.items, { ...spec, partSerialNo: spec.partSerialNo || "", reason: spec.reason || "", excludeIds: adoptedJobIds }) } : f;
        },
        create: () => createPendingItem(spec),
      })();
      if (r.success) markPart(key);
      if (r.adopted && r.found) adoptedJobIds.add(String(r.found.id));
      return r.adopted ? { success: true, item: r.found } : r;
    };
    // 2026-12-06 (review #5) — one key per row (its whole content), not per
    // description: two "Bearing × 1" rows with different serials or notes are
    // two jobs. Only exact duplicates collapse. `raisedJobs` counts what is
    // really saved, for the success toast.
    // 2026-12-07 (owner, restore 950a982) — identical rows are saved as typed
    // (two rows → two jobs); each still has its own key for a resume.
    const faultRows = keyedPendingJobs(cleanPendingJobs(pendingItemsToRaise), "fault", { keepDuplicates: true });
    let raisedJobs = 0;
    const saveAcceptExtras = async (together = !resumeAccept) => { const parts = []; const part = (fn) => { parts.push(together ? fn() : (parts.length ? parts[parts.length - 1] : Promise.resolve()).then(fn)); }; const each = (rows, fn) => part(() => (together ? Promise.all(rows.map(fn)) : rows.reduce((p, r) => p.then(() => fn(r)), Promise.resolve())));   // 2027-01-01 (owner 16:08): together = a first accept saves the same parts at the same time (a resume stays one by one)
      // Phase B — raise any pending items the receiver flagged.
      for (const { key: jobKey, job } of faultRows) { const one = async () => {
        const desc = job.description;
        if (partDone(jobKey)) { raisedJobs += 1; return; }
        const pi = await createJobOnce(jobKey, {
          machineId: handover.machineId,
          raisedInHandoverId: handoverId,
          // 2026-12-07 (owner, restore 950a982) — "raised in" the SENDING
          // department again (reports, "from X" chip, scoreboard as before).
          raisedInDepartment: handover.fromDepartment,
          // The Accept modal asks "any work from <fromDepartment> still
          // pending?", so that department owns the fix. Without this the item
          // was saved Unassigned: it showed under "Unassigned" in Departments
          // Called and no department was ever asked to do it.
          assignedDepartment: handover.fromDepartment,
          kind: "fault",
          raisedBy: currentUser.id,
          description: desc,
          itemCode: job.itemCode, itemName: job.itemName, qty: job.qty, reason: job.reason,
          critical: !!job.critical, partSerialNo: job.partSerialNo || "", criticalChecks: job.criticalChecks || null,
        });
        if (pi.success) {
          raisedJobs += 1;
          setPendingHandoverItems((prev) => [pi.item, ...prev.filter((x) => !sameId(x.id, pi.item.id))]);
          logAudit({
            type: "pending_item_raised", module: "Machine",
            action: `Pending item raised: ${desc}  (${handover.bomKey}${handover.serialNo ? ` [${handover.serialNo}]` : ""})`,
            ref: handover.bomKey, serialNo: handover.serialNo || "",
            details: { handoverId, machineId: handover.machineId, raisedInDepartment: handover.fromDepartment, itemCode: job.itemCode || undefined, qty: job.qty ?? undefined, reason: job.reason || undefined },
          });
        } else {
          saveFailed("Pending item", pi.error);
          flashSaveError("Pending item not saved", `${handover.bomKey}${handover.serialNo ? ` · ${handover.serialNo}` : ""}: "${desc}" — ${pi.error || "unknown error"}. Raise it again from the machine card.`);
        }
      }; if (together) parts.push(one()); else await one(); }

      // Migration 028 — snapshot the Before-Receive checklist response (if
      // the receiving dept has one configured for this BOM). Fire-and-forget.
      part(async () => { if (checklistTemplate && Array.isArray(checklistAnswers) && checklistAnswers.length && !partDone("checklist")) {
        const snap = snapshotResponse({
          machineId: handover.machineId, handoverId,
          department: department || handover.toDepartment,
          stage: stage || "before_receive",
          bomKey: handover.bomKey || machine?.bomKey || null,
          template: checklistTemplate, answers: checklistAnswers,
          submittedBy: currentUser.id,
        });
        // 2026-12-06 — "Accept again" first looks for the checklist on the
        // hand-over (a save whose answer was lost may have committed): no duplicate.
        const cr = await saveChecklistOnce(snap, resumeAccept)();
        if (cr.success) {
          markPart("checklist");
          setChecklistResponses((prev) => [cr.response, ...prev.filter((x) => x.id !== cr.response.id)]);
          logAudit({
            type: "checklist_submitted_accept", module: "Machine",
            action: `Checklist submitted (Before Receive): ${checklistTemplate.name || ""} for ${handover.bomKey}${handover.serialNo ? ` [${handover.serialNo}]` : ""} (${department || handover.toDepartment})`,
            ref: handover.bomKey, serialNo: handover.serialNo || "",
            details: { handoverId, templateId: checklistTemplate.id, items: checklistAnswers.length, unchecked: checklistAnswers.filter((a) => !a.checked).length, stage: "before_receive" },
          });
        } else {
          saveFailed("Accept checklist", cr.error);
          flashSaveError("Checklist not saved", `${handover.bomKey}${handover.serialNo ? ` · ${handover.serialNo}` : ""}: the Before Receive checklist (${checklistTemplate.name || ""}) was not recorded — ${cr.error || "unknown error"}`);
        }
      } });

      // 2026-10-30 — unticked After Acceptance checklist items (reason
      // mandatory) become pending jobs on the machine, owed by the sending
      // department whose work they check. Kind 'owed': the machine keeps moving
      // but cannot be Ready until they are completed.
      if (checklistTemplate && Array.isArray(checklistAnswers)) {
        each(keyedPendingJobs(incompleteChecklistJobs(checklistAnswers, "After Acceptance"), "owed"), async ({ key: jobKey, job }) => {
          if (partDone(jobKey)) return;
          const pi = await createJobOnce(jobKey, {
            machineId: handover.machineId, raisedInHandoverId: handoverId,
            raisedInDepartment: handover.toDepartment, assignedDepartment: handover.fromDepartment,
            kind: "owed", raisedBy: currentUser.id, description: job.description, reason: job.reason,
          });
          if (pi.success) {
            setPendingHandoverItems((prev) => [pi.item, ...prev.filter((x) => !sameId(x.id, pi.item.id))]);
            logAudit({
              type: "pending_item_raised", module: "Machine",
              action: `${job.description} — ${handover.bomKey}${handover.serialNo ? ` [${handover.serialNo}]` : ""}`,
              ref: handover.bomKey, serialNo: handover.serialNo || "",
              details: { handoverId, machineId: handover.machineId, kind: "owed", assignedDepartment: handover.fromDepartment, reason: job.reason, source: "checklist_after_acceptance" },
            });
          } else {
            saveFailed("Pending job", pi.error);
            flashSaveError("Pending job not saved", `${handover.bomKey}${handover.serialNo ? ` · ${handover.serialNo}` : ""}: "${job.description}" — ${pi.error || "unknown error"}. Raise it again from the machine card.`);
          }
        });
      }

      // Phase B — compute + save a department rating snapshot for the sender's work.
      part(async () => { if (partDone("rating")) return;
      const openPendingItemsCount =
        (pendingHandoverItems.filter((p) => sameId(p.machineId, handover.machineId) && pendingItemIsOpen(p)).length)
        + faultRows.length;
      const overrunMinutesForRating = Number(accRes.handover.overrunMinutes) || 0;
      const heldMinutesForRating = acceptClock.heldMinutes;
      const calc = computeDepartmentRating({
        overrunMinutes:   overrunMinutesForRating,
        heldMinutes:      heldMinutesForRating,
        pendingItemsOpen: openPendingItemsCount,
      });
      const ratingRes = await createRating({
        machineId:      handover.machineId,
        department:     handover.fromDepartment,
        handoverId,
        rating:         calc.rating,
        calculationLog: calc,
      });
      if (ratingRes.success) {
        markPart("rating");
        setDeptRatings((prev) => [ratingRes.rating, ...prev]);
        logAudit({
          type: "department_rated", module: "Machine",
          action: `${handover.fromDepartment} rated ${calc.rating}★ for ${handover.bomKey}${handover.serialNo ? ` [${handover.serialNo}]` : ""}`,
          ref: handover.bomKey, serialNo: handover.serialNo || "",
          details: { department: handover.fromDepartment, rating: calc.rating, deductions: calc.deductions },
        });
      } else {
        saveFailed("Department rating", ratingRes.error);
        flashSaveError("Department rating not saved", `${handover.fromDepartment} for ${handover.bomKey}${handover.serialNo ? ` · ${handover.serialNo}` : ""}: ${ratingRes.error || "unknown error"}`);
      }
      }); await Promise.all(parts); };

    // 2026-12-06 (weak-wifi safety) — the receiver's pending jobs, checklist
    // and rating are saved even when the machine move failed (the hand-over
    // is accepted either way). Parts already saved are skipped on a resume.
    // 2026-12-07 (finding 8) — never for a second acceptor: they were saved
    // (or are retried) by the user who really accepted it.
    if (!otherAcceptor) await saveAcceptExtras();
    if (!promote.success) {
      saveFailed("Accept", promote.error);
      // The hand-over row is accepted and the database refuses to change an
      // accepted row back, so it cannot be undone from here. The machine still
      // points at it: pressing Accept again resumes (resumeAccept above), and
      // the stuck-accept repair finishes it automatically if the form is closed.
      flashSaveError(`Accept into ${newStage}`,
        `${machine.bomKey}${machine.serialNo ? ` · ${machine.serialNo}` : ""}: the acceptance was recorded but the machine was not moved — ${promote.error || "unknown error"}. Press Accept again to finish.`);
      setTimeout(() => stuckRepairDoneRef.current.delete(handoverId), 120000);
      return { success: false, halfAccepted: true, handover: accRes.handover, error: "The acceptance was saved but the machine did not move — press Accept again to finish." };
    }

    if (otherAcceptor) return { success: true, raisedJobs: 0, alreadyAcceptedBy: handover.acceptedByName || "", message: alreadyAcceptedText(handover) };
    return { success: true, raisedJobs };
  };

  // Migration 028 — During-Work checklist submission. Optional; no stage
  // transition, no machine state change. Pure snapshot + audit.
  // 2026-11-03 — also saves the Assembly "Before Starting Work" checklist
  // (stage "before_receive", department "Assembly") answered when a rack
  // machine's Assemble is pressed. Same snapshot; a ✗ item (reason required)
  // becomes a pending job owed by that department, exactly like an unticked
  // Before Transfer item. During-Work behaviour is unchanged.
  const handleSubmitDuringWorkChecklist = async ({ machine, template, answers, stage = "during_work", department = null }) => {
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    if (!machine || !template) return { success: false, error: "Missing machine or template" };
    const heldCheck = refuseIfHeld(machineLog.find((m) => sameId(m.id, machine.id)) || machine); if (heldCheck) return heldCheck;   // 2026-12-09 12:09 IST (owner): a held machine also refuses the checklist (utils/holdRule.js)
    const isStart = stage !== "during_work";
    const dept = department || machine.currentDepartment || machine.stage;
    const snap = snapshotResponse({
      machineId: machine.id, handoverId: null,
      department: dept,
      stage,
      bomKey: machine.bomKey || null,
      template, answers,
      submittedBy: currentUser.id,
    });
    const cr = await createResponse(snap);
    if (!cr.success) return cr;
    setChecklistResponses((prev) => [cr.response, ...prev]);
    logAudit({
      type: isStart ? "checklist_submitted_assembly_start" : "checklist_submitted_during_work", module: "Machine",
      action: `Checklist submitted (${isStart ? "Before Starting Work" : "During Work"}): ${template.name || ""} for ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""} (${dept})`,
      ref: machine.bomKey, serialNo: machine.serialNo || "",
      details: { templateId: template.id, items: answers.length, unchecked: answers.filter((a) => !a.checked).length, stage },
    });
    if (isStart) {
      for (const job of incompleteChecklistJobs(answers, "Before Starting Work")) {
        const pi = await createPendingItem({
          machineId: machine.id, raisedInHandoverId: null,
          raisedInDepartment: dept, assignedDepartment: dept,
          kind: "owed", raisedBy: currentUser.id, description: job.description, reason: job.reason,
        });
        if (pi.success) {
          setPendingHandoverItems((prev) => [pi.item, ...prev]);
          logAudit({
            type: "pending_item_raised", module: "Machine",
            action: `${job.description} — ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""}`,
            ref: machine.bomKey, serialNo: machine.serialNo || "",
            details: { machineId: machine.id, itemId: pi.item?.id, kind: "owed", assignedDepartment: dept, reason: job.reason, source: "checklist_assembly_start" },
          });
        } else {
          saveFailed("Pending job", pi.error);
          flashSaveError("Pending job not saved", `${machine.bomKey}${machine.serialNo ? ` · ${machine.serialNo}` : ""}: "${job.description}" — ${pi.error || "unknown error"}. Raise it again from the machine card.`);
        }
      }
    }
    return { success: true };
  };

  // Migration 036 — a production head takes a machine off the rack and tells
  // the waiting department to pick it up. Does not touch the machine's stage:
  // the department still accepts it properly, with its checklist and
  // signature, exactly as on any other hop.
  // 2026-10-30 — Admin Pull Back: cancel a pending hand-over and return the
  // machine to the sending department. The hand-over row stays (status
  // cancelled, with the reason), the machine keeps its department clock,
  // and both the history and the audit trail record it.
  // 2026-11-03 (owner-approved) — SENDER UNDO uses this same path: the worker
  // who sent the machine may take it back within 5 minutes while it is not yet
  // accepted (senderUndoState). Re-checked on a fresh read right before the
  // write; the database cancel policy (053/058) is the authority.
  const handlePullBackHandover = async ({ handoverId, reason, bySender = false }) => {
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    const isAdmin = currentUser?.role === "super_admin" || currentUser?.role === "Admin";
    const senderUndo = !!bySender;
    if (!isAdmin && !senderUndo) return { success: false, error: "Only an admin can pull a hand-over back." };
    const why = String(reason || "").trim() || (senderUndo ? "Sent by mistake — taken back by the sender" : "");
    if (!why) return { success: false, error: "Write the reason for pulling this machine back." };
    let h = (handovers || []).find((x) => sameId(x.id, handoverId));
    if (!h) return { success: false, error: "Hand-over not found" };
    if (senderUndo) {
      const fresh = await fetchHandoverById(handoverId);
      if (fresh) h = { ...h, ...fresh };
      const st = senderUndoState(h, currentUser, Date.now());
      if (!st.allowed) {
        const msg = st.reason === "accepted" || st.reason === "not-pending" ? `${h.toDepartment} has already accepted it — Undo is no longer possible.`
                  : st.reason === "expired" ? "The 5 minutes for Undo are over — ask your admin to pull it back."
                  : st.reason === "other-sender" ? "Only the person who sent this machine can undo it."
                  : "Undo is not possible for this hand-over.";
        return { success: false, error: msg, reason: st.reason };
      }
    }
    if (h.status !== "pending") return { success: false, error: "This hand-over is no longer pending." };
    const machine = machineLog.find((m) => sameId(m.id, h.machineId)); const heldPull = refuseIfHeld(machine); if (heldPull) return heldPull;   // 2026-12-09 (owner): a held machine allows only Release (utils/holdRule.js)
    const res = await adminCancelHandover(handoverId, why);
    if (!res.success) return res; const closedJobs = await import("./pullBackJobs.js").then((x) => x.closePullBackJobs({ handoverId, h, machine, shell })).catch((e) => { saveFailed("Pull back — close jobs", e?.message || String(e)); return []; });   // 2026-12-24 (owner ~15:40 "fix the mistakes as you go"): MT-25 handover-flow finding 2 — close (never delete) the jobs the cancelled send created (pullBackJobs.js, loaded on demand)
    const dateStr = fmtDate(new Date());
    const note = senderUndo && !isAdmin
      ? `Taken back by sender — ${h.fromDepartment} → ${h.toDepartment} cancelled (sent by mistake)`
      : `Pulled back by admin — ${h.fromDepartment} → ${h.toDepartment} cancelled: ${why}`;
    setHandovers((prev) => prev.map((x) => sameId(x.id, handoverId) ? { ...x, status: "cancelled", cancelledAt: new Date().toISOString(), cancellationReason: why } : x));
    setMachineLog((prev) => prev.map((m) => sameId(m.id, h.machineId)
      ? { ...m, pendingHandoverId: null, history: [...(m.history || []), { stage: m.stage, date: dateStr, note }] }
      : m));
    if (isSupabaseEnabled() && machine) {
      // dev-audit #13 — append-only + compare-and-set (migration 063), the
      // same path stage changes use: only the new entry is sent, under a row
      // lock, and only while the machine is still at the stage seen here. The
      // whole-history write from this render's copy could wipe entries another
      // person added in the meantime.
      const entry = { stage: machine.stage, date: dateStr, note };
      const r = await machineAppendHistory(machine.id, {
        entries: [entry],
        fullHistory: [...(machine.history || []), entry],
        expectedStage: machine.stage,
        updates: { pendingHandoverId: null },
      });
      if (!r.success) {
        saveFailed("Pull back", r.error);
        flashSaveError("Pull back", `${machine.bomKey}${machine.serialNo ? ` · ${machine.serialNo}` : ""}: ${r.stale ? STALE_MACHINE_MSG : (r.error || "machine not updated")}`);
        rtMach();
      }
    }
    logAudit({
      type: "handover_pulled_back", module: "Machine",
      action: `${senderUndo && !isAdmin ? "Taken back by sender (Undo)" : "Pulled back by admin"}: ${machine?.bomKey || h.bomKey || ""}${(machine?.serialNo || h.serialNo) ? ` [${machine?.serialNo || h.serialNo}]` : ""} — ${h.fromDepartment} → ${h.toDepartment} cancelled`,
      ref: machine?.bomKey || h.bomKey || "", serialNo: machine?.serialNo || h.serialNo || "",
      details: { handoverId, machineId: h.machineId, from: h.fromDepartment, to: h.toDepartment, reason: why, wasOnHold: isAcceptOverdue(h, machine || null, Date.now()),
                 ...(senderUndo ? { senderUndo: true, sentAt: h.sentAt || null } : {}), ...(closedJobs.length ? { jobsClosed: closedJobs } : {}) },
    });
    return res;
  };

  // 2026-12-07 (guard, audit finding 3) — the automatic repair (App.jsx, next
  // to the stuck-accept repair) for a machine left pointing at a CANCELLED
  // hand-over by a half-failed pull-back: Finish, stage change and a second
  // pull-back were all refused for it. Only after a fresh read confirms the
  // hand-over is cancelled and the machine still points at it; the link is
  // cleared with the same compare-and-set write the pull-back uses. At most
  // once per hand-over until a failure re-arms it.
  const repairCancelledHandoverLink = async ({ machine, handover }) => {
    if (!isSupabaseEnabled() || !machine || !handover) return { skipped: "off" };
    if (!mayRepairCancelledLink(currentUser, handover, authCanDo)) return { skipped: "no-right" };
    const key = `cancel-link:${handover.id}`;
    const done = stuckRepairDoneRef.current;
    if (done.has(key)) return { skipped: "done" };
    done.add(key);
    let r;
    try {
      r = await repairCancelledLink({
        machine, handover, readLock: fetchMachineLockState, readHandover: fetchHandoverById, write: machineAppendHistory,
        note: { date: fmtDate(new Date()), text: `Unlinked from cancelled hand-over ${handover.fromDepartment} → ${handover.toDepartment} (the pull-back's machine update had failed)` },
      });
    } catch (e) { r = { success: false, error: (e && e.message) || String(e) }; }
    if (r.skipped) {   // only the screen was stale — or the read failed: look again later
      if (r.skipped === "unread") setTimeout(() => done.delete(key), 120000);
      rtMach(); return r;
    }
    if (!r.success) {
      saveFailed("Pull back (repair)", r.error);
      setTimeout(() => done.delete(key), 120000);
      if (r.stale) rtMach();
      return r;
    }
    setMachineLog((prev) => prev.map((m) => sameId(m.id, machine.id) && sameId(m.pendingHandoverId, handover.id)
      ? { ...m, pendingHandoverId: null, history: [...(m.history || []), r.entry] } : m));
    logAudit({
      type: "handover_cancel_unlinked", module: "Machine",
      action: `Machine unlinked from a cancelled hand-over (repair): ${machine.bomKey || handover.bomKey || ""}${(machine.serialNo || handover.serialNo) ? ` [${machine.serialNo || handover.serialNo}]` : ""} — ${handover.fromDepartment} → ${handover.toDepartment}`,
      ref: machine.bomKey || handover.bomKey || "", serialNo: machine.serialNo || handover.serialNo || "",
      details: { handoverId: handover.id, machineId: machine.id, from: handover.fromDepartment, to: handover.toDepartment, repaired: true },
    });
    return r;
  };

  // 2026-11-02 — manual ON HOLD / Release from the machine card. Local state
  // first; the database (migration 055) is the authority on who may do it and
  // stamps hold_by / hold_at itself. A refused save is rolled back on screen.
  const handleSetMachineHold = async (args) => mtHoldStageLocks.run(`mt-hold:${args?.machineId}`, () => setMachineHoldOnce(args || {}));
  const setMachineHoldOnce = async ({ machineId, hold, reason }) => {
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    const m = machineLog.find((x) => sameId(x.id, machineId));
    if (!m) return { success: false, error: "Machine not found" };
    const isAdmin = currentUser?.role === "super_admin" || currentUser?.role === "Admin";
    if (hold && !isAdmin && !authCanDo("machines", "finishTransfer") && !authCanDo("machines", "updateStage")) return { success: false, error: "You do not have permission to put a machine on hold or release it." };   // 2026-12-09 (owner): Release is checked by releaseRefusal (utils/holdRule.js) on the `why` line below: every logged-in user, reason required
    // 2026-12-06 — same department rule as the Hold button: a user tied to
    // departments may hold / release only a machine that is in one of them.
    // 2026-12-07 — the database rule (058 + 063): unscoped users, or the
    // machine's CURRENT department. The receiving department of a waiting
    // hand-over does not own the machine until it accepts it (the database
    // refused its Resume after the reason was typed).
    if (hold && !holdAllowedByDb({ isAdmin, canDo: authCanDo, departments: currentUser?.departments, machine: m })) return { success: false, error: "This machine is not in your department." };
    const why = String(reason || "").trim(); const relRefused = hold ? null : releaseRefusal(m, currentUser, why); if (relRefused) return relRefused;   // 2026-12-09 (owner): Release needs a written reason (3+ letters), open to every logged-in user
    if (hold && !why) return { success: false, error: "Write why the machine is being put on hold." };
    if (hold && m.holdActive) return { success: false, error: "This machine is already on hold." };
    if (!hold && !m.holdActive) return { success: false, error: "This machine is not on hold." };
    if (m.status === "completed") return { success: false, error: "A finished machine cannot be put on hold." };
    const now = new Date().toISOString();
    const dateStr = fmtDate(new Date());
    // 2026-12-11 (owner-approved item 10) — user objects carry fullName / username
    // (authStore maps full_name → fullName); `name` / `email` are only fallbacks.
    const who = currentUser?.fullName || currentUser?.username || currentUser?.name || currentUser?.email || "user";
    const note = hold ? `Put ON HOLD by ${who}: ${why}` : `Released from ON HOLD by ${who}${why ? `: ${why}` : ""}`;
    // 2026-12-06 — `at` + `kind` let the department timer leave out time on
    // hold; a release also keeps when the hold began (holdFrom), so a hold
    // whose own line has no time (set before this change) is still paused.
    const nextHistory = [...(m.history || []), { stage: m.stage, date: dateStr, note, at: now, kind: hold ? "hold" : "hold_released", ...(!hold && m.holdAt ? { holdFrom: m.holdAt } : {}) }];
    const patch = hold
      ? { holdActive: true, holdReason: why, holdBy: currentUser.id, holdAt: now }
      : { holdActive: false, holdReason: "", holdBy: null, holdAt: null };
    const before = { holdActive: !!m.holdActive, holdReason: m.holdReason || "", holdBy: m.holdBy || null, holdAt: m.holdAt || null, history: m.history || [] };
    const holdAuditEntry = {
      type: hold ? "machine_hold_set" : "machine_hold_released", module: "Machine",
      action: `${hold ? "Put ON HOLD" : "Released from ON HOLD"}: ${m.bomKey}${m.serialNo ? ` [${m.serialNo}]` : ""}${why ? ` — ${why}` : ""}`,
      ref: m.bomKey, serialNo: m.serialNo || "",
      details: { machineId: m.id, department: m.currentDepartment || m.stage, reason: why, previousReason: m.holdReason || "" },
    };
    setMachineLog((prev) => prev.map((x) => sameId(x.id, machineId) ? { ...x, ...patch, history: nextHistory } : x));
    let dbAudited = false;
    if (isSupabaseEnabled()) {
      // 063: append only this entry, so a stage change made at the same moment
      // by someone else keeps its history line too. No stage check: a hold is
      // valid at any stage.
      const r = await (hold ? machineAppendHistory : machineReleaseHold)(m.id, { reason: why, date: dateStr, // 082: release → machine_release_hold (falls back to 063)
        entries: [nextHistory[nextHistory.length - 1]],
        fullHistory: nextHistory,
        updates: { holdActive: patch.holdActive, holdReason: hold ? why : "" },
        audit: holdAuditEntry,
      }).catch(settleError);   // 2026-12-15: a throw runs the same rollback as a refusal
      if (!r.success) {
        setMachineLog((prev) => prev.map((x) => sameId(x.id, machineId) ? { ...x, ...before } : x));
        return { success: false, error: r.error || "The hold could not be saved." };
      }
      dbAudited = !!r.audited;
      // Show the database row (it carries the other person's entries, if any).
      if (r.machine) setMachineLog((prev) => prev.map((x) => sameId(x.id, machineId) ? { ...x, history: r.machine.history, holdActive: r.machine.holdActive, holdReason: r.machine.holdReason, holdBy: r.machine.holdBy, holdAt: r.machine.holdAt } : x));
    }
    appendAuditWithUser(holdAuditEntry, dbAudited ? { mirror: false } : undefined);
    return { success: true };
  };

  // 2026-11-03 — Super Admin only. The database function delete_machine_super_admin
  // is the authority (active super_admin, one machine, linked records cascade,
  // audit snapshot written in the same transaction); the check here only keeps
  // the button honest. Stock and every other record are left alone.
  const handleDeleteMachine = async ({ machineId, reason }) => {
    if (currentUser?.role !== "super_admin") return { success: false, error: "Only a Super Admin can delete a machine." };
    const m = machineLog.find((x) => sameId(x.id, machineId));
    if (!m) return { success: false, error: "Machine not found" };
    if (isSupabaseEnabled()) {
      const c = getSupabase();
      if (!c) return { success: false, error: "Not connected to the database." };
      let error;
      try { ({ error } = await c.rpc("delete_machine_super_admin", { p_machine_id: Number(machineId), p_reason: reason || "" })); }
      catch (e) { error = e; }
      if (error) { console.error("[App] handleDeleteMachine failed", error); return { success: false, error: error.message || "Delete failed" }; }
    } else {
      await machineDelete(machineId);
      logAudit({
        type: "machine_deleted", module: "Machine",
        action: `Machine deleted by Super Admin: ${m.bomKey}${m.serialNo ? ` [${m.serialNo}]` : ""} (stage ${m.stage})`,
        ref: m.bomKey, serialNo: m.serialNo || "",
        details: { machineId: m.id, reason: reason || "", stage: m.stage },
      });
    }
    setMachineLog((prev) => prev.filter((x) => !sameId(x.id, machineId)));
    setPendingHandoverItems((prev) => prev.filter((p) => !sameId(p.machineId, machineId)));
    setHandovers((prev) => prev.filter((h) => !sameId(h.machineId, machineId)));
    return { success: true };
  };

  const handleReleaseHandover = async (handoverId) => {
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    // 2026-10-31 — no Production Manager login yet: an Admin may release.
    const isAdmin = currentUser?.role === "super_admin" || currentUser?.role === "Admin";
    if (!authCanDo("machines", "release") && !isAdmin) return { success: false, error: "Only an admin or a production head can transfer a machine off the rack." };
    const h = (handovers || []).find((x) => sameId(x.id, handoverId));
    if (!h) return { success: false, error: "Handover not found" };
    if (h.status !== "pending") return { success: false, error: h.status === "cancelled" ? "This hand-over was pulled back — the machine is back in Assembly. Finish assembly again to send it." : "This hand-over is no longer pending." };
    if (!h.releaseRequired || h.releasedAt) return { success: false, error: "This machine is not waiting on the rack." }; const heldSend = refuseIfHeld(machineLog.find((m) => sameId(m.id, h.machineId))); if (heldSend) return heldSend;   // 2026-12-09 (owner): a held machine allows only Release (utils/holdRule.js)
    if (releaseBusyRef.current.has(handoverId)) return { success: false, error: "Transfer already in progress" };
    releaseBusyRef.current.add(handoverId);
    try {
      // 1) the hand-over row: the store only updates a pending, unreleased
      //    row, so a second device / double click fails here and nothing
      //    else is touched.
      const res = await releaseHandover(handoverId, { releasedBy: currentUser.id });
      if (!res.success) return res;
      const released = res.handover || { ...h, releasedAt: new Date().toISOString(), releasedBy: currentUser.id };
      setHandovers((prev) => prev.map((x) => sameId(x.id, handoverId) ? { ...x, ...released, status: released.status || x.status } : x));
      // 2) the rack: the machine leaves its unit. Awaited, so a refused slot
      //    clear is reported; the released hand-over is the source of truth
      //    for the rack either way (rackViewLog), so the unit reads Empty.
      const machine = machineLog.find((m) => sameId(m.id, h?.machineId));
      const cleared = await clearRackSlot(machine, `released to ${h?.toDepartment || "next department"}`);
      if (cleared && cleared.success === false) saveFailed("Release: rack slot clear", cleared.error);
    logAudit({
      type: "handover_released", module: "Machine",
      action: `Released from rack to ${h?.toDepartment || "next dept"}: ${machine?.bomKey || ""}${machine?.serialNo ? ` [${machine.serialNo}]` : ""}`,
      ref: machine?.bomKey || "", serialNo: machine?.serialNo || "",
      details: { handoverId, machineId: h?.machineId, toDepartment: h?.toDepartment, slotCleared: !(cleared && cleared.success === false) },
    });
    return res;
    } finally {
      releaseBusyRef.current.delete(handoverId);
    }
  };

  const handleUploadAttachment = async ({ machineId, department, stage, file, caption, isCustomerVisible }) => {
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    const heldUpload = refuseIfHeld(machineLog.find((m) => sameId(m.id, machineId))); if (heldUpload) return heldUpload;   // 2026-12-09 12:09 IST (owner): a held machine also refuses adding a file (utils/holdRule.js)
    const res = await uploadAttachment({
      machineId, department, stage, file, caption,
      isCustomerVisible: !!isCustomerVisible,
      uploadedBy: currentUser.id,
    });
    if (!res.success) return res;
    setAttachments((prev) => [res.attachment, ...prev]);
    const machine = machineLog.find((m) => sameId(m.id, machineId));
    logAudit({
      type: "attachment_uploaded", module: "Machine",
      action: `Attachment uploaded (${res.attachment.kind}): ${res.attachment.fileName}`,
      ref: machine?.bomKey || "", serialNo: machine?.serialNo || "",
      details: { machineId, department, stage, size: res.attachment.fileSize, mime: res.attachment.mimeType, customerVisible: !!isCustomerVisible },
    });
    return res;
  };

  const handleDeleteAttachment = async (id) => {
    const a = attachments.find((x) => x.id === id);
    const heldDelete = refuseIfHeld(a ? machineLog.find((m) => sameId(m.id, a.machineId)) : null); if (heldDelete) return heldDelete;   // 2026-12-09 12:09 IST (owner): a held machine also refuses removing a file (utils/holdRule.js)
    const res = await deleteAttachment(id);
    if (!res.success) return res;
    setAttachments((prev) => prev.filter((x) => x.id !== id));
    const machine = a ? machineLog.find((m) => sameId(m.id, a.machineId)) : null;
    logAudit({
      type: "attachment_deleted", module: "Machine",
      action: `Attachment deleted: ${a?.fileName || id}`,
      ref: machine?.bomKey || "", serialNo: machine?.serialNo || "",
      details: { machineId: a?.machineId, department: a?.department },
    });
    return res;
  };

  // ── Phase B — Rating override (admin only) ────────────────────────────────
  const handleOverrideRating = async (id, { rating, reason }) => {
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    const res = await overrideRating(id, { rating, reason, overriddenBy: currentUser.id });
    if (!res.success) return res;
    setDeptRatings((prev) => prev.map((r) => r.id === id
      ? { ...r, rating: Math.max(0, Math.min(5, Math.floor(Number(rating) || 0))), overriddenBy: currentUser.id, overrideReason: reason || "", overriddenAt: new Date().toISOString() }
      : r));
    logAudit({
      type: "rating_overridden", module: "Machine",
      action: `Rating overridden to ${rating}★`,
      ref: String(id), details: { reason: reason || "" },
    });
    return res;
  };

  return { handleUpdateMachineStage, handleStartProduction, handleReserveRackSlot, handleFillRack, handleAssignRackSlot, handleFinishTransfer, acceptHistoryEntry, promoteAcceptedMachine, handleAcceptHandover, handleSubmitDuringWorkChecklist, handlePullBackHandover, handleSetMachineHold, handleDeleteMachine, handleReleaseHandover, handleTakeFromRack, handleUploadAttachment, handleDeleteAttachment, handleOverrideRating, repairCancelledHandoverLink };
}
// 2026-12-10 (owner 14:35 IST) — Super Admin corrects a critical serial; lives in its own file, re-exported here because the app shell imports module handlers only from handlers.js.
export { createSerialCorrectionHandler } from "./serialCorrection.js";
export { createTrialGroupHandlers, createMachineJoinHandlers, PairedAutoJoin } from "./trialGroupHandlers.js";   /* 2026-12-21: + paired BOMs / join any Active Build (machineJoinHandlers.js via trialGroupHandlers.js, migration 115) */   // 2026-12-14 (owner 13:54 / 13:57): join Trial machines, one certificate (migration 104)
export { createDispatchHandlers } from "./dispatchHandlers.js";   // 2026-12-18 (owner 11:18 IST, item 11): Dispatch + gate pass (migration 114)
