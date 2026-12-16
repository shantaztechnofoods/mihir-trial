// Bug hunt 2026-12-15 — calculateGSTBreakdown edge cases.
//  1. Half-paisa tax must round UP (Math.round's meaning). 5.75 × 18% = 1.035, but in floating
//     point 1.035 * 100 is 103.49999999999999, so the tax came out 1.03 instead of 1.04.
//  2. A multi-rate line whose amount is blank ("") must count qty × rate, the same as the PO
//     subtotal (poLineAmount); it used to add 0 tax while the subtotal counted the line.
//   node --test tests/gstEdgeCases.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";

const { calculateGSTBreakdown } = await import("../src/utils/gst.js");
const { poLineAmount } = await import("../src/modules/order-pipeline/poMath.js");

// Exact half-up tax in paise, from whole paise × whole % (no floating point).
const exactTax = (paise, rate) => {
  const tenThousandths = paise * rate;           // tax × 10 000
  return (Math.floor(tenThousandths / 100) + (tenThousandths % 100 >= 50 ? 1 : 0)) / 100;
};

test("half-paisa rounds up: 5.75 @ 18% = 1.04 (was 1.03)", () => {
  const b = calculateGSTBreakdown(5.75, "inter_gst_18");
  assert.equal(b.igst, 1.04);
  assert.equal(b.gst, 1.04);
  assert.equal(b.total, 6.79);
  const l = calculateGSTBreakdown(2.9, "local_gst_5");       // 0.145 → 0.15
  assert.equal(l.gst, 0.15);
  assert.ok(Math.abs(l.cgst + l.sgst - 0.15) < 1e-9);
});

test("every subtotal ₹0.01 – ₹1,999.99 at 5/12/18/28%: tax = exact half-up, parts add up", () => {
  let bad = [];
  for (let p = 1; p < 200000; p++) {
    const sub = p / 100;
    for (const r of [5, 12, 18, 28]) {
      for (const kind of ["inter_gst_", "local_gst_"]) {
        const b = calculateGSTBreakdown(sub, kind + r);
        const want = exactTax(p, r);
        if (Math.abs(b.gst - want) > 1e-9) bad.push([sub, kind + r, b.gst, want]);
        if (Math.abs(b.cgst + b.sgst + b.igst - b.gst) > 1e-9) bad.push([sub, kind + r, "parts"]);
        if (Math.abs(b.subtotal + b.gst - b.total) > 1e-9) bad.push([sub, kind + r, "total"]);
      }
    }
    if (bad.length > 5) break;
  }
  assert.deepEqual(bad, []);
});

test("ordinary values unchanged; string / null / 0.1+0.2 subtotals; local odd-paisa split", () => {
  assert.deepEqual(
    (({ cgst, sgst, igst, gst, total }) => ({ cgst, sgst, igst, gst, total }))(calculateGSTBreakdown(1000, "local_gst_18")),
    { cgst: 90, sgst: 90, igst: 0, gst: 180, total: 1180 });
  assert.equal(calculateGSTBreakdown(2500, "inter_gst_12").igst, 300);
  assert.equal(calculateGSTBreakdown(0, "inter_gst_18").gst, 0);
  assert.equal(calculateGSTBreakdown("12", "inter_gst_18").igst, 2.16);       // string number
  assert.equal(calculateGSTBreakdown(0.1 + 0.2, "inter_gst_18").igst, 0.05);  // 0.054 → 0.05
  assert.equal(calculateGSTBreakdown(null, "inter_gst_18").total, 0);
  assert.equal(calculateGSTBreakdown(undefined, "local_gst_18").gst, 0);
  assert.equal(calculateGSTBreakdown(1000, "local_gst_exempt").gst, 0);
  assert.equal(calculateGSTBreakdown(1000, "no_such_type").gst, 0);
  // Local odd paise: CGST gets the rounded half, SGST absorbs the rest.
  const odd = calculateGSTBreakdown(5.75, "local_gst_18");                   // 1.04
  assert.equal(odd.cgst, 0.52);
  assert.equal(odd.sgst, 0.52);
});

test("multi-rate: a blank / text amount counts qty × rate, same as the PO subtotal", () => {
  const lines = [
    { amount: "", qty: 2, rate: 50, gstRate: 18 },      // 100 → 18
    { amount: "abc", qty: 1, rate: 10, gstRate: 5 },    // 10 → 0.5
    { amount: "200", qty: 9, rate: 9, gstRate: 12 },    // string amount wins → 24
    { amount: null, qty: "3", rate: "10", gstRate: 28 },// 30 → 8.4
    null,
  ];
  const subtotal = lines.reduce((s, l) => s + poLineAmount(l), 0);
  assert.equal(subtotal, 340);
  const b = calculateGSTBreakdown(subtotal, "inter_gst_itemwise", lines);
  assert.equal(b.igst, 50.9);
  assert.equal(b.total, 390.9);
});

test("multi-rate: numeric amount still used as saved (qty × rate ignored)", () => {
  const b = calculateGSTBreakdown(1000, "local_gst_multi", [{ amount: 1000, qty: 1, rate: 1, gstRate: 18 }]);
  assert.equal(b.gst, 180);
  assert.equal(b.cgst, 90);
});
