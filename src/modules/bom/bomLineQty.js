// src/modules/bom/bomLineQty.js — 2026-12-31 (bug hunt C, owner 15:08). A BOM line for an item counted in "Nos"
// takes a whole number per machine (src/shared/qtyRules.js, the same rule Inward / Outward / BOM issue use).
// Returns "" when every line is fine, else one plain English message naming the lines to fix. Pure.
import { isWholeUnit } from "../../shared/qtyRules.js";

export function bomLineWholeProblems(lines = [], findInv = () => undefined) {
  const bad = [];
  for (const l of Array.isArray(lines) ? lines : []) {
    if (!l) continue;
    const inv = findInv(l.code);
    const q = Number(l.qty);
    if (inv && isWholeUnit(inv.unit) && Number.isFinite(q) && q > 0 && !Number.isInteger(q)) bad.push(`${l.code} (${q})`);
  }
  if (!bad.length) return "";
  return `Nos is counted in whole numbers — enter a number without a decimal for ${bad.join(", ")}.`;
}
