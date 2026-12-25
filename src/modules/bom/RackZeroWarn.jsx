// SHANTAZ ERP — "parts set to 0" warning for a rack BOM issue (2026-12-11, owner 11:47, item 8).
// Shown by BOMDrawer's doIssue (rackZeroGate in rackZeroLines.js) before any stock moves. "Go back
// and fix" closes it; "Issue anyway" calls onConfirm, which re-runs doIssue with zeroConfirmed.
import React from "react";
import { LeadIcon } from "../../shared/components/LeadIcon.jsx";
import { rackZeroLineText } from "./rackZeroLines.js";

export function RackZeroWarn({ warn, issuing, onClose, onConfirm }) {
  if (!warn) return null;
  const n = warn.lines.length;
  return (
    <div className="modal-backdrop fk fixed inset-0 z-[90] flex items-center justify-center p-4"
         style={{ background: "rgb(var(--fl-shade, 16 35 28) / .55)", backdropFilter: "none" }}
         onClick={(e) => e.target === e.currentTarget && !issuing && onClose()}>
      <div role="alertdialog" aria-label="Parts set to 0" aria-describedby="bom-zero-warn-text" data-rack-zero-warn
           className="w-full max-w-md rounded-2xl p-6 space-y-3"
           style={{ background: "var(--surface-elevated)", border: "1px solid color-mix(in srgb, var(--fl-amber, #FFB31A) 59%, transparent)", boxShadow: "0 40px 80px rgb(var(--fl-shade, 16 35 28) / 0.22)" }}>
        <div className="text-sm font-black" style={{ color: "var(--fl-warn, #8A5A00)" }}><LeadIcon e="⚠" />{n === 1 ? "1 part is set to 0" : `${n} parts are set to 0`}</div>
        <div id="bom-zero-warn-text" className="text-[12px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
          {n === 1 ? "This part is" : "These parts are"} on the shelf but will NOT be issued to the rack. Each becomes a pending job for Stores on this machine.
        </div>
        <ul className="text-[12px] font-semibold space-y-1" style={{ color: "var(--text)" }}>
          {warn.lines.map((l) => <li key={l.code} data-zero-line={l.code}>• {rackZeroLineText(l)}</li>)}
        </ul>
        <div className="flex justify-end gap-2 pt-1 flex-wrap">
          <button onClick={onClose} disabled={issuing} autoFocus
                  className="text-xs font-bold px-4 py-2.5 rounded-lg border border-slate-200 disabled:opacity-50">Go back and fix</button>
          <button data-zero-confirm onClick={onConfirm} disabled={issuing}
                  className="text-xs font-black px-4 py-2.5 rounded-lg text-white disabled:opacity-50" style={{ background: "var(--fl-amber, #FFB31A)" }}>
            {issuing ? "Issuing…" : "Issue anyway"}
          </button>
        </div>
      </div>
    </div>
  );
}
