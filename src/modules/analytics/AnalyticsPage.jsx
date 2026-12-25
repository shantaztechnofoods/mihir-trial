// src/modules/analytics/AnalyticsPage.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React from "react";
import { LeadIcon, Glyph } from "../../shared/components/LeadIcon.jsx";
import { ChartSlot } from "../../shared/components/LazyCharts.jsx";
import { countOf, getCurrSymbol } from "../../shared/format.js";
import { SETTINGS_DEFAULTS } from "../../shared/settingsDefaults.js";
import { CustomTooltip, MetricCard, SectionHeader } from "../../shared/ui/primitives.jsx";
import { Topbar } from "../../shared/ui/Topbar.jsx";
import { countedPOs, monthlyPOValueWithGaps, avgPricedPOValue, inventoryValue } from "./poAnalytics.js";
import { categoryColors } from "./chartColors.js";
import "./flow-analytics.css";

// Flow (2026-12-24): one plain line under a chart title saying what the chart answers. Display only.
function ChartNote({ children }) { return <p className="fa-note">{children}</p>; }

export const monthlyPOData = [
  { month: "Nov", value: 280, orders: 12 },
  { month: "Dec", value: 350, orders: 15 },
  { month: "Jan", value: 420, orders: 18 },
  { month: "Feb", value: 310, orders: 13 },
  { month: "Mar", value: 480, orders: 21 },
  { month: "Apr", value: 520, orders: 23 },
];

export const turnoverData = [
  { month: "Nov", rate: 4.2 }, { month: "Dec", rate: 4.8 },
  { month: "Jan", rate: 5.1 }, { month: "Feb", rate: 4.5 },
  { month: "Mar", rate: 5.8 }, { month: "Apr", rate: 6.2 },
];

// No purchase orders yet: the chart draws with no data (no sample months) and
// says why, inside its own SVG, so nothing is layered over the chart box.
function ChartEmptyNote({ width, height }) {
  const cx = (width || 0) / 2, cy = (height || 0) / 2;
  return (
    <g data-chart-empty>
      <text x={cx} y={cy - 4} textAnchor="middle" style={{ fill: "var(--text-strong)", fontSize: 12.5, fontWeight: 600 }}>No purchase orders yet</text>
      <text x={cx} y={cy + 16} textAnchor="middle" style={{ fill: "var(--text-muted)", fontSize: 12 }}>This chart fills in from your first PO</text>
    </g>
  );
}
// Inventory turnover has no data source yet: it never plots sample figures.
function TurnoverEmptyNote({ width, height }) {
  const cx = (width || 0) / 2, cy = (height || 0) / 2;
  return (
    <g data-chart-empty="turnover">
      <text x={cx} y={cy - 4} textAnchor="middle" style={{ fill: "var(--text-strong)", fontSize: 12.5, fontWeight: 600 }}>Not enough data yet</text>
      <text x={cx} y={cy + 16} textAnchor="middle" style={{ fill: "var(--text-muted)", fontSize: 12 }}>Turnover shows once stock movement is tracked over time</text>
    </g>
  );
}

// 2026-12-16 (premium-polish #6) — the PO chart tooltip says the month's money in ₹ (₹31.3K, ₹1.2L)
// and how many POs made it, from the row's own `amount` / `orders` (monthlyPOValue). Display only.
function POValueTooltip({ active, payload, label, fmt }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload || {};
  const orders = Number(row.orders) || 0;
  return (
    <div className="rounded-xl p-3 text-xs" data-po-value-tip=""
         style={{ background: "rgba(255,255,255,0.98)", border: "1px solid var(--border-rim)", boxShadow: "0 12px 36px rgba(17,24,39,0.14)" }}>
      <p className="mb-1 font-semibold text-[12px]" style={{ color: "#64748b" }}>{label}</p>
      <p className="font-bold text-[13px] tabular-nums" style={{ color: "#0f172a" }}>{fmt(Number(row.amount) || 0)}</p>
      <p className="text-[12px] tabular-nums" style={{ color: "#64748b" }}>{countOf(orders, "PO")}</p>
    </div>
  );
}

// ─── ANALYTICS PAGE ───────────────────────────────────────────────────────────

