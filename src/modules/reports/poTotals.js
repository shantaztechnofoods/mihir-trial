// src/modules/reports/poTotals.js — PO money totals for History & Reports (pure, no React).
//
// 2026-12-11 (owner approval 10:40, bughunt B1): rejected / cancelled POs are not spend. The Reports
// Dashboard "Total PO Value" / "Total POs" tiles and the Auto Monthly Report counted them in.
// `isCounted` is analytics' isCountedPO (passed in, as ownerBrief.js does) so every page shares one rule.
// The amount read is unchanged: Number(p.amount) || 0.

import { fillMonthGaps } from "../../utils/monthGaps.js";

const amountOf = (p) => Number(p?.amount) || 0;

/** POs that count as spend. */
export function reportPOs(pos, isCounted) {
  return (Array.isArray(pos) ? pos : []).filter((p) => !!p && isCounted(p));
}

/** { count, value } of the POs that count as spend. */
export function reportPOTotals(pos, isCounted) {
  const list = reportPOs(pos, isCounted);
  return { count: list.length, value: list.reduce((s, p) => s + amountOf(p), 0) };
}

/** { vendor: ₹ } of the POs that count as spend ("Unknown" when a PO has no vendor). */
export function reportPOValueByVendor(pos, isCounted) {
  const out = {};
  reportPOs(pos, isCounted).forEach((p) => {
    const v = p.vendor || "Unknown";
    out[v] = (out[v] || 0) + amountOf(p);
  });
  return out;
}

// 2026-12-11 (same approval) — the Reports Dashboard charts used every PO too: the tile showed the
// counted value while "Monthly Purchase Value" / "Vendor-wise Purchase Value" added rejected ones in.

/**
 * [{ month, amount }] for the "Monthly Purchase Value" chart, counted POs only, OLDEST → NEWEST.
 * 2026-12-11 (owner 11:47, numbers audit #1): the months used to come out in the order they first
 * appeared in the list — the stores load newest first, so the axis ran Dec → May (right to left).
 * They are now sorted by a year-month key, as Analytics' monthlyPOValue already does.
 */
export function reportMonthlyPOValue(pos, isCounted) {
  const map = new Map();
  reportPOs(pos, isCounted).forEach((p) => {
    if (!p.date) return;
    const d = new Date(p.date);
    if (isNaN(d)) return;
    const sortKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    if (!map.has(sortKey)) map.set(sortKey, { month: d.toLocaleString("en-IN", { month: "short", year: "2-digit" }), amount: 0 });
    map.get(sortKey).amount += amountOf(p);
  });
  return [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([, r]) => r);
}

/**
 * 2026-12-11 (numbers audit 10 #12, WP4) — the same rows as reportMonthlyPOValue, for the chart, with
 * the empty months in between added as ₹0 (the area chart drew a straight line from Jul to Oct over
 * Aug and Sep). Display only; reportMonthlyPOValue itself is unchanged.
 */
export function reportMonthlyPOChart(pos, isCounted) {
  const map = new Map();
  reportPOs(pos, isCounted).forEach((p) => {
    if (!p.date) return;
    const d = new Date(p.date);
    if (isNaN(d)) return;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    if (!map.has(key)) map.set(key, { key, month: d.toLocaleString("en-IN", { month: "short", year: "2-digit" }), amount: 0 });
    map.get(key).amount += amountOf(p);
  });
  const rows = [...map.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return fillMonthGaps(rows, (key, y, m) => ({ key, month: new Date(y, m, 1).toLocaleString("en-IN", { month: "short", year: "2-digit" }), amount: 0 }))
    .map(({ month, amount }) => ({ month, amount }));
}

/**
 * Bars for the "Vendor-wise Purchase Value" chart from ALL counted POs (all-time, like the
 * "Total PO Value" tile beside it). 2026-12-11 (owner 11:47, numbers audit #2): the chart was built
 * from the Vendor History rows, which still obeyed the date / vendor / search filters set on another
 * tab while the filter bar is hidden on the Reports tab — so the bars could silently not add up.
 * Top `limit` by value; vendors with ₹0 counted value have no bar.
 */
export function reportVendorChartFromPOs(pos, isCounted, limit = 8) {
  return Object.entries(reportPOValueByVendor(pos, isCounted))
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([vendor, value]) => ({ name: vendor.length > 14 ? vendor.slice(0, 13) + "…" : vendor, value }));
}

/**
 * Bars for the "Vendor-wise Purchase Value" chart from the Vendor History rows (already filtered by
 * date / vendor / search). Uses each row's countedValue / countedOrders, so a vendor whose only POs
 * were rejected or cancelled has no bar. Top `limit` by counted value.
 */
export function reportVendorChartRows(vendorRows, limit = 8) {
  return (Array.isArray(vendorRows) ? vendorRows : [])
    .filter((v) => v && (v.countedOrders || 0) > 0)
    .sort((a, b) => (b.countedValue || 0) - (a.countedValue || 0))
    .slice(0, limit)
    .map((v) => ({ name: v.vendor.length > 14 ? v.vendor.slice(0, 13) + "…" : v.vendor, value: v.countedValue || 0 }));
}
