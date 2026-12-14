// 2026-12-11 — WP3: PO wizard dead ends (audit notes/agents-2026-12-11/08-po.md #7, #9).
// #7: after "Go back and fix" a ₹0 line's rate could not be typed in place (0 editable inputs in
//     the lines table); the only fix was ✕ and add again. Now a ₹0 line has its own Rate box and
//     "Go back and fix" puts the cursor in it.
// #9: the PO form did not show the chosen vendor's payment terms or location.
// Every test here fails on origin/main ad50bbd (missing exports / markup) and passes with the fix.
// Browser proof: tests/e2e/po-zero-rate.mjs (types the rate in place and saves with no question).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as zr from "../src/modules/order-pipeline/poZeroRate.js";
import { poLineAmount } from "../src/modules/order-pipeline/poMath.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const modal = read("src/modules/order-pipeline/POModal.jsx");

test("08#7 withLineRate sets rate and amount = qty × rate, like + Add", () => {
  assert.equal(typeof zr.withLineRate, "function");
  const li = { code: "B-1", name: "Bearing", qty: 4, rate: 0, amount: 0, gstRate: 18 };
  const out = zr.withLineRate(li, "125.5");
  assert.equal(out.rate, 125.5);
  assert.equal(out.amount, 502);
  assert.equal(poLineAmount(out), 502);
  assert.equal(out.gstRate, 18, "other fields kept");
  assert.equal(li.rate, 0, "input line not mutated");
});

test("08#7 blank / 0 / negative / junk rate stays ₹0, so the ₹0 question still asks", () => {
  for (const bad of ["", "0", "-5", "abc", undefined]) {
    const out = zr.withLineRate({ qty: 3, rate: 9, amount: 27 }, bad);
    assert.equal(out.rate, 0, `"${bad}"`);
    assert.equal(out.amount, 0, `"${bad}"`);
    assert.equal(zr.zeroRateLines([out]).length, 1);
  }
});

test("08#7 the PO lines table has an in-place Rate box for ₹0 lines, named for screen readers", () => {
  assert.match(modal, /data-po-line-rate=""/);
  assert.match(modal, /aria-label=\{`Rate \(₹\) for \$\{li\.name \|\| li\.code\}`\}/);
  assert.match(modal, /poLineRate\(li\) !== 0 && !\(k in rateDrafts\)/, "only ₹0 lines (or lines being typed) get the box");
  assert.match(modal, /withLineRate\(x, text\)/);
});

test("08#7 Go back and fix (and Esc) focuses the first ₹0 Rate box", () => {
  assert.match(modal, /onFix=\{fixZeroRate\}/);
  assert.match(modal, /const fixZeroRate = \(\) => \{[\s\S]{0,200}setZeroAsk\(null\)[\s\S]{0,200}\[data-po-lines\] \[data-po-line-rate\]/);
  assert.match(zr.ZERO_RATE_FIX_HINT, /type the rate in the line's Rate box/);
});

test("08#9 vendorTermsText shows payment terms and location", () => {
  assert.equal(zr.vendorTermsText({ paymentTerms: "45 days", location: "Rajkot" }), "Payment: 45 days · Rajkot");
  assert.equal(zr.vendorTermsText({ paymentTerms: "30 days" }), "Payment: 30 days");
  assert.equal(zr.vendorTermsText({ location: " Pune " }), "Pune");
  assert.equal(zr.vendorTermsText({}), "");
  assert.equal(zr.vendorTermsText(null), "");
  assert.match(modal, /data-po-vendor-terms=""[^>]*>\{vendorTermsText\(selectedVendorObj\)\}/);
});

test("the vendor item filter is unchanged", () => {
  assert.match(modal, /items=\{vendorFilteredItems\}/);
  assert.match(modal, /if \(i\.vendorLinks\?\.length\) return i\.vendorLinks\.some\(\(l\) => l\.vendorId === selectedVendorObj\?\.id\);/);
  assert.match(modal, /return i\.vendor === form\.vendor;/);
});
