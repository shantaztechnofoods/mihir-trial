// src/modules/order-pipeline/LowStockDraftsSheet.jsx — preview + confirm for "Create draft POs for low stock"
// (IDEA-1, 2026-12-11). UI only: it shows the plan from lowStockDrafts.js (vendor → items, suggested qty) and
// calls onConfirm(selectedGroups); the page creates the drafts through the existing PO-create path.
// Drafts only — nothing is sent to a vendor and nothing is approved here. Items without a vendor are listed
// as "Unassigned" and are never created. A ₹0 rate asks in-page first (same words as the PO wizard).
import React, { useEffect, useRef, useState } from "react";
import { useDialogFocus } from "../../shared/ui/useDialogFocus.js";
import { zeroRateMessage, ZERO_RATE_FIX_LABEL, ZERO_RATE_SAVE_LABEL } from "./poZeroRate.js";
import {
  LOW_STOCK_DRAFTS_TITLE, LOW_STOCK_DRAFTS_CONFIRM, LOW_STOCK_DRAFTS_UNASSIGNED,
  groupSubtotal, zeroRateDraftLines,
} from "./lowStockDrafts.js";

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;
const keyOf = (g) => String(g.vendor.id ?? g.vendor.name);

export function LowStockDraftsSheet({ plan, busy = false, result = null, onConfirm, onClose }) {
  const ref = useRef(null);
  useDialogFocus(ref, { initial: "dialog" });
  const { groups = [], unassigned = [], nothingToOrder = [] } = plan || {};
  const [picked, setPicked] = useState(() => new Set(groups.map(keyOf)));
  const [zeroAsk, setZeroAsk] = useState(false);

  useEffect(() => {
    const h = (e) => {
      if (e.key !== "Escape" || busy) return;
      e.preventDefault();
      if (zeroAsk) setZeroAsk(false); else onClose();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [busy, zeroAsk, onClose]);

  const selected = groups.filter((g) => picked.has(keyOf(g)));
  const zeroLines = selected.flatMap((g) => zeroRateDraftLines(g).map((l) => ({ name: l.item.name, code: l.item.code })));
  const toggle = (g) => setPicked((prev) => {
    const next = new Set(prev);
    const k = keyOf(g);
    if (next.has(k)) next.delete(k); else next.add(k);
    return next;
  });
  const confirm = (zeroOk = false) => {
    if (busy || selected.length === 0) return;
    if (!zeroOk && zeroLines.length > 0) { setZeroAsk(true); return; }
    setZeroAsk(false);
    onConfirm(selected);
  };

  const btn = "text-xs font-bold px-4 rounded-lg";
  return (
    <div className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4" data-low-stock-drafts=""
         style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(8px)" }}
         onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="lsd-title"
           className="w-full max-w-xl flex flex-col rounded-2xl overflow-hidden outline-none"
           style={{ maxHeight: "92dvh", background: "var(--surface-elevated)", border: "1px solid rgba(46, 80, 214,0.32)", boxShadow: "0 40px 100px rgba(17,24,39,0.22)" }}>
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 flex-shrink-0">
          <div className="min-w-0">
            <div id="lsd-title" className="text-[15px] font-semibold text-slate-900">{LOW_STOCK_DRAFTS_TITLE}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {groups.length} vendor{groups.length !== 1 ? "s" : ""} · {groups.reduce((s, g) => s + g.items.length, 0)} items · qty = reorder level − stock
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close"
                  className="w-11 h-11 rounded-lg bg-slate-50 text-slate-500 flex items-center justify-center text-sm font-bold flex-shrink-0">✕</button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {result ? (
            <div className="space-y-2" data-lsd-result="" role="status">
              <div className="text-sm font-bold text-slate-900">
                {result.created.length} draft PO{result.created.length !== 1 ? "s" : ""} created
              </div>
              {result.created.length > 0 && (
                <div className="text-[12px] text-slate-600">{result.created.join(", ")} — find them in the PO Approval column. Nothing was sent to vendors.</div>
              )}
              {result.failed.length > 0 && (
                <div className="text-[12px] font-semibold" style={{ color: "#b91c1c" }}>
                  Not saved for: {result.failed.map((f) => f.vendor).join(", ")}. Try again in a moment.
                </div>
              )}
            </div>
          ) : (
            <>
              {groups.length === 0 && (
                <div className="text-[12px] text-slate-600">No low-stock item has a vendor yet. Link a vendor in Item Master, then try again.</div>
              )}
              {groups.map((g) => {
                const k = keyOf(g);
                const on = picked.has(k);
                const id = `lsd-v-${k.replace(/[^A-Za-z0-9_-]/g, "_")}`;
                return (
                  <section key={k} data-lsd-vendor={g.vendor.name} className="rounded-xl border border-slate-200 overflow-hidden">
                    <label htmlFor={id} className="flex items-center gap-3 px-3 py-2.5 cursor-pointer" style={{ minHeight: 44, background: "rgba(46, 80, 214,0.05)" }}>
                      <input id={id} type="checkbox" checked={on} disabled={busy} onChange={() => toggle(g)} className="w-5 h-5 flex-shrink-0" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-[13px] font-semibold text-slate-900 truncate" title={g.vendor.name}>{g.vendor.name}</span>
                        <span className="block text-[11px] text-slate-500">{g.items.length} item{g.items.length !== 1 ? "s" : ""} · {inr(groupSubtotal(g))} before GST</span>
                      </span>
                    </label>
                    <ul className="divide-y divide-slate-200">
                      {g.items.map(({ item, qty, rate }) => (
                        <li key={item.code} data-lsd-item={item.code} className="flex items-center justify-between gap-3 px-3 py-2">
                          <span className="min-w-0">
                            <span className="block text-[12px] text-slate-900 truncate" title={item.name}>{item.name}</span>
                            <span className="block text-[10px] font-mono text-slate-500">{item.code} · stock {item.stock} {item.unit}</span>
                          </span>
                          <span className="text-right flex-shrink-0">
                            <span className="block text-[12px] font-bold text-slate-900 tabular-nums" data-lsd-qty="">{qty} {item.unit}</span>
                            <span className="block text-[10px] tabular-nums" style={{ color: rate > 0 ? "var(--text)" : "#b45309" }}>{rate > 0 ? `@ ${inr(rate)}` : "Rate ₹0"}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
              {unassigned.length > 0 && (
                <section data-lsd-unassigned="" className="rounded-xl border border-slate-200 px-3 py-2.5">
                  <div className="text-[12px] font-semibold text-slate-900">{LOW_STOCK_DRAFTS_UNASSIGNED}</div>
                  <div className="text-[11px] text-slate-500 mb-1">Link a vendor in Item Master to include these.</div>
                  <ul className="text-[11px] text-slate-600 space-y-0.5">
                    {unassigned.map(({ item, qty }) => (
                      <li key={item.code} data-lsd-unassigned-item={item.code}>{item.name} <span className="font-mono text-slate-500">({item.code})</span> · {qty} {item.unit}</li>
                    ))}
                  </ul>
                </section>
              )}
              {nothingToOrder.length > 0 && (
                <div className="text-[11px] text-slate-500">
                  At reorder level, nothing to order: {nothingToOrder.map(({ item }) => item.name).join(", ")}
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 flex-shrink-0 space-y-2" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
          {result ? (
            <div className="flex justify-end">
              <button type="button" onClick={onClose} className={`${btn} text-white`} style={{ background: "#2640B0", minHeight: 44 }}>Done</button>
            </div>
          ) : zeroAsk ? (
            <div role="alert" data-lsd-zero="" className="space-y-2">
              <div className="text-[12px]" style={{ color: "var(--text)" }}>{zeroRateMessage(zeroLines)}</div>
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" onClick={() => setZeroAsk(false)} className={`${btn} border border-slate-200`} style={{ minHeight: 44 }}>{ZERO_RATE_FIX_LABEL}</button>
                <button type="button" onClick={() => confirm(true)} disabled={busy} className={`${btn} text-white`} style={{ background: "#b45309", minHeight: 44 }}>{ZERO_RATE_SAVE_LABEL}</button>
              </div>
            </div>
          ) : (
            <>
              <div className="text-[11px] text-slate-500">Drafts only: nothing is sent to vendors. Each draft still goes through Send for approval.</div>
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" onClick={onClose} disabled={busy} className={`${btn} border border-slate-200`} style={{ minHeight: 44 }}>Cancel</button>
                <button type="button" data-lsd-confirm="" onClick={() => confirm(false)} disabled={busy || selected.length === 0}
                        className={`${btn} text-white disabled:opacity-60`} style={{ background: "#2640B0", minHeight: 44 }}>
                  {busy ? "Please wait…" : `${LOW_STOCK_DRAFTS_CONFIRM} (${selected.length})`}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
