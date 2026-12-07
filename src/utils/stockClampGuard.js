// 2026-12-07 (data-safety C-8 / R-F1) — pure rule for handleUpdateStock (src/app/App.jsx).
// The screen's stock clamp would send LESS than the caller asked for (or a zero movement)
// while the outward / pending row records the full qty. Before that happens, the handler
// re-reads the live stock and asks this function what to do:
//   needsLiveCheck(...)        → true when the clamp would change a stock-OUT movement
//   planAfterLiveRead(live, delta, name)
//      → { action: "refuse", error }  read failed, or the live stock is still short
//      → { action: "full", liveStock } the database has enough: move the FULL qty
// Never "send less than requested".
import { roundQty } from "../shared/format.js";

export function needsLiveCheck({ supabase, hasItem, delta, actualDelta }) {
  return !!supabase && !!hasItem && Number(delta) < 0 && actualDelta !== delta;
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
