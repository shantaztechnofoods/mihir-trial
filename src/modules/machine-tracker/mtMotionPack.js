// Machine Tracker motion pack (2026-12-15, owner 23:37: "पूरे मशीन ट्रैकर के अंदर
// वर्ल्ड क्लास मेरा मशीन ट्रैकर चाहिए"). VISUAL ONLY — nothing here reads or writes
// ERP data, changes a handler, a permission or what a button does. It only looks
// at the DOM React has already committed and adds classes / attributes that CSS
// (mtMotionPack.css) animates with transform / opacity.
//
//   * useMtListMotion(rootRef)  (useMtListMotion.js) item 5 — after a summary tile tap (or a search),
//     the admin card list fades in instead of a hard cut, via the shared
//     useRowMotion. The view key is the list header's title as committed: the
//     header shows the new view one commit BEFORE the deferred card list
//     (DeferredBoard + useDeferredValue), so the key changes on exactly the
//     commit whose rows are new.
//   * trackLate(root, s)  item 3 — a machine that TURNS late (its chip goes to
//     "⏰ Late by …", its ring to late) gets one short cue; never on page load.
//     Cards off screen pause the late dot (one shared IntersectionObserver).
//   * listMotionQuiet()  while the list motion plays, mtMotion.js's card-move
//     ghosts stay out of the way (no double ghosts).
//
// Reduced motion: useRowMotion does nothing; the late cue and the dot are off
// in CSS. Cheap phones (html.wu-lite): the dot is static.
// Pure module (no CSS / React import) so node tests can load it and mtMotion.js;
// the hook that uses useRowMotion lives in useMtListMotion.js.

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
let quietUntil = 0;
export const listMotionQuiet = () => now() < quietUntil;
export const quietListMotion = (ms = 400) => { quietUntil = now() + ms; };

// ── Item 3: calm late signal ──────────────────────────────────────────────
const TURN_MS = 1300;
function lateIo(s) {
  if (s.io !== undefined) return s.io;
  s.io = null;
  try {
    if (typeof IntersectionObserver === "function") {
      s.io = new IntersectionObserver((entries) => {
        for (const e of entries) {
          if (e.isIntersecting) e.target.removeAttribute("data-mt-off");
          else e.target.setAttribute("data-mt-off", "");
        }
      }, { rootMargin: "120px 0px" });
    }
  } catch { s.io = null; }
  return s.io;
}

// Ids whose state is late in this commit: the timer chip (staff cards) and the ring.
export function lateMap(root) {
  const out = new Map();
  if (!root || !root.querySelectorAll) return out;
  root.querySelectorAll("[data-staff-timer]").forEach((el) => {
    if (el.closest(".modal-backdrop")) return;
    out.set(`t:${el.getAttribute("data-staff-timer")}`, { el, late: el.classList.contains("is-bad") });
  });
  root.querySelectorAll("[data-time-ring]").forEach((el) => {
    if (el.closest(".modal-backdrop")) return;
    out.set(`r:${el.getAttribute("data-time-ring")}`, { el, late: el.getAttribute("data-ring-tone") === "late" });
  });
  return out;
}

// Keys that went from not-late (seen before) to late now.
export function turnedLate(before, next) {
  const out = [];
  if (!before) return out;
  next.forEach((v, k) => { const b = before.get(k); if (b && !b.late && v.late) out.push(k); });
  return out;
}

export function trackLate(root, s) {
  const next = lateMap(root);
  const flipped = turnedLate(s.late, next);
  s.late = next;
  for (const k of flipped) {
    const el = next.get(k).el;
    el.classList.add("mt-turned-late");
    setTimeout(() => { try { el.classList.remove("mt-turned-late"); } catch { /* gone */ } }, TURN_MS);
  }
  // off-screen cards pause the late dot (observe each card once)
  const io = lateIo(s);
  if (!io) return;
  if (!s.seen) s.seen = new Set();
  s.seen.forEach((el) => { if (!el.isConnected) { io.unobserve(el); s.seen.delete(el); } });
  root.querySelectorAll("[data-mt-mid]").forEach((el) => {
    if (s.seen.has(el) || el.closest(".modal-backdrop")) return;
    s.seen.add(el);
    io.observe(el);
  });
}
export function stopLate(s) {
  try { if (s.io) s.io.disconnect(); } catch { /* ignore */ }
  s.io = undefined; s.seen = null; s.late = null;
}
