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
