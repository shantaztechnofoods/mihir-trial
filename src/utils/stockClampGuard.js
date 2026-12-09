// 2026-12-07 (data-safety C-8 / R-F1) — pure rule for handleUpdateStock (src/app/App.jsx).
// The screen's stock clamp would send LESS than the caller asked for (or a zero movement)
// while the outward / pending row records the full qty. Before that happens, the handler
// re-reads the live stock and asks this function what to do:
//   needsLiveCheck(...)        → true only when the floor at 0 really shrinks a stock-OUT
//                                 movement (screen stock + delta < 0), at most once per call
//   planAfterLiveRead(live, delta)
//      → { action: "refuse", error }  read failed, or the live stock is still short
//      → { action: "full", liveStock } the database has enough: move the FULL qty
// Never "send less than requested".
//
// utils/ may not import shared/ (layer rule, scripts/health-check.mjs) — same rounding as
// shared/format.js roundQty (4 decimals), kept local.
const roundQty = (n) => Math.round((Number(n) || 0) * 10000) / 10000;

// Watcher fix (PR #524): do NOT compare the clamped delta with the raw delta. actualDelta is
// rounded to 4 decimals, so with a stock like 7.12345 an issue of 2 gives actualDelta -1.9999
// ≠ -2 even though nothing was clamped — that re-read and recursed forever. The clamp is real
// only when the screen stock cannot cover the move. `rechecked` = this call already re-read
// the live stock once: never again (bounded to ONE live re-check per movement).
export function needsLiveCheck({ supabase, hasItem, delta, beforeStock, rechecked = false }) {
  if (!supabase || !hasItem || rechecked) return false;
  const d = Number(delta);
  if (!Number.isFinite(d) || d >= 0) return false;
  return roundQty((Number(beforeStock) || 0) + d) < 0;
}

export function planAfterLiveRead(live, delta) {
  if (!live || !live.ok || live.stock == null || !Number.isFinite(Number(live.stock))) {
    return { action: "refuse", error: `could not read the live stock (${(live && live.error) || "no answer"}) — nothing was changed` };
  }
  const stock = Number(live.stock);
  const want = roundQty(-Number(delta));
  if (roundQty(stock + Number(delta)) < 0) {
    return {
      action: "refuse", shortage: true, liveStock: stock,
      error: stock > 0
        ? `only ${stock} in stock, ${want} requested — nothing was changed`
        : `no stock on hand (${want} requested) — nothing was changed`,
    };
  }
  return { action: "full", liveStock: stock };
}
