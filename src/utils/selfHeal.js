// 2026-12-17 (feat/self-healing-errors) — owner 16:29 / 16:32: "the ERP should be
// built so mistakes don't happen, and if an error happens it fixes itself".
//
// Small, UI/infra-only helpers that sit around what already existed:
//  * utils/lazyImport.js already reloads ONCE (sessionStorage guard) when a page's
//    code is gone after a deploy. This file adds:
//      - the unsaved-input guard: never reload while the worker has typed into a
//        field that is still on screen — show "New version ready — tap to refresh";
//      - the calm "Updated to the latest version" note after that reload;
//      - a `vite:preloadError` listener for on-demand code that does NOT go through
//        importWithReload (charts, Excel, 3D…), using the SAME one-reload guard.
//  * Every self-heal is reported to Sentry tagged self_heal=true (shared/sentry.js).
// Nothing here changes a business rule, a number or a permission.
import { shouldReloadForChunkError, isChunkLoadError, browserSaysOffline, serverReachable, hasBeenOffline, setReloadDecider } from "./lazyImport.js";
import { reportSelfHeal, markChunkReloadScheduled } from "./selfHealReport.js";

export const UPDATED_FLAG = "erp_self_heal_updated";

// Watcher #698 finding 2: a browser that blocks storage THROWS on the mere read of
// window.sessionStorage. Every default goes through this, inside a try, so the app
// always starts (main.jsx also wraps startSelfHeal in a try).
function sessionStore() {
  try { return typeof sessionStorage !== "undefined" ? sessionStorage : null; } catch { return null; }
}
export const UPDATED_TOAST_TEXT = "Updated to the latest version";
export const UPDATE_READY_TEXT = "New version ready — tap to refresh";
/** How long after the reload the "Updated" note may still show (a later manual reload shows nothing). */
export const UPDATED_TOAST_WINDOW_MS = 60_000;
/** vite:preloadError: wait this long so importWithReload (pages) decides first. */
export const PRELOAD_ERROR_DELAY_MS = 5_000;

// ── Page error boundary: one automatic retry (shared/components/PageErrorBoundary.jsx) ──
export const AUTO_RETRY_MS = 1000;
export const AUTO_RETRY_COOLDOWN_MS = 30_000;
export const HEALING_TEXT = "Fixing this page…";
/** Pure: may the boundary retry by itself now? Once per AUTO_RETRY_COOLDOWN_MS — never a loop. */
export function mayAutoRetry(lastRetryAt, now = Date.now(), cooldownMs = AUTO_RETRY_COOLDOWN_MS) {
  return !lastRetryAt || now - lastRetryAt >= cooldownMs || now < lastRetryAt;
}

// ── Unsaved input ─────────────────────────────────────────────────────────────
// React keeps a controlled field's value attribute in step with its value, so
// "value !== defaultValue" cannot tell typed text from loaded text. Instead we
// remember every field the user typed into (an `input` event only fires for a
// real edit) and call it unsaved while it is still on screen and not empty. A
// saved form closes or clears its fields, so it stops counting by itself.
// A screen can also say so itself with data-erp-unsaved="true".
const typed = new WeakSet();
let trackerOn = false;
export function installUnsavedTracker(doc = typeof document !== "undefined" ? document : undefined) {
  if (trackerOn || !doc || typeof doc.addEventListener !== "function") return;
  trackerOn = true;
  const mark = (e) => { const t = e && e.target; if (t && typeof t === "object") typed.add(t); };
  doc.addEventListener("input", mark, true);
  doc.addEventListener("change", mark, true);
}

const FIELD_TYPES_IGNORED = /^(button|submit|reset|hidden|search|file|image|range|color)$/i;
/** Pure-ish: does this element hold text the user typed that is not saved yet? */
export function fieldHasUnsaved(el, wasTyped = (x) => typed.has(x)) {
  if (!el || !wasTyped(el) || el.isConnected === false) return false;
  const tag = String(el.tagName || "").toUpperCase();
  if (tag === "INPUT") {
    if (FIELD_TYPES_IGNORED.test(String(el.type || ""))) return false;
    if (/^(checkbox|radio)$/i.test(String(el.type || ""))) return true;   // a tick the user changed
    return String(el.value || "").trim() !== "";
  }
  if (tag === "TEXTAREA" || tag === "SELECT") return String(el.value || "").trim() !== "";
  if (el.isContentEditable) return String(el.textContent || "").trim() !== "";
  return false;
}

