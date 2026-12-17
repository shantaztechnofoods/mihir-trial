// src/modules/bom/bomCostText.js — 2026-12-17 (owner 14:04, MT layout batch 3 item 5). Display only.
// The BOM drawer's cost button read "₹0 · 2 missing" in red, right next to a green "2 ready" (stock),
// so it looked like 2 parts were both ready and missing. It now says what is missing: prices.
// n = lines with no rate + lines not in the Item Master (neither has a price). Tested by tests/bomCostText.test.mjs.
export function pricesMissingText(n) {
  const k = Math.max(0, Math.floor(Number(n) || 0));
  return `${k} price${k === 1 ? "" : "s"} missing`;
}
