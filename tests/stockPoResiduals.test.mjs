// 2026-12-11 — residual stock / PO / numbers bugs left after PRs #564–#575
// (audits notes/agents-2026-12-11/07-stockflow.md, 08-po.md, 10-numbers.md).
// Every test here fails on origin/main 0a68073 and passes with the fix.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseStoreQty, PLAIN_QTY_RE } from "../src/shared/format.js";
import { dashboardPOCounts, PO_APPROVED_OPEN, PO_AWAITING_APPROVAL } from "../src/modules/dashboard/dashboardStats.js";
import { monthlyPOValue } from "../src/modules/analytics/poAnalytics.js";
import { ZERO_RATE_FIX_HINT, PO_NO_LINKED_ITEMS_HINT } from "../src/modules/order-pipeline/poZeroRate.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// 07 #1 — a number box accepts "e": "1e3" was booked as +1000 Nos with no question.
test("07#1 parseStoreQty refuses scientific / hex / signed text, keeps plain numbers", () => {
  for (const bad of ["1e3", "1E3", "2e-1", "0x10", "+5", "Infinity", "1,000", "-5", "0", ""]) {
    assert.ok(Number.isNaN(parseStoreQty(bad)), `"${bad}" must not be a quantity`);
  }
  assert.equal(parseStoreQty("15"), 15);
  assert.equal(parseStoreQty(" 7 "), 7);
  assert.equal(parseStoreQty("2.5"), 2.5);
  assert.equal(parseStoreQty(".5"), 0.5);
  assert.equal(parseStoreQty("3."), 3);
  assert.equal(parseStoreQty(12), 12);
  assert.equal(parseStoreQty("0.123456"), 0.1235);   // 4-decimal rounding unchanged
});

// 07 #2 — Add Item "Opening Stock" skipped the MAX 1,000,000 and whole-number (Nos) rules.
test("07#2 Add Item opening stock uses the shared quantity rules (new items only)", () => {
  const src = read("src/modules/item-master/AddItemModal.jsx");
  assert.match(src, /import \{ qtyProblem \} from "\.\.\/\.\.\/shared\/qtyRules\.js";/);
  assert.match(src, /else if \(!isEdit && !PLAIN_QTY_RE\.test\(String\(form\.stock\)\.trim\(\)\)\) e\.stock = "Enter digits only";/);
  assert.match(src, /else if \(!isEdit && qtyProblem\(Number\(form\.stock\), form\.unit\)\)\s+e\.stock = qtyProblem\(Number\(form\.stock\), form\.unit\);/);
  // old checks kept (only ADD)
  assert.match(src, /e\.stock = "Stock cannot be negative"/);
  assert.ok(PLAIN_QTY_RE.test("0") && PLAIN_QTY_RE.test("10") && !PLAIN_QTY_RE.test("1e18"));
});

// PR #574 and PR #575 crossed: #575 added status "partial" (part received, rest still to come),
// #574 split the Dashboard PO tiles. A partly received PO fell out of "Pending POs".
test("Dashboard 'Pending POs' (approved, not received) counts a partly received PO", () => {
  assert.ok(PO_APPROVED_OPEN.includes("partial"));
  assert.equal(PO_AWAITING_APPROVAL.some((s) => PO_APPROVED_OPEN.includes(s)), false);
  const c = dashboardPOCounts([{ status: "partial" }, { status: "ordered" }, { status: "received" }, { status: "pending" }]);
  assert.deepEqual(c, { awaitingApproval: 1, approvedNotReceived: 2 });
});

test("Vendor panel lists a partly received PO under Pending Orders and in the status filter", () => {
  const src = read("src/modules/vendors/VendorsPage.jsx");
  assert.match(src, /const pendingPOs\s+= vendorPOs\.filter\(\(p\) => \["pending","approved","ordered","partial"\]\.includes\(p\.status\)\);/);
  assert.match(src, /\["draft","pending","approved","ordered","partial","received","overdue","rejected","review"\]\.map\(/);
});

// 08 #13 — the vendor card's pencil (Edit) button had no accessible name.
test("08#13 vendor card Edit button has a name", () => {
  const src = read("src/modules/vendors/VendorsPage.jsx");
  assert.match(src, /canDo\("vendors","edit"\)\s+&& <Btn variant="ghost" size="xs" title=\{`Edit \$\{v\.name\}`\}/);
});

// 10 #6 / #12 — ₹K rounding: ₹1,500 showed "₹2K", and a ₹295 month drew a 0 bar.
test("10#6/#12 Analytics ₹K values keep one decimal", () => {
  const rows = monthlyPOValue([
    { status: "received", amount: 295, date: "05 Jul 2026" },
    { status: "received", amount: 2998, date: "05 Nov 2026" },
  ]);
  assert.deepEqual(rows.map((r) => r.value), [0.3, 3]);
  const page = read("src/modules/analytics/AnalyticsPage.jsx");
  assert.match(page, /if \(v >= 1000\)\s+return `\$\{curr\}\$\{Number\(\(v \/ 1000\)\.toFixed\(1\)\)\}K`;/);
});

// 08 #7 / #8 — dead ends in the PO form: no way told to fix a ₹0 line, or to link items to a new vendor.
test("08#7/#8 PO form says how to fix a ₹0 line and how to link items to a vendor", () => {
  assert.match(ZERO_RATE_FIX_HINT, /remove the line with ✕, then add it again with its rate/);
  assert.match(read("src/modules/order-pipeline/ZeroRateConfirm.jsx"), /\{ZERO_RATE_FIX_HINT\}/);
  assert.match(PO_NO_LINKED_ITEMS_HINT, /Item Master.*Linked Vendors/);
  const modal = read("src/modules/order-pipeline/POModal.jsx");
  assert.match(modal, /\{form\.vendor && vendorFilteredItems\.length === 0 && \([\s\S]{0,200}\{PO_NO_LINKED_ITEMS_HINT\}/);
  // the vendor filter itself is unchanged
  assert.match(modal, /items=\{vendorFilteredItems\}/);
});
