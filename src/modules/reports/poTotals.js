// src/modules/reports/poTotals.js — PO money totals for History & Reports (pure, no React).
//
// 2026-12-11 (owner approval 10:40, bughunt B1): rejected / cancelled POs are not spend. The Reports
// Dashboard "Total PO Value" / "Total POs" tiles and the Auto Monthly Report counted them in.
// `isCounted` is analytics' isCountedPO (passed in, as ownerBrief.js does) so every page shares one rule.
// The amount read is unchanged: Number(p.amount) || 0.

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

/** [{ month, amount }] for the "Monthly Purchase Value" chart, counted POs only (same keys and order as before). */
export function reportMonthlyPOValue(pos, isCounted) {
  const map = {};
  reportPOs(pos, isCounted).forEach((p) => {
    if (!p.date) return;
    const d = new Date(p.date);
    if (isNaN(d)) return;
    const key = d.toLocaleString("en-IN", { month: "short", year: "2-digit" });
    map[key] = (map[key] || 0) + amountOf(p);
  });
  return Object.entries(map).map(([month, amount]) => ({ month, amount }));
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
