// SHANTAZ ERP — order-pipeline: pure PO line arithmetic (no React, no stores).
// Unit-tested in tests/huntPoVendors.test.mjs.

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/**
 * The money one PO line adds to the subtotal. A line saved by the PO wizard carries `amount`
 * (qty × rate at add time) and that number is used unchanged. A line without a usable amount
 * (older or hand-made rows) counts as qty × rate instead of turning the whole subtotal into NaN.
 */
export function poLineAmount(li) {
  if (!li) return 0;
  const a = li.amount;
  if (typeof a === "number" && Number.isFinite(a)) return a;
  if (a !== undefined && a !== null && a !== "" && Number.isFinite(Number(a))) return Number(a);
  return num(li.qty) * num(li.rate);
}
