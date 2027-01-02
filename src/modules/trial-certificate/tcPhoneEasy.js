// SHANTAZ ERP — easy Trial Report on a phone (owner 2026-12-21 18:15: "trial repor feel karne me to bahot
// zyada diikat ho rahi he ... easy to oprate banao"). Pure helpers only (no React), unit-tested in
// tests/tcPhoneEasy.test.mjs. Loaded on demand with TcPhoneEasy.jsx (phone only), so the desktop form and
// the trial-certificate chunk stay as they were. Layout and flow only: every field, signature, rule and
// permission is unchanged, and test results are NEVER filled in for the worker (owner-rejected).

// Draft of the Standard / template certificate, per machine AND per signed-in user, this browser only (the SRM
// form keeps its own). Per user: on a shared factory phone one worker's draft (name + signature) never opens
// under another worker's login.
export const tcDraftId = (machineId, user) => { const u = user ? String(user.id ?? "").trim() : ""; return u ? `${machineId}_u${u}` : `${machineId}`; };
export const tcStdDraftKey = (draftId) => `erp_tc_cert_draft_${draftId}`;
const store = (s) => s || (typeof localStorage !== "undefined" ? localStorage : null);
export function readStdDraft(machineId, storage = null) {
  try {
    const raw = store(storage) && store(storage).getItem(tcStdDraftKey(machineId));
    const d = raw ? JSON.parse(raw) : null;
    return d && d.cert && typeof d.cert === "object" && d.cert.form !== "srm" ? d : null;
  } catch { return null; }
}
export function writeStdDraft(machineId, cert, storage = null, nowIso = new Date().toISOString()) {
  try { store(storage).setItem(tcStdDraftKey(machineId), JSON.stringify({ cert, savedAt: nowIso })); return true; } catch { return false; }
}
export function clearStdDraft(machineId, storage = null) {
  try { store(storage).removeItem(tcStdDraftKey(machineId)); } catch { /* no storage: nothing to clear */ }
}

// The signed-in person's name, offered as the main signer's name (they can change it). Never a result value.
export function tcUserName(user) {
  if (!user) return "";
  return String(user.fullName || user.full_name || user.name || user.username || "").trim();
}

// Steps whose boxes are typed: the first box gets the keyboard when the step opens.
export const tcTypingStep = (sid) => !!sid && sid !== "details" && sid !== "checks" && sid !== "sign" && sid !== "inspection";

// Next box after `idx` among `n` boxes, or -1 when the step is finished (go to the next step).
export const tcNextBox = (idx, n) => (idx >= 0 && idx + 1 < n ? idx + 1 : -1);

// 0..1 how far along the whole Trial → Ready job is: video (when asked), each report step, review.
// 2027-01-02 (owner 13:36): videoLast = the new order (report steps → video → review); old order kept when false.
export function tcJourney({ video = false, atVideo = false, step = 0, steps = 1, review = false, videoLast = false } = {}) {
  const total = (video ? 1 : 0) + Math.max(1, steps) + 1;
  const done = videoLast
    ? (review ? total - 1 : atVideo && video ? Math.max(1, steps) : Math.max(0, Math.min(steps - 1, step)))
    : atVideo && video ? 0 : review ? total - 1 : (video ? 1 : 0) + Math.max(0, Math.min(steps - 1, step));
  return Math.max(0, Math.min(1, (done + 0.5) / total));   // never empty, never full before Confirm
}

// Review rows: one per step, with how full it is ("done" | "part" | "empty"; a step with no boxes is "done").
export function tcReviewRows(steps = [], fills = {}) {
  return steps.map(([id, label], i) => {
    const f = fills[id] || { done: 0, total: 0 };
    const state = !f.total ? "done" : f.done >= f.total ? "done" : f.done > 0 ? "part" : "empty";
    return { i, id, label, done: f.done || 0, total: f.total || 0, state, sign: id === "sign" };
  });
}
