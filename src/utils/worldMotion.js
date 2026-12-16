// World UI motion helpers (2026-11-04). Visual only — nothing here reads or
// writes ERP data, and nothing waits for an animation before an action runs.
//
// celebrate(label, { big })  a check-seal pop (0.9 s) for the rare moments:
//                    machine accepted, sent on, Ready. Confetti only with
//                    { big: true } (machine Ready). Never on repeated per-item
//                    actions. Reduced motion / cheap phone (wu-lite): no confetti.
//                    No vibration here: the success toast (shared/ui/toast.js)
//                    gives the one 10 ms haptic tick.
// installLiteMode()  html.wu-lite on low-memory / data-saver phones: CSS drops
//                    blur and confetti there (world-ui.css / mtMotion.css).
// installSheetGestures()  on a phone, a dialog panel can be dragged down by its
//                    header and let go to close: it presses the dialog's own
//                    Close / Cancel button, so the existing close rules apply
//                    (a busy dialog keeps its disabled close and stays open).

const reduced = () => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
const COLORS = ["#15803D", "#2E50D6", "#E8962E", "#4F3FC4", "#22A05A", "#8FA6FF"];

// Lite when the phone reports at most this much memory (GB) or this many CPU cores (was memory <= 2).
export const LITE_MAX_MEMORY_GB = 4;
export const LITE_MAX_CORES = 4;

export function isLiteDevice(nav = typeof navigator !== "undefined" ? navigator : undefined, win = typeof window !== "undefined" ? window : undefined) {
  try {
    if (win && win.matchMedia && win.matchMedia("(prefers-reduced-data: reduce)").matches) return true;
    if (!nav) return false;
    if (nav.connection && nav.connection.saveData) return true;
    if (typeof nav.deviceMemory === "number" && nav.deviceMemory <= 2) return true;
    // 2026-12-15 (owner 23:37, MT a11y/touch pack): a typical 3-4 GB / 4-core Android reported 4 and
    // still got full blur. Visual extras only (blur, confetti) — content and actions never change.
    // Browsers only (a window): Node's own navigator reports the build machine's cores.
    if (!win) return false;
    if (typeof nav.deviceMemory === "number" && nav.deviceMemory <= LITE_MAX_MEMORY_GB) return true;
    return typeof nav.hardwareConcurrency === "number" && nav.hardwareConcurrency > 0 && nav.hardwareConcurrency <= LITE_MAX_CORES;
  } catch { return false; }
}

export function installLiteMode() {
  try { if (typeof document !== "undefined" && isLiteDevice()) document.documentElement.classList.add("wu-lite"); } catch { /* ignore */ }
}

// addConfetti(root, count, { doc, delay, spread })  the celebrate() confetti
// pieces (.wu-confetti, world-ui.css wu-burst), shared with the appreciation
// moment (shared/motion/appreciation.js) so there is one confetti code path.
export function addConfetti(root, count = 26, { doc = document, delay = 90, spread = 90 } = {}) {
  for (let i = 0; i < count; i++) {
    const c = doc.createElement("i"); c.className = "wu-confetti";
    const a = (Math.PI * 2 * i) / count + Math.random() * 0.4; const r = spread + Math.random() * spread;
    c.style.setProperty("--dx", `${Math.cos(a) * r}px`); c.style.setProperty("--dy", `${Math.sin(a) * r - 30}px`);
    c.style.setProperty("--rot", `${Math.round(Math.random() * 540 - 270)}deg`);
    c.style.background = COLORS[i % COLORS.length]; c.style.animationDelay = `${delay + Math.random() * 80}ms`;
    root.appendChild(c);
  }
}

export function celebrate(label = "Done", { big = false } = {}) {
  if (typeof document === "undefined" || !document.body) return;
  try {
    const root = document.createElement("div");
    root.className = "wu-celebrate"; root.setAttribute("aria-hidden", "true");
    const seal = document.createElement("div"); seal.className = "wu-seal";
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    [["viewBox", "0 0 24 24"], ["fill", "none"], ["stroke", "currentColor"], ["stroke-width", "2.6"], ["stroke-linecap", "round"], ["stroke-linejoin", "round"]].forEach(([k, v]) => svg.setAttribute(k, v));
    const path = document.createElementNS(NS, "path"); path.setAttribute("d", "M5 12.5l4.5 4.5L19 7.5"); svg.appendChild(path);
    seal.appendChild(svg);
    const t = document.createElement("span"); t.textContent = String(label).slice(0, 18); seal.appendChild(t);
    root.appendChild(seal);
    if (big && !reduced() && !isLiteDevice()) addConfetti(root, 26);
    document.body.appendChild(root);
    setTimeout(() => { try { root.remove(); } catch { /* gone */ } }, big ? 1250 : 950);
  } catch { /* decoration must never break an action */ }
}

