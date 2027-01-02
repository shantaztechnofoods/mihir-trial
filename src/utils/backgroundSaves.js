// fix/scout-bugs-0102 (scout A item 1, 2027-01-02) — safety guard for the Machine Tracker fast buttons
// (owner 2027-01-01 16:08: "कंफर्म दबाते ही हो गए ... सेव पीछे चलता रहेगा"). Since #770 the Accept / Finish &
// Transfer sheet closes on Confirm and the save chain (hand-over → machine link → checklist → owed jobs → rating)
// runs on behind a small "Saving…" pill. Closing the tab or pressing Sign Out in the middle cut that chain short
// with no message. This counter knows how many background saves are still running, so:
//   * the browser asks "Leave site?" (beforeunload) while any save runs — the listener is on ONLY then, so a
//     page with nothing in flight keeps its back/forward cache;
//   * Sign Out waits for them (short, with a "Saving… please wait" message) and asks before signing out if
//     they are still running after the wait (shared/components/UserProfileMenu.jsx → signOutAfterSaves).
// Loaded with Machine Tracker (fastCore.js imports it), NOT in the App chunk (size budget): the profile menu reaches
// it through window.__erpBackgroundSaves (set below). Before Machine Tracker is opened no MT save can exist, so a
// missing hook simply means "nothing to wait for". Imports nothing.
// Nothing here writes data or changes what a save does.

export const SIGN_OUT_WAIT_MS = 10000;
export const SIGN_OUT_WAIT_TEXT = "Saving… please wait";
export const SIGN_OUT_ASK_TEXT = "Some work is still saving. If you sign out now it may not be saved.\n\nSign out anyway?";

export function makeBackgroundSaves(target = (typeof window !== "undefined" ? window : null)) {
  const counts = new Map();   // source → number of saves in flight
  const subs = new Set();
  let guardOn = false;
  const total = () => { let n = 0; counts.forEach((v) => { n += v; }); return n; };
  const onBeforeUnload = (e) => {
    if (total() === 0) return undefined;
    try { e.preventDefault(); } catch { /* old browsers */ }
    e.returnValue = "";   // Chrome / Edge need returnValue set to show the prompt
    return "";
  };
  const syncGuard = () => {
    const want = total() > 0;
    if (want === guardOn || !target || typeof target.addEventListener !== "function") return;
    guardOn = want;
    if (want) target.addEventListener("beforeunload", onBeforeUnload);
    else target.removeEventListener("beforeunload", onBeforeUnload);
  };
  const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
  return {
    // The number of saves `source` has in flight right now (replaces the last value for that source).
    set(source, n) {
      const v = Math.max(0, Math.floor(Number(n) || 0));
      if (v === 0) counts.delete(String(source)); else counts.set(String(source), v);
      syncGuard();
      subs.forEach((f) => { try { f(); } catch { /* ignore */ } });
    },
    count: total,
    guardOn: () => guardOn,
    onBeforeUnload,
    subscribe,
    // Resolves true as soon as nothing is in flight, false when timeoutMs passes first.
    waitIdle(timeoutMs = SIGN_OUT_WAIT_MS) {
      if (total() === 0) return Promise.resolve(true);
      return new Promise((resolve) => {
        let off = null;
        const t = setTimeout(() => { if (off) off(); resolve(total() === 0); }, Math.max(0, Number(timeoutMs) || 0));
        off = subscribe(() => { if (total() === 0) { clearTimeout(t); off(); resolve(true); } });
      });
    },
  };
}

export const backgroundSaves = makeBackgroundSaves();

// Sign Out with saves in flight: show the wait message, wait up to timeoutMs, then ask.
// Returns true when signing out may go ahead. Nothing in flight → true at once (no message, no question).
export async function signOutAfterSaves({ saves = backgroundSaves, onWait = () => {}, confirm = null, timeoutMs = SIGN_OUT_WAIT_MS } = {}) {
  if (saves.count() === 0) return true;
  try { onWait(true); } catch { /* display only */ }
  let idle = false;
  try { idle = await saves.waitIdle(timeoutMs); } finally { try { onWait(false); } catch { /* display only */ } }
  if (idle) return true;
  const ask = confirm || ((msg) => (typeof window !== "undefined" && typeof window.confirm === "function" ? window.confirm(msg) : true));
  return !!ask(SIGN_OUT_ASK_TEXT);
}

// "Saving… please wait" while Sign Out waits — a plain DOM note (no React), so the profile menu in the App chunk
// carries no extra UI code (size budget). Removed when the wait ends.
export function showSignOutWait(on, doc = (typeof document !== "undefined" ? document : null)) {
  if (!doc || !doc.body) return;
  let el = doc.querySelector("[data-signout-wait]");
  if (on && !el) {
    el = doc.createElement("div");
    el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite"); el.setAttribute("data-signout-wait", "");
    el.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:400;padding:12px 16px;border-radius:12px;"
      + "font:700 14px/1.3 system-ui,sans-serif;background:var(--surface-card,#fff);color:var(--text-strong,#111827);"
      + "border:1px solid var(--border-subtle,#e5e7eb);box-shadow:0 8px 24px rgba(0,0,0,.18)";
    el.textContent = SIGN_OUT_WAIT_TEXT;
    doc.body.appendChild(el);
  } else if (!on && el) el.remove();
}

// The hook the profile menu's Sign Out uses (shared/components/UserProfileMenu.jsx). A second tap while the first
// Sign Out is still waiting answers false (no second sign-out).
export function makeSignOutHook(saves = backgroundSaves, onWait = showSignOutWait) {
  let waiting = false;
  return {
    count: saves.count,
    async signOutAfterSaves(o = {}) {
      if (waiting) return false;
      waiting = true;
      try { return await signOutAfterSaves({ onWait, ...o, saves }); } finally { waiting = false; }
    },
  };
}
if (typeof window !== "undefined") window.__erpBackgroundSaves = makeSignOutHook();
