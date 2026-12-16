// 2026-12-16 — perf/history-memo (perf audit: History & Reports re-built every tab on every key).
//
// Before: each search key (after the 200 ms debounce), filter change, tab click and "more rows"
// slice re-ran all 8 tabs' lists on History & Reports — 5,000 audit rows, every export copy, the
// inventory movement merge + date sort, the stock sort and the all-time Reports charts.
// Now: the search is deferred (useDeferredValue), every tab's list is memoised, and a tab that is
// not open gets an empty list (its rows are built when it opens). Same rows, same order, same
// exports. These tests pin that, and render every tab on the server with real and broken data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadJsx } from "./helpers/renderJsx.mjs";

const src = readFileSync(new URL("../src/modules/reports/HistoryPage.jsx", import.meta.url), "utf8");
const jsx = loadJsx({ History: "src/modules/reports/HistoryPage.jsx" });

test("perf: History search is deferred and every tab's list is memoised", () => {
  assert.match(src, /const deferredSearch = useDeferredValue\(search\);/);
  assert.match(src, /const q = deferredSearch\.toLowerCase\(\);/);
  assert.doesNotMatch(src, /const q = search\.toLowerCase\(\)/, "lists must filter on the deferred search");
  for (const name of ["activityRows", "activityExport", "purchaseRows", "purchaseExport", "machineRows", "machineExport",
    "invMapped", "invRows", "invExport", "stockFlat", "stockReportRows", "stockReportExport", "lowStockRows", "lowStockExport",
    "vendorRows", "vendorExport", "pendingFulfilled", "pendingCurrentRows", "pendingFulfilledRows", "pendingAllRows"]) {
    assert.match(src, new RegExp(`const ${name} = useMemo\\(`), `${name} must be memoised`);
  }
  assert.match(src, /const \{ monthlyPurchase, monthlyPurchaseChart, vendorPurchase, machineStatus, stageBreakdown, invConsumption, inwardByMonth \} = useMemo\(/);
  assert.match(src, /\}, \[tab, pos, machineLog, outwardLog, inwardLog\]\);/, "Reports charts depend only on the data, not on the filters");
  assert.match(src, /const matchDate = useCallback\(\(dateStr\) => matchDateRange\(dateStr, dateFrom, dateTo\), \[dateFrom, dateTo\]\);/);
});

test("perf: a tab that is not open does not build its rows", () => {
  for (const [name, id] of [["activityRows", "activity"], ["purchaseRows", "purchase"], ["machineRows", "machine"],
    ["lowStockRows", "lowstock"], ["pendingCurrentRows", "pending"], ["pendingFulfilledRows", "pending"]]) {
    assert.match(src, new RegExp(`const ${name} = useMemo\\(\\(\\) => tab !== "${id}" \\? HR_NONE : `), name);
  }
  assert.match(src, /if \(tab !== "inventory"\) return HR_NONE;/);
  assert.match(src, /if \(tab !== "vendor"\) return HR_NONE;/);
  assert.match(src, /if \(tab !== "reports"\) return \{\};/);
  assert.match(src, /const stockTabOpen = tab === "stock" \|\| tab === "lowstock";/);
  // The app still opens on Activity Log (initialTab is for tests only).
  assert.match(src, /initialTab = "activity" \}\) \{/);
  assert.match(src, /useState\(initialTab\)/);
});

