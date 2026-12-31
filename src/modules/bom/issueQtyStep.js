// src/modules/bom/issueQtyStep.js — 2026-12-31 (owner 09:46, mobile-friendly operators). Pure maths of the
// phone - / + buttons beside a BOM issue line's Issue box: one step of 1, never below 0, never above the stock
// on hand (also for a decimal unit: 2.5 Meter in stock, box at 2 -> + gives 2.5, not 3). A whole-number unit
// ("Nos") only ever steps to whole numbers: the stock cap is floored (4.5 Nos -> 4) and a stray decimal is
// rounded onto the next whole number in the step's direction. The result still goes through
// applyIssueQtyInput, the same path as typing, so its checks and messages apply. UI only.
import { roundQty } from "../../shared/format.js";
import { isWholeUnit } from "../../shared/qtyRules.js";

const capOf = (available, unit) => { const a = Math.max(0, Number(available) || 0); return isWholeUnit(unit) ? Math.floor(a) : a; };

export function stepIssueQty(cur, dir, available, unit = "") {
  const c = Number(cur) || 0;
  const cap = capOf(available, unit);
  let next = c + (dir < 0 ? -1 : 1);
  if (isWholeUnit(unit)) next = dir < 0 ? Math.ceil(c) - 1 : Math.floor(c) + 1;
  return roundQty(Math.min(cap, Math.max(0, next)));
}

export function canStepIssueQty(cur, dir, available, on = true, unit = "") {
  if (!on) return false;
  const c = Number(cur) || 0;
  return dir < 0 ? c > 0 : c < capOf(available, unit);
}
