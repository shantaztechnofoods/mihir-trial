// src/modules/machine-tracker/bannerQueue.js — 2026-12-24 (owner 15:40, MT bugs B fix 5).
// Arrival and deadline banners share one slot on screen. They used to overwrite each other
// (two arrivals at once → one banner; a deadline banner wiped an arrival banner). Now each
// banner waits its turn: the first stays until it is closed, opened or times out, then the
// next one shows. Display only — what is announced and when is unchanged.
export const BANNER_QUEUE_MAX = 5;

const keyOf = (b) => (b && b.id != null ? `a:${b.id}` : `t:${b && b.text}`);

// Add a banner at the end (never replaces the one on screen); duplicates are ignored.
export function pushBanner(queue, banner) {
  const q = Array.isArray(queue) ? queue : [];
  if (!banner) return q;
  const k = keyOf(banner);
  if (q.some((x) => keyOf(x) === k)) return q;
  const next = [...q, banner];
  // Keep the banner on screen; drop the oldest waiting ones beyond the cap.
  return next.length > BANNER_QUEUE_MAX ? [next[0], ...next.slice(next.length - (BANNER_QUEUE_MAX - 1))] : next;
}

// The banner on screen was closed / opened / timed out: show the next one.
export function shiftBanner(queue) {
  const q = Array.isArray(queue) ? queue : [];
  return q.length ? q.slice(1) : q;
}