const DATA = {
  auditLog: [
    { id: 1, ts: "2026-12-10T05:00:00.000Z", type: "po_created", module: "Purchase", action: "PO created", ref: "PO-1", vendor: "Acme", itemCode: "A1", qty: 2, amount: 500 },
    { id: 2, ts: "2026-12-11T05:00:00.000Z", type: "pending_fulfilled", module: "Pending", action: "Pending fulfilled", ref: "M1", itemCode: "B2", itemName: "Nut", qty: 3, date: "2026-12-11" },
    { id: 3, ts: "2026-12-12T05:00:00.000Z", type: "stock_adjust", module: "Inventory", action: "Adjusted", ref: "", itemCode: "A1" },
  ],
  pos: [
    { id: "PO-1", vendor: "Acme", date: "2026-12-10", status: "received", amount: 500, lineItems: [{ code: "A1", name: "Bolt", qty: "5", unit: "Nos", rate: 100 }] },
    { id: "PO-2", vendor: "Bolt Co", date: "2026-12-11", status: "approved", amount: "300", lineItems: [{ code: "B2", name: "Nut", qty: 3, unit: "Nos", rate: 100 }] },
  ],
  inwardLog: [{ id: "i1", date: "2026-12-10", code: "A1", item: "Bolt", qty: 5, unit: "Nos", vendor: "Acme", fromPO: "PO-1" }],
  outwardLog: [{ id: "o1", date: "2026-12-12", type: "manual", ref: "OUT-1", label: "Issue", items: [{ code: "B2", name: "Nut", issueQty: "4" }] }],
  pendingLog: [{ id: "p1", code: "C3", name: "Washer", bomKey: "M1", serialNo: "S1", pendingQty: 2, date: "2026-12-12" }],
  machineLog: [{ id: 1, bomKey: "M1", bomLabel: "Mixer", serialNo: "S1", stage: "Assembly", status: "active", createdDate: "2026-12-09", history: [{}, {}] }],
  items: { Hardware: [
    { code: "B2", name: "Nut", stock: 1, min: 10, unit: "Nos", status: "critical", vendorLinks: [{ role: "Preferred", vendorName: "Bolt Co" }] },
    { code: "A1", name: "Bolt", stock: 50, min: 5, unit: "Nos", status: "safe", lastPurchaseRate: 100 },
  ] },
  vendorList: [{ id: 1, name: "Acme" }, { id: 2, name: "Bolt Co" }], bomDefs: {}, settings: {},
};

test("every History tab still shows its rows when it is opened", async () => {
  const { render, History } = await jsx;
  const html = (tab) => render(History.HistoryPage, { ...DATA, initialTab: tab }).replace(/<!-- -->/g, "");
  assert.match(html("activity"), /3 records/);
  assert.match(html("activity"), /PO created/);
  assert.match(html("purchase"), /2 purchase orders/);
  assert.match(html("purchase"), /PO-2/);
  assert.match(html("machine"), /Mixer/);
  const inv = html("inventory");
  assert.ok(inv.indexOf("OUT-1") > -1 && inv.indexOf("PO-1") > inv.indexOf("OUT-1"), "movement: newest first (12 Dec issue before 10 Dec inward)");
  const stock = html("stock");
  assert.ok(stock.indexOf(">A1<") > -1 && stock.indexOf(">A1<") < stock.indexOf(">B2<"), "stock sorted by code");
  const low = html("lowstock");
  assert.match(low, /Nut/);
  assert.doesNotMatch(low, />Bolt</, "a safe item is not on Low Stock");
  const ven = html("vendor");
  assert.match(ven, /Acme/); assert.match(ven, /Bolt Co/);
  const pend = html("pending");
  assert.match(pend, /Washer/); assert.match(pend, /Fulfilled/);
  assert.match(html("reports"), /Inward Report — Entries per Month/);
});

test("every History tab renders with missing / broken data (no crash)", async () => {
  const { render, History } = await jsx;
  const junk = { auditLog: [{ ts: null, type: "x", details: null }], pos: [{ id: 1, items: null, date: null }], inwardLog: [{ date: "bad" }],
    outwardLog: [{}], pendingLog: [{}], machineLog: [{ id: 3, bomKey: null, serialNo: null, stage: null, status: null }],
    items: { Cat: [{ code: "A", stock: null, min: null }] }, vendorList: [], bomDefs: {}, settings: null };
  const empty = { auditLog: [], pos: [], inwardLog: [], outwardLog: [], pendingLog: [], machineLog: [], items: {}, vendorList: [], bomDefs: {} };
  for (const t of History.HR_TABS.map((x) => x.id)) {
    assert.doesNotThrow(() => render(History.HistoryPage, { ...junk, initialTab: t }), `junk data, tab ${t}`);
    assert.doesNotThrow(() => render(History.HistoryPage, { ...empty, initialTab: t }), `no data, tab ${t}`);
  }
});

test("index.html preconnects to both Google Fonts hosts", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com" \/>/);
  assert.match(html, /<link rel="preconnect" href="https:\/\/fonts\.gstatic\.com" crossorigin \/>/);
});
