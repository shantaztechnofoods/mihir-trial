// PO partly received (owner yes 2026-12-11 11:47, item 2) — offline (localStorage) mode end to end, the pure
// helpers, reports, and the Order Pipeline screen (08-po #1, #4, #5). Each FIX test fails on main.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const { isSupabaseEnabled } = await import("../src/config/env.js");
const { createOrderPipelineHandlers } = await import("../src/modules/order-pipeline/handlers.js");
const { makeInFlight } = await import("../src/utils/inFlight.js");
const poReceive = await import("../src/utils/poReceive.js");
const { receiveRecordSinceReverse } = await import("../src/modules/order-pipeline/receiveMath.js");
const { receivedBetween, openPOs } = await import("../src/utils/ownerBrief.js");
const { isCountedPO, poAmount } = await import("../src/modules/analytics/poAnalytics.js");
const { pendingOrderStatus } = await import("../src/utils/pendingOrderStatus.js");

// App.jsx-like shell whose pos / items / followUps follow the state (as App re-creates the handlers every render).
function app(pos, stock = 2) {
  const st = { pos, items: { Mech: [{ code: "B1", name: "Bearing 6204", stock, min: 0, trend: [0, 0, 0, 0, 0], history: [] }] }, inward: [], followUps: [], pendingLog: [] };
  const audits = [], errors = [];
  const setter = (k) => (fn) => { st[k] = typeof fn === "function" ? fn(st[k]) : fn; };
  const inFlightRef = { current: makeInFlight() }, receivingRef = { current: new Set() };
  const handlers = () => createOrderPipelineHandlers({
    canDo: () => true, currentUser: { id: "u", role: "super_admin" }, flashStockError: (m) => errors.push(m),
    followUps: st.followUps, inFlightRef, items: st.items, logAudit: (a) => audits.push(a), notSaved: () => {}, saveFailed: () => {},
    notifyMachineComplete: () => {}, pendingLog: st.pendingLog, pos: st.pos, receivingRef, reconcileItems: () => {},
    setFollowUps: setter("followUps"), setInwardLog: setter("inward"), setItems: setter("items"), setPendingLog: setter("pendingLog"), setPos: setter("pos"),
  });
  return { st, audits, errors, handlers };
}
const PO = () => ({ id: "PO-2", status: "ordered", vendor: "Acme", orderedDate: "1 Dec 2026", amount: 1180, activityLog: [],
  lineItems: [{ code: "B1", name: "Bearing 6204", category: "Mech", unit: "Nos", qty: 10, rate: 100 }] });

test("offline mode is what this file tests", () => assert.equal(isSupabaseEnabled(), false));

test("FIX 08-po #1 (offline): receive 6 of 10, then the rest 4 — stock and inward exact, PO closes only when complete", async () => {
  const a = app([PO()], 2);
  const r1 = await a.handlers().handleReceivePO("PO-2", [6]);
  assert.equal(r1.success, true);
  assert.equal(a.st.pos[0].status, "partial");
  assert.equal(a.st.items.Mech[0].stock, 8);
  assert.equal(a.st.pos[0].lineItems[0].receivedQty, 6);
  assert.equal(a.st.followUps.length, 1, "a follow-up keeps it on the Order Pipeline board");
  const r2 = await a.handlers().handleReceivePO("PO-2", [4]);
  assert.equal(r2.success, true);
  assert.equal(a.st.pos[0].status, "received");
  assert.equal(a.st.items.Mech[0].stock, 12, "2 + 6 + 4");
  assert.equal(a.st.pos[0].lineItems[0].receivedQty, 10);
  assert.deepEqual(a.st.inward.map((e) => e.qty).sort(), [4, 6], "inward ledger = 6 + 4 = 10, no double row");
  assert.equal(a.st.followUps.length, 0);
  assert.equal(a.audits.filter((x) => x.type === "po_received").length, 2);
  const r3 = await a.handlers().handleReceivePO("PO-2", [1]);
  assert.equal(r3.success, false, "a complete PO cannot be received again");
  assert.equal(a.st.items.Mech[0].stock, 12);
});

test("LOCK (offline): a full receive closes the PO in one go, as before", async () => {
  const a = app([PO()], 0);
  await a.handlers().handleReceivePO("PO-2", [10]);
  assert.equal(a.st.pos[0].status, "received");
  assert.equal(a.st.items.Mech[0].stock, 10);
  const b = app([PO()], 0);
  await b.handlers().handleReceivePO("PO-2");
  assert.equal(b.st.pos[0].status, "received");
  assert.equal(b.st.pos[0].lineItems[0].receivedQty, undefined, "one-tap receive leaves the lines as they were");
});

