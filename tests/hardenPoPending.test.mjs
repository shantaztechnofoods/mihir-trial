// Hardening B (#2 #3 #4 #7 #8-PO #9 + PO receive lock) and regression-hunt 11 (B1-B4, vendor form,
// PO vendorId) for order-pipeline / pending-stock / vendors. Behaviour tests drive the real handler
// factories with mocked stores (Supabase mode), so each one fails on the code before the fix.
// Runs under --experimental-test-module-mocks (second node --test group).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ── mocked stores (each test sets `script` and reads `calls`) ──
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
  receivePO: async (id, body) => answer("receivePO", id, body),
  createPO: async (po) => answer("createPO", po),
  nextPONumber: async () => ({ success: false, error: "n/a" }),
} });
const realPending = await import("../src/stores/pendingStore.js");
mock.module("../src/stores/pendingStore.js", { namedExports: {
  ...realPending,
  updatePending: async (id, u) => answer("updatePending", id, u),
  deletePending: async (id) => answer("deletePending", id),
  bulkCreatePending: async (rows) => answer("bulkCreatePending", rows),
  clearAllPending: async () => answer("clearAllPending"),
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
const { createPendingStockHandlers } = await import("../src/modules/pending-stock/handlers.js");
const { makeInFlight } = await import("../src/utils/inFlight.js");
const { checkPOStatusChange, followUpForReversedPO } = await import("../src/modules/order-pipeline/poStatus.js");
const { planPendingRestore } = await import("../src/modules/order-pipeline/receiveMath.js");
const { allocateStock } = await import("../src/modules/pending-stock/pendingAllocation.js");
const { poCountsByVendorId } = await import("../src/modules/vendors/vendorMatch.js");

// A shell like App.jsx's. setState updaters are queued and run on flush() (React may run them later
// than the code after the call — the bug class of #7's activityLog).
function harness({ pos = [], pendingLog = [], items = {}, role = "super_admin", can = () => true, defer = false } = {}) {
  const st = { pos, pendingLog, items, inward: [], followUps: [] };
  const toasts = [], errors = [], audits = [], stock = [];
  const queue = [];
  const setter = (k) => (fn) => {
    const run = () => { st[k] = typeof fn === "function" ? fn(st[k]) : fn; };
    if (defer) queue.push(run); else run();
  };
  const shell = {
    canDo: (m, a) => can(m, a), currentUser: { id: "u", role },
    flashStockError: (m) => errors.push(m), followUps: st.followUps, inFlightRef: { current: makeInFlight() },
    items, logAudit: (a) => audits.push(a), notSaved: (w, e) => toasts.push([w, e]), saveFailed: () => {},
    notifyMachineComplete: () => {}, pendingLog, pos, receivingRef: { current: new Set() }, reconcileItems: () => {},
    setFollowUps: setter("followUps"), setInwardLog: setter("inward"), setItems: setter("items"),
    setPendingLog: setter("pendingLog"), setPos: setter("pos"),
    handleUpdateStock: async (cat, code, delta, ev) => { stock.push([code, delta, ev]); return script.stock ? script.stock(code, delta) : { success: true }; },
  };
  return { shell, st, toasts, errors, audits, stock, flush: () => { while (queue.length) queue.shift()(); } };
}

// ── #7 PO status transitions ──
test("#7 poStatus: a received PO never goes back; ordered only from approved", () => {
  assert.equal(checkPOStatusChange("received", "ordered").ok, false);
  assert.equal(checkPOStatusChange("received", "approved").ok, false);
  assert.equal(checkPOStatusChange("ordered", "received").ok, false);
  assert.equal(checkPOStatusChange("pending", "ordered").ok, false);
  assert.equal(checkPOStatusChange("approved", "ordered").ok, true);
  assert.equal(checkPOStatusChange("pending", "approved").ok, true);
  assert.equal(checkPOStatusChange("received", "received").ok, true, "no change is not a change");
  assert.equal(checkPOStatusChange("received", undefined).ok, true, "a plain edit with no status");
});

test("#7 confirm on a received PO is refused and nothing is written", async () => {
  reset();
  const h = harness({ pos: [{ id: "PO-1", status: "received", vendor: "V", activityLog: [] }] });
  const r = await createOrderPipelineHandlers(h.shell).handleConfirmOrder("PO-1", "10 Dec 2026");
  assert.equal(r?.success, false);
  assert.equal(called("updatePO").length, 0, "the PO was set back to ordered");
  assert.equal(called("createFollowUp").length, 0);
  assert.equal(h.st.pos[0].status, "received");
});

test("#7 update to ordered/approved on a received PO is refused", async () => {
  reset();
  const h = harness({ pos: [{ id: "PO-1", status: "received", vendor: "V", activityLog: [] }] });
  const op = createOrderPipelineHandlers(h.shell);
  const r = await op.handleUpdatePO("PO-1", { status: "ordered" });
  assert.equal(r?.success, false);
  assert.equal(called("updatePO").length, 0);
  assert.equal(h.st.pos[0].status, "received");
});

test("#7 approve / reject / ordered / delete check canDo inside the handler", async () => {
  reset();
  const h = harness({ role: "store", can: () => false, pos: [{ id: "PO-2", status: "pending", vendor: "V", activityLog: [] }, { id: "PO-3", status: "approved", vendor: "V", activityLog: [] }] });
  const op = createOrderPipelineHandlers(h.shell);
  assert.equal((await op.handleUpdatePO("PO-2", { status: "approved" }))?.success, false);
  assert.equal((await op.handleUpdatePO("PO-2", { status: "rejected", rejectReason: "x" }))?.success, false);
  assert.equal((await op.handleConfirmOrder("PO-3", "10 Dec 2026"))?.success, false);
  assert.equal((await op.handleDeletePO("PO-3"))?.success, false);
  assert.equal(called("updatePO").length + called("deletePO").length, 0);
  assert.deepEqual(h.st.pos.map((p) => p.status), ["pending", "approved"]);
});

test("#7 the Approved activity entry reaches the database even when React runs the updater later", async () => {
  reset();
  const h = harness({ defer: true, pos: [{ id: "PO-2", status: "pending", vendor: "V", activityLog: [{ action: "Created PO" }] }] });
  await createOrderPipelineHandlers(h.shell).handleUpdatePO("PO-2", { status: "approved" });
  const sent = called("updatePO")[0][2];
  assert.deepEqual((sent.activityLog || []).map((e) => e.action), ["Created PO", "Approved"]);
});

test("PO update: a failed save puts the PO back and shows Not saved", async () => {
  reset();
  script.updatePO = [{ success: false, error: "offline" }];
  const h = harness({ pos: [{ id: "PO-2", status: "pending", vendor: "V", activityLog: [] }] });
  const r = await createOrderPipelineHandlers(h.shell).handleUpdatePO("PO-2", { status: "approved" });
  assert.equal(r?.success, false);
  assert.equal(h.st.pos[0].status, "pending");
  assert.deepEqual(h.toasts.map((t) => t[0]), ["PO update"]);
});

// ── #8 (PO part) confirm: one at a time, awaited, rolled back ──
test("#8 a double tap on Confirm Order writes once and makes one follow-up", async () => {
  reset();
  const h = harness({ pos: [{ id: "PO-3", status: "approved", vendor: "V", activityLog: [], lineItems: [] }] });
  const op = createOrderPipelineHandlers(h.shell);
  const [a, b] = await Promise.all([op.handleConfirmOrder("PO-3", "10 Dec 2026"), op.handleConfirmOrder("PO-3", "10 Dec 2026")]);
  assert.equal(called("updatePO").length, 1);
  assert.equal(called("createFollowUp").length, 1);
  assert.ok([a, b].some((r) => r?.busy), "the second tap is told it is busy");
});

test("#8 Confirm Order: a failed save puts the PO back, no follow-up, Not saved toast", async () => {
  reset();
  script.updatePO = [{ success: false, error: "offline" }];
  const h = harness({ pos: [{ id: "PO-3", status: "approved", vendor: "V", activityLog: [], lineItems: [] }] });
  const r = await createOrderPipelineHandlers(h.shell).handleConfirmOrder("PO-3", "10 Dec 2026");
  assert.equal(r?.success, false);
  assert.equal(h.st.pos[0].status, "approved");
  assert.equal(h.st.followUps.length, 0);
  assert.equal(called("createFollowUp").length, 0);
  assert.deepEqual(h.toasts.map((t) => t[0]), ["PO confirm"]);
});

test("#8 a double tap on Create PO creates one PO", async () => {
  reset();
  const h = harness({ pos: [{ id: "PO-7" }] });
  const op = createOrderPipelineHandlers(h.shell);
  await Promise.all([op.handleCreatePO({ vendor: "V", lineItems: [] }), op.handleCreatePO({ vendor: "V", lineItems: [] })]);
  assert.equal(called("createPO").length, 1);
});

test("Delete PO: a failed delete puts the PO back", async () => {
  reset();
  script.deletePO = [{ success: false, error: "rls" }];
  const h = harness({ pos: [{ id: "PO-4", status: "pending", vendor: "V" }] });
  const r = await createOrderPipelineHandlers(h.shell).handleDeletePO("PO-4");
  assert.equal(r?.success, false);
  assert.deepEqual(h.st.pos.map((p) => p.id), ["PO-4"]);
  assert.equal(h.audits.length, 0, "no audit row for a delete that did not happen");
});

// ── PO receive lock released on completion (not a 2 s timer) ──
const receivedPO = () => ({ id: "PO-5", status: "ordered", vendor: "V", orderedDate: "1 Dec 2026", activityLog: [],
  lineItems: [{ code: "B1", name: "Bolt", category: "Mech", unit: "Nos", qty: 10, rate: 5 }] });
const stockItems = () => ({ Mech: [{ code: "B1", name: "Bolt", stock: 0, min: 0, trend: [0, 0, 0, 0, 0], history: [] }] });

test("receive: the in-flight lock is held while saving and freed as soon as the receive finishes", async () => {
  reset();
  let release;
  script.receivePO = () => new Promise((r) => { release = () => r({ success: true, inward_ids: [] }); });
  const h = harness({ pos: [receivedPO()], items: stockItems() });
  const p = createOrderPipelineHandlers(h.shell).handleReceivePO("PO-5");
  await tick(); await tick();
  assert.ok(h.shell.receivingRef.current.has("PO-5"), "held while the save runs");
  release();
  const r = await p;
  assert.equal(r.success, true);
  assert.equal(h.shell.receivingRef.current.has("PO-5"), false, "freed on completion, not after a timer");
});

// ── #3 receive pending auto-fill ──
test("#3 receive: a pending row without an id is not filled (its stock is added instead)", async () => {
  reset();
  script.receivePO = () => ({ success: true, inward_ids: [] });
  const h = harness({ pos: [receivedPO()], items: stockItems(), pendingLog: [{ code: "B1", pendingQty: 4, issueQty: 0, issueId: 9, bomKey: "M", date: "1 Dec" }] });
  await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-5");
  const lines = called("receivePO")[0][2].lines;
  assert.deepEqual(lines.map((l) => [l.code, l.qty]), [["B1", 10]], "all 10 go to stock — the unsaved row cannot be closed in the DB");
  assert.equal(h.st.pendingLog[0].pendingQty, 4);
  assert.equal(called("updatePending").length + called("deletePending").length, 0);
});

test("#3 receive: a failed pending save puts the filled qty back into stock and keeps the shortfall", async () => {
  reset();
  script.receivePO = () => ({ success: true, inward_ids: [] });
  script.updatePending = [{ success: false, error: "offline" }];
  // 10 arrive and all 10 fill the row (short 12, so it stays open → updatePending, which fails).
  const h = harness({ pos: [receivedPO()], items: stockItems(), pendingLog: [{ id: 71, code: "B1", pendingQty: 12, issueQty: 0, issueId: 9, bomKey: "M", date: "1 Dec" }] });
  const r = await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-5");
  assert.equal(r.success, true);
  const back = called("updateStockAndHistory");
  assert.equal(back.length, 1, "the filled qty is put back into stock in the DB");
  assert.equal(back[0][2], "B1"); assert.equal(back[0][3], 10);
  assert.equal(h.st.pendingLog[0].pendingQty, 12, "the shortfall stays open on screen too");
  assert.equal(h.st.items.Mech[0].stock, 10, "screen stock = everything that arrived");
  assert.deepEqual(h.toasts.map((t) => t[0]), ["PO receive: pending update"]);
  const fix = called("updatePO").find((c) => c[2].activityLog);
  assert.ok(fix, "the Received record is corrected");
  const rec = fix[2].activityLog.find((e) => e.action === "Received");
  assert.deepEqual(rec.fills, []); assert.equal(rec.added.B1, 10);
});

// ── #2 Reverse Receive ──
const recvd = (fills = [], added = { B1: 10 }) => ({ id: "PO-6", status: "received", vendor: "V", orderedDate: "1 Dec 2026",
  lineItems: [{ code: "B1", name: "Bolt", category: "Mech", unit: "Nos", qty: 10 }],
  activityLog: [{ action: "Received", added, fills }] });
const stock10 = () => ({ Mech: [{ code: "B1", name: "Bolt", stock: 10, min: 0, trend: [10, 10, 10, 10, 10], history: [] }] });

test("#2 reverse: a double tap takes the stock back once", async () => {
  reset();
  script.fetchPOStatus = "received";
  const h = harness({ pos: [recvd()], items: stock10() });
  const op = createOrderPipelineHandlers(h.shell);
  await Promise.all([op.handleReverseReceive("PO-6", "x"), op.handleReverseReceive("PO-6", "x")]);
  assert.equal(called("updateStockAndHistory").length, 1);
  assert.equal(h.st.items.Mech[0].stock, 0);
});

test("#2 reverse: already reversed on another device → nothing is written", async () => {
  reset();
  script.fetchPOStatus = "ordered";
  const h = harness({ pos: [recvd()], items: stock10() });
  const r = await createOrderPipelineHandlers(h.shell).handleReverseReceive("PO-6", "x");
  assert.equal(r.success, false);
  assert.equal(called("updateStockAndHistory").length + called("updatePO").length, 0);
});

test("#2 reverse: stock take-back fails → PO stays received, nothing changes on screen", async () => {
  reset();
  script.updateStockAndHistory = [{ success: false, error: "Insufficient stock" }];
  const h = harness({ pos: [recvd()], items: stock10() });
  const r = await createOrderPipelineHandlers(h.shell).handleReverseReceive("PO-6", "x");
  assert.equal(r.success, false);
  assert.equal(called("updatePO").length, 0, "status must not go back while the stock is still in");
  assert.equal(h.st.pos[0].status, "received");
  assert.equal(h.st.items.Mech[0].stock, 10);
});

test("#2 reverse: PO status save fails → the stock taken back is put back", async () => {
  reset();
  script.updatePO = [{ success: false, error: "offline" }];
  const h = harness({ pos: [recvd()], items: stock10() });
  const r = await createOrderPipelineHandlers(h.shell).handleReverseReceive("PO-6", "x");
  assert.equal(r.success, false);
  assert.deepEqual(called("updateStockAndHistory").map((c) => c[3]), [-10, 10]);
  assert.equal(h.st.pos[0].status, "received");
  assert.equal(h.st.items.Mech[0].stock, 10);
  assert.equal(called("deleteInwardByPO").length, 0);
});

test("#2 reverse: the page waits for the result (modal stays open on failure)", () => {
  const page = read("src/modules/order-pipeline/OrderPipelinePage.jsx");
  assert.match(page, /const res = await onReverseReceive\(reverseModal, reverseReason\.trim\(\)\);/);
});

// ── 2026-12-07: a reversed PO must be on the Order Pipeline board ──
// Receive closes the follow-up; an "ordered" PO shows on the board only through its follow-up
// (Follow Up column), so a reverse without one left the PO in none of the four columns.
test("reversed PO: followUpForReversedPO gives an ordered PO its follow-up back (once), never a pending one", () => {
  const po = { id: "PO-6", vendor: "V", orderedDate: "1 Dec 2026", eta: "5 Dec 2026", lineItems: [{ name: "Bolt" }] };
  const fu = followUpForReversedPO(po, "ordered", [], { id: 7, today: "7 Dec 2026" });
  assert.deepEqual(fu, { id: 7, poId: "PO-6", vendor: "V", itemNames: ["Bolt"], eta: "5 Dec 2026", confirmedDate: "1 Dec 2026", nextFollowUp: "7 Dec 2026", lastFollowUp: null, frequency: 1 });
  assert.equal(followUpForReversedPO(po, "pending", []), null, "pending goes to PO Approval, no follow-up");
  assert.equal(followUpForReversedPO(po, "ordered", [{ poId: "PO-6" }]), null, "no second follow-up");
});

test("reversed PO: Reverse Receive gives the ordered PO a follow-up, saved to the database", async () => {
  reset();
  const h = harness({ pos: [recvd()], items: stock10() });
  const r = await createOrderPipelineHandlers(h.shell).handleReverseReceive("PO-6", "x");
  assert.equal(r.success, true);
  assert.equal(h.st.pos[0].status, "ordered");
  assert.equal(h.st.followUps.filter((f) => f.poId === "PO-6").length, 1, "the PO is in no board column without its follow-up");
  assert.equal(called("createFollowUp").length, 1);
  assert.equal(called("createFollowUp")[0][1].poId, "PO-6");
});

test("reversed PO: a failed reverse makes no follow-up", async () => {
  reset();
  script.updatePO = [{ success: false, error: "offline" }];
  const h = harness({ pos: [recvd()], items: stock10() });
  await createOrderPipelineHandlers(h.shell).handleReverseReceive("PO-6", "x");
  assert.equal(h.st.followUps.length, 0);
  assert.equal(called("createFollowUp").length, 0);
});

test("reversed PO: a PO with no orderedDate goes back to pending (PO Approval) with no follow-up", async () => {
  reset();
  const { orderedDate: _o, ...po } = recvd();
  const h = harness({ pos: [po], items: stock10() });
  await createOrderPipelineHandlers(h.shell).handleReverseReceive("PO-6", "x");
  assert.equal(h.st.pos[0].status, "pending");
  assert.equal(h.st.followUps.length, 0);
  assert.equal(called("createFollowUp").length, 0);
});

// ── regression-hunt 11 B1/B2: reverse receive and pending rows ──
test("B1 planPendingRestore: a part-filled row that is gone now (issued / cleared by hand) is not brought back", () => {
  const closed = { id: 1, key: "9::B1", code: "B1", qty: 4, row: { id: 1, code: "B1", issueId: 9, pendingQty: 4, issueQty: 0 } };
  const partly = { id: 2, key: "8::B1", code: "B1", qty: 3, row: { id: 2, code: "B1", issueId: 8, pendingQty: 7, issueQty: 0 } };
  const { restore, skipped } = planPendingRestore([closed, partly], []);
  assert.deepEqual(restore.map((r) => r.row.id), [1], "the row the receive itself closed comes back");
  assert.deepEqual((skipped || []).map((r) => r.row.id), [2]);
});

test("B2 reverse: re-made pending rows get their real database id — never a temporary rr- id", async () => {
  reset();
  script.bulkCreatePending = [{ success: true, entries: [{ id: 555 }] }];
  const fills = [{ id: 1, key: "9::B1", code: "B1", qty: 4, row: { id: 1, code: "B1", issueId: 9, pendingQty: 4, issueQty: 0, bomKey: "M" } }];
  const h = harness({ pos: [recvd(fills, { B1: 6 })], items: stock10() });
  const seen = [];
  const set = h.shell.setPendingLog;
  h.shell.setPendingLog = (fn) => { set(fn); seen.push(...h.st.pendingLog.map((p) => p.id)); };
  await createOrderPipelineHandlers(h.shell).handleReverseReceive("PO-6", "x");
  assert.deepEqual(h.st.pendingLog.map((p) => p.id), [555]);
  assert.ok(!seen.some((id) => String(id).startsWith("rr-")), `screen showed a temporary id: ${seen}`);
});

test("B2 reverse: a failed re-make adds no row on screen (no orphan rr- row) and shows Not saved", async () => {
  reset();
  script.bulkCreatePending = [{ success: false, error: "offline" }];
  const fills = [{ id: 1, key: "9::B1", code: "B1", qty: 4, row: { id: 1, code: "B1", issueId: 9, pendingQty: 4, issueQty: 0, bomKey: "M" } }];
  const h = harness({ pos: [recvd(fills, { B1: 6 })], items: stock10() });
  await createOrderPipelineHandlers(h.shell).handleReverseReceive("PO-6", "x");
  assert.deepEqual(h.st.pendingLog, []);
  assert.ok(h.toasts.some((t) => t[0] === "PO reverse: pending restore"));
});

// ── #4 Pending Stock issue ──
const pItems = (stock) => ({ Mech: [{ code: "B1", name: "Bolt", stock }] });

test("#4 single issue never exceeds the shortfall", async () => {
  reset();
  const row = { id: 11, code: "B1", category: "Mech", pendingQty: 4, issueQty: 0, issueId: 9, bomKey: "M" };
  const h = harness({ pendingLog: [row], items: pItems(50) });
  const r = await createPendingStockHandlers(h.shell).handleFulfillPending(row, 10);
  assert.equal(r.issuedQty, 4);
  assert.deepEqual(h.stock.map((s) => s[1]), [-4]);
});

test("#4 single issue: a failed pending save gives the stock back and keeps the line", async () => {
  reset();
  script.updatePending = [{ success: false, error: "offline" }];
  const row = { id: 11, code: "B1", category: "Mech", pendingQty: 4, issueQty: 0, issueId: 9, bomKey: "M" };
  const h = harness({ pendingLog: [row], items: pItems(50) });
  const r = await createPendingStockHandlers(h.shell).handleFulfillPending(row, 2);
  assert.equal(r.success, false);
  assert.deepEqual(h.stock.map((s) => s[1]), [-2, 2]);
  assert.equal(h.st.pendingLog[0].pendingQty, 4);
  assert.deepEqual(h.toasts.map((t) => t[0]), ["Pending update"]);
});

test("#4 Issue All: a double tap issues once", async () => {
  reset();
  const rows = [{ id: 11, code: "B1", category: "Mech", pendingQty: 4, issueQty: 0, issueId: 9, bomKey: "M" }];
  const h = harness({ pendingLog: rows, items: pItems(50) });
  const ps = createPendingStockHandlers(h.shell);
  const e = { ...rows[0], canIssue: 4 };
  await Promise.all([ps.handleFulfillGroup(9, [e]), ps.handleFulfillGroup(9, [e])]);
  assert.equal(h.stock.length, 1);
});

test("#4 Issue All: clamped to the shortfall, and two lines with one code each reduce their OWN row", async () => {
  reset();
  const rows = [
    { id: 11, code: "B1", category: "Mech", pendingQty: 4, issueQty: 0, issueId: 9, bomKey: "M" },
    { id: 12, code: "B1", category: "Mech", pendingQty: 1, issueQty: 0, issueId: 9, bomKey: "M" },
  ];
  const h = harness({ pendingLog: rows, items: pItems(50) });
  const r = await createPendingStockHandlers(h.shell).handleFulfillGroup(9, [{ ...rows[0], canIssue: 4 }, { ...rows[1], canIssue: 9 }]);
  assert.equal(r.issuedQty, 5, "never more than the shortfall (4 + 1)");
  assert.deepEqual(called("deletePending").map((c) => c[1]).sort(), [11, 12]);
  assert.equal(called("updatePending").length, 0);
  assert.deepEqual(h.st.pendingLog, []);
});

test("#4 Issue All: a failed pending save gives that line's stock back and keeps the row", async () => {
  reset();
  script.updatePending = [{ success: false, error: "offline" }];
  const rows = [{ id: 11, code: "B1", category: "Mech", pendingQty: 4, issueQty: 0, issueId: 9, bomKey: "M" }];
  const h = harness({ pendingLog: rows, items: pItems(50) });
  const r = await createPendingStockHandlers(h.shell).handleFulfillGroup(9, [{ ...rows[0], canIssue: 2 }]);
  assert.equal(r.success, false);
  assert.deepEqual(h.stock.map((s) => s[1]), [-2, 2]);
  assert.equal(h.st.pendingLog[0].pendingQty, 4);
});

// ── #9 Clear all pending ──
test("#9 clear-all checks canDo inside the handler", async () => {
  reset();
  globalThis.window = { confirm: () => true };
  const h = harness({ can: () => false, pendingLog: [{ id: 1, code: "B1", pendingQty: 2 }] });
  const r = await createPendingStockHandlers(h.shell).handleClearPending();
  assert.equal(r?.success, false);
  assert.equal(called("clearAllPending").length, 0);
  assert.equal(h.st.pendingLog.length, 1);
});

test("#9 clear-all: a failed delete brings every line back and writes no audit row", async () => {
  reset();
  globalThis.window = { confirm: () => true };
  script.clearAllPending = [{ success: false, error: "offline" }];
  const h = harness({ pendingLog: [{ id: 1, code: "B1", pendingQty: 2 }, { id: 2, code: "B2", pendingQty: 1 }] });
  const r = await createPendingStockHandlers(h.shell).handleClearPending();
  assert.equal(r?.success, false);
  assert.deepEqual(h.st.pendingLog.map((p) => p.id), [1, 2]);
  assert.equal(h.audits.length, 0);
  assert.deepEqual(h.toasts.map((t) => t[0]), ["Pending clear"]);
});

// ── regression-hunt 11 B3: the operator can choose which machine gets a short part ──
test("B3 allocateStock: a later machine's line still offers the whole stock to its own Give button", () => {
  const [a, b] = allocateStock([
    { code: "B1", pendingQty: 3, liveStock: 3, issueId: 1 },
    { code: "B1", pendingQty: 2, liveStock: 3, issueId: 2 },
  ]);
  assert.equal(a.canIssue, 3); assert.equal(b.canIssue, 0, "shared view: first in line");
  assert.equal(b.avail, "none");
  assert.equal(b.ownCanIssue, 2, "but the operator may give it to machine 2 instead");
  const page = read("src/modules/pending-stock/PendingPage.jsx");
  assert.match(page, /\(entry\.ownCanIssue \?\? entry\.canIssue\) > 0 && canDo\("pending","fulfill"\)/);
  assert.match(page, /openGiveMaterial\(\{ \.\.\.entry, canIssue: entry\.ownCanIssue \?\? entry\.canIssue \}\)/);
});

// ── regression-hunt 11 B4 + PR-claim gaps (vendors) ──
test("B4 an archived and an active vendor with the same name both show the PO count", () => {
  const counts = poCountsByVendorId(
    [{ vendor: "Acme Tools" }, { vendor: "acme  tools " }, { vendor: "Other", vendorId: "V2" }],
    [{ id: "V1", name: "Acme Tools" }, { id: "V9", name: "Acme Tools", archived: true }, { id: "V2", name: "Other" }],
  );
  assert.equal(counts.V1, 2); assert.equal(counts.V9, 2); assert.equal(counts.V2, 1);
});

test("Vendor form stays open when the save fails (the modal no longer closes itself)", () => {
  const m = read("src/modules/vendors/VendorModal.jsx");
  const save = m.slice(m.indexOf("const handleSave = () => {"), m.indexOf("const ILabel"));
  assert.match(save, /onSave\(\{ \.\.\.form, id,/);
  assert.doesNotMatch(save, /onClose\(\)/, "VendorsPage closes it only on success");
  const page = read("src/modules/vendors/VendorsPage.jsx");
  assert.match(page, /if \(!res\?\.success\) return;\s*showToast\(/);
});

test("A new PO keeps the vendor's id, so a renamed vendor keeps its POs", () => {
  const m = read("src/modules/order-pipeline/POModal.jsx");
  assert.match(m, /vendorId: isEdit && form\.vendor === initialPO\.vendor \? initialPO\.vendorId : \(selectedVendorObj\?\.id \|\| null\),/);
});
