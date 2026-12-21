// src/modules/machine-tracker/joinedJump.js — 2026-12-21 (owner 13:36 IST: "इफ मशीन ऑलरेडी जॉइन है तो वो कार्ड में
// शो होना चाहिए कि कौन से मशीन के साथ जॉइन है"). Tapping a "Joined with:" line scrolls to the partner machine's card
// and highlights it for a moment. DOM only (no state, no data): it finds the card the screen already drew. A long
// list draws its cards progressively ("Show all N"): the helper presses that once and tries again. Returns false
// when the partner card is not on this screen (another department's list, filtered out) — the caller says where it is.

const SELECTORS = (id) => [
  `.mt-list-card[data-mt-mid="${id}"]`, `[data-mywork-card="${id}"]`, `[data-staff-timer="${id}"]`, `[data-mt-mid="${id}"]:not(.wu-sent)`,
];

export function findMachineCard(id, doc = typeof document !== "undefined" ? document : null) {
  if (!doc || id == null) return null;
  for (const sel of SELECTORS(String(id).replace(/"/g, ""))) {
    const el = doc.querySelector(sel);
    if (el && el.getClientRects().length) return el;
  }
  return null;
}

function flash(el) {
  const reduce = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  try { el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" }); } catch { /* ignore */ }
  el.setAttribute("data-join-flash", "1");
  const prev = el.style.boxShadow;
  el.style.boxShadow = "0 0 0 3px #4f46e5, 0 0 0 7px rgba(79,70,229,0.22)";
  setTimeout(() => { el.removeAttribute("data-join-flash"); el.style.boxShadow = prev; }, 1800);
}

/** Scroll to + highlight the card of machine `id`. Resolves true when found. */
export async function jumpToMachineCard(id) {
  let el = findMachineCard(id);
  if (!el && typeof document !== "undefined") {
    const more = [...document.querySelectorAll("button")].find((b) => /^Show all\b/.test((b.textContent || "").trim()) && b.getClientRects().length);
    if (more) { more.click(); await new Promise((r) => setTimeout(r, 250)); el = findMachineCard(id); }
  }
  if (!el) return false;
  flash(el);
  return true;
}
