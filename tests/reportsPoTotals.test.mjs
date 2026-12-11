// 2026-12-11 — fix/reports-exclude-rejected-po (bughunt B1, owner approval 10:40):
// History & Reports "Total PO Value", "Total POs" and the Auto Monthly Report counted rejected /
// cancelled POs as spend. They now use the same rule as Analytics and the Owner Brief (isCountedPO).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { isCountedPO } from "../src/modules/analytics/poAnalytics.js";
import { reportPOs, reportPOTotals, reportPOValueByVendor, reportMonthlyPOValue, reportVendorChartRows } from "../src/modules/reports/poTotals.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const POS = [
  { id: "PO-1", vendor: "Acme",  amount: 1000, status: "approved" },
  { id: "PO-2", vendor: "Acme",  amount: 500,  status: "rejected" },
  { id: "PO-3", vendor: "Bolt",  amount: "250", status: "received" },
  { id: "PO-4", vendor: "Bolt",  amount: 9000, status: "cancelled" },
  { id: "PO-5",                  amount: 40,   status: "pending" },
  { id: "PO-6", vendor: "Acme",  amount: 70,   status: "Rejected" },
  null,
];

test("Total PO Value / Total POs leave rejected and cancelled POs out", () => {
  assert.deepEqual(reportPOTotals(POS, isCountedPO), { count: 3, value: 1290 });
  assert.deepEqual(reportPOs(POS, isCountedPO).map((p) => p.id), ["PO-1", "PO-3", "PO-5"]);
});

test("monthly report vendor split leaves rejected and cancelled POs out", () => {
  assert.deepEqual(reportPOValueByVendor(POS, isCountedPO), { Acme: 1000, Bolt: 250, Unknown: 40 });
});

test("other numbers unchanged: no rejected/cancelled POs → same totals as before", () => {
  const open = POS.filter((p) => p && !["rejected", "Rejected", "cancelled"].includes(p.status));
  const before = { count: open.length, value: open.reduce((s, p) => s + (Number(p.amount) || 0), 0) };
  assert.deepEqual(reportPOTotals(open, isCountedPO), before);
  assert.deepEqual(reportPOTotals([], isCountedPO), { count: 0, value: 0 });
  assert.deepEqual(reportPOTotals(undefined, isCountedPO), { count: 0, value: 0 });
});

test("HistoryPage tiles and Auto Monthly Report use the counted-PO totals", () => {
  const src = read("src/modules/reports/HistoryPage.jsx");
  assert.match(src, /import \{ isCountedPO \} from "\.\.\/analytics\/index\.js";/);
  // 2026-12-11 (WP4, PO audit 08 #11): the ₹ value goes through the one money format, rupees().
  assert.match(src, /label:"Total PO Value",\s*value:`\$\{rupees\(reportPOTotals\(pos, isCountedPO\)\.value\)\}`/);
  assert.match(src, /label:"Total POs",\s*value:reportPOTotals\(pos, isCountedPO\)\.count/);
  assert.match(src, /reportPOTotals\(monthPOs, isCountedPO\)/);
  assert.match(src, /reportPOValueByVendor\(monthPOs, isCountedPO\)/);
  assert.match(src, /Total POs: \$\{monthTotals\.count\}/);
  // The old raw sums over every PO must not come back.
  assert.doesNotMatch(src, /pos\.reduce\(\(s,\s*p\)\s*=>\s*s\s*\+\s*\(Number\(p\.amount\)/);
  assert.doesNotMatch(src, /monthPOs\.reduce\(/);
  assert.doesNotMatch(src, /Total POs: \$\{monthPOs\.length\}/);
});

// ── Follow-up: the two Reports Dashboard charts (watcher, 2026-12-11) ──────────
const CHART_POS = [
  { id: "C-1", vendor: "Acme", amount: 1000, status: "approved",  date: "2026-11-05" },
  { id: "C-2", vendor: "Acme", amount: 500,  status: "rejected",  date: "2026-11-06" },
  { id: "C-3", vendor: "Bolt", amount: 9000, status: "cancelled", date: "2026-11-07" },
  { id: "C-4", vendor: "Bolt", amount: 200,  status: "received",  date: "2026-12-02" },
];

test("Monthly Purchase Value chart leaves rejected and cancelled POs out", () => {
  const rows = reportMonthlyPOValue(CHART_POS, isCountedPO);
  assert.equal(rows.reduce((s, r) => s + r.amount, 0), 1200);
  assert.deepEqual(rows.map((r) => r.amount), [1000, 200]);
});

test("Vendor-wise Purchase Value chart uses counted value only; rejected-only vendors have no bar", () => {
  const vendorRows = [
    { vendor: "Bolt", value: 9200, countedValue: 200,  countedOrders: 1 },
    { vendor: "Acme", value: 1500, countedValue: 1000, countedOrders: 1 },
    { vendor: "Zed",  value: 700,  countedValue: 0,    countedOrders: 0 },
  ];
  assert.deepEqual(reportVendorChartRows(vendorRows, 8), [{ name: "Acme", value: 1000 }, { name: "Bolt", value: 200 }]);
  assert.deepEqual(reportVendorChartRows([{ vendor: "A very long vendor name", countedValue: 5, countedOrders: 1 }]), [{ name: "A very long v…", value: 5 }]);
});

test("HistoryPage charts are built from the counted-PO helpers", () => {
  const src = read("src/modules/reports/HistoryPage.jsx");
  assert.match(src, /const monthlyPurchase = reportMonthlyPOValue\(pos, isCountedPO\);/);
  // 2026-12-11 (owner 11:47): the vendor chart is all-time from the POs, not from the filtered vendorRows.
  assert.match(src, /const vendorPurchase = reportVendorChartFromPOs\(pos, isCountedPO, 8\);/);
  assert.doesNotMatch(src, /reportVendorChartRows\(vendorRows/);
  assert.match(src, /if \(isCountedPO\(p\)\) \{ vendorMap\[vk\]\.countedOrders\+\+; vendorMap\[vk\]\.countedValue \+= Number\(p\.amount\) \|\| 0; \}/);
  assert.doesNotMatch(src, /vendorRows\.slice\(0, 8\)\.map/);
  assert.doesNotMatch(src, /map\[key\] = \(map\[key\] \|\| 0\) \+ \(p\.amount \|\| 0\)/);
});
