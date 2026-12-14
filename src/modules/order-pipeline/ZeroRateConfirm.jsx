// src/modules/order-pipeline/ZeroRateConfirm.jsx — in-page "rate ₹0" question shown by the PO
// wizard before Save Draft / Submit for Approval when a line has rate ₹0 or blank
// (owner 2026-12-11 10:36). Never window.confirm (the app may block it).
// "Go back and fix" is focused first and is what Esc / tapping outside does; "Save with ₹0"
// saves exactly as before. UI only: no data, no handlers of its own.
import React, { useEffect, useRef } from "react";
import { useDialogFocus } from "../../shared/ui/useDialogFocus.js";
import { zeroRateMessage, ZERO_RATE_FIX_LABEL, ZERO_RATE_SAVE_LABEL, ZERO_RATE_FIX_HINT } from "./poZeroRate.js";

export function ZeroRateConfirm({ lines, onFix, onSaveAnyway }) {
  const ref = useRef(null);
  useDialogFocus(ref);
  // Esc = go back and fix. Capture phase on window so the PO popup's own Esc (close) never fires under it.
  useEffect(() => {
    const h = (e) => { if (e.key === "Escape") { e.stopImmediatePropagation(); e.preventDefault(); onFix(); } };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [onFix]);
  const msg = zeroRateMessage(lines);
  return (
    <div className="modal-backdrop fixed inset-0 z-[300] flex items-center justify-center p-4" data-zero-rate-confirm=""
         style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(8px)" }}
         onClick={(e) => e.target === e.currentTarget && onFix()}>
      <div ref={ref} role="alertdialog" aria-modal="true" aria-labelledby="zero-rate-title" aria-describedby="zero-rate-msg"
           className="w-full max-w-sm rounded-2xl p-6 space-y-3"
           style={{ background: "var(--surface-elevated)", border: "1px solid rgba(180,83,9,0.35)", boxShadow: "0 40px 80px rgba(17,24,39,0.22)" }}>
        <div id="zero-rate-title" className="text-sm font-black" style={{ color: "var(--text-strong)" }}>Rate is ₹0</div>
        <div id="zero-rate-msg" className="text-[13px] leading-relaxed" style={{ color: "var(--text)" }}>{msg}</div>
        <div data-zero-rate-hint="" className="text-[12px] leading-relaxed" style={{ color: "var(--text-muted, #475569)" }}>{ZERO_RATE_FIX_HINT}</div>
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" data-zero-rate-fix="" onClick={onFix}
                  className="text-xs font-bold px-4 py-2.5 rounded-lg border border-slate-200" style={{ minHeight: 44 }}>
            {ZERO_RATE_FIX_LABEL}
          </button>
          <button type="button" data-zero-rate-save="" onClick={onSaveAnyway}
                  className="text-xs font-bold px-4 py-2.5 rounded-lg text-white" style={{ background: "#b45309", minHeight: 44 }}>
            {ZERO_RATE_SAVE_LABEL}
          </button>
        </div>
      </div>
    </div>
  );
}