export function AnalyticsPage({ items, pos, vendorList, settings = SETTINGS_DEFAULTS }) {
  // 2026-12-07 (hardening) — null items / settings, a null category list or a null
  // row no longer throw (the page used to go blank). Valid data gives the same figures.
  settings = settings || SETTINGS_DEFAULTS;
  const allItems   = Object.values(items && typeof items === "object" ? items : {}).flat().filter(Boolean);
  const totalItems = allItems.length;

  // Live stock distribution
  const critCount = allItems.filter((i) => i.status === "critical").length;
  const warnCount = allItems.filter((i) => i.status === "warning").length;
  const safeCount = allItems.filter((i) => i.status === "safe").length;
  const stockDist = [
    { name: "Safe",     value: safeCount, color: "#15803d" },
    { name: "Warning",  value: warnCount, color: "#b45309" },
    { name: "Critical", value: critCount, color: "#b91c1c" },
  ];

  // Live PO spend metrics — rejected / cancelled POs are not spend (poAnalytics.js).
  const activePOs = countedPOs(pos);
  const totalSpend = activePOs.reduce((s, p) => s + (Number(p.amount || p.subtotal) || 0), 0);
  // 2026-12-11 — average over priced POs only; Inventory Value says how many items have no rate.
  const avgInfo = avgPricedPOValue(pos);
  const avgPOValue = avgInfo.avg;
  const totalInvValue = allItems.reduce((s, i) => s + (Number(i.stock) || 0) * (Number(i.lastPurchaseRate) || 0), 0);
  const invInfo = inventoryValue(allItems);   // .noRate = in-stock items with no rate (the value above is unchanged)

  // Monthly PO trend — grouped by year-month, oldest first, exact sums rounded once.
  // 2026-12-11 (numbers audit 10 #12) — months with no PO show as a 0 bar, not left out.
  const monthlyPOTrend = monthlyPOValueWithGaps(pos);

  // Spend by category from PO line items
  const catSpend = {};
  activePOs.forEach((p) => (Array.isArray(p.lineItems) ? p.lineItems : []).forEach((li) => {
    if (!li) return;
    const cat = li.category || "Other";
    catSpend[cat] = (catSpend[cat] || 0) + (Number(li.amount) || 0);
  }));
  const catSpendTotal = Object.values(catSpend).reduce((s, v) => s + v, 0) || 1;
  // 2026-12-16 — every category its own colour, fixed by name (chartColors.js); was grey for all but three.
  const catColors = categoryColors(Object.keys(catSpend));
  const spendByCat = Object.entries(catSpend)
    .map(([name, val]) => ({ name, value: Math.round((val / catSpendTotal) * 100), color: catColors[name] }))
    .sort((a, b) => b.value - a.value);

  // Vendor PO counts from live pos
  const vendorCounts = {};
  activePOs.forEach((p) => { const vk = p.vendor || "Unknown vendor"; vendorCounts[vk] = (vendorCounts[vk] || 0) + 1; });
  const vendorPOData = Object.entries(vendorCounts)
    .map(([name, count]) => ({ name: name.length > 14 ? name.slice(0, 13) + "…" : name, count })) // first word only made "Shree A" and "Shree B" both read "Shree"
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  const curr   = getCurrSymbol(settings.currency);
  const fmtVal = (v) => {
    if (v >= 10000000) return `${curr}${(v / 10000000).toFixed(1)}Cr`;
    if (v >= 100000)   return `${curr}${(v / 100000).toFixed(1)}L`;
    if (v >= 1000)     return `${curr}${Number((v / 1000).toFixed(1))}K`;   // residuals 2026-12-11: toFixed(0) showed ₹1,500 as ₹2K (₹4,000 still "₹4K")
    return `${curr}${Math.round(Number(v) || 0).toLocaleString("en-IN")}`;
  };

  return (
    <div className="flex-1 overflow-y-auto fa" id="fa">
      {/* 2026-12-05 — the "All time", "Email Report" and "Download PDF" header
          buttons had no click action (no handler exists), so they are hidden
          until a real feature backs them. A dead button confuses workers. */}
      <Topbar title="Analytics & Reports" subtitle={activePOs.length || totalItems ? `${countOf(activePOs.length, "PO")} · ${countOf(totalItems, "SKU")} tracked` : "No POs or items yet"} />

      <div className="p-6 space-y-6 fa-body">
        <p className="fa-lead fa-rise" style={{ "--n": 0 }}>Where the money goes, and how healthy the stock is. Every figure is live.</p>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 fa-kpis fa-rise" style={{ "--n": 1 }}>
          <MetricCard label="Total PO Spend"  value={fmtVal(totalSpend)}   delta="Live from POs" />
          <MetricCard label="Avg PO Value"    value={fmtVal(avgPOValue)}   delta={`${avgInfo.priced} priced POs${avgInfo.unpriced ? ` · ${avgInfo.unpriced} without price` : ""}`} />
          <MetricCard label="Inventory Value" value={fmtVal(totalInvValue)} delta={invInfo.noRate ? `${invInfo.noRate} item${invInfo.noRate === 1 ? " has" : "s have"} no rate` : "Live stock × rate"} />
          <MetricCard label="Active SKUs"     value={totalItems.toString()} delta={critCount > 0 ? `${critCount} critical` : "All healthy"} />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="section-card p-5 fa-card fa-rise" data-fa-chart="po" style={{ "--n": 2 }}>
            <SectionHeader><LeadIcon e="📊" />PO Value by Month</SectionHeader>
            <ChartNote>How much was ordered in each month.</ChartNote>
            <ChartSlot height={220} drawIn="analytics">{({ ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Customized }) => (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={monthlyPOTrend} maxBarSize={36}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(17,24,39,0.08)" vertical={false} />
                <XAxis dataKey="month" tick={{ fill: "#475569", fontSize: 11 }} />
                {/* 2026-12-16 — ticks in money (₹40K, ₹1.2L), not bare thousands. Display only: the bar is still `value` (₹K). */}
                <YAxis tick={{ fill: "#475569", fontSize: 11 }} width={56} tickFormatter={(v) => fmtVal((Number(v) || 0) * 1000)} />
                <Tooltip content={<POValueTooltip fmt={fmtVal} />} cursor={{ fill: "rgba(46,80,214,0.06)" }} />
                {/* 2026-12-16 — solid accent bars (were 12% tint + outline, read as empty boxes). */}
                <Bar isAnimationActive={false} dataKey="value" name="PO Value (₹K)" fill="#2E50D6" radius={[4, 4, 0, 0]} />
                {activePOs.length === 0 && <Customized component={ChartEmptyNote} />}
              </BarChart>
            </ResponsiveContainer>
            )}</ChartSlot>
          </div>

          <div className="section-card p-5 fa-card fa-rise" data-fa-chart="turnover" style={{ "--n": 3 }}>
            <SectionHeader><LeadIcon e="📈" />Inventory Turnover Rate</SectionHeader>
            <ChartNote>How fast stock is used up and bought again.</ChartNote>
            <ChartSlot height={220} drawIn="analytics">{({ ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Customized }) => (
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={[]}>
                <defs>
                  <linearGradient id="tGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#a78bfa" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#a78bfa" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(17,24,39,0.08)" />
                <XAxis dataKey="month" tick={{ fill: "#475569", fontSize: 11 }} />
                <YAxis hide tick={{ fill: "#475569", fontSize: 11 }} domain={[3.5, 7]} />
                <Tooltip content={<CustomTooltip />} />
                <Area isAnimationActive={false} type="monotone" dataKey="rate" name="Turnover" stroke="#a78bfa" fill="url(#tGrad)" strokeWidth={2} dot={{ fill: "#a78bfa", r: 4 }} />
                <Customized component={TurnoverEmptyNote} />
              </AreaChart>
            </ResponsiveContainer>
            )}</ChartSlot>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="section-card p-5 fa-card fa-rise" data-fa-chart="category" style={{ "--n": 4 }}>
            <SectionHeader><LeadIcon e="🥧" />Spend by Category</SectionHeader>
            <ChartNote>Which kind of material takes the most money.</ChartNote>
            {spendByCat.length > 0 ? (
              <>
                <ChartSlot height={180} drawIn="analytics">{({ ResponsiveContainer, PieChart, Pie, Cell, Tooltip }) => (
                <ResponsiveContainer width="100%" height={180}>
                  <PieChart>
                    <Pie isAnimationActive={false} data={spendByCat} cx="50%" cy="50%" innerRadius={45} outerRadius={70} dataKey="value" stroke="none" paddingAngle={spendByCat.length > 1 ? 2 : 0}>
                      {spendByCat.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                    </Pie>
                    <Tooltip content={<CustomTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                )}</ChartSlot>
                <div className="flex flex-wrap gap-x-3 gap-y-1.5 justify-center mt-2 fa-legend">
                  {spendByCat.map((d) => (
                    <div key={d.name} className="flex items-center gap-1.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
                      <div className="w-2.5 h-2.5 rounded-sm" style={{ background: d.color, "--sq": d.color }} />
                      {d.name} <span className="font-bold tabular-nums" style={{ color: "var(--text-strong)" }}>{d.value}%</span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="h-[200px] flex flex-col items-center justify-center gap-1 text-center fa-empty">
                <div className="empty-glyph-sm" data-tone="muted"><Glyph e="🥧" size={20} /></div>
                <div className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>No PO line item data yet</div>
              </div>
            )}
          </div>

          <div className="section-card p-5 fa-card fa-rise" data-fa-chart="vendors" style={{ "--n": 5 }}>
            <SectionHeader><LeadIcon e="🏭" />Vendor-wise PO Count</SectionHeader>
            <ChartNote>Who gets the most purchase orders.</ChartNote>
            {vendorPOData.length > 0 ? (
              <ChartSlot height={220} drawIn="analytics" horizontal>{({ ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip }) => (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={vendorPOData} layout="vertical" barSize={14}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(17,24,39,0.08)" />
                  <XAxis type="number" tick={{ fill: "#475569", fontSize: 10 }} />
                  <YAxis type="category" dataKey="name" tick={{ fill: "#475569", fontSize: 10 }} width={55} />
                  <Tooltip content={<CustomTooltip />} />
                  <Bar isAnimationActive={false} dataKey="count" name="PO Count" fill="#15803d" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
              )}</ChartSlot>
            ) : (
              <div className="h-[220px] flex flex-col items-center justify-center gap-1 text-center fa-empty">
                <div className="text-2xl" style={{ opacity: 0.45 }}><Glyph e="🏭" size={26} /></div>
                <div className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>No PO data yet</div>
              </div>
            )}
          </div>

          <div className="section-card p-5 fa-card fa-rise" data-fa-chart="stock" style={{ "--n": 6 }}>
            <SectionHeader><LeadIcon e="📉" />Stock Status</SectionHeader>
            <ChartNote>How many items are safe, running low or critical.</ChartNote>
            <ChartSlot height={180} drawIn="analytics">{({ ResponsiveContainer, PieChart, Pie, Cell, Tooltip }) => (
            <ResponsiveContainer width="100%" height={180}>
              <PieChart>
                <Pie isAnimationActive={false} data={stockDist} cx="50%" cy="50%" innerRadius={45} outerRadius={70} dataKey="value" stroke="none" paddingAngle={stockDist.filter((d) => d.value > 0).length > 1 ? 2 : 0}>
                  {stockDist.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                </Pie>
                <Tooltip content={<CustomTooltip />} />
              </PieChart>
            </ResponsiveContainer>
            )}</ChartSlot>
            <div className="space-y-2 mt-3 fa-stock">
              {stockDist.map((d) => (
                <div key={d.name} className="flex items-center gap-2 text-xs" data-stock={d.name}>
                  <div className="w-2.5 h-2.5 rounded-sm" style={{ background: d.color }} />
                  <span className="flex-1" style={{ color: "var(--text-muted)" }}>{d.name}</span>
                  <span className="font-bold font-mono tabular-nums" style={{ color: "var(--text-strong)" }}>{d.value}</span>
                  <span className="text-[10px] tabular-nums" style={{ color: "var(--text-dim)" }}>{totalItems > 0 ? ((d.value / totalItems) * 100).toFixed(1) : 0}%</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