// ── Sheet drag maths (motion pack 2026-12-15, item 2). Pure, unit-tested. ──
// Dim strength while the sheet is pulled down: 1 at rest, 0.4 at a full pull.
export function sheetDimFor(dy, h) {
  const d = Math.max(0, Number(dy) || 0); const hh = Math.max(1, Number(h) || 1);
  return Math.round((1 - Math.min(d / hh, 1) * 0.6) * 1000) / 1000;
}
// Upward pull: a soft rubber band, never more than 12 px.
export function sheetRubber(raw) {
  const up = Math.max(0, -(Number(raw) || 0));
  return Math.min(12, Math.sqrt(up) * 2);
}
// Close duration after a throw: the rest of the way at the throw's speed
// (at least 0.8 px/ms), never faster than 140 ms nor slower than 240 ms.
export function sheetCloseMs(remainingPx, vPxPerMs) {
  const rem = Math.max(0, Number(remainingPx) || 0);
  const v = Math.max(0.8, Number(vPxPerMs) || 0);
  return Math.round(Math.min(240, Math.max(140, rem / v)));
}
// The dim moves to the backdrop's ::before while dragging (sheet.css), so only
// the dim fades — never the sheet itself (it is the backdrop's child).
function startDim(panel) {
  const bd = panel.parentElement;
  if (!bd || !bd.classList || !bd.classList.contains("modal-backdrop")) return null;
  try { bd.style.setProperty("--wu-dim-bg", getComputedStyle(bd).backgroundColor); } catch { return null; }
  bd.style.setProperty("--wu-dim", "1");
  bd.classList.add("wu-dragging");
  return bd;
}
function settleDim(bd, to, ms, ease) {
  bd.style.setProperty("--wu-dim-t", `opacity ${ms}ms ${ease}`);
  bd.style.setProperty("--wu-dim", String(to));
}
function clearDim(bd) {
  bd.classList.remove("wu-dragging");
  ["--wu-dim", "--wu-dim-bg", "--wu-dim-t"].forEach((k) => bd.style.removeProperty(k));
}

export function installSheetGestures() {
  if (typeof window === "undefined" || window.__wuSheetGestures) return;
  window.__wuSheetGestures = true;
  let drag = null;
  const isPhone = () => window.innerWidth < 768;
  const closeBtnOf = (panel) =>
    panel.querySelector(".modal-x, [aria-label='Close'], [data-my-dashboard-close]")
    || Array.from(panel.querySelectorAll("button")).find((b) => /^(Cancel|Close)$/.test((b.textContent || "").trim()));
  document.addEventListener("pointerdown", (e) => {
    if (!isPhone() || e.button > 0) return;
    const panel = e.target.closest && e.target.closest(".modal-backdrop > div");
    if (!panel) return;
    if (e.target.closest("button, input, textarea, select, a, canvas, [contenteditable], [data-signature-pad]")) return;
    const r = panel.getBoundingClientRect();
    if (e.clientY - r.top > 64) return;              // header / grabber zone only
    const now = performance.now();
    drag = { panel, y0: e.clientY, t0: now, dy: 0, h: r.height, raw: 0, ly: e.clientY, lt: now, vi: 0, raf: 0, dim: null };
  }, { passive: true });
  // motion pack (2026-12-15, item 2): the dim follows the finger, an upward pull
  // rubber-bands a few px, and a flick closes as fast as it was thrown. Writes are
  // batched in one rAF (transform + one custom property, compositor-only).
  const paint = () => {
    if (!drag) return;
    drag.raf = 0;
    const { panel, raw } = drag;
    const y = raw >= 0 ? raw : -sheetRubber(raw);
    panel.style.transition = "none";
    panel.style.transform = `translateY(${y}px)`;
    if (drag.dim) drag.dim.style.setProperty("--wu-dim", String(sheetDimFor(drag.dy, drag.h)));
  };
  document.addEventListener("pointermove", (e) => {
    if (!drag) return;
    drag.raw = e.clientY - drag.y0;
    drag.dy = Math.max(0, drag.raw);
    const now = performance.now();
    if (now > drag.lt) { drag.vi = (e.clientY - drag.ly) / (now - drag.lt); drag.ly = e.clientY; drag.lt = now; }
    if (!drag.dim && drag.dy > 0 && !reduced()) drag.dim = startDim(drag.panel);
    if (!drag.raf) drag.raf = requestAnimationFrame(paint);
  }, { passive: true });
  const end = () => {
    if (!drag) return;
    const { panel, dy, t0, h, vi, dim } = drag;
    if (drag.raf) cancelAnimationFrame(drag.raf);
    drag = null;
    const v = dy / Math.max(1, performance.now() - t0);   // px per ms
    const btn = closeBtnOf(panel);
    const still = reduced();
    if ((dy > 120 || (dy > 40 && v > 0.6)) && btn && !btn.disabled) {
      const ms = still ? 0 : sheetCloseMs(h - dy, vi);
      panel.style.transition = still ? "none" : `transform ${ms}ms cubic-bezier(.32,.72,0,1)`;
      panel.style.transform = "translateY(100%)";
      if (dim) settleDim(dim, 0, ms, "cubic-bezier(.32,.72,0,1)");
      setTimeout(() => {
        btn.click();
        // one frame later: React has removed a dialog that closed; one that stayed open comes back
        requestAnimationFrame(() => { if (panel.isConnected) { panel.style.transform = ""; panel.style.transition = ""; } if (dim) clearDim(dim); });
      }, ms);
    } else {
      panel.style.transition = still ? "none" : "transform 200ms cubic-bezier(.23,1,.32,1)";
      panel.style.transform = "";
      if (dim) settleDim(dim, 1, 200, "cubic-bezier(.23,1,.32,1)");
      setTimeout(() => { if (!drag || drag.panel !== panel) { panel.style.transition = ""; if (dim) clearDim(dim); } }, still ? 0 : 220);
    }
  };
  document.addEventListener("pointerup", end, { passive: true });
  document.addEventListener("pointercancel", end, { passive: true });
}

