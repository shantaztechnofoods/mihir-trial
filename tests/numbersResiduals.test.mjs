// 2026-12-11 — WP4: numbers residuals, display only (audits notes/agents-2026-12-11/10-numbers.md
// #12, #14 and 08-po.md #11). No number changes meaning: totals, counts and rules are the same;
// only how they are shown changes. Every test here fails on origin/main ad50bbd and passes with the fix.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as fmt from "../src/shared/format.js";
import * as gaps from "../src/utils/monthGaps.js";
import * as pa from "../src/modules/analytics/poAnalytics.js";
import * as pt from "../src/modules/reports/poTotals.js";
import * as ob from "../src/utils/ownerBrief.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const DEPS = { isCountedPO: pa.isCountedPO, poAmount: pa.poAmount };

// ── 08 #11: one money format ────────────────────────────────────────────────
test("08#11 rupees(): whole rupees with no decimals, anything else with exactly 2", () => {
  assert.equal(typeof fmt.rupees, "function");
  assert.equal(fmt.rupees(2879), "₹2,879");
  assert.equal(fmt.rupees(932.2), "₹932.20");
  assert.equal(fmt.rupees(2879.2), "₹2,879.20");
  assert.equal(fmt.rupees(1234.567), "₹1,234.57");
  assert.equal(fmt.rupees(150000), "₹1,50,000");
  assert.equal(fmt.rupees(0), "₹0");
  assert.equal(fmt.rupees("708"), "₹708");
  assert.equal(fmt.rupees(0.1 + 0.2), "₹0.30");
  for (const bad of [null, undefined, "", "abc", NaN, Infinity]) assert.equal(fmt.rupees(bad), "—");
});

