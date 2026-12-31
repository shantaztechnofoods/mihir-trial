// src/modules/order-pipeline/ReceiveGoodsSheet.jsx — "Receive goods" sheet (owner 5 Dec: "Receive only what
// actually arrived"). Every Mark Received button opens this sheet. One row per PO line: Ordered, a Received
// box (pre-filled with the ordered qty, −/+ buttons, clamped 0..ordered) and a live Short / Full note.
// On a phone each row is a stacked card. Confirm calls onConfirm(receivedQtyPerLine) in line order.
import React, { useEffect, useState } from "react";
import { LeadIcon } from "../../shared/components/LeadIcon.jsx";
import { buildReceiveRows, clampReceived, receiveTotals, shortNote, openLines, hasEarlierReceipt } from "../../utils/poReceive.js";
import { SaveLabel } from "../../shared/ui/primitives.jsx";
import { receiveRowProblems } from "./receiveQtyCheck.js";   // 2026-12-31 (bug hunt C): whole numbers for "Nos"
import { qtyStepFor } from "../../shared/qtyRules.js";

const stepBtn = "w-11 h-11 shrink-0 rounded-xl border border-slate-200 bg-slate-50 text-lg font-black text-slate-700 hover:bg-slate-100 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed";

export function ReceiveGoodsSheet({ po, onConfirm, onClose }) {
  // Owner yes 2026-12-11 (item 2): on a partly received PO ("Receive rest") each line offers only what is still to come.
  const rest  = hasEarlierReceipt(po?.lineItems || []);
  const lines = openLines(po?.lineItems || []);
  // Text per line so the box can be empty while typing; the clamped number is what counts.
  const [vals, setVals] = useState(() => lines.map((li) => String(Number(li.qty) || 0)));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const h = (e) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose, busy]);

  if (!po) return null;
  const rows   = buildReceiveRows(lines, vals.map((v) => (v === "" ? 0 : v)));
  const totals = receiveTotals(rows);
  // A PO whose lines all have 0 ordered can still be closed ("Mark received (no quantities)").
  const noQty   = totals.ordered <= 0;
  const nothing = !noQty && totals.received <= 0;
  const problems = receiveRowProblems(rows);
  const anyProblem = problems.some(Boolean);

  const setVal = (i, v) => setVals((prev) => prev.map((x, j) => (j === i ? v : x)));
  const step = (i, d) => setVal(i, String(clampReceived((Number(vals[i]) || 0) + d, rows[i].ordered)));
  const onBlur = (i) => setVal(i, String(clampReceived(vals[i], rows[i].ordered)));

  const confirm = () => {
    if (busy || nothing || anyProblem) return;
    setBusy(true);
    onConfirm(rows.map((r) => r.received));
  };

  return (
    <div className="modal-backdrop fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-4"
         style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)" }}
         onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="rcv-title"
           className="w-full sm:max-w-2xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl"
           style={{ background: "var(--surface-elevated)", border: "1px solid rgba(34,197,94,0.35)", boxShadow: "0 40px 80px rgba(17,24,39,0.22)", animation: "slideUp 0.25s ease both" }}>
        {/* Header */}
        <div className="px-5 pt-5 pb-3 border-b border-slate-200">
          <div id="rcv-title" className="text-base font-black text-slate-900"><LeadIcon e="📦" />{rest ? "Receive rest" : "Receive goods"}</div>
          <div className="text-xs text-slate-500 mt-0.5">{po.id} · {po.vendor || "—"} · Count what arrived and enter it below.</div>
        </div>

        {/* Column heads (desktop only) */}
        <div className="hidden sm:grid grid-cols-[1fr_90px_190px] gap-3 px-5 pt-3 pb-1 text-[10px] font-bold text-slate-500 uppercase tracking-[0.08em]">
          <div>Item</div><div className="text-right">{rest ? "Still to come" : "Ordered"}</div><div className="text-center">Received</div>
        </div>

        {/* Rows */}
        <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-2 space-y-2">
          {rows.map((r, i) => {
            const note = shortNote(r);
            return (
              <div key={i} className="rounded-xl border border-slate-200 p-3 sm:p-2.5 grid grid-cols-1 sm:grid-cols-[1fr_90px_190px] gap-2 sm:gap-3 sm:items-center">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 break-words">{r.name}</div>
                  <div className="text-[10px] font-mono text-slate-500">{r.code}</div>
                </div>
                <div className="flex sm:block justify-between items-center sm:text-right">
                  <span className="sm:hidden text-[11px] font-bold text-slate-500 uppercase tracking-[0.06em]">{rest ? "Still to come" : "Ordered"}</span>
                  <span className="text-sm font-mono font-semibold text-slate-700">{r.ordered} <span className="text-[11px] text-slate-500">{r.unit}</span></span>
                </div>
                <div>
                  <div className="sm:hidden text-[11px] font-bold text-slate-500 uppercase tracking-[0.06em] mb-1">Received</div>
                  <div className="flex items-center gap-1.5">
                    <button type="button" className={stepBtn} aria-label={`Less ${r.name}`} disabled={busy || r.received <= 0} onClick={() => step(i, -1)}>−</button>
                    <input type="number" inputMode="decimal" min={0} max={r.ordered} step={qtyStepFor(r.unit)} aria-invalid={problems[i] ? true : undefined}
                           aria-label={`Received qty of ${r.name}`}
                           value={vals[i]} disabled={busy}
                           onChange={(e) => setVal(i, e.target.value)} onBlur={() => onBlur(i)}
                           onFocus={(e) => e.target.select()}
                           className="w-full min-w-0 h-11 text-center text-base font-bold font-mono rounded-xl border border-slate-200 bg-white outline-none modal-input" />
                    <button type="button" className={stepBtn} aria-label={`More ${r.name}`} disabled={busy || r.received >= r.ordered} onClick={() => step(i, 1)}>+</button>
                  </div>
                  <div className={`mt-1 text-[11px] font-bold text-center ${note.kind === "short" ? "text-amber-700" : "text-green-700"}`} aria-live="polite">
                    {note.kind === "short" ? <>⚠ {note.text}</> : <>✓ {note.text}</>}
                  </div>
                  {problems[i] && <div data-rcv-qty-err className="mt-1 text-xs font-bold text-center text-red-700" role="alert">{problems[i]}</div>}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-slate-200 space-y-2">
          {totals.anyShort && !nothing && (
            <div className="text-[11px] text-amber-800 rounded-lg px-3 py-2" style={{ background: "rgba(245,158,11,0.10)", border: "1px solid rgba(245,158,11,0.35)" }}>
              Only what arrived is added to stock. The short qty is noted on the PO. The PO stays open, so the rest can be received later with "Receive rest".
            </div>
          )}
          {nothing && <div className="text-[11px] text-red-700">Enter at least one received qty.</div>}
          <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
            <button type="button" onClick={onClose} disabled={busy}
                    className="h-11 px-5 rounded-xl text-sm font-bold text-slate-600 bg-slate-50 border border-slate-200 hover:text-slate-900 transition-all">Cancel</button>
            <button type="button" onClick={confirm} disabled={busy || nothing || anyProblem}
                    className="h-11 px-5 rounded-xl text-sm font-black text-white transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    style={{ background: "#15803d", border: "1px solid rgba(34,197,94,0.5)" }}>
              {/* big-ui: spinner + "Receiving…" while busy (the sheet closes when the receive is booked) */}
              <SaveLabel busy={busy} busyLabel="Receiving…">{noQty ? "Mark received (no quantities)" : `Receive ${totals.received} of ${totals.ordered}`}</SaveLabel>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
