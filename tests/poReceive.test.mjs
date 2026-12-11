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

test("handleReceivePO uses the received qty everywhere stock moves (planned once per item code)", () => {
  const h = read("src/modules/order-pipeline/handlers.js");
  assert.match(h, /const handleReceivePO = async \(id, receivedLines\) =>/);
  // hardening B #3: with Supabase only saved rows (with an id) are filled; local mode fills every row as before
  assert.match(h, /const fillable = isSupabaseEnabled\(\) \? pendingLog\.filter\(\(p\) => p\.id != null\) : pendingLog;/);
  assert.match(h, /const lineDeductions = planPendingFill\(po\.lineItems \|\| \[\], rcvQty, fillable\);/); // pending auto-fulfil
  assert.match(h, /const netAdded = netByCode\(po\.lineItems \|\| \[\], rcvQty, lineDeductions\);/);
  assert.match(h, /const arrivedByCode = receivedByCode\(po\.lineItems \|\| \[\], rcvQty\);/);
  assert.match(h, /Object\.entries\(netAdded\)\.map\(\(\[code, qty\]\) => \(\{ code, qty: roundQty\(qty\), received: roundQty\(arrivedByCode\[code\] \?\? qty\) \}\)\)/); // receive_po lines: stock = net, inward = arrived (079)
  assert.match(h, /const newStock    = Math\.max\(0, item\.stock \+ added\);/);       // local stock, once per code
  assert.match(h, /const inwardEntries = inwardRowsAfterFill\(po\.lineItems \|\| \[\], arrivedByCode\)/); // inward row = what arrived (owner rule, 075)
  assert.match(h, /const dbRowIndex = new Map\(inwardRowsAfterFill\(po\.lineItems \|\| \[\], rpcRes\?\.inward_qty === "arrived" \? arrivedByCode : netAdded\)/); // inward_ids mapped by line (079 arrived, 075 net)
  assert.doesNotMatch(h, /lineDeductions\[li\.code\] = /);
  assert.match(h, /type: "po_short_received"/);
  // 2026-12-11 (owner yes 11:47): the receive also answers the status it left ("partial" / "received").
  assert.match(h, /return \{ success: true, status: finalStatus \};\n  \};\n\n  const handleDeletePO/);
});

