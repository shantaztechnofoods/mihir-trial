// PO partly received + draft "Send for approval" (owner yes 2026-12-11 11:47, items 2 and 3 of the 11:45 list;
// findings 08-po #1, #4, #5, #6). Supabase mode: the real handler factory with mocked stores.
// Every test here fails on main before this fix (main closed a short receive as "received" for good,
// could not receive a PO twice, and logged a new draft as status "pending").
// Runs under --experimental-test-module-mocks (second node --test group).
import { test, mock } from "node:test";
import assert from "node:assert/strict";

const calls = [];
const script = {};
const answer = (name, ...args) => {
  calls.push([name, ...args]);
  const s = script[name];
  if (typeof s === "function") return s(...args);
  if (Array.isArray(s)) return s.length ? s.shift() : { success: true };
  return s || { success: true };
};
const reset = () => { calls.length = 0; for (const k of Object.keys(script)) delete script[k]; };
const called = (name) => calls.filter((c) => c[0] === name);
const tick = () => new Promise((r) => setTimeout(r, 0));

mock.module("../src/config/env.js", { namedExports: {
  isSupabaseEnabled: () => true, SUPABASE_URL: "", SUPABASE_ANON_KEY: "", USE_SUPABASE: true,
  APP_NAME: "t", APP_ENV: "test", IS_PROD: false, ALLOW_DEMO: false, ENABLED_MODULES_ENV: "", ERP_INSTANCE: "",
} });
const realPos = await import("../src/stores/posStore.js");
mock.module("../src/stores/posStore.js", { namedExports: {
  ...realPos,
  updatePO: async (id, u) => answer("updatePO", id, u),
  deletePO: async (id) => answer("deletePO", id),
  fetchPOStatus: async (id) => { calls.push(["fetchPOStatus", id]); return script.fetchPOStatus ?? null; },
  receivePO: async (id, body) => { const r = answer("receivePO", id, body); await tick(); return r; },
  createPO: async (po) => answer("createPO", po),
  nextPONumber: async () => ({ success: false, error: "n/a" }),
} });
const realPending = await import("../src/stores/pendingStore.js");
mock.module("../src/stores/pendingStore.js", { namedExports: {
  ...realPending,
  updatePending: async (id, u) => answer("updatePending", id, u),
  deletePending: async (id) => answer("deletePending", id),
  bulkCreatePending: async (rows) => answer("bulkCreatePending", rows),
} });
const realItems = await import("../src/stores/itemsStore.js");
mock.module("../src/stores/itemsStore.js", { namedExports: {
  ...realItems,
  updateStockAndHistory: async (cat, code, delta, ev) => answer("updateStockAndHistory", cat, code, delta, ev),
} });
const realInward = await import("../src/stores/inwardStore.js");
mock.module("../src/stores/inwardStore.js", { namedExports: { ...realInward, deleteInwardByPO: async (id) => answer("deleteInwardByPO", id) } });
const realFu = await import("../src/stores/followupsStore.js");
mock.module("../src/stores/followupsStore.js", { namedExports: {
  ...realFu,
  createFollowUp: async (f) => answer("createFollowUp", f),
  updateFollowUp: async (id, u) => answer("updateFollowUp", id, u),
  deleteFollowUpsByPO: async (id) => answer("deleteFollowUpsByPO", id),
} });

const { createOrderPipelineHandlers } = await import("../src/modules/order-pipeline/handlers.js");
const { makeInFlight } = await import("../src/utils/inFlight.js");
const { checkPOReceive, checkPOStatusChange } = await import("../src/modules/order-pipeline/poStatus.js");

function harness({ pos = [], items = {}, followUps = [], role = "super_admin", can = () => true } = {}) {
  const st = { pos, pendingLog: [], items, inward: [], followUps };
  const toasts = [], errors = [], audits = [];
  const setter = (k) => (fn) => { st[k] = typeof fn === "function" ? fn(st[k]) : fn; };
  const shell = {
    canDo: (m, a) => can(m, a), currentUser: { id: "u", role },
    flashStockError: (m) => errors.push(m), followUps, inFlightRef: { current: makeInFlight() },
    items, logAudit: (a) => audits.push(a), notSaved: (w, e) => toasts.push([w, e]), saveFailed: (w, e) => toasts.push([w, e]),
    notifyMachineComplete: () => {}, pendingLog: [], pos, receivingRef: { current: new Set() }, reconcileItems: () => {},
    setFollowUps: setter("followUps"), setInwardLog: setter("inward"), setItems: setter("items"),
    setPendingLog: setter("pendingLog"), setPos: setter("pos"),
  };
  return { shell, st, toasts, errors, audits };
}
const line = (extra = {}) => ({ code: "B1", name: "Bearing 6204", category: "Mech", unit: "Nos", qty: 10, rate: 50, ...extra });
const po = (status, lines = [line()], extra = {}) => ({ id: "PO-2", status, vendor: "Acme", orderedDate: "1 Dec 2026", activityLog: [], lineItems: lines, ...extra });
const mech = (stock = 2) => ({ Mech: [{ code: "B1", name: "Bearing 6204", stock, min: 0, trend: [0, 0, 0, 0, 0], history: [] }] });
const fu = { id: 7, poId: "PO-2", vendor: "Acme", itemNames: ["Bearing 6204"], nextFollowUp: "12 Dec 2026" };
const rpc = (status, lines) => () => ({ success: true, inward_ids: [101], inward_qty: "arrived", po_status: status, line_items: lines });

