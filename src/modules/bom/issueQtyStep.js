// src/modules/bom/issueQtyStep.js — 2026-12-31 (owner 09:46, mobile-friendly operators). Pure maths of the
// phone - / + buttons beside a BOM issue line's Issue box: one step of 1, never below 0, never above the stock
// on hand (also for a decimal unit: 2.5 Meter in stock, box at 2 -> + gives 2.5, not 3). The result still goes
// through applyIssueQtyInput, the same path as typing, so its checks and messages apply. UI only.
import { roundQty } from "../../shared/format.js";

export function stepIssueQty(cur, dir, available) {
  const c = Number(cur) || 0;
  const cap = Math.max(0, Number(available) || 0);
  return roundQty(Math.min(cap, Math.max(0, c + (dir < 0 ? -1 : 1))));
}

export function canStepIssueQty(cur, dir, available, on = true) {
  if (!on) return false;
  const c = Number(cur) || 0;
  return dir < 0 ? c > 0 : c < (Number(available) || 0);
}
