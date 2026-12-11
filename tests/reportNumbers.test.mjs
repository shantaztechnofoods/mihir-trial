// 2026-12-11 — fix/report-numbers-rack-zero (owner approval 11:47, numbers audit 10-numbers.md).
// Every CONFIRMED wrong number on History & Reports / Analytics / Dashboard / Report Center gets a
// test here that fails on the old code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { isCountedPO } from "../src/modules/analytics/poAnalytics.js";
import { reportMonthlyPOValue, reportVendorChartFromPOs } from "../src/modules/reports/poTotals.js";
import { inwardEntriesByMonth, unitsLabel, machinesCompletedSince, THIS_DEVICE } from "../src/modules/reports/reportNumbers.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// #1 — the stores load newest first; the chart must still read oldest → newest.
test("#1 Monthly Purchase Value runs oldest → newest even when POs arrive newest first", () => {
  const pos = [
    { status: "received", amount: 10, date: "2026-12-02" },
    { status: "received", amount: 20, date: "2026-10-05" },
    { status: "received", amount: 30, date: "2026-07-09" },
    { status: "received", amount: 40, date: "2025-12-20" },
    { status: "received", amount: 5,  date: "2026-10-28" },
  ];
  const rows = reportMonthlyPOValue(pos, isCountedPO);
  assert.deepEqual(rows.map((r) => r.amount), [40, 30, 25, 10]);
  assert.equal(rows[0].month, new Date("2025-12-20").toLocaleString("en-IN", { month: "short", year: "2-digit" }));
});

test("#1 Inward by Month runs oldest → newest", () => {
  const rows = inwardEntriesByMonth([
    { date: "2026-12-01", qty: 1, unit: "Nos" },
    { date: "2026-05-01", qty: 1, unit: "Nos" },
    { date: "2026-06-01", qty: 1, unit: "Nos" },
  ]);
  assert.deepEqual(rows.map((r) => r.month), ["2026-05-01", "2026-06-01", "2026-12-01"].map((d) => new Date(d).toLocaleString("en-IN", { month: "short", year: "2-digit" })));
});

// #2 — all-time, not cut by the date / vendor / search set on another tab.
test("#2 Vendor-wise chart is built from all counted POs, not the filtered Vendor History rows", () => {
  const pos = [
    { vendor: "Acme", amount: 1000, status: "received", date: "2026-01-02" },
    { vendor: "Bolt", amount: 300,  status: "approved", date: "2026-12-02" },
    { vendor: "Acme", amount: 700,  status: "rejected", date: "2026-12-02" },
    { vendor: "Zed",  amount: 0,    status: "ordered",  date: "2026-12-02" },
  ];
  assert.deepEqual(reportVendorChartFromPOs(pos, isCountedPO, 8), [{ name: "Acme", value: 1000 }, { name: "Bolt", value: 300 }]);
  const src = read("src/modules/reports/HistoryPage.jsx");
  assert.match(src, /const vendorPurchase = reportVendorChartFromPOs\(pos, isCountedPO, 8\);/);
});

// #8 — Nos, Meter and Pcs are never added together.
test("#8 Inward by Month counts entries; quantities stay per unit", () => {
  const rows = inwardEntriesByMonth([
    { date: "2026-11-03", qty: 335, unit: "Nos" },
    { date: "2026-11-04", qty: 38, unit: "Meter" },
    { date: "2026-11-05", qty: 31, unit: "Pcs" },
    { date: "2026-11-06", qty: 5, unit: "Nos" },
    { date: "", qty: 99, unit: "Nos" },
    null,
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].entries, 4);
  assert.deepEqual(rows[0].units, { Nos: 340, Meter: 38, Pcs: 31 });
  assert.equal(unitsLabel(rows[0].units), "340 Nos · 38 Meter · 31 Pcs");
  const src = read("src/modules/reports/HistoryPage.jsx");
  assert.doesNotMatch(src, /map\[key\] = \(map\[key\] \|\| 0\) \+ \(e\.qty \|\| 0\)/);
  assert.match(src, /dataKey="entries"/);
  assert.match(src, /Inward Report — Entries per Month/);
});

// #11 — "Completed" in the Auto Monthly Report.
test("#11 monthly report Completed = completed this month by completedDate, wherever it started", () => {
  const since = new Date(2026, 11, 1).getTime();
  const log = [
    { id: 1, status: "completed", createdDate: "20 Nov 2026", completedDate: "2026-12-03" },  // started last month → counts
    { id: 2, status: "completed", createdDate: "2 Dec 2026",  completedDate: "5 Dec 2026" },  // counts
    { id: 3, status: "completed", createdDate: "1 Nov 2026",  completedDate: "2026-11-28" },  // last month → no
    { id: 4, status: "active",    createdDate: "3 Dec 2026" },                                 // not completed → no
    { id: 5, status: "completed", createdDate: "3 Dec 2026" },                                 // no completedDate → no
  ];
  assert.deepEqual(machinesCompletedSince(log, since).map((m) => m.id), [1, 2]);
  const src = read("src/modules/reports/HistoryPage.jsx");
  assert.match(src, /const completedMachines = machinesCompletedSince\(machineLog, monthStart\.getTime\(\)\);/);
  assert.doesNotMatch(src, /const completedMachines = monthMachines\.filter/);
});

// #3 — audit numbers read from this device's local copy say so.
test("#3 audit counts read from the local copy are labelled (this device)", () => {
  assert.equal(THIS_DEVICE, "(this device)");
  const src = read("src/modules/reports/HistoryPage.jsx");
  assert.match(src, /Total Actions Logged \$\{THIS_DEVICE\}/);
  assert.match(src, /Fulfilled \{THIS_DEVICE\}/);
  assert.match(src, /countOf\(activityRows\.length, "record"\)\} \{THIS_DEVICE\}/);
});
