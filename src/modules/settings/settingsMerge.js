// src/modules/settings/settingsMerge.js — what the Settings form saves (2026-12-07, hunt: reports/settings).
//
// The org settings are ONE row. The Settings form keeps its own copy; it adopts a
// change saved elsewhere (another admin, another device) only while it is untouched.
// Once anything on the form was edited, "Save Changes" (and every per-row save:
// employees, department heads) used to send the WHOLE stale copy, so a key another
// admin had saved in the meantime — Report Master, department heads, the PO
// template — was silently put back to the old value.
//
// mergeFormOntoLive sends the live row with only the keys THIS form changed (form
// vs the copy it started from) laid on top. When nobody else saved in between,
// live === base and the result is exactly the form, as before.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function mergeFormOntoLive(form = {}, base = {}, live = {}) {
  const f = form || {}, b = base || {}, l = live || {};
  const out = { ...l };
  for (const k of new Set([...Object.keys(f), ...Object.keys(b)])) {
    const inForm = Object.prototype.hasOwnProperty.call(f, k);
    if (same(f[k], b[k]) && inForm === Object.prototype.hasOwnProperty.call(b, k)) continue;   // not touched here
    if (inForm) out[k] = f[k]; else delete out[k];
  }
  return out;
}

// JSON snapshot → object; a broken snapshot means "no base" (the form wins, as before).
export function parseBase(json) {
  try { const v = JSON.parse(json); return v && typeof v === "object" ? v : null; } catch { return null; }
}
