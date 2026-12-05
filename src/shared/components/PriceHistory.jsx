// Price history UI — read-only views over src/utils/priceHistory.js.
//   <Sparkline>          tiny last-N rate line
//   <RateHint>           inline "Last ₹10 · PO-48 · 12 Nov · Vendor  ↑ ₹5 (+50%)" under a rate box (never blocks)
//   <RateDeltaChip>      compact ↑/↓ chip for a PO line already added
//   <PriceHistoryPanel>  step chart + min/avg/max/last + cheapest vendor + table
// Nothing here writes data.
import React, { useMemo, useRef, useState, useLayoutEffect } from "react";
import { Minus, History, ChevronDown, Award } from "lucide-react";
import { compareRate, priceStats, shortDate, longDate, inr } from "../../utils/priceHistory.js";
import "./priceHistory.css";

const pctTxt = (p) => `${p > 0 ? "+" : ""}${Math.abs(p) >= 10 ? Math.round(p) : p.toFixed(1)}%`;

export function Sparkline({ values = [], width = 64, height = 20, tone = "pri", label }) {
  const v = values.slice(-5);
  if (v.length < 2) return null;
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1, pad = 2.5;
  const x = (i) => pad + (i * (width - pad * 2)) / (v.length - 1);
  const y = (n) => height - pad - ((n - lo) / span) * (height - pad * 2);
  const d = v.map((n, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(n).toFixed(1)}`).join(" ");
  return (
    <svg className={`ph-spark ph-tone-${tone}`} width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img"
         aria-label={label || `Last ${v.length} rates: ${v.map((n) => inr(n)).join(", ")}`}>
      <path d={d} fill="none" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      {v.map((n, i) => <circle key={i} cx={x(i)} cy={y(n)} r={i === v.length - 1 ? 2.4 : 1.4} />)}
    </svg>
  );
}

// Plain words for the shop floor: "↑ ₹5 costlier (+50%)" / "↓ ₹2 cheaper (−13%)".
function Delta({ cmp, compact = false }) {
  if (!cmp) return null;
  if (cmp.dir === "same") return <span className="ph-delta ph-same"><Minus size={14} aria-hidden /><span>Same as last time</span></span>;
  const up = cmp.dir === "up";
  return (
    <span className={`ph-delta ${up ? "ph-up" : "ph-down"} ${compact ? "ph-delta-sm" : ""}`}>
      <span className="ph-num ph-amt">{up ? "↑" : "↓"} {inr(Math.abs(cmp.diff))}</span>
      <span className="ph-word">{up ? "costlier" : "cheaper"}</span>
      <span className="ph-pct ph-num">({pctTxt(cmp.pct)})</span>
    </span>
  );
}

// Hint shown under the PO rate box. `history` = buildPriceHistory(...) for the picked item.
export function RateHint({ history = [], rate, unit, open = false, onToggle }) {
  const cmp = compareRate(rate, history);
  const last = history[history.length - 1];
  if (!last) {
    return <div className="ph-hint ph-hint-empty" role="status"><History size={13} aria-hidden />First time buying this item. No old rate yet.</div>;
  }
  const tone = cmp?.dir === "up" ? "warn" : cmp?.dir === "down" ? "ok" : "pri";
  return (
    <div className={`ph-hint ph-hint-${tone}`} role="status" aria-live="polite">
      <span className="ph-last">
        <History size={13} aria-hidden />
        <span>Last time <b className="ph-num ph-big">{inr(last.rate)}</b>{unit ? <span className="ph-unit">/{unit}</span> : null}</span>
        <span className="ph-sep" aria-hidden>·</span><span className="ph-mono">{last.poId}</span>
        <span className="ph-sep" aria-hidden>·</span><span>{shortDate(last.date)}</span>
        <span className="ph-sep" aria-hidden>·</span><span className="ph-vendor">{last.vendor}</span>
      </span>
      <Delta cmp={cmp} />
      {history.length >= 2 && (
        <button type="button" className="ph-spark-btn" onClick={onToggle} aria-expanded={open}
                aria-label={`${open ? "Hide" : "Show"} price history (${history.length} purchases)`}>
          <Sparkline values={history.map((h) => h.rate)} tone={tone} />
          <ChevronDown size={13} aria-hidden className={open ? "ph-rot" : ""} />
        </button>
      )}
    </div>
  );
}

export function RateDeltaChip({ history = [], rate, upOnly = false }) {
  const cmp = compareRate(rate, history);
  if (!cmp || cmp.dir === "same" || (upOnly && cmp.dir !== "up")) return null;
  return <div className="ph-chip-row" title={`Last ${inr(cmp.last.rate)} · ${cmp.last.poId} · ${shortDate(cmp.last.date)} · ${cmp.last.vendor}`}><Delta cmp={cmp} compact /></div>;
}

// Step chart: the rate holds until the next PO changes it.
function useWidth(fallback = 640) {
  const ref = useRef(null); const [w, setW] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const set = () => setW(Math.max(240, Math.round(el.clientWidth)));
    set();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(set); ro.observe(el); return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function StepChart({ history, unit, height = 168, draft, W = 640 }) {
  const pts = draft ? [...history, draft] : history;
  const H = height, L = 46, R = 36, T = 20, B = 26, IN = 18;
  const rates = pts.map((p) => p.rate);
  let lo = Math.min(...rates), hi = Math.max(...rates);
  if (lo === hi) { lo = lo * 0.9; hi = hi * 1.1 || 1; }
  const padv = (hi - lo) * 0.18; lo = Math.max(0, lo - padv); hi += padv;
  const x = (i) => L + IN + (pts.length === 1 ? (W - L - R - IN) / 2 : (i * (W - L - R - IN)) / (pts.length - 1));
  const y = (n) => T + (1 - (n - lo) / (hi - lo)) * (H - T - B);
  let d = "";
  pts.forEach((p, i) => { d += i ? ` H${x(i).toFixed(1)} V${y(p.rate).toFixed(1)}` : `M${x(0).toFixed(1)},${y(p.rate).toFixed(1)}`; });
  const ticks = [lo + (hi - lo) * 0.15, (lo + hi) / 2, hi - (hi - lo) * 0.15];
  const histN = history.length;
  return (
    <svg className="ph-chart" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img"
         aria-label={`Rate per ${unit || "unit"} over ${histN} purchases: ${history.map((h) => `${shortDate(h.date)} ${inr(h.rate)}`).join(", ")}`}>
      {ticks.map((t, i) => (
        <g key={i}>
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="ph-grid" />
          <text x={L - 8} y={y(t) + 3.5} textAnchor="end" className="ph-axis">{inr(Math.round(t))}</text>
        </g>
      ))}
      <path d={d} className="ph-line" fill="none" vectorEffect="non-scaling-stroke" />
      {pts.map((p, i) => {
        const isDraft = draft && i === pts.length - 1;
        const prev = pts[i - 1];
        const tone = !prev ? "" : p.rate > prev.rate ? "up" : p.rate < prev.rate ? "down" : "";
        return (
          <g key={i} className={`ph-pt ${tone ? "ph-pt-" + tone : ""} ${isDraft ? "ph-pt-draft" : ""}`}>
            <circle cx={x(i)} cy={y(p.rate)} r={isDraft ? 5 : 4} vectorEffect="non-scaling-stroke" />
            <text x={x(i)} y={y(p.rate) - 9} textAnchor="middle" className="ph-val">{inr(p.rate)}</text>
            {(pts.length <= Math.floor((W - L) / 52) || i % 2 === (pts.length - 1) % 2) &&
              <text x={x(i)} y={H - 8} textAnchor="middle" className="ph-axis">{isDraft ? "This PO" : shortDate(p.date)}</text>}
          </g>
        );
      })}
    </svg>
  );
}

// Change vs the purchase before: "↑ ₹5 costlier" over "(+50%)", so the cell stays narrow.
function ChangeCell({ h }) {
  if (h.pct == null) return <span className="ph-muted">First</span>;
  if (h.change === 0) return <span className="ph-muted">Same</span>;
  const up = h.change > 0;
  return (
    <span className={`ph-chg ${up ? "ph-up" : "ph-down"}`}>
      <span className="ph-chg-main"><span className="ph-num">{up ? "↑" : "↓"} {inr(Math.abs(h.change))}</span> {up ? "costlier" : "cheaper"}</span>
      <span className="ph-pct ph-num">({pctTxt(h.pct)})</span>
    </span>
  );
}

export function PriceHistoryPanel({ history = [], unit = "", compact = false, draftRate = null, onOpenPO }) {
  const stats = useMemo(() => priceStats(history), [history]);
  const [wrapRef, chartW] = useWidth();
  if (!stats) {
    return (
      <div className="ph-panel ph-empty">
        <History size={20} aria-hidden />
        <div className="ph-empty-t">No purchase price yet</div>
        <div className="ph-empty-s">The rate history fills in from this item's first purchase order.</div>
      </div>
    );
  }
  const draft = draftRate > 0 ? { rate: Number(draftRate), poId: "This PO" } : null;
  const rows = [...history].reverse();
  const poRef = (h) => (
    <>
      {onOpenPO ? <button type="button" className="ph-link" onClick={() => onOpenPO(h.poId)}>{h.poId}</button> : <span className="ph-mono">{h.poId}</span>}
      {h.unconfirmed && <span className="ph-tag">{h.status}</span>}
    </>
  );
  const shown = compact ? rows.slice(0, 5) : rows;
  const tiles = [
    ["Lowest", inr(stats.min), "ok"],
    ["Average", inr(Math.round(stats.avg * 100) / 100), ""],
    ["Highest", inr(stats.max), "warn"],
    ["Total bought", `${stats.totalQty.toLocaleString("en-IN")}`, "", ` ${unit}`],
  ];
  return (
    <div className={`ph-panel ${compact ? "ph-compact" : ""}`}>
      <div className="ph-lines">
        <div className="ph-line1">
          <History size={16} aria-hidden />
          <span className="ph-lk">Last time</span>
          <b className="ph-num ph-big">{inr(stats.last.rate)}</b>{unit && <span className="ph-unit">/{unit}</span>}
          <span className="ph-ld">{stats.last.vendor} · <span className="ph-mono">{stats.last.poId}</span> · {longDate(stats.last.date)}</span>
        </div>
        {stats.cheapest && (
          <div className="ph-line1 ph-line-best">
            <Award size={16} aria-hidden />
            <span className="ph-lk">Cheapest</span>
            <b className="ph-num ph-big">{inr(stats.cheapest.last)}</b>{unit && <span className="ph-unit">/{unit}</span>}
            <span className="ph-ld"><b>{stats.cheapest.vendor}</b>{stats.vendors.length > 1 ? ` · others: ${stats.vendors.slice(1).map((v) => `${v.vendor} ${inr(v.last)}`).join(", ")}` : " · only vendor so far"}</span>
          </div>
        )}
      </div>
      <div className="ph-tiles">
        {tiles.map(([k, v, t, suf]) => (
          <div key={k} className={`ph-tile ${t ? "ph-tile-" + t : ""}`}>
            <div className="ph-tile-k">{k}</div>
            <div className="ph-tile-v ph-num">{v}{unit && <span className="ph-unit">{suf ?? `/${unit}`}</span>}</div>
          </div>
        ))}
      </div>
      <div className="ph-chart-wrap" ref={wrapRef}><StepChart history={history} unit={unit} draft={draft} height={compact ? 150 : 190} W={chartW} /></div>
      {/* Desktop: 5 compact columns that fit the item modal without sideways scroll. */}
      <div className="ph-table-wrap ph-hist-table">
        <table className="ph-table ph-table-fit">
          <thead>
            <tr><th>Date · PO</th><th>Vendor</th><th className="r">Qty</th><th className="r">Rate</th><th className="r">Change</th></tr>
          </thead>
          <tbody>
            {shown.map((h, i) => (
              <tr key={`${h.poId}-${i}`}>
                <td>
                  <div className="ph-nowrap">{longDate(h.date)}</div>
                  <div className="ph-sub">{poRef(h)}</div>
                </td>
                <td className="ph-vendor-cell">{h.vendor}</td>
                <td className="r ph-num ph-nowrap">{h.qty.toLocaleString("en-IN")} <span className="ph-unit">{h.unit || unit}</span></td>
                <td className="r ph-num"><b>{inr(h.rate)}</b></td>
                <td className="r"><ChangeCell h={h} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Phone: one card per purchase, newest first. */}
      <ul className="ph-hist-cards" aria-label="Purchases, newest first">
        {shown.map((h, i) => (
          <li key={`${h.poId}-${i}`} className="ph-hcard">
            <div className="ph-hcard-top">
              <b className="ph-num ph-big">{inr(h.rate)}</b><span className="ph-unit">/{h.unit || unit}</span>
              <span className="ph-hcard-chg"><ChangeCell h={h} /></span>
            </div>
            <div className="ph-hcard-sub">
              <span className="ph-vendor">{h.vendor}</span>
              <span>{h.qty.toLocaleString("en-IN")} {h.unit || unit}</span>
            </div>
            <div className="ph-hcard-sub"><span>{longDate(h.date)}</span><span>{poRef(h)}</span></div>
          </li>
        ))}
      </ul>
      {compact && rows.length > shown.length && <div className="ph-more">Showing last {shown.length} of {rows.length} purchases · full history in Item Master</div>}
    </div>
  );
}
