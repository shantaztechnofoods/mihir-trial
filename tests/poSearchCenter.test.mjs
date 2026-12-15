// fix/po-search-center (2026-12-15) — Order Pipeline → 🔍 Search (POSearchCenter).
// Each test failed on main before this fix:
//   1. the Status filter had no "partial" option (partly received POs could not be filtered);
//   2. a From / To date filter dropped every PO whose date is "2 Dec 2026" (text compared with "2026-12-01");
//   3. newest-first sort compared dates as text ("9 Dec" after "10 Dec");
//   4. a number item code / PO id crashed the whole Search view on the first keystroke (no toLowerCase).
// Renders the real component with react-dom/server (tests/helpers/renderJsx.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadJsx } from "./helpers/renderJsx.mjs";

const { render, S } = await loadJsx({ S: "src/modules/order-pipeline/POSearchCenter.jsx" });
const noop = () => {};
const draw = (pos, over = {}) => render(S.POSearchCenter, {
  pos, searchQ: "", setSearchQ: noop, searchStatus: "all", setSearchStatus: noop,
  searchPurchaseType: "all", setSearchPurchaseType: noop,
  searchDateFrom: "", setSearchDateFrom: noop, searchDateTo: "", setSearchDateTo: noop,
  page: 0, setPage: noop, pageSize: 50, onOpenPO: noop, ...over,
});
const li = (code, name = "Part") => ({ code, name, qty: 1, rate: 1, amount: 1 });
const idsIn = (html) => [...html.matchAll(/>(PO-\d+)<\/td>/g)].map((m) => m[1]);

test("Status filter offers 'partial' (partly received POs)", () => {
  const html = draw([]);
  assert.match(html, /<option value="partial">partial<\/option>/);
});

test("From / To date filter keeps a PO dated '2 Dec 2026' (display form) inside the range", () => {
  const pos = [
    { id: "PO-1", vendor: "A", status: "ordered", date: "2 Dec 2026", lineItems: [li("X")] },
    { id: "PO-2", vendor: "A", status: "ordered", poDate: "2026-12-03", date: "3 Dec 2026", lineItems: [li("X")] },
    { id: "PO-3", vendor: "A", status: "ordered", date: "20 Nov 2026", lineItems: [li("X")] },
  ];
  const ids = idsIn(draw(pos, { searchDateFrom: "2026-12-01", searchDateTo: "2026-12-31" }));
  assert.deepEqual(ids.sort(), ["PO-1", "PO-2"]);
});

test("newest first compares real dates, not text", () => {
  const pos = [
    { id: "PO-1", vendor: "A", status: "ordered", date: "9 Dec 2026" },
    { id: "PO-2", vendor: "A", status: "ordered", date: "10 Dec 2026" },
    { id: "PO-3", vendor: "A", status: "ordered", poDate: "2026-12-05" },
  ];
  assert.deepEqual(idsIn(draw(pos)), ["PO-2", "PO-1", "PO-3"]);
});

test("Date column shows one form ('5 Dec 2026'), never the raw '2026-12-05'", () => {
  const html = draw([{ id: "PO-3", vendor: "A", status: "ordered", poDate: "2026-12-05" }]);
  assert.doesNotMatch(html, /2026-12-05/);
  assert.match(html, /5 Dec 2026/);
});

test("searching does not crash on a number item code or PO id, and finds it", () => {
  const pos = [
    { id: "PO-1", vendor: "A", status: "ordered", lineItems: [li(12345, "Numeric part")] },
    { id: 7, vendor: null, status: "ordered", lineItems: [null, li("Y")] },
  ];
  let html;
  assert.doesNotThrow(() => { html = draw(pos, { searchQ: "123" }); });
  assert.deepEqual(idsIn(html), ["PO-1"]);
});
