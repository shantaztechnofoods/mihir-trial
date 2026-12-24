// SHANTAZ ERP — Inward form-fill attempt (fix/stock-retry-keys-1224, 2026-12-24).
// Pure helpers, no React; unit-tested in node.
// The retry key of an Inward save (stores/stockSaveAttempt.js) belongs to ONE form-fill attempt:
//   * a new attempt id when the page opens with an empty form, after a confirmed save (also
//     "Already saved"), after Clear, and when the user empties the entry to start a new one;
//   * the SAME id for every retry of that unsaved attempt — also after a page reload, because it is
//     kept next to the Inward draft (one per signed-in user, a day at most, same as the draft).
// So a lost answer is retried with the same key (stock moves once), and a genuine second identical
// inward (same day, vendor, item, qty) is a new attempt with a new key — never skipped as saved.

export const INWARD_ATTEMPT_PREFIX = "erp_inward_attempt:";
export const INWARD_ATTEMPT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export const inwardAttemptKey = (userKey) => `${INWARD_ATTEMPT_PREFIX}${userKey == null ? "" : String(userKey)}`;

export const newInwardAttemptId = (now = Date.now()) => `ia-${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function writeInwardAttempt(storage, userKey, id, now = Date.now()) {
  try { storage.setItem(inwardAttemptKey(userKey), JSON.stringify({ attempt: id, at: now })); return true; } catch { return false; }
}

// "" when there is none, it is a day old, or the storage cannot be read.
export function readInwardAttempt(storage, userKey, now = Date.now()) {
  try { const d = JSON.parse(storage.getItem(inwardAttemptKey(userKey))); return now - d.at <= INWARD_ATTEMPT_MAX_AGE_MS && d.attempt || ""; } catch { return ""; }
}

// The attempt to start the page with: a restored (unsaved) draft keeps its attempt; an empty form is
// always a new attempt.
export const initialInwardAttempt = (storage, userKey, draftRestored, now = Date.now()) =>
  (draftRestored && readInwardAttempt(storage, userKey, now)) || newInwardAttemptId(now);
