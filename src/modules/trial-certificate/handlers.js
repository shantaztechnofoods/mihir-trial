// SHANTAZ ERP — trial-certificate module writes (folder-replace Phase C, docs/SHELL-CONTEXT.md).
// Moved verbatim from src/app/App.jsx; App.jsx calls createTrialCertificateHandlers(shell)
// every render, right after it builds the shell object, and wires the returned
// handler into the Machine Tracker pages exactly as before.
import { canFinishTransfer } from "../../utils/handoverLogic.js";
import { updateMachine as machineUpdate } from "../../stores/machinesStore.js";
import { tcStampSigned } from "./certRules.js";
import { holdBlockMsg } from "../../utils/holdRule.js";
import { tcGroupPeerIds } from "./trialGroupCert.js";   // 2026-12-14 (owner 14:07): a joined-trial certificate edit updates every machine of the group

export function createTrialCertificateHandlers(shell) {
  const { authCanDo, currentUser, logAudit, machineLog, setMachineLog } = shell;

  // 2026-10-31 — complete / correct a saved Trial Certificate from the
  // Machine Tracker. Finish & Transfer permission; the machine's record is
  // updated and the change audited; no stage change.
  const handleUpdateTrialCertificate = async (machineId, cert) => {
    if (!currentUser?.id) return { success: false, error: "Not authenticated" };
    if (!canFinishTransfer(authCanDo)) return { success: false, error: "You do not have permission to edit the certificate (Machines → Finish & Transfer)." };
    const machine = machineLog.find((m) => String(m.id) === String(machineId));
    if (!machine) return { success: false, error: "Machine not found" };
    if (holdBlockMsg(machine)) return { success: false, error: holdBlockMsg(machine) };   // 2026-12-09 (owner): only Release while held
    if (!cert || typeof cert !== "object") return { success: false, error: "No certificate data" };
    const nowIso = new Date().toISOString();
    const prevCert = machine.trialCertificate || null;
    // signedAt is kept from the first signing; updatedAt moves on every save.
    const next = { ...tcStampSigned(prevCert, cert, nowIso), updatedAt: nowIso, updatedBy: currentUser.id };
    setMachineLog((prev) => prev.map((m) => (String(m.id) === String(machineId) ? { ...m, trialCertificate: next } : m)));
    const r = await machineUpdate(machineId, { trialCertificate: next });
    if (!r.success) {
      // Save failed: put the old certificate back on screen (only if nothing newer replaced ours).
      setMachineLog((prev) => prev.map((m) => (String(m.id) === String(machineId) && m.trialCertificate === next ? { ...m, trialCertificate: prevCert } : m)));
      return r;
    }
    logAudit({
      type: "trial_certificate_updated", module: "Machine",
      action: `Trial Certificate updated: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""}`,
      ref: machine.bomKey, serialNo: machine.serialNo || "",
      details: { machineId, trialBy: next.trialByName || "", signed: !!next.trialBySignature },
    });
    // 2026-12-14 — joined trial (migration 104): ONE certificate covers the group, so a correction
    // is written to every other machine of the group too (each keeps its own first-signed date).
    const peerFails = [];
    for (const peerId of tcGroupPeerIds(next, machineId)) {
      const peer = machineLog.find((m) => String(m.id) === String(peerId));
      if (!peer || holdBlockMsg(peer)) { peerFails.push(peer ? `${peer.bomKey} ${peer.serialNo || ""}`.trim() : `#${peerId}`); continue; }
      const peerPrev = peer.trialCertificate || null;
      const peerNext = { ...tcStampSigned(peerPrev, cert, nowIso), updatedAt: nowIso, updatedBy: currentUser.id };
      setMachineLog((prev) => prev.map((m) => (String(m.id) === String(peerId) ? { ...m, trialCertificate: peerNext } : m)));
      const pr = await machineUpdate(peerId, { trialCertificate: peerNext });
      if (!pr.success) {
        setMachineLog((prev) => prev.map((m) => (String(m.id) === String(peerId) && m.trialCertificate === peerNext ? { ...m, trialCertificate: peerPrev } : m)));
        peerFails.push(`${peer.bomKey} ${peer.serialNo || ""}`.trim());
        continue;
      }
      logAudit({
        type: "trial_certificate_updated", module: "Machine",
        action: `Trial Certificate updated: ${peer.bomKey}${peer.serialNo ? ` [${peer.serialNo}]` : ""} (joined trial with ${machine.bomKey})`,
        ref: peer.bomKey, serialNo: peer.serialNo || "",
        details: { machineId: peer.id, joinedWith: machineId, trialBy: peerNext.trialByName || "", signed: !!peerNext.trialBySignature },
      });
    }
    if (peerFails.length) return { success: false, error: `Saved on ${machine.bomKey}, but not on the joined machine(s): ${peerFails.join(", ")}. Open it there and save again.` };
    return { success: true };
  };

  return { handleUpdateTrialCertificate };
}
