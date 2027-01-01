// src/modules/machine-tracker/serialCorrection.js — 2026-12-10 (owner 14:35 IST):
// "सुपर एडमिन के पास अथॉरिटी रहनी चाहिए ... किसी ने स्टाफ ने गलती कर दी सीरियल नंबर
// लिखने में तो ... सुपर एडमिन ये चेंज कर सकता है, जैसे एक ऑप्शन दे देना अच्छे से".
// 15:09 IST: "मशीन प्रोडक्शन लाइन में से भी किधर भी ... सीरियल नंबर को चेंज कर सकना चाहिए" —
// any machine at any stage (on hold too); quick reasons Typing mistake / Part replaced.
// handleCorrectCriticalSerial — Super Admin only. Changes ONE critical serial in
// the record it was written to (BOM issue row / pending-part receipt / pending
// job part serial); stock, quantities and every other record stay as they are.
// Supabase: the database function correct_critical_serial (migration 084) is the
// authority and writes the audit row in the same transaction; this check only
// keeps the button honest. Local mode: the app's own copy changes and the
// audit row is written here. Same pattern as handleDeleteMachine.
import { sameId } from "../../utils/sameId.js";   // 2026-12-14 (owner 17:58): one safe id compare — number vs string match, null never matches
import { isSupabaseEnabled } from "../../config/env.js";
import { getAuditLog } from "../../auth/auditStore.js";
import { correctCriticalSerial, addCriticalSerial, changeMachineSerial } from "../../stores/outwardStore.js";
import { isStorePartSerialEditor } from "./storePartSerials.js";   // 2027-01-01 (owner 10:34): the store corrects / adds PART serials (DB 121)
import { locateSerial, findSerialElsewhere, serialCorrectionError, applyOutwardSerialFix, applyPendingSerialFix, canEditMachineSerials, serialAddTarget, serialAddError, applyOutwardSerialAdd, machineSerialError, machineSerialClash, applyMachineSerialChange } from "./rackSerials.js";

