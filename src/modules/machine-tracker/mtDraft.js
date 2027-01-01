// 2026-11-06 (worker-ease) — offline draft for the open Machine Tracker popup.
// Pure helpers, no React, no database. Unit-tested in node.
//
// While the device is OFFLINE, what the worker has entered in the Accept or
// Finish & Transfer popup (people, signature, checklist ticks, notes, pending
// jobs) is copied to localStorage, keyed by action + machine. Reopening that
// popup — after a reload or a closed tab — fills it back in and shows
// "Restored your unsaved entry from earlier". The draft is removed on a
// successful save or an explicit cancel. NOTHING is ever submitted from a
// draft: the worker still presses the button himself once online (the
// 2026-11-03 "no offline queue" rule and the PR #91 offline blocking stay).

export const DRAFT_PREFIX = "erp_mt_draft:";
export const DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;   // a day-old draft is stale
export const DRAFT_RESTORED_TEXT = "Restored your unsaved entry from earlier";

export const draftKey = (action, machineId) => `${DRAFT_PREFIX}${action}:${machineId == null ? "" : String(machineId)}`;

// The fields each popup keeps. Anything else in the modal state (busy, error,
// the handover / machine objects, templates, password) is never stored.
export const DRAFT_FIELDS = Object.freeze({
  accept: ["acceptMain", "acceptTeamMembers", "sigSvg", "checklistAnswers", "pendingItemsToRaise", "newPendingText", "holdReason", "holdPick"],
  finish: ["narration", "answers", "owedItems"],
});

// `match` pins the draft to the same hand-over / department so a draft never
// leaks onto a later, different hop of the same machine.
// 2026-12-07 — `by` (the signed-in user id) is kept with the draft: a drawn
// signature is restored only for that same user (applyDraft), never into the
// next person's popup on a shared phone.
export const DRAFT_PERSONAL_FIELDS = Object.freeze(["sigSvg"]);
export function pickDraft(action, modal, match, by = null) {
  const fields = DRAFT_FIELDS[action];
  if (!fields || !modal) return null;
  const data = {};
  for (const f of fields) if (modal[f] !== undefined) data[f] = modal[f];
  return { v: 1, action, match: match == null ? "" : String(match), by: by == null ? "" : String(by), data };
}

// True when the draft holds something the worker actually entered (compared
// with the freshly-opened popup), so an untouched popup stores nothing.
export function draftHasInput(draft, fresh) {
  if (!draft || !draft.data) return false;
  return Object.keys(draft.data).some((k) => JSON.stringify(draft.data[k]) !== JSON.stringify(fresh ? fresh[k] : undefined));
}

export function writeDraft(storage, action, machineId, draft, now = Date.now()) {
  if (!storage || !draft) return false;
  try { storage.setItem(draftKey(action, machineId), JSON.stringify({ ...draft, savedAt: now })); return true; } catch { return false; }
}

export function readDraft(storage, action, machineId, match, now = Date.now()) {
  if (!storage) return null;
  let d = null;
  try { d = JSON.parse(storage.getItem(draftKey(action, machineId)) || "null"); } catch { d = null; }
  if (!d || typeof d !== "object" || !d.data || d.action !== action) return null;
  if (String(d.match || "") !== String(match == null ? "" : match)) return null;
  if (!(Number(d.savedAt) > 0) || now - Number(d.savedAt) > DRAFT_MAX_AGE_MS) return null;
  return d;
}

export function clearDraft(storage, action, machineId) {
  try { storage && storage.removeItem(draftKey(action, machineId)); } catch { /* ignore */ }
}

// Checklist answers are restored only onto the same checklist (same item
// count and item ids), otherwise the fresh list is kept. A point whose TEXT
// changed since the draft was saved (template edited → newer version) keeps
// the fresh answer with the current text: the old tick / reason was given to
// a different question and is dropped.
const itemKey = (x, i) => String((x && (x.itemId ?? x.id)) ?? i);
const sameChecklist = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length
  && a.every((x, i) => itemKey(x, i) === itemKey(b[i], i));
export function mergeDraftAnswers(fresh, draft) {
  if (!sameChecklist(fresh, draft)) return fresh;
  return fresh.map((f, i) => {
    const d = draft[i];
    if (!d || String((d.label ?? "")).trim() !== String((f && f.label) ?? "").trim()) return f;
    return { ...d, label: f.label, required: f.required };
  });
}

// The popup state to open with: the fresh state, with the draft's fields laid
// over it. Returns { state, restored }.
export function applyDraft(action, fresh, draft, userId = null) {
  if (!fresh || !draft || !draft.data) return { state: fresh, restored: false };
  const out = { ...fresh };
  let restored = false;
  const sameUser = !!draft.by && userId != null && String(draft.by) === String(userId);
  // fix/session-user-race-0101 (owner 2027-01-01 10:15) — drafts are per user: a draft
  // another signed-in user made (shared PC / phone, or a login switch) is never restored.
  if (draft.by && userId != null && !sameUser) return { state: fresh, restored: false };
  for (const f of DRAFT_FIELDS[action] || []) {
    if (!(f in draft.data)) continue;
    if (DRAFT_PERSONAL_FIELDS.includes(f) && !sameUser) continue;
    let v = draft.data[f];
    if (f === "checklistAnswers" || f === "answers") { if (!sameChecklist(fresh[f], v)) continue; v = mergeDraftAnswers(fresh[f], v); }
    if (JSON.stringify(v) === JSON.stringify(fresh[f])) continue;
    out[f] = v;
    restored = true;
  }
  return { state: out, restored };
}

// ── 2026-12-06 (weak-wifi safety) ─────────────────────────────────────────
// The draft is now kept while ANY Accept / Finish & Transfer popup is open
// (not only offline) and cleared only after a fully successful save. A close
// after a failed save keeps it, so the entry comes back on the next open.
export function shouldClearDraftOnClose({ saved = false, failed = false } = {}) {
  if (saved) return true;
  return !failed;
}

// The receiver's follow-up writes of an Accept (pending jobs, checklist,
// rating) are made once per hand-over, each part ("<handoverId>:rating", …)
// marked only after it saved. Remembered on the device so pressing
// Accept again to finish a half-saved accept (even after a reload) does not
// write them twice.
export const ACCEPT_EXTRAS_KEY = "erp_mt_accept_extras_done";
const EXTRAS_KEEP = 200;
const readExtras = (storage) => {
  try { const a = JSON.parse((storage && storage.getItem(ACCEPT_EXTRAS_KEY)) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; }
};
export function acceptExtrasDone(storage, handoverId) {
  if (handoverId == null) return false;
  return readExtras(storage).includes(String(handoverId));
}
export function markAcceptExtrasDone(storage, handoverId) {
  if (!storage || handoverId == null) return false;
  const id = String(handoverId);
  const next = [id, ...readExtras(storage).filter((x) => x !== id)].slice(0, EXTRAS_KEEP);
  try { storage.setItem(ACCEPT_EXTRAS_KEY, JSON.stringify(next)); return true; } catch { return false; }
}
