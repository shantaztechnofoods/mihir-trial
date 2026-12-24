// src/modules/machine-tracker/mtPolish.js — Machine Tracker UI polish, batch 1
// (owner 2026-12-15 17:48: "basic problems ... minor animations UI, you do it").
// DISPLAY ONLY: no store, no write, no permission, no stage rule. Tested by
// tests/mtUiPolish1.test.mjs.
//
//  * MT_JOURNEY / journeyIndex — the card stepper shows the whole factory
//    journey Rack → Assembly → Mechanical → Electrical → Trial → Ready. Rack and
//    Assembly are drawn as a lighter "pre-production" segment. The production
//    stages (DISPLAY_STAGES) and every stage rule are unchanged.
//  * jumpToList — after a summary tile tap the list header scrolls into view
//    (smooth, or instant with reduced motion) and flashes once, so the tap
//    never looks dead (the list used to start 1300-1900 px below the tile).
import { DISPLAY_STAGES, DISPLAY_STAGE_COLORS, STAGE_COLORS } from "../../shared/machineStages.js";

export const MT_PRE_STOPS = ["Rack", "Assembly"];
export const MT_JOURNEY = [...MT_PRE_STOPS, ...DISPLAY_STAGES];
export const MT_JOURNEY_TEXT = MT_JOURNEY.join(" → ");
export const MT_JOURNEY_COLORS = { Rack: STAGE_COLORS["BOM Issued"], Assembly: STAGE_COLORS.Assembly, ...DISPLAY_STAGE_COLORS };

// Index of the machine on MT_JOURNEY, from the same display stage the card
// already shows ("BOM Issued" is the rack). -1 for an unknown stage.
export function journeyIndex(dispStage) {
  const s = String(dispStage || "");
  if (s === "BOM Issued" || s === "Rack") return 0;
  return MT_JOURNEY.indexOf(s);
}
export const isPreStop = (idx) => idx >= 0 && idx < MT_PRE_STOPS.length;

const reduced = () => {
  try { return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
};

// Scroll the machine list header (or the Pending Jobs list) into view after
// the click has re-rendered, then flash it once (mtPolish.css .mt-flash).
export function jumpToList(doc = typeof document !== "undefined" ? document : null) {
  if (!doc) return;
  setTimeout(() => {
    try {
      // 2026-12-24 (owner 15:40, MT bugs B fix 3): on the Pending Jobs tab the job board itself is the target —
      // it is drawn above the tiles, so the view header further down was an empty heading.
      const h = doc.querySelector("[data-pending-view]") || doc.querySelector("[data-view-header]") || doc.querySelector("[data-jobs-board]");
      if (!h) return;
      h.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
      h.classList.remove("mt-flash"); void h.offsetWidth; h.classList.add("mt-flash");
      setTimeout(() => { try { h.classList.remove("mt-flash"); } catch { /* ignore */ } }, 900);
    } catch { /* scrolling is a nicety only */ }
  }, 80);
}