// Watcher #698 finding 1: a drawn signature (canvas), a stepper, chips or a photo
// fire no input event, so an open Accept sheet with a drawn signature counted as
// "nothing unsaved" and was reloaded away. Safest rule: while ANY dialog, sheet or
// drawer is open, never reload by itself — the worker taps when ready.
export const OPEN_OVERLAY_SELECTOR = [
  "[role='dialog']", "[role='alertdialog']", "[aria-modal='true']", ".modal-backdrop",
  ".rcs-sheet-backdrop", ".nav-backdrop", ".tc-sheet", ".mt-report-sheet", "[data-sheet-side]",
].join(", ");
/** True while a dialog / sheet / drawer is on screen (has a size). */
export function hasOpenOverlay(doc = typeof document !== "undefined" ? document : undefined) {
  try {
    if (!doc || typeof doc.querySelectorAll !== "function") return false;
    for (const el of doc.querySelectorAll(OPEN_OVERLAY_SELECTOR)) {
      if (el.closest && el.closest("[data-erp-update-ready]")) continue;
      const r = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
      if (!r || (r.width > 0 && r.height > 0)) return true;
    }
  } catch { /* no DOM */ }
  return false;
}

/** True while a form or sheet on screen has input the user has not saved
 *  (an open dialog / sheet / drawer always counts, whatever is in it). */
export function hasUnsavedInput(doc = typeof document !== "undefined" ? document : undefined, wasTyped) {
  try {
    if (!doc || typeof doc.querySelectorAll !== "function") return false;
    if (doc.querySelector('[data-erp-unsaved="true"]')) return true;
    if (hasOpenOverlay(doc)) return true;
    for (const el of doc.querySelectorAll("input, textarea, select, [contenteditable='true'], [contenteditable='']")) {
      if (fieldHasUnsaved(el, wasTyped)) return true;
    }
  } catch { /* no DOM: nothing typed */ }
  return false;
}

// ── Notes on screen (plain DOM: they must work even when React is broken) ─────
// Watcher #698 finding 3: the notes ride the shared toast lane (shared/ui/toastLane.js
// keeps --toast-lane-next below the page header, and with a dialog open in a free band
// that never covers its title, close, signature pad or primary button). Same box as an
// App toast: top-right, 356 px wide on a laptop; full width with 12 px margins on a phone.
function noteCss(win = typeof window !== "undefined" ? window : undefined) {
  const phone = !!win && Number(win.innerWidth) > 0 && win.innerWidth < 768;
  const x = phone ? "left:12px;right:12px;" : "right:24px;left:auto;width:356px;max-width:calc(100vw - 48px);";
  return "position:fixed;top:var(--toast-lane-next,16px);" + x + "z-index:2147483647;box-sizing:border-box;"
    + "padding:12px 16px;border-radius:12px;background:var(--surface-card,#fff);color:var(--text-strong,#111827);text-align:left;"
    + "border:1px solid var(--border-rim,#e5e7eb);box-shadow:0 12px 32px rgba(15,20,28,.16);font:600 14px/1.4 system-ui,sans-serif;";
}

/** "New version ready — tap to refresh": one button, the page reloads only on tap. */
export function showUpdateReadyPrompt(doc = typeof document !== "undefined" ? document : undefined, onTap = defaultTapReload) {
  try {
    if (!doc || !doc.body || !doc.createElement) return null;
    const old = doc.querySelector("[data-erp-update-ready]");
    if (old) return old;                                   // one prompt, never a pile
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.setAttribute("data-erp-update-ready", "");
    btn.setAttribute("role", "status");
    btn.setAttribute("aria-live", "polite");
    btn.textContent = UPDATE_READY_TEXT;
    btn.setAttribute("data-erp-heal-note", "");
    btn.style.cssText = noteCss() + "cursor:pointer;min-height:44px;background:var(--brand-deep,#2640B0);color:#fff;border-color:transparent;";
    btn.addEventListener("click", () => { try { onTap(); } catch { /* never throw from a tap */ } });
    doc.body.appendChild(btn);
    return btn;
  } catch { return null; }
}

/** The calm note after the automatic reload; hides by itself. */
export function showUpdatedToast(doc = typeof document !== "undefined" ? document : undefined, ms = 4000) {
  try {
    if (!doc || !doc.body || !doc.createElement) return null;
    const box = doc.createElement("div");
    box.setAttribute("role", "status");
    box.setAttribute("aria-live", "polite");
    box.setAttribute("data-erp-updated-toast", "");
    box.textContent = UPDATED_TOAST_TEXT;
    box.setAttribute("data-erp-heal-note", "");
    box.style.cssText = noteCss();
    doc.body.appendChild(box);
    setTimeout(() => { try { box.remove(); } catch { /* gone */ } }, ms);
    return box;
  } catch { return null; }
}

// ── The "Updated" flag across the reload ─────────────────────────────────────
export function markUpdateReload(storage, why, now = Date.now()) {
  try { storage.setItem(UPDATED_FLAG, JSON.stringify({ at: now, why: String(why || "") })); } catch { /* blocked */ }
}
/** Reads and clears the flag; returns { why } when the note should show, else null. Pure apart from `storage`. */
export function consumeUpdateReload(storage, now = Date.now()) {
  try {
    const raw = storage.getItem(UPDATED_FLAG);
    if (!raw) return null;
    storage.removeItem(UPDATED_FLAG);
    const v = JSON.parse(raw);
    if (!v || !Number.isFinite(v.at) || now - v.at > UPDATED_TOAST_WINDOW_MS || now < v.at) return null;
    return { why: String(v.why || "") };
  } catch { return null; }
}