test("Reverse Receive takes back only what the receive added and gives the pending rows back", () => {
  const h = read("src/modules/order-pipeline/handlers.js");
  const r = h.slice(h.indexOf("const handleReverseReceive"));
  assert.match(r, /const gotQty = \(li\) => \(li\.receivedQty !== undefined/);
  // 2026-12-11: every receipt since the last reverse (a partly received PO may have had several), else the last one.
  assert.match(r, /const rec = receiveRecordSinceReverse\(po\.activityLog\) \|\| lastReceiveRecord\(po\.activityLog\);/);
  assert.match(r, /item\.stock - qty/);
  assert.match(r, /updateStockAndHistory\(codeCat\[code\], code, -qty,/);
  assert.match(r, /planPendingRestore\(rec\?\.fills \|\| \[\], pendingLog\)/);
  assert.match(r, /bulkCreatePending\(/);
  assert.match(r, /pendingReopened: reopen\.map/);
  assert.match(r, /pendingRestored: restore\.map/);
  assert.match(r, /lineItems: clearedLines/);
});

test("Receive screens wait for the receive and toast only on success; 0-qty PO can be closed", () => {
  const page = read("src/modules/order-pipeline/OrderPipelinePage.jsx");
  assert.match(page, /res = await onReceivePO\(poId, receivedLines\)/);
  assert.match(page, /if \(!res \|\| res\.success !== true\) return;\s*setReceiveToast\(poId\)/);
  const purchase = read("src/modules/order-pipeline/PurchasePage.jsx");
  assert.match(purchase, /res = await onReceivePO\(id, lines\)/);
  assert.match(purchase, /if \(res && res\.success === true\) showToast/);
  const sheet = read("src/modules/order-pipeline/ReceiveGoodsSheet.jsx");
  assert.match(sheet, /const nothing = !noQty && totals\.received <= 0;/);
  assert.match(sheet, /"Mark received \(no quantities\)"/);
});

// ── receiveMath.js (pure) ──
const RM = await import("../src/modules/order-pipeline/receiveMath.js");

test("same item on two PO lines: pending fill is aggregated per code, not overwritten / double-subtracted", () => {
  const po = [
    { code: "BOLT", name: "Bolt", qty: 10, category: "HW" },
    { code: "BOLT", name: "Bolt", qty: 5, category: "HW" },
    { code: "NUT", name: "Nut", qty: 4, category: "HW" },
  ];
  const pending = [
    { id: 1, code: "BOLT", issueId: "M1", pendingQty: 6, issueQty: 0 },
    { id: 2, code: "BOLT", issueId: "M2", pendingQty: 6, issueQty: 1 },
  ];
  const q = (li) => li.qty;
  const plan = RM.planPendingFill(po, q, pending);
  assert.equal(plan.BOLT.received, 15);
  assert.equal(plan.BOLT.deduct, 12);
  assert.equal(plan.BOLT.fMap.get("M1::BOLT"), 6);
  assert.equal(plan.BOLT.fMap.get("M2::BOLT"), 6);
  assert.equal(plan.NUT, undefined);
  const net = RM.netByCode(po, q, plan);
  assert.deepEqual(net, { BOLT: 3, NUT: 4 });     // 15 received − 12 filled; old code gave max(0,10−12)+max(0,5−12)=0
  // Inward rows on screen = what arrived per line (owner rule 075): 10 + 5 BOLT, 4 NUT
  assert.deepEqual(RM.inwardRowsAfterFill(po, RM.receivedByCode(po, q)).map((r) => [r.index, r.qty]), [[0, 10], [1, 5], [2, 4]]);
  // The DB is sent the net qty, so it writes rows for line 0 (3) and line 2 (4) only — ids map by line index.
  assert.deepEqual(RM.inwardRowsAfterFill(po, net).map((r) => [r.index, r.qty]), [[0, 3], [2, 4]]);
});

test("partial receive: received qty per line is used; nothing received -> no inward rows", () => {
  const po = [{ code: "A", qty: 10 }, { code: "", qty: 3 }, { code: "B", qty: 2 }];
  const got = [4, 3, 0];
  const q = (li, i) => got[i];
  const plan = RM.planPendingFill(po, q, [{ id: 9, code: "A", bomKey: "K", date: "1 Dec 2026", pendingQty: 1 }]);
  const net = RM.netByCode(po, q, plan);
  assert.deepEqual(net, { A: 3, B: 0 });
  assert.deepEqual(RM.inwardRowsAfterFill(po, net).map((r) => [r.index, r.qty]), [[0, 3]]);
});

test("Reverse plan: still-open rows are reopened, closed rows are restored; legacy POs have no record", () => {
  const fills = [
    { id: 1, key: "M1::BOLT", code: "BOLT", qty: 6, row: { id: 1, code: "BOLT", issueId: "M1", pendingQty: 6, issueQty: 0 } },
    { id: 2, key: "M2::BOLT", code: "BOLT", qty: 4, row: { id: 2, code: "BOLT", issueId: "M2", pendingQty: 6, issueQty: 1 } },
  ];
  const nowPending = [{ id: 2, code: "BOLT", issueId: "M2", pendingQty: 2, issueQty: 5 }];
  const { reopen, restore } = RM.planPendingRestore(fills, nowPending);
  assert.deepEqual(reopen.map((r) => [r.row.id, r.pendingQty, r.issueQty]), [[2, 6, 1]]);
  assert.deepEqual(restore.map((r) => [r.row.issueId, r.row.pendingQty, r.row.issueQty]), [["M1", 6, 0]]);
  const log = [{ action: "Created" }, { action: "Received", added: { BOLT: 3 }, fills }];
  assert.deepEqual(RM.lastReceiveRecord(log).added, { BOLT: 3 });
  assert.equal(RM.lastReceiveRecord([{ action: "Received", note: "old" }]), null);
});