// installScrollReveal()  cards below the fold rise in once as they scroll into
//                    view (≤40ms stagger per batch). Anything already on screen
//                    is left alone, so nothing a worker can see is ever hidden,
//                    and a click is never delayed. Reduced motion: off.
// installHeaderCompact()  the sticky page header gets a soft shadow once the page scrolls
//                    (shadow only — no size change, so it can never oscillate).
const REVEAL = ".section-card, .kpi-tile, .hero-tile, .wu-card, .wu-tile, .rack-crate, .wu-sent";
// frame-budget (2026-11-05): no layout reads. The first version called
// getBoundingClientRect on every new card from a document-wide MutationObserver
// (a forced synchronous layout right after every React commit that added a
// card) and sorted the batch by rect. Now the IntersectionObserver's own first
// report decides: on screen → left alone; off screen → hidden instantly (it is
// off screen, nobody sees that) and revealed when it scrolls in. Order comes
// from the observer's entry rects (computed by the browser, free).
export function installScrollReveal() {
  if (typeof window === "undefined" || window.__wuReveal || !("IntersectionObserver" in window) || reduced()) return;
  window.__wuReveal = true;
  let batch = [];
  let flushT = 0;
  const flush = () => {
    flushT = 0;
    batch.sort((a, b) => a.top - b.top)
      .forEach(({ el }, i) => { el.style.transitionDelay = el.closest(".mt-premium") ? `${Math.min(i, 8) * 40}ms` : `${Math.min(i, 3) * 30}ms`; /* motion v2: ≤90 ms stagger outside MT */ el.classList.add("wu-in"); });
    batch = [];
  };
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      const el = e.target;
      if (!el.__wuArmed) {                       // first report for this element
        el.__wuArmed = true;
        if (e.isIntersecting) { io.unobserve(el); return; }   // already visible: never hide it
        el.classList.add("wu-reveal");
        return;
      }
      if (!e.isIntersecting) return;
      io.unobserve(el); batch.push({ el, top: e.boundingClientRect.top });
      if (!flushT) flushT = requestAnimationFrame(flush);
    });
  }, { threshold: 0 });
  const consider = (el) => {
    if (el.__wuSeen || el.closest(".modal-backdrop, [data-my-dashboard], .rp-backdrop, .tc-form, .app-sidebar, .mr-paper, .rpt-sheet")) return;
    el.__wuSeen = true;
    io.observe(el);
  };
  const scan = (root) => {
    if (!root || root.nodeType !== 1) return;
    if (root.matches && root.matches(REVEAL)) consider(root);
    if (root.firstElementChild && root.querySelectorAll) root.querySelectorAll(REVEAL).forEach(consider);
  };
  const mo = new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach(scan)));
  const start = () => { scan(document.body); mo.observe(document.body, { childList: true, subtree: true }); };
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
}

export function installHeaderCompact() {
  if (typeof window === "undefined" || window.__wuHeader) return;
  window.__wuHeader = true;
  let raf = 0;
  document.addEventListener("scroll", (e) => {
    const el = e.target;
    if (raf || !el || el.nodeType !== 1) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const head = el.querySelector && el.querySelector(":scope > .page-header");
      if (head) head.classList.toggle("is-compact", el.scrollTop > 24);
    });
  }, { capture: true, passive: true });
}
