// SHANTAZ ERP — trial-certificate module writes (folder-replace Phase C, docs/SHELL-CONTEXT.md).
// Moved verbatim from src/app/App.jsx; App.jsx calls createTrialCertificateHandlers(shell)
// every render, right after it builds the shell object, and wires the returned
// handler into the Machine Tracker pages exactly as before.
import { canFinishTransfer } from "../../utils/handoverLogic.js";
import { updateMachine as machineUpdate } from "../../stores/machinesStore.js";
import { tcStampSigned } from "./certRules.js";
import { holdBlockMsg } from "../../utils/holdRule.js";
import { tcGroupPeerIds } from "./trialGroupCert.js";   // 2026-12-14 (owner 14:07): a joined-trial certificate edit updates every machine of the group
// 2026-12-14 (owner 17:56 / 17:58): trial video (Google Drive) before the certificate.
import { TV_NO_PERMISSION_TEXT, tvCanReplace, tvSkipText, tvValid } from "./trialVideoRules.js";
import { makeInFlight } from "../../utils/inFlight.js";
// Used only when the shell has no inFlightRef (unit-test harnesses); App.jsx always passes one.
const FALLBACK_IN_FLIGHT = makeInFlight();

export function createTrialCertificateHandlers(shell) {
  const { authCanDo, currentUser, logAudit, machineLog, setMachineLog } = shell;

  // 2026-10-31 — complete / correct a saved Trial Certificate from the
  // Machine Tracker. Finish & Transfer permission; the machine's record is
  // updated and the change audited; no stage change.
  const handleUpdateTrialCertificate = async (machineId, cert) => {
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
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

  // 2026-12-14 (owner 17:56, approved 17:58) — save the trial video's Drive link on the machine (and on
  // every machine of its joined trial group: ONE video covers the group). Called right after the upload,
  // so the link is kept even if the certificate form is closed before Confirm. A machine whose certificate
  // is already saved gets the link on the certificate too (the QR code prints from it).
  // Who: the Trial user (Finish & Transfer) or Admin / Super Admin; replacing a saved video: Admin only.
  // Audit: trial_video_uploaded / trial_video_replaced, one row per machine.
  const locked = (key, fn) => ((shell.inFlightRef && shell.inFlightRef.current) || FALLBACK_IN_FLIGHT).run(key, fn);
  const handleSaveTrialVideo = (machineIds, video, opts) => locked(`trial-video:${[].concat(machineIds).join(",")}`, () => saveTrialVideo(machineIds, video, opts));
  const saveTrialVideo = async (machineIds, video, { replace = false } = {}) => {
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    const isAdmin = tvCanReplace(currentUser);
    if (!isAdmin && !canFinishTransfer(authCanDo)) return { success: false, error: TV_NO_PERMISSION_TEXT };
    const v = tvValid(video);
    if (!v) return { success: false, error: "The video link is missing. Upload the video again." };
    const ids = (Array.isArray(machineIds) ? machineIds : [machineIds]).filter((id) => id != null);
    if (!ids.length) return { success: false, error: "Machine not found" };
    const fails = [];
    let saved = 0;
    for (const id of ids) {
      const machine = machineLog.find((m) => String(m.id) === String(id));
      if (!machine) { fails.push(`#${id}`); continue; }
      const prevVideo = machine.trialVideo || null;
      const oldV = tvValid(prevVideo) || tvValid(machine.trialCertificate && machine.trialCertificate.trialVideo);
      const replacing = !!oldV;
      if (oldV && String(oldV.fileId) === String(v.fileId)) { saved++; continue; }   // same file again: nothing to change
      if (replacing && !isAdmin) { fails.push(`${machine.bomKey} ${machine.serialNo || ""}`.trim() + " (only Admin can replace a saved video)"); continue; }
      const prevCert = machine.trialCertificate || null;
      const updates = { trialVideo: v };
      if (prevCert) updates.trialCertificate = { ...prevCert, trialVideo: v };
      setMachineLog((prev) => prev.map((m) => (String(m.id) === String(id) ? { ...m, ...updates } : m)));
      const r = await machineUpdate(id, updates);
      if (!r || !r.success) {
        setMachineLog((prev) => prev.map((m) => (String(m.id) === String(id) && m.trialVideo === v
          ? { ...m, trialVideo: prevVideo, ...(prevCert ? { trialCertificate: prevCert } : {}) } : m)));
        fails.push(`${machine.bomKey} ${machine.serialNo || ""}`.trim());
        continue;
      }
      saved++;
      const type = replacing || replace ? "trial_video_replaced" : "trial_video_uploaded";
      logAudit({
        type, module: "Machine",
        action: `Trial video ${type === "trial_video_replaced" ? "replaced" : "uploaded"}: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""}${ids.length > 1 ? ` (joined trial, ${ids.length} machines)` : ""}`,
        ref: machine.bomKey, serialNo: machine.serialNo || "",
        details: { machineId: machine.id, fileId: v.fileId, url: v.url, name: v.name, previousFileId: oldV ? oldV.fileId : null },
      });
    }
    if (fails.length) return { success: false, saved, error: `The video is in Google Drive, but its link was not saved on: ${fails.join(", ")}. Press Retry.` };
    return { success: true, saved };
  };

  // 2026-12-14 (coordinator, rule 51 "never block the factory") — Drive not connected / trial-video server not
  // reachable: the Trial user continues without the video. Audit trial_video_skipped, one row per machine
  // (the certificate saved at Trial → Ready carries trialVideo: { skipped: true, reason }). No other write.
  const handleSkipTrialVideo = (machineIds, reason) => locked(`trial-video-skip:${[].concat(machineIds).join(",")}`, async () => {
    if (!currentUser?.id) return { success: false, error: "You are signed out. Sign in again." };
    if (!tvCanReplace(currentUser) && !canFinishTransfer(authCanDo)) return { success: false, error: TV_NO_PERMISSION_TEXT };
    const why = reason === "unreachable" ? "unreachable" : "not_connected";
    const ids = (Array.isArray(machineIds) ? machineIds : [machineIds]).filter((id) => id != null);
    let n = 0;
    for (const id of ids) {
      const machine = machineLog.find((m) => String(m.id) === String(id));
      if (!machine) continue;
      n++;
      logAudit({
        type: "trial_video_skipped", module: "Machine",
        action: `${tvSkipText(why)}: ${machine.bomKey}${machine.serialNo ? ` [${machine.serialNo}]` : ""}`,
        ref: machine.bomKey, serialNo: machine.serialNo || "",
        details: { machineId: machine.id, reason: why },
      });
    }
    return { success: n > 0, skipped: n };
  });

  return { handleUpdateTrialCertificate, handleSaveTrialVideo, handleSkipTrialVideo };
}
