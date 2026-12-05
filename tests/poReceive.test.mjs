// Node tests for src/utils/poReceive.js — partial PO receive ("Receive only what actually arrived", 5 Dec)
// plus static checks that every Mark Received path goes through the Receive goods sheet and that
// handleReceivePO uses the received qty for stock, the RPC lines, pending auto-fulfil and inward rows.
//
// Run:  node --test tests/poReceive.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  clampReceived, buildReceiveRows, receiveTotals, shortNote, shortLineText, withReceivedQty, receivedLabel,
} from "../src/utils/poReceive.js";

const lines = [
  { code: "SS-M8", name: "SS Bolt M8", unit: "Nos", qty: 100, rate: 2 },
  { code: "GSK-1", name: "Gasket", unit: "Pcs", qty: 10, rate: 5 },
];

test("clampReceived keeps the value inside 0..ordered", () => {
  assert.equal(clampReceived(80, 100), 80);
  assert.equal(clampReceived(150, 100), 100);
  assert.equal(clampReceived(-5, 100), 0);
  assert.equal(clampReceived("", 100), 0);
  assert.equal(clampReceived("abc", 100), 0);
  assert.equal(clampReceived("2.5", 10), 2.5);
});

test("buildReceiveRows: no received list means every line arrived in full (backward compatible)", () => {
  const rows = buildReceiveRows(lines);
  assert.deepEqual(rows.map((r) => r.received), [100, 10]);
  assert.deepEqual(rows.map((r) => r.short), [0, 0]);
  assert.equal(receiveTotals(rows).anyShort, false);
});

test("buildReceiveRows: short line, clamped over-entry", () => {
  const rows = buildReceiveRows(lines, [80, 999]);
  assert.equal(rows[0].received, 80);
  assert.equal(rows[0].short, 20);
  assert.equal(rows[1].received, 10);
  const t = receiveTotals(rows);
  assert.deepEqual([t.received, t.ordered, t.short, t.anyShort], [90, 110, 20, true]);
});

test("shortNote and shortLineText read plainly", () => {
  const rows = buildReceiveRows(lines, [80, 10]);
  assert.deepEqual(shortNote(rows[0]), { kind: "short", text: "Short by 20 Nos" });
  assert.deepEqual(shortNote(rows[1]), { kind: "full", text: "Full" });
  assert.equal(shortLineText(rows[0]), "Short received: SS Bolt M8 — 80 of 100 (short 20)");
});

test("withReceivedQty keeps ordered qty and adds receivedQty; receivedLabel shows only short lines", () => {
  const out = withReceivedQty(lines, buildReceiveRows(lines, [80, 10]));
  assert.equal(out[0].qty, 100);
  assert.equal(out[0].receivedQty, 80);
  assert.equal(receivedLabel(out[0]), "80 / 100 received");
  assert.equal(receivedLabel(out[1]), null);
  assert.equal(receivedLabel(lines[0]), null); // old POs without receivedQty
});

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("every Mark Received path opens the Receive goods sheet", () => {
  const page = read("src/modules/order-pipeline/OrderPipelinePage.jsx");
  assert.match(page, /const handleReceive = \(poId\) => \{\s*const po = pos\.find\(\(p\) => p\.id === poId\);\s*if \(po\) setReceiveSheet\(po\);/);
  assert.match(page, /receiveSheet && canDo\("pipeline","receive"\) && \(\s*<ReceiveGoodsSheet/);
  const purchase = read("src/modules/order-pipeline/PurchasePage.jsx");
  assert.doesNotMatch(purchase, /onReceivePO\((detailPO|po)\.id\)/);
  assert.match(purchase, /onReceivePO\(id, lines\)/);
  const sheet = read("src/modules/order-pipeline/ReceiveGoodsSheet.jsx");
  assert.match(sheet, /Receive goods/);
  assert.match(sheet, /`Receive \$\{totals\.received\} of \$\{totals\.ordered\}`/);
});

test("handleReceivePO uses the received qty everywhere stock moves", () => {
  const h = read("src/modules/order-pipeline/handlers.js");
  assert.match(h, /const handleReceivePO = async \(id, receivedLines\) =>/);
  assert.match(h, /const got = rcvQty\(li, i\);\s*let rem = got;/);                      // pending auto-fulfil
  assert.match(h, /qty: roundQty\(Math\.max\(0, \(Number\(rcvQty\(li, i\)\) \|\| 0\)/);  // receive_po lines
  assert.match(h, /item\.stock \+ \(Number\(rcvQty\(li, i\)\) \|\| 0\) - deduct/);        // local stock
  assert.match(h, /qty:\s+rcvQty\(li, i\),/);                                              // inward rows on screen
  assert.match(h, /type: "po_short_received"/);
});

test("Reverse Receive takes back only what came in and clears receivedQty", () => {
  const h = read("src/modules/order-pipeline/handlers.js");
  const r = h.slice(h.indexOf("const handleReverseReceive"));
  assert.match(r, /const gotQty = \(li\) => \(li\.receivedQty !== undefined/);
  assert.match(r, /item\.stock - gotQty\(li\)/);
  assert.match(r, /updateStockAndHistory\(li\.category, li\.code, -gotQty\(li\)/);
  assert.match(r, /lineItems: clearedLines/);
});
