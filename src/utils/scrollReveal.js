// src/utils/scrollReveal.js — the scroll reveal, moved out of src/utils/worldMotion.js on fix/scroll-blank-0101
// (and made fling-safe, see below) so it loads after the first paint, outside the entry chunk. worldMotion's
// installScrollReveal() checks reduced motion / IntersectionObserver support, then imports this file.
// installScrollReveal()  cards below the fold rise in once as they scroll into
//                    view (≤40ms stagger per batch). Anything already on screen
//                    is left alone, so nothing a worker can see is ever hidden,
//                    and a click is never delayed. Reduced motion: off.
const REVEAL = ".section-card, .kpi-tile, .hero-tile, .wu-card, .wu-tile, .rack-crate, .wu-sent";
// frame-budget (2026-11-05): no layout reads. The first version called
// getBoundingClientRect on every new card from a document-wide MutationObserver
// (a forced synchronous layout right after every React commit that added a
// card) and sorted the batch by rect. Now the IntersectionObserver's own first
// report decides: on screen → left alone; off screen → hidden instantly (it is
// off screen, nobody sees that) and revealed when it scrolls in. Order comes
// from the observer's entry rects (computed by the browser, free).
export function installScrollReveal() {
  if (window.__wuReveal) return;
  window.__wuReveal = true;
  let batch = [];
  let flushT = 0;
  // fix/scroll-blank-0101 (owner 2027-01-01 12:16): on a fast fling a screen of hidden cards arrived at opacity 0
  // and waited for the stagger + fade — half the page stayed white. A card is now shown at once (no fade) when the
  // page scrolls fast or the card is already well inside the screen; only a card gently entering at the bottom
  // edge still rises in, and the observer looks 160 px ahead. Scroll events run before the frame is painted, so
  // showing the waiting cards there leaves no blank frame. No layout reads.
  const waiting = new Set();
  let lastT = 0, rush = 0;
  const showNow = (el) => { waiting.delete(el); io.unobserve(el); el.classList.add("wu-in", "wu-in-now"); };
  document.addEventListener("scroll", (ev) => {
    const el = ev.target.nodeType === 1 ? ev.target : document.scrollingElement, t = ev.timeStamp;
    const dy = Math.abs(el.scrollTop - (el.__wuY || 0)), dt = t - lastT;
    el.__wuY = el.scrollTop; lastT = t;
    if (dy > innerHeight * 0.4 || (dt < 200 && dy > dt * 1.2)) rush = t + 300;
    if (t < rush) waiting.forEach(showNow);
  }, { capture: true, passive: true });
  const flush = () => {
    flushT = 0;
    batch.sort((a, b) => a.top - b.top)
      .forEach(({ el }, i) => { el.style.transitionDelay = el.closest(".mt-premium") ? `${Math.min(i, 8) * 40}ms` : `${Math.min(i, 3) * 30}ms`; /* motion v2: ≤90 ms stagger outside MT */ el.classList.add("wu-in"); });
    batch = [];
  };
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      const el = e.target, now = performance.now() < rush;
      if (!el.__wuArmed) {                       // first report for this element
        el.__wuArmed = true;
        if (e.isIntersecting || now) { io.unobserve(el); return; }   // already visible, or flying past: never hide it
        el.classList.add("wu-reveal"); waiting.add(el);
        if (waiting.size > 300) waiting.forEach((w) => w.isConnected || waiting.delete(w));   // pages left behind
        return;
      }
      if (!e.isIntersecting) return;
      if (now || e.boundingClientRect.top < innerHeight * 0.75) return showNow(el);
      io.unobserve(el); waiting.delete(el); batch.push({ el, top: e.boundingClientRect.top });
      if (!flushT) flushT = requestAnimationFrame(flush);
    });
  }, { threshold: 0, rootMargin: "0px 0px 160px 0px" });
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
