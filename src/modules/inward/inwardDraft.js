// SHANTAZ ERP — Inward form draft (2026-12-07, stress run E: F1).
// Pure helpers, no React; unit-tested in node. Same rules as the Machine
// Tracker offline draft (modules/machine-tracker/mtDraft.js, not imported:
// modules talk only through index.js and that helper is MT-internal):
//   * only what the user typed is kept (vendor, item, quantity, notes);
//   * a day-old draft is stale and ignored;
//   * the draft is removed after a successful Submit Inward or Clear;
//   * NOTHING is ever submitted from a draft — the user presses Submit.
// One draft per signed-in user, so a shared phone never shows another
// person's half-filled entry.

export const INWARD_DRAFT_PREFIX = "erp_inward_draft:";
export const INWARD_DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const INWARD_DRAFT_RESTORED_TEXT = "Restored your unsaved entry from earlier";
const FIELDS = ["vendor", "selectedCode", "qty", "notes"];

export const inwardDraftKey = (userKey) => `${INWARD_DRAFT_PREFIX}${userKey == null ? "" : String(userKey)}`;

export function pickInwardDraft(form) {
  const data = {};
  for (const f of FIELDS) data[f] = String((form && form[f]) ?? "");
  return data;
}

// The vendor alone is not an entry (it is kept for the next line on purpose).
export const inwardDraftHasInput = (data) => !!data && ["selectedCode", "qty", "notes"].some((f) => String(data[f] || "").trim() !== "");

export function writeInwardDraft(storage, userKey, form, now = Date.now()) {
  if (!storage) return false;
  const data = pickInwardDraft(form);
  try {
    if (!inwardDraftHasInput(data)) { storage.removeItem(inwardDraftKey(userKey)); return false; }
    storage.setItem(inwardDraftKey(userKey), JSON.stringify({ v: 1, savedAt: now, data }));
    return true;
  } catch { return false; }
}

export function readInwardDraft(storage, userKey, now = Date.now()) {
  if (!storage) return null;
  let d = null;
  try { d = JSON.parse(storage.getItem(inwardDraftKey(userKey)) || "null"); } catch { d = null; }
  if (!d || typeof d !== "object" || !d.data || typeof d.data !== "object") return null;
  if (!(Number(d.savedAt) > 0) || now - Number(d.savedAt) > INWARD_DRAFT_MAX_AGE_MS) return null;
  const data = pickInwardDraft(d.data);
  return inwardDraftHasInput(data) ? data : null;
}

export function clearInwardDraft(storage, userKey) {
  try { storage && storage.removeItem(inwardDraftKey(userKey)); } catch { /* ignore */ }
}
