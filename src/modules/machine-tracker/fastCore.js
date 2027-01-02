// 2027-01-01 (owner 16:08 IST) — fast buttons, the small part the Machine Tracker page needs at once:
//   "बटन तेज करने में ... कंफर्म दबाते ही हो गए ... सेव पीछे चलता रहेगा।"
// makeFastSheet: one Confirm of the Accept / Finish & Transfer sheet. The handler calls onStarted once every check
// passed and its first write starts → the sheet closes and a small "Saving…" pill shows; settle() removes the pill
// when the handler answers. Everything else (optimistic card, answers, signature cache) is in fastSave.js, its own
// chunk (loadFast), so the page and App chunks stay inside their size budgets.

// Background saves in flight (for the "Saving…" pill). Module scope: survives a page remount.
export function makeSavingStore() {
  const items = new Map();   // key → label
  const subs = new Set();
  let snap = [];
  const emit = () => { snap = [...items.values()]; subs.forEach((f) => { try { f(); } catch { /* ignore */ } }); };
  return {
    begin(key, label = "Saving…") { items.set(String(key), label); emit(); return () => { if (items.delete(String(key))) emit(); }; },
    has: (key) => items.has(String(key)),
    list: () => snap,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}
export const mtSaving = makeSavingStore();
// fix/scout-bugs-0102 (safety guard for the fast buttons above): the app-wide counter knows how many MT saves run,
// so closing the tab asks "Leave site?" and Sign Out waits for them (utils/backgroundSaves.js). Display/guard only.
// Own small chunk (size budget), fetched as soon as this file loads (with the page), so it is there before the first Confirm.
const bgSaves = import("../../utils/backgroundSaves.js");
mtSaving.subscribe(() => { const n = mtSaving.list().length; bgSaves.then((m) => m.backgroundSaves.set("machine-tracker", n)).catch(() => {}); });

export function makeFastSheet({ key, label, close }) {
  const s = { closed: false, end: null };
  s.onStarted = () => { if (s.closed) return; s.closed = true; s.end = mtSaving.begin(key, label); try { close(); } catch { /* display only */ } };
  s.settle = () => { if (s.end) s.end(); s.end = null; };
  return s;
}

export const loadFast = () => import("./fastSave.js");

// Idle prefetch of a lazy chunk (the Take from rack code, fastSave.js) so the first tap does not wait for it.
export function prefetchOnIdle(load) {
  const t = setTimeout(() => { Promise.resolve().then(load).catch(() => {}); }, 2000);
  return () => clearTimeout(t);
}

