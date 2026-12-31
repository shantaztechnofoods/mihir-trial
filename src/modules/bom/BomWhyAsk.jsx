// SHANTAZ ERP — "Why is this part not issued?" (owner 2026-12-31 17:04). Shown by BOMDrawer's doIssue before any
// stock moves when a short or unticked line has no reason yet (bomWhy.js). Each line: Not in stock / Ordered /
// Wrong part / Other (+ words). "Go back" closes it; "Save reasons and issue" stores the reasons in the drawer's
// ref (ask.ref) and runs the drawer's doIssue (ask.run) again, unchanged. Loaded on demand (bomWhyLazy.jsx) so the BOM chunk stays inside its size budget; the reason
// rules (bomWhy.js) live only in this chunk. onDone gets code → text to add after the old automatic remark.
import React, { useMemo, useState } from "react";
import { BOM_WHY, bomWhyDone, bomWhyMissing, bomWhyText } from "./bomWhy.js";

export function BomWhyAsk({ ask, issuing }) {
  const onClose = () => ask.close(null);
  const onDone = (texts) => { ask.ref.current = { ...ask.ref.current, ...texts }; ask.close(null); ask.run(ask.dest, { durationConfirmed: true, slot: ask.slot, zeroConfirmed: ask.zeroConfirmed }); };
  const lines = useMemo(() => (ask ? bomWhyMissing({ ...ask, have: ask.ref.current }) : []), [ask]);
  const [why, setWhy] = useState({});
  if (!ask) return null;
  const set = (code, patch) => setWhy((prev) => ({ ...prev, [code]: { ...(prev[code] || {}), ...patch } }));
  const ready = lines.length > 0 && lines.every((l) => bomWhyDone(why[l.code]));
  return (
    <div className="modal-backdrop fixed inset-0 z-[95] flex items-center justify-center p-4"
         style={{ zIndex: 95, background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)" }}
         onClick={(e) => e.target === e.currentTarget && !issuing && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Why are these parts not issued" data-bom-why
           className="w-full max-w-lg rounded-2xl p-5 space-y-3 overflow-y-auto"
           style={{ maxHeight: "90vh", background: "var(--surface-elevated)", border: "1px solid rgba(180,83,9,0.45)", boxShadow: "0 40px 80px rgba(17,24,39,0.22)" }}>
        <div className="text-sm font-black" style={{ color: "#b45309" }}>
          {lines.length === 1 ? "1 part is not issued — why?" : `${lines.length} parts are not issued — why?`}
        </div>
        <div className="text-[12px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
          Each one becomes a pending job for Stores on this machine. The department that gets the machine reads your reason.
        </div>
        {lines.map((l) => {
          const w = why[l.code] || {};
          return (
            <div key={l.code} data-bom-why-line={l.code} className="rounded-xl p-3 space-y-2" style={{ border: "1px solid rgba(148,163,184,0.45)" }}>
              <div className="text-[13px] font-bold" style={{ color: "var(--text)" }}>
                {l.name} × {l.qty} <span className="text-[12px] font-semibold" style={{ color: "var(--text-muted)" }}>· {l.kind === "short" ? "short in store" : "not selected"}</span>
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Reason for ${l.name}`}>
                {BOM_WHY.map((r) => (
                  <button key={r} type="button" data-bom-why-pick={r} aria-pressed={w.reason === r} disabled={issuing}
                          onClick={() => set(l.code, { reason: r })}
                          className="text-[12px] font-bold px-3 rounded-lg"
                          style={{ minHeight: 44, border: `1.5px solid ${w.reason === r ? "#b45309" : "rgba(148,163,184,0.6)"}`, background: w.reason === r ? "rgba(180,83,9,0.12)" : "transparent", color: "var(--text)" }}>
                    {r}
                  </button>
                ))}
              </div>
              {w.reason && (
                <input value={w.text || ""} disabled={issuing} data-bom-why-text
                       aria-label={w.reason === "Other" ? `What happened to ${l.name}` : `Note for ${l.name} (optional)`}
                       placeholder={w.reason === "Other" ? "Say what happened (needed)" : "Note (optional) — e.g. PO number, date"}
                       onChange={(e) => set(l.code, { text: e.target.value })}
                       className="w-full rounded-lg px-3 text-[13px] outline-none"
                       style={{ minHeight: 44, background: "var(--surface-elevated)", border: `1px solid ${w.reason === "Other" && !bomWhyDone(w) ? "rgba(239,68,68,0.55)" : "rgba(148,163,184,0.6)"}`, color: "var(--text)" }} />
              )}
            </div>
          );
        })}
        <div className="flex justify-end gap-2 pt-1 flex-wrap">
          <button type="button" onClick={onClose} disabled={issuing}
                  className="text-[12px] font-bold px-4 rounded-lg border border-slate-200 disabled:opacity-50" style={{ minHeight: 44 }}>Go back</button>
          <button type="button" data-bom-why-save onClick={() => onDone(Object.fromEntries(lines.map((l) => [l.code, bomWhyText(why[l.code])])))} disabled={issuing || !ready}
                  className="text-[12px] font-black px-4 rounded-lg text-white disabled:opacity-50" style={{ minHeight: 44, background: "#b45309" }}>
            {issuing ? "Issuing…" : "Save reasons and issue"}
          </button>
        </div>
      </div>
    </div>
  );
}