test("08#11 Purchase History, Vendor History, Reports KPI, Pipeline cards and PO detail use rupees()", () => {
  const raw = /₹\$?\{[^{}`]*\.toLocaleString\("en-IN"\)\}/;
  for (const f of ["src/modules/reports/HistoryPage.jsx", "src/modules/order-pipeline/OrderPipelinePage.jsx", "src/modules/order-pipeline/PODetailModal.jsx"]) {
    const src = read(f);
    assert.doesNotMatch(src, raw, `${f} still prints ₹ with a bare toLocaleString("en-IN") (0–3 decimals)`);
    assert.match(src, /rupees\(/, f);
  }
});

// ── 10 #12: empty months ────────────────────────────────────────────────────
test("10#12 monthKeysBetween lists every month, across a year end, capped", () => {
  assert.deepEqual(gaps.monthKeysBetween("2026-07", "2026-10"), ["2026-07", "2026-08", "2026-09", "2026-10"]);
  assert.deepEqual(gaps.monthKeysBetween("2025-11", "2026-02"), ["2025-11", "2025-12", "2026-01", "2026-02"]);
  assert.deepEqual(gaps.monthKeysBetween("2026-05", "2026-05"), ["2026-05"]);
  assert.deepEqual(gaps.monthKeysBetween("2026-05", "2026-04"), []);
  assert.deepEqual(gaps.monthKeysBetween("bad", "2026-04"), []);
  assert.equal(gaps.monthKeysBetween("1990-01", "2026-12"), null, "a stray old date does not draw hundreds of bars");
});

const GAP_POS = [
  { id: "A", status: "received", amount: 295, date: "2026-07-10" },
  { id: "B", status: "approved", amount: 4000, date: "2026-10-02" },
  { id: "C", status: "rejected", amount: 9000, date: "2026-08-02" },   // not spend: Aug stays empty
];

test("10#12 Analytics PO Value by Month shows Aug and Sep as 0 bars between Jul and Oct", () => {
  const rows = pa.monthlyPOValueWithGaps(GAP_POS);
  assert.deepEqual(rows.map((r) => r.month), ["Jul 2026", "Aug 2026", "Sep 2026", "Oct 2026"]);
  assert.deepEqual(rows.map((r) => r.value), [0.3, 0, 0, 4]);
  assert.deepEqual(rows.map((r) => r.orders), [1, 0, 0, 1]);
  // the old helper is unchanged (no gap rows)
  assert.deepEqual(pa.monthlyPOValue(GAP_POS).map((r) => r.key), ["2026-07", "2026-10"]);
  assert.match(read("src/modules/analytics/AnalyticsPage.jsx"), /const monthlyPOTrend = monthlyPOValueWithGaps\(pos\);/);
});

test("10#12 Reports Monthly Purchase Value chart shows empty months as ₹0", () => {
  const rows = pt.reportMonthlyPOChart(GAP_POS, pa.isCountedPO);
  const label = (y, m) => new Date(y, m, 1).toLocaleString("en-IN", { month: "short", year: "2-digit" });
  assert.deepEqual(rows.map((r) => r.month), [label(2026, 6), label(2026, 7), label(2026, 8), label(2026, 9)]);
  assert.deepEqual(rows.map((r) => r.amount), [295, 0, 0, 4000]);
  assert.deepEqual(pt.reportMonthlyPOValue(GAP_POS, pa.isCountedPO).map((r) => r.amount), [295, 4000], "old helper unchanged");
  const src = read("src/modules/reports/HistoryPage.jsx");
  assert.match(src, /const monthlyPurchaseChart = reportMonthlyPOChart\(pos, isCountedPO\);/);
  assert.match(src, /<AreaChart data=\{monthlyPurchaseChart\}/);
});

// ── 10 #14: unpriced POs shown as ₹0 ───────────────────────────────────────
test("10#14 withoutPriceNote", () => {
  assert.equal(fmt.withoutPriceNote(0), "");
  assert.equal(fmt.withoutPriceNote(undefined), "");
  assert.equal(fmt.withoutPriceNote(1), " · 1 without price");
  assert.equal(fmt.withoutPriceNote(3, "this week without price"), " · 3 this week without price");
});

test("10#14 Owner Brief counts open / received POs without a price; totals unchanged", () => {
  const pos = [
    { status: "pending", amount: null },
    { status: "approved", amount: 500 },
    { status: "rejected", amount: null },          // not counted at all
    { status: "received", amount: null, receivedDate: "2026-12-09T10:00:00+05:30" },
    { status: "received", amount: 1000, receivedDate: "2026-12-09T11:00:00+05:30" },
  ];
  const open = ob.openPOs(pos, DEPS);
  assert.equal(open.count, 2);
  assert.equal(open.amount, 500);
  assert.equal(open.unpriced, 1);
  assert.equal(ob.unpricedReceivedBetween(pos, "2026-12-08", "2026-12-14", DEPS), 1);
  assert.equal(ob.receivedBetween(pos, "2026-12-08", "2026-12-14", DEPS), 1000, "received total unchanged");
  const b = ob.computeOwnerBrief({ items: {}, pos, machineLog: [], ...DEPS, now: Date.parse("2026-12-11T10:00:00+05:30") });
  assert.equal(b.pos.unpriced, 1);
  assert.equal(b.pos.amount, 500);
  assert.equal(b.received.unpriced, 1);
  assert.equal(b.received.value, 1000);
});

test("10#14 Owner Brief and Dashboard Open PO Value show the without-price note", () => {
  const brief = read("src/modules/dashboard/OwnerBrief.jsx");
  assert.match(brief, /to approve \/ receive\$\{withoutPriceNote\(brief\.pos\.unpriced\)\}/);
  assert.match(brief, /withoutPriceNote\(brief\.received\.unpriced, "this week without price"\)/);
  const dash = read("src/modules/dashboard/DashboardPage.jsx");
  // Dashboard v2 (2026-12-17, one count selector): the tile's "without price" note counts the open POs
  // whose poAmount (amount, else subtotal) is 0 — the Owner Brief's own rule, so both notes agree.
  assert.match(dash, /sub: `\$\{openPOs\.length\} open` \+ withoutPriceNote\(c\.openPOUnpriced\)/);
  // 10 #13 decided with Dashboard v2 (owner delegated 2026-12-17 18:22): the Open PO Value tile uses the Owner
  // Brief's open list (not received, not rejected / cancelled) — one list for both (tests/dashCounts.test.mjs).
  assert.match(dash, /const openPOs\s*=\s*c\.openPOs;/);
});
