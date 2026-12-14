// perf/smooth-ops (2026-12-14; owner 12:16: "the app feels slow, operations are not smooth").
// Speed only: no number, rule, permission or word changes (owner 11:57: no logic change).
// 1. A realtime / catch-up refetch that changed nothing keeps the SAME list object, so React
//    skips the re-render of the App shell and the open page (src/realtime/shareStructure.js).
//    Changed rows are taken from the fresh list; unchanged row objects are reused.
// 2. The bell's flat item copy is rebuilt only when `items` changes (App.jsx).
// 3. Pending Stock and Order Pipeline build their derived lists once per data change, not on
//    every keystroke (useMemo) — same values, rendered below.
// Browser proof: tests/e2e/inp-guard.mjs + frame-budget.mjs in CI "e2e perf (report-only)".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shareStructure, adoptShared } from "../src/realtime/shareStructure.js";
import { loadJsx } from "./helpers/renderJsx.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const clone = (v) => JSON.parse(JSON.stringify(v));

// ── shareStructure ─────────────────────────────────────────────────────────
const rows = () => [
  { id: 1, code: "A", stock: 5, history: [{ d: "1 Dec", q: 2 }] },
  { id: 2, code: "B", stock: 0, history: [] },
  { id: 3, code: "C", stock: 9, tags: { x: 1 } },
];

test("an unchanged refetch returns the previous list itself (React skips the re-render)", () => {
  const prev = rows();
  assert.equal(shareStructure(prev, clone(prev)), prev);
  const map = { Mechanical: rows(), Electrical: [] };
  assert.equal(shareStructure(map, clone(map)), map, "items map (category -> rows) too");
});

test("one changed row: new list, the other rows keep their object, values equal the fresh list", () => {
  const prev = rows();
  const next = clone(prev); next[1].stock = 7;
  const out = shareStructure(prev, next);
  assert.notEqual(out, prev);
  assert.deepEqual(out, next);
  assert.equal(out[0], prev[0]); assert.equal(out[2], prev[2]);
  assert.notEqual(out[1], prev[1]);
  assert.equal(out[1].history, prev[1].history, "even the unchanged part of a changed row is reused");
});

test("insert / delete / reorder by id keeps the untouched rows shared and the fresh order", () => {
  const prev = rows();
  const next = [{ id: 9, code: "N", stock: 1 }, ...clone(prev).reverse().filter((r) => r.id !== 2)];
  const out = shareStructure(prev, next);
  assert.deepEqual(out, next);
  assert.equal(out[1], prev[2]); assert.equal(out[2], prev[0]);
  assert.equal(out[0], next[0]);
});

test("added / removed keys, nested arrays, Dates and NaN are compared correctly", () => {
  const prev = { a: 1, b: [1, 2], d: new Date(5), n: NaN };
  assert.equal(shareStructure(prev, { a: 1, b: [1, 2], d: new Date(5), n: NaN }), prev);
  assert.deepEqual(shareStructure(prev, { a: 1, b: [1, 2, 3], d: new Date(5), n: NaN }).b, [1, 2, 3]);
  const gone = shareStructure(prev, { a: 1, b: [1, 2], d: new Date(5) });
  assert.equal("n" in gone, false);
  const more = shareStructure(prev, { a: 1, b: [1, 2], d: new Date(5), n: NaN, z: 0 });
  assert.equal(more.z, 0); assert.notEqual(more, prev);
  assert.equal(shareStructure(prev, { ...prev, d: new Date(6) }).d.getTime(), 6);
  assert.equal(shareStructure([{ id: 1, v: 0 }], [{ id: 1, v: null }])[0].v, null, "0 -> null is a change");
});

test("a list flagged stale (offline cache) is never kept; null / undefined pass through", () => {
  const prev = rows(); Object.defineProperty(prev, "stale", { value: true, enumerable: false });
  const next = clone(prev);
  assert.equal(shareStructure(prev, next), next);
  assert.equal(shareStructure(null, next), next);
  assert.equal(shareStructure(prev, undefined), undefined);
  assert.equal(adoptShared(next)(rows()).length, 3, "setState updater form");
});

