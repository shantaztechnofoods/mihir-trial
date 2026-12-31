// src/modules/outward/directIssue.js — 2026-12-31 (owner 16:56 IST: "स्टोर वाला डायरेक्ट प्रोडक्शन में करता है ना, तो पहले
// ... असेंबली में वो चला जाएगा, तो तब वो उसको तब एक्सेप्ट करने आना चाहिए"). A machine issued for Direct Production
// ("Start now (no rack)") is handed to Assembly: a normal pending hand-over BOM Issued → Assembly (no rack release),
// so it shows in Assembly's "To accept" and is not workable until Assembly accepts it (the same Accept — signature,
// team, 2-hour accept clock — as every other hand-over). Rack issues are untouched.
// Database: migration 118 (mt_direct_issue_handover). Without it the hand-over is not written, the store is told
// nothing extra and the machine is workable at once — exactly the old behaviour.
import { createDirectIssueHandover } from "../../stores/handoverStore.js";
import { readDeptWorkflowSettings } from "../../utils/handoverLogic.js";
import { isDirectIssueHandover } from "../../utils/directIssue.js";
export { isDirectIssueHandover };

/** Opens the BOM Issued → Assembly hand-over for a new Direct Production machine. Never throws. */
export async function sendDirectToAssembly({ machine, currentUser, settings, setHandovers, setMachineLog, logAudit }) {
  try {
    const wf = readDeptWorkflowSettings(settings);
    const r = await createDirectIssueHandover(machine, { sentBy: (currentUser && currentUser.id) || null, acceptTimeoutMinutes: wf.accept_timeout_minutes });
    if (!r || !r.success || !r.handover) return { success: false, error: r && r.error };
    const h = r.handover;
    setHandovers((prev) => [h, ...(prev || []).filter((x) => String(x.id) !== String(h.id))]);
    setMachineLog((prev) => prev.map((m) => (String(m.id) === String(machine.id) ? { ...m, pendingHandoverId: h.id } : m)));
    logAudit({
      type: "handover_sent", module: "Machine",
      action: `Direct Production sent to Assembly — waiting to accept: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""}`,
      ref: machine.bomKey, serialNo: machine.serialNo || "",
      details: { handoverId: h.id, machineId: machine.id, from: "BOM Issued", to: "Assembly", directIssue: true },
    });
    return { success: true, handover: h };
  } catch (e) {
    console.warn("[directIssue] not sent", e);
    return { success: false, error: String((e && e.message) || e) };
  }
}