test("FIX 08-po #1: a short receive (6 of 10) leaves the PO partly received and open; stock +6 only", async () => {
  reset();
  script.receivePO = rpc("partial", [line({ receivedQty: 6 })]);
  const h = harness({ pos: [po("ordered")], items: mech(2), followUps: [fu] });
  const r = await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-2", [6]);
  assert.equal(r.success, true);
  assert.equal(r.status, "partial");
  assert.deepEqual(called("receivePO")[0][2].lines, [{ code: "B1", qty: 6, received: 6 }], "first receipt: same payload as before");
  assert.equal(h.st.pos[0].status, "partial", "the PO stays open (was closed as received)");
  assert.equal(h.st.pos[0].lineItems[0].receivedQty, 6);
  assert.equal(h.st.items.Mech[0].stock, 8, "stock 2 → 8");
  assert.equal(h.st.inward.length, 1);
  assert.equal(h.st.inward[0].qty, 6);
  assert.equal(called("deleteFollowUpsByPO").length, 0, "the follow-up stays: the rest is still to come");
  assert.equal(h.st.followUps.length, 1);
  assert.equal(called("updatePO").length, 0, "092 saved line_items itself — no second write of receivedQty");
  const a = h.audits.find((x) => x.type === "po_received");
  assert.match(a.action, /PO Partly Received: PO-2 \(6 of 10\)/);
  assert.equal(a.details.status, "partial");
  assert.ok(checkPOReceive("partial").ok, "a partial PO can be received again");
});

test("FIX 08-po #1: Receive rest offers only what is still to come and closes the PO when complete", async () => {
  reset();
  script.receivePO = rpc("received", [line({ receivedQty: 10 })]);
  const h = harness({ pos: [po("partial", [line({ receivedQty: 6 })])], items: mech(8), followUps: [fu] });
  const r = await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-2", [4]);
  assert.equal(r.success, true);
  assert.deepEqual(called("receivePO")[0][2].lines, [{ code: "B1", qty: 4, received: 4, before: 6 }], "4 still to come, the DB checks 6 came before");
  assert.equal(h.st.items.Mech[0].stock, 12, "8 + 4, never 8 + 10");
  assert.equal(h.st.pos[0].status, "received");
  assert.equal(h.st.pos[0].lineItems[0].receivedQty, 10);
  assert.equal(h.st.inward[0].qty, 4);
  assert.equal(h.st.inward[0].notes, "Auto-received via PO-2", "the rest came in full — not a short row");
  assert.equal(called("deleteFollowUpsByPO").length, 1, "complete → follow-up closed as before");
});

test("FIX: the receive sheet cannot over-receive a partial PO (6 + 10 is clamped to 6 + 4)", async () => {
  reset();
  script.receivePO = rpc("received", [line({ receivedQty: 10 })]);
  const h = harness({ pos: [po("partial", [line({ receivedQty: 6 })])], items: mech(8) });
  await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-2", [10]);
  assert.equal(called("receivePO")[0][2].lines[0].received, 4);
  assert.equal(h.st.items.Mech[0].stock, 12);
});

test("FIX: double tap on Receive rest → one RPC, stock added once (double-click guard kept)", async () => {
  reset();
  script.receivePO = rpc("received", [line({ receivedQty: 10 })]);
  const h = harness({ pos: [po("partial", [line({ receivedQty: 6 })])], items: mech(8) });
  const op = createOrderPipelineHandlers(h.shell);
  const [a, b] = await Promise.all([op.handleReceivePO("PO-2", [4]), op.handleReceivePO("PO-2", [4])]);
  assert.equal([a, b].filter((x) => x.success).length, 1);
  assert.equal(called("receivePO").length, 1);
  assert.equal(h.st.items.Mech[0].stock, 12);
});

test("FIX: another device already received part of it (fresh status partial, this screen ordered) → refused, no RPC", async () => {
  reset();
  script.fetchPOStatus = "partial";
  const h = harness({ pos: [po("ordered")], items: mech(2) });
  const r = await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-2", [10]);
  assert.equal(r.success, false);
  assert.equal(called("receivePO").length, 0);
  assert.equal(h.st.items.Mech[0].stock, 2);
  assert.match(h.errors[0], /another device/);
});

test("LOCK: a database still on 079 (no po_status) closes the PO as received, as before, and receivedQty is saved by the client", async () => {
  reset();
  script.receivePO = () => ({ success: true, inward_ids: [], inward_qty: "arrived" });
  const h = harness({ pos: [po("ordered")], items: mech(2), followUps: [fu] });
  const r = await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-2", [6]);
  assert.equal(r.success, true);
  assert.equal(h.st.pos[0].status, "received", "the screen follows the database");
  await tick();
  assert.equal(called("updatePO").length, 1);
  assert.equal(called("updatePO")[0][2].lineItems[0].receivedQty, 6);
  assert.equal(called("deleteFollowUpsByPO").length, 1);
});

