// src/modules/bom/IssueQtyStep.jsx — 2026-12-31 (owner 09:46: operators run the ERP from phones, "easy to operate").
// Phone-only - / + button beside a BOM issue line's Issue box (hidden at 768 px+ by outward/bomIssuePhone.css).
// The next value comes from stepIssueQty (0 floor, capped at stock, whole numbers for "Nos") and then goes through the same
// applyIssueQtyInput as typing in the box, so the same checks and messages apply. UI only: no new rule or state.
import { applyIssueQtyInput } from "./issueQtyInput.js";
import { stepIssueQty, canStepIssueQty } from "./issueQtyStep.js";

export function IssueQtyStep({ dir, item, on, setQ, setErr }) {
  return (
    <button type="button" className="bom-step" disabled={!canStepIssueQty(item.issueQty, dir, item.available, on, item.unit)}
            aria-label={`Issue one ${dir < 0 ? "less" : "more"} ${item.name}`}
            onClick={() => applyIssueQtyInput(String(stepIssueQty(item.issueQty, dir, item.available, item.unit)), item, setQ, setErr)}>
      {dir < 0 ? "−" : "+"}
    </button>
  );
}
