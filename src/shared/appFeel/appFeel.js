// SHANTAZ ERP — app-like feel, phase 1 (owner 25 Dec 2026 16:49: "ऐप वर्क करता है वैसे
// वर्क करना चाहिए, फटाफट एकदम प्रोफेशनली होना चाहिए"). UI ONLY: no handler, data,
// permission or rule changes. Loaded lazily by App.jsx (own chunk, own CSS) so the
// entry and App chunks stay inside their size budgets.
//
// What it does (measured first: /home/claude/notes/app-feel-1225.md):
//  1. Back works like an app. Every page switch adds one history entry (no URL
//     change), so the phone / browser Back goes to the previous page instead of
//     leaving the ERP. Pages the login cannot open are skipped.
//  2. Back never leaves a page while a sheet, dialog or the phone menu is open:
//     it closes the top one (the same path as the Escape key) and you stay put.
//     Opening one of them adds a spare entry, so even on the first page Back
//     closes the sheet instead of leaving the ERP. Machine Tracker popups and
//     the BackGuard entry screens keep their own Back handling — every entry
//     they push is tagged with the page it belongs to (pushState wrapper).
//  3. Scroll memory: each page remembers where its main list was scrolled; coming
//     back (Back or tab) puts you there again. Stops as soon as you touch/scroll.
//  4. Press feedback + no double-tap delay: appFeel.css.
import "./appFeel.css";

import { PAGE_KEY, SHEET_KEY, OVERLAY_SELECTOR, popAction, tagState, pathFrom, resolvePath, canRestore, pressTarget } from "./appFeelCore.js";
export { PAGE_KEY, SHEET_KEY, OVERLAY_SELECTOR, popAction, tagState, pathFrom, resolvePath, canRestore, pressTarget };

// ── Runtime ──────────────────────────────────────────────────────────────────
let started = null;
let navHolder = { current: {} };   // App.jsx's ref; replaced on every (re)mount after sign-in

const topOverlay = () => {
  const all = document.querySelectorAll(OVERLAY_SELECTOR);
  return all.length ? all[all.length - 1] : null;
};
// Close the top overlay the way the Escape key does. Focus leaves a typed field
// first (App's Esc chain ignores Esc while typing).
function closeTop() {
  const o = topOverlay(); if (!o) return false;
  const a = document.activeElement;
  if (a && a !== document.body && typeof a.blur === "function" && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) a.blur();
  const target = (a && o.contains(a) && a !== document.body) ? a : (o.firstElementChild || o);
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true, cancelable: true }));
  // A few older sheets have no Escape handler (e.g. Order Pipeline "Select Vendor"): then press
  // their own close control — ✕ / Close / exactly "Cancel", never a save or a "Cancel PO".
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!o.isConnected || topOverlay() !== o) return;
    const btn = closeControl(o); if (btn) btn.click();
  }));
  return true;
}
export function closeControl(o) {
  const own = o.querySelector('[data-modal-close], button[aria-label="Close"], button[aria-label="Close dialog"]');
  if (own && !own.disabled) return own;
  return [...o.querySelectorAll("button")].find((b) => !b.disabled && /^(Cancel|✕|×)$/.test((b.textContent || "").trim())) || null;
}

