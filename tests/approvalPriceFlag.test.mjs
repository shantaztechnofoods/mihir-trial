// tests/approvalPriceFlag.test.mjs — PO approval "costlier than last time" flag.
import { test } from "node:test";
import assert from "node:assert/strict";
import { costlierLines, costlierLabel } from "../src/utils/priceHistory.js";

const li = (code, rate, qty = 1) => ({ code, name: code, unit: "pcs", qty, rate, amount: rate * qty });
const past = [
  { id: "PO-1", vendor: "A", status: "received", poDate: "2026-10-01", lineItems: [li("BOLT", 10), li("NUT", 5), li("WASH", 2)] },
  { id: "PO-2", vendor: "A", status: "received", poDate: "2026-11-01", lineItems: [li("BOLT", 13)] },
  { id: "PO-3", vendor: "B", status: "rejected", poDate: "2026-11-20", lineItems: [li("NUT", 1)] },
];

test("counts only lines dearer than the last price; max % is the biggest rise", () => {
  const po = { id: "PO-9", status: "pending", poDate: "2026-12-05",
    lineItems: [li("BOLT", 16), li("NUT", 6), li("WASH", 2), li("NEW", 99)] };
  const r = costlierLines(po, [...past, po]);
  assert.equal(r.count, 2);
  assert.deepEqual(r.lines.map((l) => l.code), ["BOLT", "NUT"]);
  assert.equal(r.lines[0].last, 13, "compares with the latest price, not the oldest");
  assert.equal(Math.round(r.maxPct), 23);
  assert.equal(Math.round(r.lines[1].pct), 20, "rejected PO-3 is ignored");
});

test("cheaper, same and first-time lines give no flag; the PO never compares with itself", () => {
  const po = { id: "PO-9", status: "pending", poDate: "2026-12-05", lineItems: [li("BOLT", 12), li("WASH", 2), li("NEW", 5)] };
  assert.equal(costlierLines(po, [...past, po]).count, 0);
  assert.equal(costlierLines({ id: "X" }, past).count, 0);
  assert.equal(costlierLines(null, null).count, 0);
});

test("label wording", () => {
  assert.equal(costlierLabel({ count: 0, maxPct: 0 }), "");
  assert.equal(costlierLabel({ count: 1, maxPct: 23.4 }), "1 item costlier than last time · up to +23%");
  assert.equal(costlierLabel({ count: 2, maxPct: 31.6 }), "2 items costlier than last time · up to +32%");
  assert.equal(costlierLabel(), "");
});