// ── wiring (keeps the fixes in place) ──────────────────────────────────────
test("App: every realtime list refetch goes through adoptShared", () => {
  const app = read("src/app/App.jsx");
  for (const setter of ["setItems", "setPos", "setInwardLog", "setOutwardLog", "setMachineLog", "setPendingLog", "setHandovers",
    "setBomDefs", "setChecklistTemplates", "setVendorList", "setFollowUps", "setPendingHandoverItems", "setChecklistResponses",
    "setDeptRatings", "setAttachments"])
    assert.match(app, new RegExp(`${setter}\\(adoptShared\\(`), `${setter} keeps unchanged rows`);
  assert.match(app, /const allItemsForNotif = flatItemsForBell\(safeItems\);/, "bell flat copy cached per items object");
  assert.match(app, /const bellFlatCache = new WeakMap\(\);/);
});

test("Pending Stock and Order Pipeline derived lists are memoised", () => {
  const pend = read("src/modules/pending-stock/PendingPage.jsx");
  assert.match(pend, /const allFlat {2}= useMemo\(/);
  assert.match(pend, /const findItem = \(code\) => pendingItemByCode\.get\(code\);/, "O(1) lookup, not a scan per pending line");
  assert.match(pend, /const \{ enriched, groups \} = useMemo\(/);
  assert.match(pend, /\}, \[pendingLog, pendingItemByCode\]\);/);
  assert.match(pend, /const machineByIssue = useMemo\(/);
  const pipe = read("src/modules/order-pipeline/OrderPipelinePage.jsx");
  for (const name of ["allItems", "coveredByActivePO", "lowStock", "approvalPOs", "makeOrderPOs", "receivedPOs", "vendorsWithPreferredLowStock"])
    assert.match(pipe, new RegExp(`const ${name} *= useMemo\\(`), `${name} memoised`);
});

// ── same output ────────────────────────────────────────────────────────────
test("Pending Stock renders the same counts (first item of a code wins, stock shared in order)", async () => {
  const { render, P } = await loadJsx({ P: "src/modules/pending-stock/PendingPage.jsx" });
  const items = { Mechanical: [{ id: 1, code: "BRG", name: "Bearing", unit: "Nos", stock: 3, status: "safe" }], Electrical: [{ id: 2, code: "BRG", name: "Dup", unit: "Nos", stock: 99 }] };
  const pendingLog = [
    { id: 11, code: "BRG", name: "Bearing", qty: 2, pendingQty: 2, issueId: 501, bomKey: "M-10", date: "1 Dec 2026" },
    { id: 12, code: "BRG", name: "Bearing", qty: 2, pendingQty: 2, issueId: 502, bomKey: "M-10", date: "2 Dec 2026" },
  ];
  const h = render(P.PendingPage, { pendingLog, items, bomDefs: {}, machineLog: [], onClearPending: () => {}, onFulfillPending: () => {}, onFulfillGroup: () => {}, handleUpdateStock: () => {} });
  assert.match(h, />2<\/div>/, "2 machines waiting");
  assert.match(h, /Bearing/);
});

test("Order Pipeline renders the same low-stock and PO column counts", async () => {
  const { render, O } = await loadJsx({ O: "src/modules/order-pipeline/OrderPipelinePage.jsx" });
  const items = { Mechanical: [
    { id: 1, code: "LOW1", name: "Low one", unit: "Nos", stock: 0, min: 5, status: "critical" },
    { id: 2, code: "LOW2", name: "Low two", unit: "Nos", stock: 2, min: 5, status: "warning" },
    { id: 3, code: "OK", name: "Fine", unit: "Nos", stock: 50, min: 5, status: "safe" },
  ] };
  const pos = [
    { id: "PO-1", status: "pending", vendor: "V", lineItems: [{ code: "LOW2", qty: 1 }], date: "1 Dec 2026" },
    { id: "PO-2", status: "approved", vendor: "V", lineItems: [], date: "1 Dec 2026" },
    { id: "PO-3", status: "received", vendor: "V", lineItems: [], date: "1 Dec 2026", receivedDate: "2 Dec 2026" },
  ];
  const h = render(O.OrderPipelinePage, { items, pos, vendorList: [{ id: 1, name: "V" }], followUps: [], onUpdatePO: () => {}, onCreatePO: () => {}, onReceivePO: () => {}, onConfirmOrder: () => {}, onFollowUpDone: () => {}, onDeletePO: () => {} });
  assert.match(h, /Low one/, "critical item without a PO is in Low Stock");
  assert.doesNotMatch(h, /Low two/, "item covered by an active PO is not");
  assert.match(h, /PO-1/); assert.match(h, /PO-2/); assert.match(h, /PO-3/);
});