export function startAppFeel(navRef) {
  if (navRef) navHolder = navRef;
  if (started || typeof window === "undefined" || !window.history) return started;
  const h = window.history;
  const nav = () => navHolder.current || {};
  const rawPush = h.pushState.bind(h);
  const rawReplace = h.replaceState.bind(h);
  // Every entry anyone pushes (MT popups, BackGuard) carries the page it was made on.
  try { h.pushState = (s, t, u) => rawPush(tagState(s, nav().page), t, u); } catch { /* ignore */ }
  // The entry we start on is the page on screen (a reload keeps an old state: overwrite it).
  try { if (nav().page) rawReplace({ [PAGE_KEY]: nav().page }, ""); } catch { /* ignore */ }

  // ── scroll memory ──
  const mem = new Map(); let restoring = 0;
  const mainEl = () => document.getElementById("main-content");
  const onScroll = (e) => {
    const m = mainEl(); const t = e.target === document ? document.scrollingElement : e.target;
    if (!m || !t || !t.nodeType || t.nodeType !== 1 || !m.contains(t)) return;
    if (t.closest && t.closest(OVERLAY_SELECTOR)) return;
    if (t.scrollHeight - t.clientHeight < 200) return;   // small inner boxes are not "the page"
    const path = pathFrom(m, t); if (path) mem.set(nav().page, { path, top: t.scrollTop });
  };
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  const stopRestore = () => { restoring += 1; };
  ["pointerdown", "wheel", "keydown"].forEach((ev) => window.addEventListener(ev, stopRestore, { capture: true, passive: true }));
  const restore = (page) => {
    const saved = mem.get(page); if (!saved || saved.top <= 0) return;
    const ticket = ++restoring; const t0 = performance.now();
    const tick = () => {
      if (ticket !== restoring || nav().page !== page) return;
      const el = resolvePath(mainEl(), saved.path);
      if (canRestore(el, saved.top)) { el.scrollTop = saved.top; return; }
      if (performance.now() - t0 < 1500) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  // ── overlays: a spare entry when one opens (if its owner did not push one) ──
  let sheetArmed = false;
  const watchOpen = (e) => {
    if (e && e.isTrusted === false) return;
    const before = h.state;
    setTimeout(() => {
      if (nav().page === "machines") return;            // MT handles its own popups (locked module)
      if (h.state !== before || (h.state && h.state[SHEET_KEY])) return;   // the owner (BackGuard…) pushed one
      if (!topOverlay()) return;
      try { rawPush(tagState({ [SHEET_KEY]: 1 }, nav().page), ""); sheetArmed = true; } catch { /* ignore */ }
    }, 160);
  };
  document.addEventListener("click", watchOpen, true);

  const onPop = (e) => {
    const n = nav(); const st = e.state;
    const act = popAction({ statePage: st && st[PAGE_KEY], current: n.page, overlayOpen: !!topOverlay(), canOpen: n.can });
    if (act.type === "none") {
      if (sheetArmed && n.page !== "machines" && !(st && st[SHEET_KEY])) { sheetArmed = false; closeTop(); }
      return;
    }
    if (act.type === "stay") {
      try { rawPush(tagState({}, n.page), ""); } catch { /* ignore */ }
      sheetArmed = false; closeTop(); return;
    }
    if (act.type === "skip") { try { h.back(); } catch { /* ignore */ } return; }
    sheetArmed = false;
    if (n.go) n.go(act.page);
  };
  window.addEventListener("popstate", onPop);

  // ── instant press (appFeel.css [data-af-press]) ──
  let pressed = null;
  const release = () => { if (pressed) { pressed.removeAttribute("data-af-press"); pressed = null; } };
  const onDown = (e) => {
    release();
    if (e.button > 0) return;
    const el = pressTarget(e.target); if (!el) return;
    pressed = el; el.setAttribute("data-af-press", "");
  };
  document.addEventListener("pointerdown", onDown, { capture: true, passive: true });
  ["pointerup", "pointercancel", "dragstart"].forEach((ev) => document.addEventListener(ev, release, { capture: true, passive: true }));
  document.addEventListener("scroll", release, { capture: true, passive: true });
  window.addEventListener("blur", release);
  // iPhone Safari shows :active only when a touchstart listener exists.
  document.addEventListener("touchstart", () => {}, { passive: true });

  started = {
    // App.jsx calls this after every page change.
    onPage(page) {
      const cur = h.state && h.state[PAGE_KEY];
      const n = nav();
      if (cur !== page) {
        sheetArmed = false;
        // The entry under us is a page this login cannot open (the pre-sign-in
        // "dashboard" of a department login): replace it, never stack on it.
        // A spare entry left by a closed sheet / menu / MT popup is reused, so one
        // Back is always one page (never a "dead" press).
        const spare = !!h.state && typeof h.state === "object" && Object.keys(h.state).some((k) => k !== PAGE_KEY);
        const replace = spare || (cur && typeof n.can === "function" && !n.can(cur));
        try { (replace ? rawReplace : rawPush)(tagState({}, page), ""); } catch { /* ignore */ }
      }
      restore(page);
    },
  };
  return started;
}
