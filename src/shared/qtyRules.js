// SHANTAZ ERP — quantity sanity rules shared by Inward, Manual Outward and BOM issue
// (2026-12-07, stress run E: F5 / F6). Pure, no React; unit-tested in node.
//
// * MAX_QTY: no single entry may move more than 1,000,000 of anything. A typo
//   like 99999999999999 used to be booked as stock without a question.
// * Whole-number units: an item counted in "Nos" cannot take 2.5 — it is a count.
//   Only "Nos" is treated as whole (owner's unit list: Nos, Pcs, Kg, Meter, Ltrs,
//   Mtrs, Set, Box, Roll, Pair — only Nos was named for this rule).
// The messages are short, plain English, shown under the box that turned red.

export const MAX_QTY = 1000000;
export const MAX_QTY_TEXT = "1,000,000";

export const isWholeUnit = (unit) => /^nos?\.?$/i.test(String(unit || "").trim());

// "" when the quantity is fine, else the English message to show inline.
// `n` is an already-parsed positive number (the callers keep their own
// "enter a valid quantity" checks for blank / 0 / negative).
export function qtyProblem(n, unit) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "";
  if (v > MAX_QTY) return `Quantity is too large — the most one entry can take is ${MAX_QTY_TEXT}. Check the number.`;
  if (isWholeUnit(unit) && !Number.isInteger(v)) return `${String(unit).trim()} is counted in whole numbers — enter a number without a decimal.`;
  return "";
}

// BOM issue box: what the operator typed, before it is clamped. Returns
// "" when it can be used as typed, else the message for the inline error.
// Blank is allowed (it means 0 for that line, as before).
export function issueQtyProblem(raw, unit) {
  const t = String(raw ?? "").trim();
  if (t === "") return "";
  const v = Number(t);
  if (!Number.isFinite(v)) return "Enter a number.";
  if (v < 0) return "Quantity cannot be negative.";
  return v === 0 ? "" : qtyProblem(v, unit);
}

// 2026-12-31 (bug hunt C, owner 15:08): the whole-number part of the rule on its own, for boxes that hold a
// stock level rather than a movement (Super Admin "Correct stock"), where the 1,000,000 cap does not apply.
export function wholeQtyProblem(n, unit) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "";
  if (isWholeUnit(unit) && !Number.isInteger(v)) return `${String(unit).trim()} is counted in whole numbers — enter a number without a decimal.`;
  return "";
}

// 2026-12-31 (bug hunt C): a quantity the screen fills in BY ITSELF (BOM issue default = min(required, stock))
// is rounded DOWN to a whole number for a "Nos" item, so the operator is never offered 2.5 Nos. Other units keep
// the number as it is. Only for defaults: what a person types is never changed (qtyProblem flags it instead).
export function wholeDefaultQty(n, unit) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return isWholeUnit(unit) ? Math.floor(v + 1e-9) : v;
}

// 2026-12-31 (bug hunt C): the step of a quantity box — 1 for a whole-number unit, else the caller's own step.
export const qtyStepFor = (unit, other = "any") => (isWholeUnit(unit) ? "1" : other);
