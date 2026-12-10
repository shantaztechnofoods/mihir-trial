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
import { isSupabaseEnabled } from "../../config/env.js";
import { getAuditLog } from "../../auth/auditStore.js";
import { correctCriticalSerial } from "../../stores/outwardStore.js";
import { locateSerial, findSerialElsewhere, serialCorrectionError, applyOutwardSerialFix, applyPendingSerialFix } from "./rackSerials.js";

export function createSerialCorrectionHandler(shell) {
  const { currentUser, machineLog, outwardLog, pendingHandoverItems, setOutwardLog, setPendingHandoverItems, logAudit } = shell;

  const handleCorrectCriticalSerial = async ({ machineId, itemCode, itemName = "", oldSerial, newSerial, reason, reasonKind = "" }) => {
    if (currentUser?.role !== "super_admin") return { success: false, error: "Only a Super Admin can correct a serial number." };
    const m = (machineLog || []).find((x) => x && String(x.id) === String(machineId));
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
        action: `Serial corrected by Super Admin: ${itemCode} ${oldS} → ${newS} on ${m.bomKey}${m.serialNo ? ` [${m.serialNo}]` : ""}`,
        ref: m.bomKey, itemCode, itemName, serialNo: m.serialNo || "",
        oldValue: { serial: oldS }, newValue: { serial: newS },
        details: { machineId: m.id, stage: m.stage || "", source: loc.source, recordId: loc.recordId ?? null, reason: why, reasonKind: reasonKind || null },
      });
    }
    if (loc.source === "outward") setOutwardLog((prev) => applyOutwardSerialFix(prev, loc.recordId, itemCode, oldS, newS));
    else setPendingHandoverItems((prev) => applyPendingSerialFix(prev, loc, oldS, newS));
    return { success: true, source: loc.source };
  };

  return { handleCorrectCriticalSerial };
}
