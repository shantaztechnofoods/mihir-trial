// SHANTAZ ERP — Manual Outward form draft (2026-12-11, audit 07-6).
// Same rules as the Inward draft (modules/inward/inwardDraft.js; not imported:
// modules talk only through index.js):
//   * only what the user typed is kept (item, quantity, department, notes);
//   * a day-old draft is stale and ignored;
//   * the draft is removed after a successful Issue Stock or Clear;
//   * NOTHING is ever issued from a draft — the user presses Issue Stock.
// One draft per signed-in user, so a shared phone never shows another
// person's half-filled entry.

export const OUTWARD_DRAFT_PREFIX = "erp_outward_manual_draft:";
export const OUTWARD_DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const OUTWARD_DRAFT_RESTORED_TEXT = "Restored your unsaved entry from earlier";
const FIELDS = ["manualCode", "manualQty", "manualDept", "manualNotes"];

export const outwardDraftKey = (userKey) => `${OUTWARD_DRAFT_PREFIX}${userKey == null ? "" : String(userKey)}`;

export function pickOutwardDraft(form) {
  const data = {};
  for (const f of FIELDS) data[f] = String((form && form[f]) ?? "");
  return data;
}

// The department alone is not an entry (it is kept for the next issue on purpose).
export const outwardDraftHasInput = (data) => !!data && ["manualCode", "manualQty", "manualNotes"].some((f) => String(data[f] || "").trim() !== "");

export function writeOutwardDraft(storage, userKey, form, now = Date.now()) {
  if (!storage) return false;
  const data = pickOutwardDraft(form);
  try {
    if (!outwardDraftHasInput(data)) { storage.removeItem(outwardDraftKey(userKey)); return false; }
    storage.setItem(outwardDraftKey(userKey), JSON.stringify({ v: 1, savedAt: now, data }));
    return true;
  } catch { return false; }
}

export function readOutwardDraft(storage, userKey, now = Date.now()) {
  if (!storage) return null;
  let d = null;
  try { d = JSON.parse(storage.getItem(outwardDraftKey(userKey)) || "null"); } catch { d = null; }
  if (!d || typeof d !== "object" || !d.data || typeof d.data !== "object") return null;
  if (!(Number(d.savedAt) > 0) || now - Number(d.savedAt) > OUTWARD_DRAFT_MAX_AGE_MS) return null;
  const data = pickOutwardDraft(d.data);
  return outwardDraftHasInput(data) ? data : null;
}

export function clearOutwardDraft(storage, userKey) {
  try { storage && storage.removeItem(outwardDraftKey(userKey)); } catch { /* ignore */ }
}
