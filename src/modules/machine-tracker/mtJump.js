// src/modules/machine-tracker/mtJump.js — "Machines (N) ↓" / "Rack ↓" jump chips (2026-12-17, owner 14:04,
// MT layout batch 3, items 1 + 2). DISPLAY ONLY: no store, no write, no permission, no stage rule; the
// sections keep their order (owner rule: never reorder or remove a section). Tested by tests/mtJump.test.mjs
// and tests/e2e/mt-jump-chips.mjs.
//
// The first Active Builds card was 2.35 screens down on a phone (1.54 at 1366, 1.24 at 1920) under
// Issue a BOM, the six tiles, the delay card and the rack. A chip near the top scrolls to the list in
// one tap and lands the first card just under the sticky page header.

const reduced = () => {
  try { return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
};

// Pure: the scrollTop that puts a target `targetTop` px (viewport) just below a sticky header whose
// bottom edge is `headerBottom` px, inside a scroller now at `scrollTop`. Never below 0.
export function jumpScrollTop({ scrollTop = 0, targetTop = 0, headerBottom = 0, gap = 12 }) {
  const t = Math.round((Number(scrollTop) || 0) + (Number(targetTop) || 0) - Math.max(0, Number(headerBottom) || 0) - gap);
  return Math.max(0, t);
}

// Pure: the chip words. "Machines (6)", "Rack".
export const machinesChipLabel = (n) => `Machines (${Math.max(0, Number(n) || 0)})`;

function scrollerOf(el) {
  for (let a = el && el.parentElement; a; a = a.parentElement) {
    const oy = getComputedStyle(a).overflowY;
    if ((oy === "auto" || oy === "scroll") && a.scrollHeight > a.clientHeight + 1) return a;
  }
  return document.scrollingElement || document.documentElement;
}

// 2027-01-02 (owner 11:41, admin phone folds — shared/ui/AdminFold.jsx): when a jump target sits in a folded section
// (data-apc-open="0"), tap that section's bar so it opens. True when a fold was opened (the caller retries).
export function openFoldOf(selector, doc = typeof document !== "undefined" ? document : null) {
  try {
    const sec = doc && [...doc.querySelectorAll(selector)].map((e) => e.closest('[data-apc-open="0"]')).find(Boolean);
    const bar = sec && [...sec.children].find((c) => c.hasAttribute("data-apc-bar"));
    if (!bar) return false;
    bar.click();
    return true;
  } catch { return false; }
}

// Scroll `selector`'s first visible match under the page header, then flash `flashSel` (or the target) once.
export function jumpTo(selector, flashSel = null, doc = typeof document !== "undefined" ? document : null) {
  if (!doc) return false;
  const el = [...doc.querySelectorAll(selector)].find((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
  if (!el && openFoldOf(selector, doc)) return false;   // 2027-01-02 (owner 11:41): the target is in a folded admin phone section — it opens; the caller's retry finds it
  if (!el) return false;
  try {
    const sc = scrollerOf(el);
    const head = [...doc.querySelectorAll(".page-header")].map((h) => h.getBoundingClientRect()).find((r) => r.width > 0 && r.height > 0 && r.bottom > 0);
    const scRect = sc === doc.scrollingElement || sc === doc.documentElement ? { top: 0 } : sc.getBoundingClientRect();
    const top = jumpScrollTop({ scrollTop: sc.scrollTop, targetTop: el.getBoundingClientRect().top - scRect.top, headerBottom: head ? head.bottom - scRect.top : 0 });
    sc.scrollTo({ top, behavior: reduced() ? "auto" : "smooth" });
    const f = (flashSel && doc.querySelector(flashSel)) || el;
    f.classList.remove("mt-flash"); void f.offsetWidth; f.classList.add("mt-flash");
    setTimeout(() => { try { f.classList.remove("mt-flash"); } catch { /* ignore */ } }, 900);
  } catch { /* scrolling is a nicety only */ }
  return true;
}

// Pure (item 4): true the FIRST time a rack model's reason is seen in this render, so "Create the X BOM
// first" prints once per rack model instead of under every empty slot. Every slot and Fill Rack stays.
export function rackWhyFirst(seen, model, why) {
  if (!why) return false;
  const k = `${model}|${why}`;
  if (seen.has(k)) return false;
  seen.add(k);
  return true;
}
