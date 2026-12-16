// src/modules/analytics/chartColors.js — display-only colours for the Analytics charts.
// No React, so tests/dashboardPolish.test.mjs can run it in node.
//
// 2026-12-16 (premium-polish #3) — "Spend by Category" gave Electrical, Mechanical and R&D a colour
// and EVERY other category the same grey, so Sheet Metal, Hardware, Packaging … drew as identical
// grey slices with identical grey legend squares. Now every category has its own colour:
//  * the three known categories keep their hue (Mechanical brand blue, Electrical amber, R&D violet —
//    the old light violet #a78bfa was 2.7:1 on white, below the 3:1 a chart mark needs);
//  * any other category takes the next free slot of one fixed order, by NAME (alphabetical), never by
//    spend rank, so a category keeps its colour when the spend order changes;
//  * "Other" (the bucket for lines with no category) stays neutral grey on purpose.
// The order was checked with the dataviz palette validator (lightness band, chroma floor, colour-blind
// separation and normal-vision floor on adjacent slots, contrast vs surface): all pass on white; on the
// dark card (#18242b) two slots sit below 3:1, so the legend under the chart always shows each
// category's name and % in text (never colour alone).
export const CATEGORY_PALETTE = ["#2E50D6", "#D97706", "#7c3aed", "#0284c7", "#db2777", "#65a30d", "#c2410c", "#0d9488"];
export const CATEGORY_FIXED = { Mechanical: 0, Electrical: 1, "R&D": 2 };
export const OTHER_COLOR = "#6b7280";

// names → { [name]: "#hex" }. Pure; the same set of names always gives the same colours.
// More categories than slots: the extras fall back to the neutral grey (legend still names each one).
export function categoryColors(names) {
  const list = [...new Set((Array.isArray(names) ? names : []).filter((n) => n != null && n !== "").map(String))];
  const out = {};
  const used = new Set();
  for (const n of list) {
    if (n === "Other") { out[n] = OTHER_COLOR; continue; }
    if (n in CATEGORY_FIXED) { out[n] = CATEGORY_PALETTE[CATEGORY_FIXED[n]]; used.add(CATEGORY_FIXED[n]); }
  }
  const free = CATEGORY_PALETTE.map((_, i) => i).filter((i) => !used.has(i) && !Object.values(CATEGORY_FIXED).includes(i));
  const rest = list.filter((n) => !(n in out)).sort((a, b) => a.localeCompare(b));
  rest.forEach((n, k) => { out[n] = k < free.length ? CATEGORY_PALETTE[free[k]] : OTHER_COLOR; });
  return out;
}