test("FIX pure helpers: what is still to come, status after a receipt, arrived text", () => {
  const li = { code: "B1", qty: 10, unit: "Nos" };
  assert.equal(poReceive.remainingQty(li), 10);
  assert.equal(poReceive.remainingQty({ ...li, receivedQty: 6 }), 4);
  assert.deepEqual(poReceive.openLines([{ ...li, receivedQty: 6 }]).map((l) => l.qty), [4]);
  const rows = poReceive.buildReceiveRows(poReceive.openLines([{ ...li, receivedQty: 6 }]), [4]);
  assert.equal(poReceive.addReceivedQty([{ ...li, receivedQty: 6 }], rows)[0].receivedQty, 10);
  assert.equal(poReceive.statusAfterReceive([{ ...li, receivedQty: 6 }]), "partial");
  assert.equal(poReceive.statusAfterReceive([{ ...li, receivedQty: 10 }, { name: "no code", qty: 3, receivedQty: 0 }]), "received");
  assert.equal(poReceive.arrivedText({ ...li, receivedQty: 6 }), "6 of 10");
  assert.equal(poReceive.arrivedText({ ...li, receivedQty: 10 }), "10");
  assert.equal(poReceive.arrivedText(li), "10");
});

test("FIX: the reverse record adds up every receipt since the last reverse and merges fills of one pending row", () => {
  const rec = receiveRecordSinceReverse([
    { action: "Received", added: { B1: 99 }, fills: [] },
    { action: "Receive Reversed" },
    { action: "Received", added: { B1: 3 }, fills: [{ id: 5, key: "k", code: "B1", qty: 3, row: { id: 5, pendingQty: 5 } }] },
    { action: "Short received" },
    { action: "Received", added: { B1: 4, N1: 1 }, fills: [{ id: 5, key: "k", code: "B1", qty: 2, row: { id: 5, pendingQty: 2 } }] },
  ]);
  assert.deepEqual(rec.added, { B1: 7, N1: 1 });
  assert.equal(rec.fills.length, 1);
  assert.equal(rec.fills[0].qty, 5);
  assert.equal(rec.fills[0].row.pendingQty, 5, "the row as the first receipt saw it");
  assert.equal(receiveRecordSinceReverse([{ action: "Received" }]), null);
});

test("FIX reports: a partial PO is open, its arrived value counts as received, and it still covers its item", () => {
  const p = { ...PO(), status: "partial", receivedDate: "2026-12-10", lineItems: [{ code: "B1", qty: 10, rate: 100, receivedQty: 6 }] };
  assert.equal(isCountedPO(p), true, "Analytics counts it as spend");
  assert.equal(openPOs([p], { isCountedPO, poAmount }).count, 1);
  assert.equal(receivedBetween([p], "2026-12-08", "2026-12-14", { isCountedPO, poAmount }), 708, "6/10 of ₹1,180");
  assert.equal(pendingOrderStatus("B1", [p], "2026-12-11").state, "ordered", "the short item is still on order");
});

test("FIX 08-po #4: the Received card shows what arrived, not the ordered qty", () => {
  const src = read("src/modules/order-pipeline/OrderPipelinePage.jsx");
  assert.ok(src.includes("+{arrivedText(li)} {li.unit}"));
  assert.ok(!src.includes("+{li.qty} {li.unit}"));
});

test("FIX 08-po #1 screen: Receive rest on partial POs, reverse allowed, badge and sheet", () => {
  const src = read("src/modules/order-pipeline/OrderPipelinePage.jsx");
  assert.match(src, /po\?\.status === "partial" \? "Receive rest" : "Mark Received"/);
  assert.match(src, /viewPO\.status === "partial" && canDo\("pipeline","receive"\) && \(\s*<button onClick=\{\(\) => \{ handleReceive\(viewPO\.id\)/);
  assert.match(src, /viewPO\.status === "partial" && isSuperAdmin && onReverseReceive/);
  assert.match(read("src/shared/ui/primitives.jsx"), /partial:\s+\{ label: "PART RECEIVED"/);
  const sheet = read("src/modules/order-pipeline/ReceiveGoodsSheet.jsx");
  assert.match(sheet, /const lines = openLines\(po\?\.lineItems \|\| \[\]\)/);
  assert.match(sheet, /Still to come/);
});

test("FIX 08-po #5 screen: drafts get Send for approval, only for pipeline create", () => {
  const src = read("src/modules/order-pipeline/OrderPipelinePage.jsx");
  const n = src.split('po.status === "draft" && canDo("pipeline","create")').length - 1;
  assert.equal(n, 1, "board card");
  assert.ok(src.includes('viewPO.status === "draft" && canDo("pipeline","create")'), "View PO footer");
  assert.equal(src.split('onUpdatePO(po.id, { status:"pending" })').length - 1, 1);
  assert.equal(src.split(">Send for approval<").length - 1, 2);
});

test("FIX DB: migration 096 adds 'partial' additively, with a rollback doc", () => {
  const sql = read("supabase/migrations/096_po_partial_receive.sql");
  assert.match(sql, /'received','partial'\)\)/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.receive_po\(/);
  assert.match(sql, /FOR UPDATE/);
  assert.match(sql, /HINT = 'stale_receipt'/);
  assert.match(sql, /'po_status', v_status/);
  assert.doesNotMatch(sql, /DROP TABLE|TRUNCATE|DELETE FROM|DROP COLUMN/i);
  assert.ok(fs.existsSync(new URL("../supabase/migrations/096_po_partial_receive_rollback.sql", import.meta.url)));
});
