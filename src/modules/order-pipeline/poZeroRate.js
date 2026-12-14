// src/modules/order-pipeline/poZeroRate.js — ₹0 rate check before a PO is saved
// (owner 2026-12-11 10:36: "हाँ, जीरो रहते वो पक्का पूछा जाए").
// Pure helpers, no React. A PO line whose rate is 0 or blank (blank counts as 0) makes the
// PO wizard ask in-page "N lines have rate ₹0: <names>. Save anyway?" before Save Draft /
// Submit for Approval. Nothing is blocked: the user can still press "Save with ₹0".

/** Rate of one PO line as a number; blank / missing / not a number counts as 0. */
export function poLineRate(line) {
  const n = Number(line?.rate);
  return Number.isFinite(n) ? n : 0;
}

/** The lines of a PO whose rate is ₹0 (or blank). */
export function zeroRateLines(lineItems) {
  return (Array.isArray(lineItems) ? lineItems : []).filter((li) => li && poLineRate(li) === 0);
}

const MAX_NAMES = 5;

/** "2 lines have rate ₹0: Bearing 6204, Belt A-42. Save anyway?" (first 5 names, then "and N more"). */
export function zeroRateMessage(lines) {
  const list = Array.isArray(lines) ? lines : [];
  const n = list.length;
  const names = list.slice(0, MAX_NAMES).map((li) => String(li.name || li.code || "Item"));
  const more = n > MAX_NAMES ? ` and ${n - MAX_NAMES} more` : "";
  return `${n} ${n === 1 ? "line has" : "lines have"} rate ₹0: ${names.join(", ")}${more}. Save anyway?`;
}

export const ZERO_RATE_FIX_LABEL = "Go back and fix";
export const ZERO_RATE_SAVE_LABEL = "Save with ₹0";
// 2026-12-11 (PO audit 08 #7) — after "Go back and fix" the line's rate cannot be typed in place,
// and nothing said how to fix it. This line says how.
export const ZERO_RATE_FIX_HINT = "To fix it: remove the line with ✕, then add it again with its rate.";

// 2026-12-11 (PO audit 08 #8) — shown under the item search when the chosen vendor has no linked
// items (a vendor added just now). The filter itself is unchanged; this only says how to recover.
export const PO_NO_LINKED_ITEMS_HINT = "No items are linked to this vendor yet. Open the item in Item Master, edit it and add this vendor under Linked Vendors.";
