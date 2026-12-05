// Item Master — "Price changes" sheet (owner, 2026-12-05). Read-only report:
// every item whose purchase rate changed in the chosen period, biggest rise
// first. Tapping a row opens that item's detail (with its Price history).
// Opened from the Item Master header; the button is gated by canDo in
// InventoryPage. Nothing here writes data.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { X, ChevronRight, LineChart } from "lucide-react";
import { topPriceMoves, periodRange, shortDate, inr } from "../../utils/priceHistory.js";
import { Sparkline } from "../../shared/components/PriceHistory.jsx";
import { useDialogFocus } from "../../shared/ui/useDialogFocus.js";

const PERIODS = [["thisMonth", "This month", "इस महीने"], ["lastMonth", "Last month", "पिछले महीने"], ["last90", "Last 90 days", "90 दिन"]];
const pctTxt = (p) => `${p > 0 ? "+" : ""}${Math.abs(p) >= 10 ? Math.round(p) : p.toFixed(1)}%`;

function Change({ m }) {
  const up = m.diff > 0;
  return (
    <span className={`ph-delta ${up ? "ph-up" : "ph-down"}`}>
      <span className="ph-num ph-amt">{up ? "↑" : "↓"} {inr(Math.abs(m.diff))}</span>
      <span className="ph-word">{up ? "महँगा" : "सस्ता"}</span>
      <span className="ph-pct ph-num">{pctTxt(m.pct)}</span>
    </span>
  );
}

export function PriceChangesSheet({ pos = [], onClose, onOpenItem }) {
  const [period, setPeriod] = useState("thisMonth");
  const ref = useRef(null);
  useDialogFocus(ref);
  useEffect(() => {
    const h = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  const range = useMemo(() => periodRange(period), [period]);
  const rows = useMemo(() => topPriceMoves(pos, { from: range.from, to: range.to }), [pos, range]);
  const ups = rows.filter((m) => m.diff > 0).length;

  return (
    <div className="modal-backdrop ph-sheet-backdrop fixed inset-0 z-[55] flex items-center justify-center p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ph-sheet ph-moves" role="dialog" aria-modal="true" aria-labelledby="ph-sheet-title" ref={ref} data-price-changes>
        <div className="ph-sheet-head">
          <div className="min-w-0">
            <div id="ph-sheet-title" className="ph-sheet-title"><LineChart size={18} aria-hidden />Price changes · रेट में बदलाव</div>
            <div className="ph-sheet-sub">
              {range.label} · {rows.length ? <><b className="ph-up">{ups} महँगे</b> · <b className="ph-down">{rows.length - ups} सस्ते</b> · tap a row for its price history</> : "no rate changed"}
            </div>
          </div>
          <button type="button" className="ph-x" onClick={onClose} aria-label="Close price changes"><X size={18} /></button>
        </div>
        <div className="ph-sort ph-periods" role="group" aria-label="Period">
          {PERIODS.map(([k, en, hi]) => (
            <button key={k} type="button" aria-pressed={period === k} onClick={() => setPeriod(k)}>{en}<span className="ph-hi">{hi}</span></button>
          ))}
        </div>

        <div className="ph-sheet-body">
          {rows.length === 0 ? (
            <div className="ph-panel ph-empty">
              <div className="ph-empty-t">इस समय में किसी रेट में बदलाव नहीं</div>
              <div className="ph-empty-s">No item was bought at a different rate in {range.label.toLowerCase()}. Try “Last 90 days”.</div>
            </div>
          ) : (
            <>
              <div className="ph-table-wrap">
                <table className="ph-table">
                  <thead>
                    <tr><th>Item</th><th>पहले → अब</th><th className="r">बदलाव · Change</th><th>Vendor</th><th>PO</th><th className="r">Trend</th><th aria-hidden /></tr>
                  </thead>
                  <tbody>
                    {rows.map((m) => (
                      <tr key={m.code} className="ph-row" tabIndex={0} role="button" aria-label={`${m.name}: open price history`}
                          onClick={() => onOpenItem(m.code)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpenItem(m.code))}>
                        <td><div className="ph-item-name">{m.name}</div><div className="ph-item-code">{m.code}</div></td>
                        <td className="ph-fromto ph-num">{inr(m.from.rate)}<span className="ph-arrow">→</span><b className="ph-big">{inr(m.to.rate)}</b><span className="ph-unit">/{m.unit}</span></td>
                        <td className="r"><Change m={m} /></td>
                        <td className="ph-vendor-cell">{m.to.vendor}{m.from.vendor !== m.to.vendor && <div className="ph-item-code">पहले {m.from.vendor}</div>}</td>
                        <td className="ph-nowrap"><span className="ph-mono">{m.to.poId}</span> <span className="ph-muted">· {shortDate(m.to.date)}</span><div className="ph-item-code">पहले {m.from.poId} · {shortDate(m.from.date)}</div></td>
                        <td className="r"><Sparkline values={m.points} tone={m.diff > 0 ? "warn" : "ok"} /></td>
                        <td className="r"><ChevronRight size={16} aria-hidden className="ph-chev" /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="ph-moves-cards">
                {rows.map((m) => (
                  <button key={m.code} type="button" className="ph-card" onClick={() => onOpenItem(m.code)} aria-label={`${m.name}: open price history`}>
                    <div className="min-w-0">
                      <div className="ph-item-name">{m.name}</div>
                      <div className="ph-fromto ph-num">{inr(m.from.rate)}<span className="ph-arrow">→</span><b className="ph-big">{inr(m.to.rate)}</b><span className="ph-unit">/{m.unit}</span></div>
                    </div>
                    <div className="ph-card-right"><Change m={m} /><ChevronRight size={16} aria-hidden className="ph-chev" /></div>
                    <div className="ph-card-sub"><span><b>{m.to.vendor}</b></span><span className="ph-mono">{m.to.poId}</span><span>{shortDate(m.to.date)}</span><span>पहले {m.from.poId}</span></div>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
