// src/modules/machine-tracker/liveChrome.js — the Machine Tracker "Live" pill and the phone
// pull-to-refresh (owner 2026-12-17 16:26, MT premium item 1). DISPLAY ONLY: no store write, no
// permission, no handler. Styles: mtPremiumLive.css. Tested by tests/mtPremiumLive.test.mjs and
// tests/e2e/mt-premium-live.mjs.
//
// Installed by useMtMotion (mtMotion.js) on the Machine Tracker scroll box, like the compact header
// (mtHeader.js), so MachinePage.jsx (at its line cap) is not touched. Both pieces are plain DOM
// nodes the installer adds to the page's own header / scroll box and removes on cleanup:
//   pill  — first child of the header's action row: green "Live", amber "Reconnecting…" /
//           "Connecting…", grey "Offline — showing saved data" (browser offline); the localStorage
//           build always says "Offline mode", never "Live" (liveStatusView).
//   pull  — phone (< 768 px): a pull down at the very top runs requestRefresh() ONCE (the realtime
//           catch-up refetch; the local build re-reads the saved data). Touch listeners are passive
//           and never cancel the touch, so native scroll always wins; a cancelled touch never
//           refreshes; the indicator sits in a zero-height sticky host (no sideways scroll).
import { getLiveStatus, subscribeLiveStatus, liveStatusView, liveSim, requestRefresh } from "../../realtime/liveStatus.js";
import { readOnline, subscribeOnline } from "../../utils/online.js";
import { isSupabaseEnabled } from "../../config/env.js";

export const PULL_AT = 72;          // px of finger travel that arms a refresh
const DAMP = 0.55;                  // the indicator moves at 55 % of the finger
const PULL_MAX = 110;
const PHONE_MAX = 767;
const SPIN_MS = 900;

// What the pill shows now (pure apart from reading the three sources).
export function currentPillView() {
  const sim = liveSim();
  return liveStatusView({ supabase: sim ? true : isSupabaseEnabled(), status: sim ? sim.status : getLiveStatus(), online: readOnline() });
}

function makePill(doc) {
  const row = doc.createElement("span");
  row.className = "mtl-pill-row";
  row.setAttribute("data-mt-live-row", "");
  row.innerHTML = '<span class="mtl-pill" role="status" aria-live="polite"><span class="mtl-pill-dot" aria-hidden="true"></span><span class="mtl-pill-text"></span></span>';
  return row;
}
function paintPill(row) {
  const v = currentPillView();
  const pill = row.firstChild;
  if (pill.getAttribute("data-mt-live") === v.key) return;
  pill.setAttribute("data-mt-live", v.key);
  pill.setAttribute("data-tone", v.tone);
  pill.title = v.title;
  pill.lastChild.textContent = v.text;
}

function makeIndicator(doc) {
  const el = doc.createElement("div");
  el.className = "mtl-ptr";
  el.setAttribute("data-mt-ptr", "");
  el.setAttribute("data-ptr-count", "0");
  el.setAttribute("data-ptr-state", "idle");
  el.setAttribute("aria-hidden", "true");
  el.style.opacity = "0";
  el.innerHTML = '<span class="mtl-ptr-chip"><span class="mtl-ptr-spin" aria-hidden="true"></span><span class="mtl-ptr-text">Pull to refresh</span></span>';
  return el;
}
function paintIndicator(el, { pull, busy }) {
  const armed = busy || pull >= PULL_AT * DAMP;
  const shown = busy || pull > 0;
  el.setAttribute("data-ptr-state", busy ? "refreshing" : armed ? "armed" : shown ? "pulling" : "idle");
  if (shown) el.removeAttribute("aria-hidden"); else el.setAttribute("aria-hidden", "true");
  if (busy) el.setAttribute("role", "status"); else el.removeAttribute("role");
  el.style.opacity = shown ? "1" : "0";
  el.style.setProperty("--ptr-y", `${Math.round(pull)}px`);
  const spin = el.querySelector(".mtl-ptr-spin");
  spin.classList.toggle("is-busy", busy);
  spin.style.setProperty("--ptr-turn", `${Math.round(pull * 4)}deg`);
  el.querySelector(".mtl-ptr-text").textContent = busy ? "Refreshing…" : armed ? "Release to refresh" : "Pull to refresh";
}

