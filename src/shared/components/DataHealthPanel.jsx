// Data health card + sheet (owner approval 5 Dec 2026: "the ERP catches its own
// mistakes"). SHOW-ONLY: lists what utils/dataHealth.js found; it never fixes
// and never blocks. App computes `problems` (memoized) for Super Admin / Admin
// only and passes null to everyone else, so this renders nothing for them.
//   variant "card" — Dashboard card; variant "row" — one line in Settings.
import React, { useEffect, useRef, useState } from "react";
import { healthSummary } from "../../utils/dataHealth.js";
import { useDialogFocus } from "../ui/useDialogFocus.js";

const PAGE_LABEL = { inventory: "Item Master", pipeline: "Order Pipeline", machines: "Machine Tracker" };

function HealthSheet({ problems, onClose, onNavigate, canView }) {
  const ref = useRef(null);
  useDialogFocus(ref);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const canOpen = (id) => typeof onNavigate === "function" && (typeof canView !== "function" || canView(id));
  const open = (id) => { onClose(); onNavigate(id); };
  return (
    <div className="modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
         style={{ background: "rgba(15,23,42,0.45)" }} onClick={onClose}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label="Data health" data-health-sheet
           className="w-full sm:max-w-xl max-h-[85vh] flex flex-col rounded-t-2xl sm:rounded-2xl"
           style={{ background: "var(--surface, #fff)", border: "1px solid var(--border, rgba(15,23,42,0.12))" }}
           onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3" style={{ borderBottom: "1px solid var(--border, rgba(15,23,42,0.08))" }}>
          <div>
            <div className="text-[14px] font-bold" style={{ color: "var(--text-strong)" }}>Data health</div>
            <div className="text-[12px]" style={{ color: "var(--text-dim)" }}>Show-only check of the data on this screen. Nothing is changed or blocked.</div>
          </div>
          <button type="button" onClick={onClose} className="btn-ghost text-[12px] px-3 py-2 rounded-lg min-h-[44px]">Close</button>
        </div>
        <div className="overflow-y-auto px-5 py-3 space-y-3">
          {problems.length === 0 && (
            <div className="text-[13px] py-6 text-center" style={{ color: "var(--text-muted)" }}>All good ✓ — no problems found.</div>
          )}
          {problems.map((p) => (
            <div key={p.id} data-health-problem={p.id} className="rounded-xl p-3"
                 style={{ border: `1px solid ${p.severity === "error" ? "rgba(220,38,38,0.35)" : "rgba(217,119,6,0.35)"}` }}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[13px] font-bold" style={{ color: "var(--text-strong)" }}>{p.title}</div>
                  <div className="text-[12px] font-semibold" style={{ color: p.severity === "error" ? "#b91c1c" : "#b45309" }}>
                    {p.severity === "error" ? "Problem" : "Check"} · {p.count}
                  </div>
                </div>
                {canOpen(p.where) && (
                  <button type="button" onClick={() => open(p.where)} className="btn-ghost text-[12px] px-3 py-2 rounded-lg min-h-[44px] flex-shrink-0">
                    Open {PAGE_LABEL[p.where] || p.where} →
                  </button>
                )}
              </div>
              <ul className="mt-2 space-y-1">
                {p.examples.map((ex, n) => (
                  <li key={`${ex.ref}-${n}`} className="text-[12px] break-words" style={{ color: "var(--text-muted)" }}>• {ex.label}</li>
                ))}
                {p.count > p.examples.length && (
                  <li className="text-[12px]" style={{ color: "var(--text-dim)" }}>and {p.count - p.examples.length} more</li>
                )}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DataHealthPanel({ problems, onNavigate, canView = null, variant = "card" }) {
  const [open, setOpen] = useState(false);
  if (!Array.isArray(problems)) return null;
  const n = problems.length;
  const errors = problems.filter((p) => p.severity === "error").length;
  const tone = n === 0 ? "#15803d" : errors ? "#b91c1c" : "#b45309";
  const summary = healthSummary(problems);
  const button = variant === "row" ? (
    <button type="button" onClick={() => setOpen(true)} data-health-card="row"
            className="mx-6 mt-4 max-w-5xl w-[calc(100%-3rem)] flex items-center justify-between gap-3 px-4 py-3 rounded-xl text-left min-h-[44px]"
            style={{ border: "1px solid var(--border, rgba(15,23,42,0.12))" }}>
      <span className="text-[12px] font-bold" style={{ color: "var(--text-strong)" }}>Data health</span>
      <span className="text-[12px] font-semibold" style={{ color: tone }}>{summary} →</span>
    </button>
  ) : (
    <button type="button" onClick={() => setOpen(true)} data-health-card="card"
            className="section-card w-full flex items-center justify-between gap-3 px-5 py-4 text-left min-h-[44px]">
      <span>
        <span className="block text-[13px] font-bold" style={{ color: "var(--text-strong)" }}>Data health</span>
        <span className="block text-[12px]" style={{ color: "var(--text-dim)" }}>Self-check of stock, POs and machines · show only</span>
      </span>
      <span className="text-[13px] font-bold" style={{ color: tone }}>{summary}</span>
    </button>
  );
  return (
    <>
      {button}
      {open && <HealthSheet problems={problems} onClose={() => setOpen(false)} onNavigate={onNavigate} canView={canView} />}
    </>
  );
}