export function createSerialCorrectionHandler(shell) {
  const { currentUser, machineLog, outwardLog, pendingHandoverItems, setOutwardLog, setPendingHandoverItems, logAudit, items = {}, pendingLog = [], setMachineLog, setPendingLog } = shell;
  const byWho = currentUser?.role === "super_admin" ? "Super Admin" : currentUser?.role === "Admin" ? "Admin" : "Stores";   // 2026-12-14 11:49 IST (owner): Admin too (DB 103); 2027-01-01 10:34 the store (DB 121)
  const canPartSerials = () => canEditMachineSerials(currentUser) || isStorePartSerialEditor(currentUser, shell.canDo);   // PART serials only — the main serial stays Admin / Super Admin

  const handleCorrectCriticalSerial = async ({ machineId, itemCode, itemName = "", oldSerial, newSerial, reason, reasonKind = "" }) => {
    if (!canPartSerials()) return { success: false, error: "Only an Admin or Super Admin (or the store) can correct a serial number." };
    const m = (machineLog || []).find((x) => x && sameId(x.id, machineId));
    if (!m) return { success: false, error: "Machine not found" };
    const oldS = String(oldSerial || "").trim(), newS = String(newSerial || "").trim(), why = String(reason || "").trim();
    const bad = serialCorrectionError({ oldSerial: oldS, newSerial: newS, reason: why });
    if (bad) return { success: false, error: bad, field: /reason/i.test(bad) ? "reason" : "serial" };
    const ctx = { machine: m, machineLog, outwardLog, pendingItems: pendingHandoverItems, auditLog: getAuditLog() };
    const loc = locateSerial(ctx, itemCode, oldS);
    if (!loc) return { success: false, error: `Serial ${oldS} is no longer recorded for this part — refresh the page.` };
    if (!loc.editable) return { success: false, error: "This serial was recorded when the part was given from Pending Stock; it is kept in the audit trail and cannot be changed here." };
    const dup = findSerialElsewhere(ctx, itemCode, newS, oldS);
    if (dup) return { success: false, error: `Serial ${newS} is already recorded for this part on ${dup.label}.`, field: "serial", duplicate: dup.label };

    if (isSupabaseEnabled()) {
      const r = await correctCriticalSerial({ machineId: m.id, source: loc.source, recordId: loc.recordId, itemCode, oldSerial: oldS, newSerial: newS, reason: why });
      if (!r.success) return { success: false, error: r.error || "Correction failed" };
    } else {
      logAudit({
        type: "critical_serial_corrected", module: "Machine",
        action: `Serial corrected by ${byWho}: ${itemCode} ${oldS} → ${newS} on ${m.bomKey}${m.serialNo ? ` [${m.serialNo}]` : ""}`,
        ref: m.bomKey, itemCode, itemName, serialNo: m.serialNo || "",
        oldValue: { serial: oldS }, newValue: { serial: newS },
        details: { machineId: m.id, stage: m.stage || "", source: loc.source, recordId: loc.recordId ?? null, reason: why, reasonKind: reasonKind || null },
      });
    }
    if (loc.source === "outward") setOutwardLog((prev) => applyOutwardSerialFix(prev, loc.recordId, itemCode, oldS, newS));
    else setPendingHandoverItems((prev) => applyPendingSerialFix(prev, loc, oldS, newS));
    return { success: true, source: loc.source };
  };

  // 2026-12-14 11:49 IST (owner): "रेडी मशीन में भी सीरियल नंबर डाल सकता हूँ" — Admin / Super Admin
  // records a serial that was never typed (fewer serials than the issued qty) in the
  // machine's BOM issue row. Supabase: add_critical_serial (migration 103) is the
  // authority and writes the audit row; local mode writes it here.
  const handleAddCriticalSerial = async ({ machineId, itemCode, itemName = "", newSerial, reason, reasonKind = "" }) => {
    if (!canPartSerials()) return { success: false, error: "Only an Admin or Super Admin (or the store) can add a serial number." };
    const m = (machineLog || []).find((x) => x && sameId(x.id, machineId));
    if (!m) return { success: false, error: "Machine not found" };
    const newS = String(newSerial || "").trim(), why = String(reason || "").trim();
    const bad = serialAddError({ newSerial: newS, reason: why });
    if (bad) return { success: false, error: bad, field: /reason/i.test(bad) ? "reason" : "serial" };
    const t = serialAddTarget({ machine: m, outwardLog, items }, itemCode);
    if (!t) return { success: false, error: "Every serial of this part is already recorded — use the pencil to correct one." };
    const ctx = { machine: m, machineLog, outwardLog, pendingItems: pendingHandoverItems, auditLog: getAuditLog() };
    const dup = findSerialElsewhere(ctx, itemCode, newS);
    if (dup) return { success: false, error: `Serial ${newS} is already recorded for this part on ${dup.label}.`, field: "serial", duplicate: dup.label };
    if (isSupabaseEnabled()) {
      const r = await addCriticalSerial({ machineId: m.id, recordId: t.recordId, itemCode, newSerial: newS, reason: why });
      if (!r.success) return { success: false, error: r.error || "Serial not saved" };
    } else {
      logAudit({
        type: "critical_serial_added", module: "Machine",
        action: `Serial added by ${byWho}: ${itemCode} ${newS} on ${m.bomKey}${m.serialNo ? ` [${m.serialNo}]` : ""}`,
        ref: m.bomKey, itemCode, itemName, serialNo: m.serialNo || "",
        oldValue: { serials: t.have }, newValue: { serial: newS },
        details: { machineId: m.id, stage: m.stage || "", source: "outward", recordId: t.recordId, reason: why, reasonKind: reasonKind || null },
      });
    }
    setOutwardLog((prev) => applyOutwardSerialAdd(prev, t.recordId, itemCode, newS, items));
    return { success: true, source: "outward" };
  };

  // 2026-12-14 11:49 IST (owner): "एडमिन मेन सीरियल नंबर जो है ना मशीन का, वो भी चेंज कर सकना
  // चाहिए" — the machine's MAIN serial, any stage (Ready / on hold too). Its BOM issue rows and
  // Pending Stock rows follow; hand-overs and the audit trail keep the old serial.
  // Supabase: change_machine_serial (migration 103) is the authority and writes the audit row.
  const handleChangeMachineSerial = async ({ machineId, newSerial, reason, reasonKind = "" }) => {
    if (!canEditMachineSerials(currentUser)) return { success: false, error: "Only an Admin or Super Admin can change a machine serial number." };
    const m = (machineLog || []).find((x) => x && sameId(x.id, machineId));
    if (!m) return { success: false, error: "Machine not found" };
    const oldS = String(m.serialNo || "").trim(), newS = String(newSerial || "").trim(), why = String(reason || "").trim();
    const bad = machineSerialError({ oldSerial: oldS, newSerial: newS, reason: why });
    if (bad) return { success: false, error: bad, field: /reason/i.test(bad) ? "reason" : "serial" };
    const clash = machineSerialClash(machineLog, m, newS);
    if (clash) return { success: false, error: `Serial ${newS} is already used by ${clash.label}.`, field: "serial", duplicate: clash.label };
    if (isSupabaseEnabled()) {
      const r = await changeMachineSerial({ machineId: m.id, oldSerial: oldS, newSerial: newS, reason: why });
      if (!r.success) return { success: false, error: r.error || "Serial not changed" };
    } else {
      logAudit({
        type: "machine_serial_changed", module: "Machine",
        action: `Machine serial changed by ${byWho}: ${m.bomKey} ${oldS || "(none)"} → ${newS}`,
        ref: m.bomKey, serialNo: newS,
        oldValue: { serialNo: oldS }, newValue: { serialNo: newS },
        details: { machineId: m.id, stage: m.stage || "", status: m.status || "", reason: why, reasonKind: reasonKind || null },
      });
    }
    const next = applyMachineSerialChange({ machineLog, outwardLog, pendingLog }, m, newS);
    if (setMachineLog) setMachineLog((prev) => applyMachineSerialChange({ machineLog: prev }, m, newS).machineLog);
    setOutwardLog((prev) => applyMachineSerialChange({ machineLog: [], outwardLog: prev }, m, newS).outwardLog);
    if (setPendingLog) setPendingLog((prev) => applyMachineSerialChange({ machineLog: [], pendingLog: prev }, m, newS).pendingLog);
    return { success: true, machine: next.machineLog.find((x) => sameId(x.id, m.id)) };
  };

  return { handleCorrectCriticalSerial, handleAddCriticalSerial, handleChangeMachineSerial };
}