test("FIX: a partly received PO without a follow-up gets one (it would be in no Order Pipeline column)", async () => {
  reset();
  script.receivePO = rpc("partial", [line({ receivedQty: 6 })]);
  const h = harness({ pos: [po("ordered")], items: mech(2), followUps: [] });
  await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-2", [6]);
  await tick();
  assert.equal(h.st.followUps.length, 1);
  assert.equal(h.st.followUps[0].poId, "PO-2");
  assert.equal(called("createFollowUp").length, 1);
});

test("FIX: a partial PO cannot be moved by an edit / confirm (only Receive or Reverse Receive)", async () => {
  assert.equal(checkPOStatusChange("partial", "ordered").ok, false);
  assert.equal(checkPOStatusChange("partial", "approved").ok, false);
  assert.equal(checkPOStatusChange("ordered", "partial").ok, false);
  assert.equal(checkPOStatusChange("partial", "partial").ok, true);
  reset();
  const h = harness({ pos: [po("partial", [line({ receivedQty: 6 })])] });
  const op = createOrderPipelineHandlers(h.shell);
  assert.equal((await op.handleUpdatePO("PO-2", { status: "ordered" })).success, false);
  assert.equal((await op.handleConfirmOrder("PO-2", "20 Dec 2026")).success, false);
  assert.equal(called("updatePO").length, 0);
});

test("FIX: Reverse Receive of a PO received in two parts takes back BOTH receipts (6 + 4), not only the last", async () => {
  reset();
  script.fetchPOStatus = "received";
  const log = [
    { action: "Received", date: "10 Dec 2026", added: { B1: 6 }, fills: [] },
    { action: "Received", date: "11 Dec 2026", added: { B1: 4 }, fills: [] },
  ];
  const h = harness({ pos: [po("received", [line({ receivedQty: 10 })], { activityLog: log })], items: mech(12) });
  const r = await createOrderPipelineHandlers(h.shell).handleReverseReceive("PO-2", "wrong vendor");
  assert.equal(r.success, true);
  assert.deepEqual(called("updateStockAndHistory").map((c) => c[3]), [-10]);
  assert.equal(h.st.items.Mech[0].stock, 2);
  assert.equal(h.st.pos[0].status, "ordered");
  assert.equal(h.st.pos[0].lineItems[0].receivedQty, undefined);
});

test("FIX: Super Admin can reverse a partly received PO (takes back the 6 that came)", async () => {
  reset();
  script.fetchPOStatus = "partial";
  const log = [{ action: "Received", date: "10 Dec 2026", added: { B1: 6 }, fills: [] }];
  const h = harness({ pos: [po("partial", [line({ receivedQty: 6 })], { activityLog: log })], items: mech(8) });
  const r = await createOrderPipelineHandlers(h.shell).handleReverseReceive("PO-2", "test");
  assert.equal(r.success, true);
  assert.equal(h.st.items.Mech[0].stock, 2);
  assert.equal(h.audits.find((a) => a.type === "po_receive_reversed").oldValue.status, "partial");
});

test("FIX 08-po #6: a new draft PO is audited as draft (was hard-coded 'pending')", async () => {
  reset();
  script.createPO = () => ({ success: true });
  const h = harness({ pos: [] });
  await createOrderPipelineHandlers(h.shell).handleCreatePO({ vendor: "Acme", status: "draft", amount: 531, lineItems: [line()] });
  const a = h.audits.find((x) => x.type === "po_created");
  assert.equal(a.details.status, "draft");
  assert.match(a.action, /\(draft\)/);
  reset();
  script.createPO = () => ({ success: true });
  const h2 = harness({ pos: [] });
  await createOrderPipelineHandlers(h2.shell).handleCreatePO({ vendor: "Acme", amount: 1, lineItems: [line()] });
  assert.equal(h2.audits.find((x) => x.type === "po_created").details.status, "pending", "a normal PO still says pending");
});

test("FIX 08-po #5: Send for approval moves draft → pending with a history entry and a po_submitted audit", async () => {
  reset();
  const h = harness({ pos: [po("draft")] });
  const r = await createOrderPipelineHandlers(h.shell).handleUpdatePO("PO-2", { status: "pending" });
  assert.equal(r.success, true);
  assert.equal(h.st.pos[0].status, "pending");
  assert.equal(h.st.pos[0].activityLog.at(-1).action, "Sent for approval");
  assert.equal(called("updatePO")[0][2].activityLog.at(-1).action, "Sent for approval", "saved to the database too");
  const a = h.audits.find((x) => x.type === "po_submitted");
  assert.ok(a, "po_submitted audit written");
  assert.deepEqual([a.oldValue, a.newValue], [{ status: "draft" }, { status: "pending" }]);
  assert.equal(h.audits.filter((x) => x.type === "po_edited").length, 0);
});
