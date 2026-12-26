// src/utils/mtViewMemory.js — 2026-12-26 (owner 2026-12-25 16:49: "ऐप वर्क करता है वैसे वर्क करना चाहिए").
// Machine Tracker remembers its view (tab, list filter, station / department button, search text,
// and the "My department / All departments" switch once you picked it)
// while you visit other pages in the same browser tab, the way an app keeps its place.
// sessionStorage only: closing the tab or signing in as someone else starts fresh. Kept per login.
// The one-shot Dashboard / Ready-popup request (mtFilterRequest.js) still wins when present.
// Display / navigation only — every count, list rule and permission is unchanged; a value
// that looks wrong is ignored and the normal defaults are used.
export const MT_VIEW_KEY = "erp_mt_view";
export const MT_VIEW_DEFAULTS = Object.freeze({ mtTab: "production", filter: "active", deptPick: "all", searchQ: "", scope: "" });
const TABS = new Set(["production", "transfer", "pending"]);
const WORD = /^[A-Za-z0-9_ &/().-]{1,60}$/;

const keyFor = (user) => `${MT_VIEW_KEY}:${String(user || "anon").slice(0, 80)}`;
const store = (s) => {
  if (s) return s;
  try { return typeof window !== "undefined" ? window.sessionStorage : null; } catch { return null; }
};

// Pure: keep only values that look like ones Machine Tracker itself sets.
export function cleanMtView(v) {
  const out = { ...MT_VIEW_DEFAULTS };
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  if (typeof v.mtTab === "string" && TABS.has(v.mtTab)) out.mtTab = v.mtTab;
  if (typeof v.filter === "string" && WORD.test(v.filter)) out.filter = v.filter;
  if (typeof v.deptPick === "string" && WORD.test(v.deptPick)) out.deptPick = v.deptPick;
  if (typeof v.searchQ === "string") out.searchQ = v.searchQ.slice(0, 120);
  if (v.scope === "mine" || v.scope === "all") out.scope = v.scope;
  return out;
}

// The view to open with. A pending one-shot request (filterRequest with a filter) wins:
// the page then starts from the defaults and MachinePage applies the request as before.
export function readMtView(user, { filterRequest = null, storage = null } = {}) {
  if (filterRequest && filterRequest.filter) return { ...MT_VIEW_DEFAULTS };
  try {
    const s = store(storage); if (!s) return { ...MT_VIEW_DEFAULTS };
    const raw = s.getItem(keyFor(user));
    return raw ? cleanMtView(JSON.parse(raw)) : { ...MT_VIEW_DEFAULTS };
  } catch { return { ...MT_VIEW_DEFAULTS }; }
}

export function saveMtView(user, view, { storage = null } = {}) {
  try {
    const s = store(storage); if (!s) return;
    const v = cleanMtView(view);
    const isDefault = Object.keys(MT_VIEW_DEFAULTS).every((k) => v[k] === MT_VIEW_DEFAULTS[k]);
    if (isDefault) s.removeItem(keyFor(user)); else s.setItem(keyFor(user), JSON.stringify(v));
  } catch { /* storage full / blocked: the page just opens with the defaults next time */ }
}