function defaultTapReload() {
  try { const st = sessionStore(); if (st) markUpdateReload(st, "tap"); } catch { /* blocked */ }
  try { reportSelfHeal("update_prompt_tapped"); } catch { /* best effort */ }
  try { window.location.reload(); } catch { /* nothing else to do */ }
}

export const SELF_RELOAD_KEY = "erp_self_heal_reload_at";
export const SELF_RELOAD_WINDOW_MS = 5 * 60 * 1000;
/** Pure apart from `storage`: was there an automatic reload in this tab inside the window? */
export function recentSelfReload(storage, now = Date.now(), windowMs = SELF_RELOAD_WINDOW_MS) {
  try {
    const last = Number(storage.getItem(SELF_RELOAD_KEY)) || 0;
    return !!last && now >= last && now - last < windowMs;
  } catch { return true; }   // storage blocked: never risk a loop
}

/**
 * The one decision before an automatic reload for a new build.
 * Returns "prompt" (unsaved input: the tap-to-refresh button is shown, no reload),
 * "reload" (the caller reloads now; the "Updated" note is armed) or "skip"
 * (the one-reload guard says no — never a loop).
 */
export function decideUpdateReload(e, { storage, doc, why = "chunk", now = Date.now() } = {}) {
  const st = storage || sessionStore();
  if (!st || !isChunkLoadError(e)) return "skip";
  if (hasUnsavedInput(doc)) {
    showUpdateReadyPrompt(doc);
    try { reportSelfHeal("update_prompt_shown", { why }); } catch { /* best effort */ }
    return "prompt";
  }
  // The lazyImport guard is cleared by every successful import (the app chunk after
  // the reload), so on its own a file that STAYS missing could reload again and
  // again (e.g. from the background prefetch). This guard is never cleared: at most
  // one automatic reload per SELF_RELOAD_WINDOW_MS per tab; after that the worker
  // gets the tap-to-refresh button instead — never a loop.
  if (recentSelfReload(st, now)) { showUpdateReadyPrompt(doc); return "skip"; }
  if (!shouldReloadForChunkError(e, st, now)) return "skip";
  try { st.setItem(SELF_RELOAD_KEY, String(now)); } catch { /* blocked: the lazyImport guard still holds */ }
  markUpdateReload(st, why);
  try { markChunkReloadScheduled(now); } catch { /* reporting only (hunt A5) */ }
  try { reportSelfHeal("stale_bundle_reload", { why }); } catch { /* best effort */ }
  return "reload";
}

/** On boot: after an automatic reload, say "Updated to the latest version" once. */
export function announceUpdateIfReloaded(storage, doc) {
  const st = storage || sessionStore();
  if (!st) return false;
  const r = consumeUpdateReload(st);
  if (!r) return false;
  showUpdatedToast(doc);
  try { reportSelfHeal("stale_bundle_reload_done", { why: r.why }); } catch { /* best effort */ }
  return true;
}

// ── vite:preloadError ────────────────────────────────────────────────────────
// Vite fires this for EVERY failed dynamic import, also the page imports that
// importWithReload already handles (with its offline-safe retries). So this
// listener never preventDefault()s (the caller still gets its error) and waits
// PRELOAD_ERROR_DELAY_MS: a page reload by importWithReload ends this page first,
// and the shared 30-second guard stops a second reload. It never acts offline or
// after the tab has been offline (importWithReload owns that case).
let preloadOn = false;
export function installPreloadErrorHandler(win = typeof window !== "undefined" ? window : undefined, {
  delayMs = PRELOAD_ERROR_DELAY_MS,
  reload = () => win.location.reload(),
  reachable = () => serverReachable(),
} = {}) {
  if (preloadOn || !win || typeof win.addEventListener !== "function") return false;
  preloadOn = true;
  let pending = false;
  win.addEventListener("vite:preloadError", (ev) => {
    const err = ev && ev.payload;
    if (pending || !isChunkLoadError(err)) return;
    pending = true;
    setTimeout(async () => {
      pending = false;
      try {
        if (browserSaysOffline() || hasBeenOffline()) return;
        if (!(await reachable())) return;
        if (decideUpdateReload(err, { why: "preload" }) === "reload") reload();
      } catch { /* never break the page */ }
    }, delayMs);
  });
  return true;
}

/** Called once from src/main.jsx. */
export function startSelfHeal() {
  // Each step on its own: one failing (blocked storage, odd browser) never stops the others or the app.
  for (const step of [() => setReloadDecider(decideUpdateReload), () => installUnsavedTracker(), () => installPreloadErrorHandler(), () => announceUpdateIfReloaded()]) {
    try { step(); } catch { /* the app starts anyway */ }
  }
}
