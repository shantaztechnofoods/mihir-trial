// src/modules/machine-tracker/dispatchHandlers.js — 2026-12-18 (owner 11:18 IST, item 11): Dispatch + gate pass.
// handleDispatchMachine — a Ready machine leaves the factory: vehicle, date, driver, transporter, invoice, address,
//   photo, notes, signature; a gate pass number GP-<year>-NNNN. canDo("machines","dispatch").
// handleUndoDispatch — Admin / Super Admin only, with a reason (mirrors Pull back). The number is never reused.
// Supabase: dispatch_machine / undo_machine_dispatch (migration 114) are the authority (permission, row lock, number).
// Local mode: the app's own copy changes and the record list is kept in localStorage (stores/dispatchStore.js).
// Audit: one row per action (machine_dispatched / machine_dispatch_undone) — logAudit in local mode; in Supabase mode
// the database function writes it in the same transaction (same pattern as trialGroupHandlers.js).
import { isSupabaseEnabled } from "../../config/env.js";
import { sameId } from "../../utils/sameId.js";
import { localIsoDate } from "../../stores/localDate.js";
import { dispatchMachineRpc, undoDispatchRpc, saveLocalDispatchRecord, markLocalDispatchUndone } from "../../stores/dispatchStore.js";
import { MACHINE_DISPATCHED, MACHINE_DISPATCH_UNDONE, canDispatch, canUndoDispatch, validateDispatch, dispatchReduce, nextLocalGatePassNo, isDispatched } from "./dispatch.js";

const inFlight = new Set();   // module level: the handler factory runs every render; a double tap must not dispatch twice

export function createDispatchHandlers(shell) {
  const { currentUser, machineLog, setMachineLog, logAudit, canDo } = shell;
  const find = (id) => (machineLog || []).find((x) => x && sameId(x.id, id));

  const handleDispatchMachine = async ({ machineId, form, photo = null, customerRequired = true }) => {
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    if (!canDispatch(canDo)) return { success: false, error: "You do not have the Dispatch permission." };
    const m = find(machineId);
    if (!m) return { success: false, error: "Machine not found" };
    const v = validateDispatch(form, { todayIso: localIsoDate(), customerRequired });
    if (!v.ok) return { success: false, error: "Fill the marked box.", field: v.first };
    const pre = dispatchReduce(m, { type: "dispatch", record: { gatePassNo: "check" } });
    if (pre.error) return { success: false, error: pre.error };
    const key = String(m.id);
    if (inFlight.has(key)) return { success: false, error: "Already saving — please wait." };
    inFlight.add(key);
    try {
      const details = { ...v.value };
      const byName = currentUser.fullName || currentUser.username || "";
      let record;
      if (isSupabaseEnabled()) {
        const r = await dispatchMachineRpc(m.id, details, photo);
        if (!r.success) return { success: false, error: r.error || "Could not dispatch" };
        record = r.record;
        if (!record || !record.gatePassNo) return { success: false, error: "Could not dispatch — no gate pass number came back." };
      } else {
        const at = new Date();
        const gatePassNo = nextLocalGatePassNo(localStorage, at.getFullYear());
        record = { ...details, id: `gp-${at.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, gatePassNo, dispatchedAt: at.toISOString(), dispatchedBy: currentUser.id, dispatchedByName: byName, hasPhoto: !!photo };
        saveLocalDispatchRecord(record, photo);
      }
      setMachineLog((prev) => prev.map((x) => (sameId(x.id, m.id) ? { ...x, dispatch: record } : x)));
      // Supabase: dispatch_machine wrote the same audit row in its transaction (no duplicate here).
      if (!isSupabaseEnabled()) logAudit({
        type: MACHINE_DISPATCHED, module: "Machine",
        action: `Machine dispatched: ${m.bomKey}${m.serialNo ? ` [${m.serialNo}]` : ""} · ${record.gatePassNo} · vehicle ${record.vehicleNo}`,
        ref: m.bomKey, serialNo: m.serialNo || "", newValue: { gatePassNo: record.gatePassNo, vehicleNo: record.vehicleNo },
        details: { machineId: m.id, dispatchId: record.id, gatePassNo: record.gatePassNo, dispatchDate: record.dispatchDate, vehicleNo: record.vehicleNo, customer: record.customer, transporter: record.transporter, invoiceNo: record.invoiceNo, driverName: record.driverName, hasPhoto: !!photo },
      });
      return { success: true, record };
    } finally { inFlight.delete(key); }
  };

  const handleUndoDispatch = async ({ machineId, reason }) => {
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    if (!canUndoDispatch(currentUser)) return { success: false, error: "Only an admin can undo a dispatch." };
    const why = String(reason || "").trim();
    const m = find(machineId);
    if (!m) return { success: false, error: "Machine not found" };
    const pre = dispatchReduce(m, { type: "undo", reason: why });
    if (pre.error) return { success: false, error: pre.error };
    const old = m.dispatch;
    if (isSupabaseEnabled()) {
      const r = await undoDispatchRpc(m.id, why);
      if (!r.success) return { success: false, error: r.error || "Could not undo the dispatch" };
    } else {
      markLocalDispatchUndone(old.id, { at: new Date().toISOString(), by: currentUser.id, reason: why });
    }
    setMachineLog((prev) => prev.map((x) => (sameId(x.id, m.id) ? { ...x, dispatch: null } : x)));
    // Supabase: undo_machine_dispatch wrote the same audit row in its transaction (no duplicate here).
    if (!isSupabaseEnabled()) logAudit({
      type: MACHINE_DISPATCH_UNDONE, module: "Machine",
      action: `Dispatch undone: ${m.bomKey}${m.serialNo ? ` [${m.serialNo}]` : ""} · ${old.gatePassNo}: ${why}`,
      ref: m.bomKey, serialNo: m.serialNo || "", oldValue: { gatePassNo: old.gatePassNo, vehicleNo: old.vehicleNo },
      details: { machineId: m.id, dispatchId: old.id, gatePassNo: old.gatePassNo, reason: why },
    });
    return { success: true };
  };

  return { handleDispatchMachine, handleUndoDispatch };
}