// installLiveChrome(root): root = the Machine Tracker scroll box (.mt-premium). Returns the cleanup.
export function installLiveChrome(root) {
  if (!root || typeof window === "undefined") return undefined;
  const doc = root.ownerDocument;
  const pill = makePill(doc);
  const ind = makeIndicator(doc);
  const head = () => root.querySelector(":scope > .page-header");
  // Keep both nodes in place (again if React re-created the header). The indicator goes right
  // before the header, never first / last child of the box (`:first-child` / `:last-child` rules).
  const ensure = () => {
    const h = head();
    if (!h) return;
    if (ind.parentNode !== root || ind.nextSibling !== h) root.insertBefore(ind, h);
    const actions = h.querySelector(":scope > .page-header-actions");
    if (actions && (pill.parentNode !== actions || actions.firstChild !== pill)) actions.insertBefore(pill, actions.firstChild);
    paintPill(pill);
  };
  ensure();
  const mo = new MutationObserver(() => { if (!root.contains(pill) || !root.contains(ind) || ind.nextSibling !== head()) ensure(); });
  mo.observe(root, { childList: true, subtree: false });
  const moHead = new MutationObserver(ensure);
  const watchHead = () => { moHead.disconnect(); const h = head(); if (h) moHead.observe(h, { childList: true, subtree: false }); };
  watchHead();
  const moRoot2 = new MutationObserver(watchHead);
  moRoot2.observe(root, { childList: true, subtree: false });
  // The pill gives the phone header one more short row. The "jump to the list" scroll keeps its target
  // clear of the sticky header with scroll-margin-top (mtPolish.css: a fixed 140px on a phone), so the
  // real header height is published as --mtl-head-h and mtPremiumLive.css uses it instead (watcher on
  // PR #700: "Completed jobs" ended under the taller header at 360 px).
  // 2026-12-26 (MT speed, owner 2026-12-25 16:49): written only when the height really changed, and never inside the
  // page's first frame — a custom property on the scroll box restyles every card under it (≈40 ms per pass at 4× CPU
  // on a phone), and the value is only needed later, when a "jump" scrolls. Same value, a beat later.
  let headPx = ""; let headT = 0;
  const writeHead = () => { headT = 0; const h = head(); if (!h || !root.isConnected) return; const v = `${Math.round(h.offsetHeight)}px`; if (v !== headPx) { headPx = v; root.style.setProperty("--mtl-head-h", v); } };
  const publishHead = () => { if (!headT) headT = setTimeout(writeHead, 160); };
  let ro = null;
  const watchSize = () => { if (typeof ResizeObserver === "undefined") return; if (ro) ro.disconnect(); ro = new ResizeObserver(publishHead); const h = head(); if (h) ro.observe(h); };
  publishHead(); watchSize();
  const moSize = new MutationObserver(() => { publishHead(); watchSize(); });
  moSize.observe(root, { childList: true, subtree: false });
  const repaint = () => paintPill(pill);
  const offLive = subscribeLiveStatus(repaint);
  const offOnline = subscribeOnline(repaint);

  // ── pull to refresh ──
  const s = { y0: null, x0: 0, active: false, busy: false, d: 0, count: 0, timer: 0 };
  const phone = () => window.innerWidth <= PHONE_MAX;
  const show = (pull, busy) => paintIndicator(ind, { pull, busy });
  const onStart = (e) => {
    if (s.busy || !phone() || !e.touches || e.touches.length !== 1 || root.scrollTop > 0) { s.y0 = null; return; }
    s.y0 = e.touches[0].clientY; s.x0 = e.touches[0].clientX; s.active = false; s.d = 0;
  };
  const onMove = (e) => {
    if (s.y0 == null || !e.touches || !e.touches.length) return;
    const dy = e.touches[0].clientY - s.y0; const dx = e.touches[0].clientX - s.x0;
    if (!s.active) {
      if (root.scrollTop > 0 || dy <= 8 || Math.abs(dx) > dy) { if (dy < -4 || Math.abs(dx) > 12) s.y0 = null; return; }
      s.active = true;
    }
    s.d = Math.max(0, Math.min(PULL_MAX, dy * DAMP));
    show(s.d, false);
  };
  const onEnd = () => {
    const fire = s.active && s.d >= PULL_AT * DAMP && !s.busy;
    s.y0 = null; s.active = false; s.d = 0;
    if (!fire) { if (!s.busy) show(0, false); return; }
    s.busy = true; show(PULL_AT * DAMP, true);
    requestRefresh("pull");
    s.count += 1; ind.setAttribute("data-ptr-count", String(s.count));
    s.timer = setTimeout(() => { s.busy = false; show(0, false); }, SPIN_MS);
  };
  // A cancelled touch (the browser took over: native scroll, a call, a system gesture) never refreshes.
  const onCancel = () => { s.y0 = null; s.active = false; s.d = 0; if (!s.busy) show(0, false); };
  root.addEventListener("touchstart", onStart, { passive: true });
  root.addEventListener("touchmove", onMove, { passive: true });
  root.addEventListener("touchend", onEnd, { passive: true });
  root.addEventListener("touchcancel", onCancel, { passive: true });

  return () => {
    root.removeEventListener("touchstart", onStart); root.removeEventListener("touchmove", onMove);
    root.removeEventListener("touchend", onEnd); root.removeEventListener("touchcancel", onCancel);
    clearTimeout(s.timer);
    mo.disconnect(); moHead.disconnect(); moRoot2.disconnect(); moSize.disconnect(); if (ro) ro.disconnect();
    if (headT) clearTimeout(headT);
    root.style.removeProperty("--mtl-head-h");
    offLive(); offOnline();
    pill.remove(); ind.remove();
  };
}
