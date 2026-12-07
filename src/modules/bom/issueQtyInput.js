// SHANTAZ ERP — BOM issue quantity box (2026-12-07, stress run E: F5 / F6).
// A negative, a decimal for a "Nos" item or a huge number is refused with an
// inline message under the box (red box + shake, flagField) — it used to become
// 0 silently. Blank still means 0 and the value is still capped at the stock,
// exactly as before.
import { roundQty } from "../../shared/format.js";
import { issueQtyProblem } from "../../shared/qtyRules.js";
import { flagField } from "../pending-jobs/index.js";

export function applyIssueQtyInput(raw, item, setIssueQtys, setIssueQtyErr) {
  const bad = issueQtyProblem(raw, item.unit);
  if (bad) {
    setIssueQtyErr((p) => ({ ...p, [item.code]: bad }));
    try { flagField(`[data-issue-qty="${(typeof CSS !== "undefined" && CSS.escape) ? CSS.escape(item.code) : item.code}"]`); } catch { /* ignore */ }
    return;
  }
  setIssueQtyErr((p) => (p[item.code] ? { ...p, [item.code]: "" } : p));
  setIssueQtys((p) => ({ ...p, [item.code]: Math.min(item.available, Math.max(0, roundQty(parseFloat(raw) || 0))) }));
}
