// Data-safety hunt 2026-12-17 (owner 16:40) — handler-level tests for items 2, 4, 11, 13 and 15.
// They drive the real handler factories with mocked stores in Supabase mode, so each one fails on the
// code before the fix. Runs under --experimental-test-module-mocks (second node --test group).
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

mock.module("../src/config/env.js", { namedExports: {
  isSupabaseEnabled: () => true, SUPABASE_URL: "", SUPABASE_ANON_KEY: "", USE_SUPABASE: true,
  APP_NAME: "t", APP_ENV: "test", IS_PROD: false, ALLOW_DEMO: false, ENABLED_MODULES_ENV: "", ERP_INSTANCE: "",
} });
const realPos = await import("../src/stores/posStore.js");
mock.module("../src/stores/posStore.js", { namedExports: {
  ...realPos,
  updatePO: async (id, u) => answer("updatePO", id, u),
  fetchPOStatus: async () => null,
  receivePO: async (id, body) => answer("receivePO", id, body),
} });
const realPending = await import("../src/stores/pendingStore.js");
mock.module("../src/stores/pendingStore.js", { namedExports: {
  ...realPending,
  updatePending: async (id, u, opts) => answer("updatePending", id, u, opts),
  deletePending: async (id, opts) => answer("deletePending", id, opts),
  fetchPendingRow: async (id) => answer("fetchPendingRow", id),
  fulfilPendingOnInward: async (code, list) => answer("fulfilPendingOnInward", code, list),
  bulkCreatePending: async (rows) => answer("bulkCreatePending", rows),
} });
const realItems = await import("../src/stores/itemsStore.js");
mock.module("../src/stores/itemsStore.js", { namedExports: {
  ...realItems,
  updateStockAndHistory: async (cat, code, delta, ev) => answer("updateStockAndHistory", cat, code, delta, ev),
  createItem: async (cat, it) => answer("createItem", cat, it),
  updateItem: async (code, cat, it, newCat) => answer("updateItem", code, cat, it, newCat),
  deleteItem: async (cat, code) => answer("deleteItem", cat, code),
  restoreItem: async (cat, code) => answer("restoreItem", cat, code),
  fetchItems: async () => answer("fetchItems"),
} });
const realInward = await import("../src/stores/inwardStore.js");
mock.module("../src/stores/inwardStore.js", { namedExports: {
  ...realInward,
  createInward: async (e) => answer("createInward", e),
  latestInwardId: async () => answer("latestInwardId"),
  findInwardRowAfter: async (e, after) => answer("findInwardRowAfter", e, after),
  deleteInwardByPO: async (id) => answer("deleteInwardByPO", id),
} });
const realVendors = await import("../src/stores/vendorsStore.js");
mock.module("../src/stores/vendorsStore.js", { namedExports: {
  ...realVendors,
  listVendors: async () => answer("listVendors"),
  createVendor: async (v) => answer("createVendor", v),
  updateVendor: async (v) => answer("updateVendor", v),
} });

const { createOrderPipelineHandlers } = await import("../src/modules/order-pipeline/handlers.js");
const { createInwardHandlers } = await import("../src/modules/inward/handlers.js");
const { createVendorsHandlers } = await import("../src/modules/vendors/handlers.js");
const { createItemMasterHandlers } = await import("../src/modules/item-master/handlers.js");
const { makeInFlight } = await import("../src/utils/inFlight.js");

function harness({ pos = [], pendingLog = [], items = {}, vendorList = [], can = () => true } = {}) {
  const st = { pos, pendingLog, items, inward: [], followUps: [], vendorList, archived: [] };
  const toasts = [], errors = [], audits = [];
  const setter = (k) => (fn) => { st[k] = typeof fn === "function" ? fn(st[k]) : fn; };
  const shell = {
    canDo: (m, a) => can(m, a), currentUser: { id: "u", role: "super_admin" },
    flashStockError: (m) => errors.push(m), followUps: st.followUps, inFlightRef: { current: makeInFlight() },
    items, logAudit: (a) => audits.push(a), notSaved: (w, e) => toasts.push([w, e]), saveFailed: (w, e) => toasts.push([w, e]),
    notifyMachineComplete: () => {}, pendingLog, pos, receivingRef: { current: new Set() }, reconcileItems: () => {},
    setFollowUps: setter("followUps"), setInwardLog: setter("inward"), setItems: setter("items"),
    setPendingLog: setter("pendingLog"), setPos: setter("pos"), setVendorList: setter("vendorList"), setArchivedItems: setter("archived"),
    vendorList, handleUpdateStock: async () => ({ success: true }),
  };
  return { shell, st, toasts, errors, audits };
}
const po = (qty) => ({ id: "PO-7", status: "ordered", vendor: "V", orderedDate: "1 Dec 2026", activityLog: [],
  lineItems: [{ code: "B1", name: "Bolt", category: "Mech", unit: "Nos", qty, rate: 5 }] });
const mech = () => ({ Mech: [{ code: "B1", name: "Bolt", stock: 0, min: 0, trend: [0, 0, 0, 0, 0], history: [] }] });

// ── #2 PO receive: compare-and-set, re-read on conflict, never deduct twice ──
test("#2 PO receive: the pending write is compare-and-set (expectedPendingQty)", async () => {
  reset();
  script.receivePO = () => ({ success: true, inward_ids: [] });
  const h = harness({ pos: [po(4)], items: mech(), pendingLog: [{ id: 71, code: "B1", pendingQty: 10, issueQty: 0, issueId: 9, bomKey: "M", date: "1 Dec" }] });
  await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-7");
  const u = called("updatePending");
  assert.equal(u.length, 1);
  assert.deepEqual(u[0][3], { expectedPendingQty: 10 }, "old code wrote blindly (no compare-and-set)");
  assert.deepEqual(u[0][2], { pendingQty: 6, issueQty: 4 });
});

test("#2 PO receive: a line another device already part-filled is re-read; only what is still short is taken, the rest goes to stock", async () => {
  reset();
  script.receivePO = () => ({ success: true, inward_ids: [] });
  script.updatePending = [{ success: false, conflict: true, error: "Already given on another device" }];
  script.fetchPendingRow = () => ({ success: true, row: { id: 71, code: "B1", pendingQty: 3, issueQty: 7 } });   // DB now: 3 still short
  const h = harness({ pos: [po(5)], items: mech(), pendingLog: [{ id: 71, code: "B1", pendingQty: 10, issueQty: 0, issueId: 9, bomKey: "M", date: "1 Dec" }] });
  const r = await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-7");
  assert.equal(r.success, true);
  assert.equal(called("deletePending").length, 1, "the 3 still short close the line (compare-and-set delete)");
  assert.deepEqual(called("deletePending")[0][2], { expectedPendingQty: 3 });
  const back = called("updateStockAndHistory");
  assert.equal(back.length, 1);
  assert.equal(back[0][3], 2, "the 2 that could not go to the line go into stock — nothing deducted twice");
  const rec = called("updatePO").at(-1)[2].activityLog.find((e) => e.action === "Received");
  assert.deepEqual(rec.added, { B1: 2 });
  assert.equal(rec.fills[0].qty, 3);
});

// Watcher #699 (1): two pending rows of one machine with the same code share a pendingKey (issueId::code).
test("#2 PO receive: two rows sharing a pendingKey are each filled by their OWN share (no negative 'added')", async () => {
  reset();
  script.receivePO = () => ({ success: true, inward_ids: [] });
  const rows = [
    { id: 71, code: "B1", pendingQty: 5, issueQty: 0, issueId: 9, bomKey: "M", date: "1 Dec" },
    { id: 72, code: "B1", pendingQty: 3, issueQty: 0, issueId: 9, bomKey: "M", date: "1 Dec" },
  ];
  const h = harness({ pos: [po(6)], items: mech(), pendingLog: rows });
  const r = await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-7");
  assert.equal(r.success, true);
  assert.deepEqual(called("deletePending").map((c) => [c[1], c[2]]), [[71, { expectedPendingQty: 5 }]], "row 71 is closed by its 5");
  assert.deepEqual(called("updatePending").map((c) => [c[1], c[2], c[3]]), [[72, { pendingQty: 2, issueQty: 1 }, { expectedPendingQty: 3 }]], "row 72 had only 1 filled — it stays open with 2");
  assert.equal(called("updateStockAndHistory").length, 0, "nothing goes back to stock: every write succeeded");
  const rec = (called("updatePO").at(-1)?.[2]?.activityLog || h.st.pos[0].activityLog).find((e) => e.action === "Received");
  assert.ok(Object.values(rec.added).every((q) => q >= 0), JSON.stringify(rec.added));
  assert.deepEqual(rec.added, { B1: 0 });
  assert.deepEqual(h.st.pendingLog.map((p) => [p.id, p.pendingQty, p.issueQty]), [[72, 2, 1]]);
});

test("#2 Reverse Receive never ADDS stock that was not received (a negative 'added' is taken back as 0)", async () => {
  reset();
  script.fetchPOStatus = "received";
  const bad = { id: "PO-8", status: "received", vendor: "V", orderedDate: "1 Dec 2026",
    lineItems: [{ code: "B1", name: "Bolt", category: "Mech", unit: "Nos", qty: 6, rate: 5, receivedQty: 6 }],
    activityLog: [{ action: "Received", date: "17 Dec 2026", added: { B1: -2 }, fills: [] }] };
  const h = harness({ pos: [bad], items: mech() });
  await createOrderPipelineHandlers(h.shell).handleReverseReceive("PO-8", "x");
  const plus = called("updateStockAndHistory").filter((c) => Number(c[3]) > 0);
  assert.deepEqual(plus, [], "a reverse must never put stock IN");
  assert.equal(h.st.items.Mech[0].stock, 0);
});

test("#2 PO receive: a refused write (line unchanged, e.g. no pending.clear) is reported as not saved, not 'changed on another device'", async () => {
  reset();
  script.receivePO = () => ({ success: true, inward_ids: [] });
  script.deletePending = () => ({ success: false, conflict: true, error: "Already given on another device" });
  script.fetchPendingRow = () => ({ success: true, row: { id: 71, code: "B1", pendingQty: 4, issueQty: 0 } });   // unchanged
  const h = harness({ pos: [po(4)], items: mech(), pendingLog: [{ id: 71, code: "B1", pendingQty: 4, issueQty: 0, issueId: 9, bomKey: "M", date: "1 Dec" }] });
  await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-7");
  assert.equal(called("deletePending").length, 1, "no retry loop on a refusal");
  assert.equal(h.errors.filter((e) => /another device/.test(e)).length, 0);
  assert.ok(h.toasts.some(([w]) => w === "PO receive: pending delete"), JSON.stringify(h.toasts));
  assert.equal(called("updateStockAndHistory")[0][3], 4, "the 4 go back into stock, as before");
});

test("#13 PO receive: remaining pending qty on screen is rounded like Pending Stock", async () => {
  reset();
  script.receivePO = () => ({ success: true, inward_ids: [] });
  const h = harness({ pos: [po(0.2)], items: mech(), pendingLog: [{ id: 71, code: "B1", pendingQty: 0.7, issueQty: 0.1, issueId: 9, bomKey: "M", date: "1 Dec" }] });
  await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-7");
  assert.equal(h.st.pendingLog[0].pendingQty, 0.5, "0.7 - 0.2 is 0.49999999999999994 unrounded");
  assert.equal(h.st.pendingLog[0].issueQty, 0.3, "0.1 + 0.2 is 0.30000000000000004 unrounded");
});

// ── #13 Inward auto-fill rounding ──
test("#13 Inward auto-fill: quantities are rounded with roundQty", async () => {
  reset();
  script.fulfilPendingOnInward = () => ({ success: true });
  const h = harness({ pendingLog: [{ id: 5, code: "B1", pendingQty: 0.7, issueQty: 0.1, issueId: 9, bomKey: "M", date: "1 Dec" }] });
  await createInwardHandlers(h.shell).handleInwardComplete("B1", "Mech", 0.2);
  assert.equal(h.st.pendingLog[0].pendingQty, 0.5);
  assert.equal(h.st.pendingLog[0].issueQty, 0.3);
  assert.equal(h.audits[0].qty, 0.2);
});

// ── #4 Manual inward row: retried + duplicate-safe ──
test("#4 manual inward: a lost answer is retried and the row an earlier try wrote is ADOPTED (never two rows)", async () => {
  reset();
  script.latestInwardId = () => ({ success: true, id: 500 });
  script.createInward = [{ success: false, error: "network timeout" }];   // the row WAS written, the answer was lost
  script.findInwardRowAfter = () => ({ success: true, found: { id: 501, code: "B1", qty: 3, createdAt: "t" } });
  const h = harness();
  const ih = createInwardHandlers(h.shell);
  assert.equal(typeof ih.handleAddInward, "function", "the manual inward save is a handler (was an inline one-shot createInward)");
  const r = await ih.handleAddInward({ id: "tmp-1", code: "B1", item: "Bolt", qty: 3, unit: "Nos", vendor: "V", notes: "—", date: "17 Dec 2026" });
  assert.equal(r.success, true);
  assert.equal(called("createInward").length, 1, "no second insert");
  assert.equal(called("findInwardRowAfter")[0][2], 500, "looks only above the id read before the first try");
  assert.equal(h.st.inward[0].id, 501);
  assert.equal(h.st.inward[0].savePending, undefined);
  assert.equal(h.audits.filter((a) => a.type === "inward_manual").length, 1);
  assert.equal(h.toasts.length, 0);
});

test("#4 manual inward: a plain failure is retried until it saves", async () => {
  reset();
  script.latestInwardId = () => ({ success: true, id: 10 });
  script.createInward = [{ success: false, error: "503" }, { success: true, entry: { id: 12, createdAt: "t" } }];
  script.findInwardRowAfter = () => ({ success: true, found: null });
  const h = harness();
  const r = await createInwardHandlers(h.shell).handleAddInward({ id: "tmp-2", code: "B1", item: "Bolt", qty: 1 });
  assert.equal(r.success, true);
  assert.equal(called("createInward").length, 2);
  assert.equal(h.st.inward[0].id, 12);
});

// ── #11 Vendor import: locked + fresh list ──
test("#11 vendor import: one import at a time, and rows are de-duplicated against a FRESH list", async () => {
  reset();
  let release;
  script.listVendors = () => new Promise((r) => { release = () => r([{ id: "v9", name: "Shree Steel", phone: "" }]); });
  script.updateVendor = (v) => ({ success: true, vendor: v });
  const h = harness({ vendorList: [] });
  const vh = createVendorsHandlers(h.shell);
  const rows = [{ _status: "ready", name: "Shree Steel", phone: "999" }];
  const first = vh.handleBulkAddVendors(rows);
  const second = await vh.handleBulkAddVendors(rows);
  assert.equal(second.busy, true, "a second import while the first runs is refused");
  release();
  const r = await first;
  assert.equal(called("createVendor").length, 0, "the vendor added on another device is not created twice");
  assert.equal(called("updateVendor").length, 1);
  assert.equal(r.updated, 1);
  assert.deepEqual(h.st.vendorList.map((v) => v.id), ["v9"], "the vendor only the fresh list had is on the list now (local mode saves this list)");
});

// ── #11 Item import: locked + fresh list ──
test("#11 item import: one import at a time, and a row that now exists fills it (no '-2' copy)", async () => {
  reset();
  let release;
  script.fetchItems = () => new Promise((r) => { release = () => r({ Mech: [{ code: "B1", name: "Bolt", location: "", min: 0, unit: "Nos", stock: 4 }] }); });
  script.updateItem = (code, cat, it) => ({ success: true, item: it });
  const h = harness({ items: {} });
  const im = createItemMasterHandlers(h.shell);
  const rows = [{ _status: "ready", code: "B1", name: "Bolt", location: "Rack 4", unit: "Nos" }];
  const first = im.handleBulkAddItems(rows);
  const second = await im.handleBulkAddItems(rows);
  assert.equal(second.busy, true);
  release();
  const r = await first;
  assert.equal(called("createItem").length, 0, "old code created B1-2");
  assert.equal(r.updated, 1);
  assert.deepEqual((h.st.items.Mech || []).map((i) => [i.code, i.location]), [["B1", "Rack 4"]], "the item only the fresh list had is on the list now");
});

// ── #15 Item Master: canDo inside + archive / restore locked ──
test("#15 Item Master handlers refuse without the inventory permission (no store call)", async () => {
  reset();
  const h = harness({ items: mech(), can: () => false });
  const im = createItemMasterHandlers(h.shell);
  const res = [
    await im.handleCreateItemRow("Mech", { code: "N1", name: "New" }),
    await im.handleUpdateItemRow("B1", "Mech", { code: "B1", name: "Bolt" }, "Mech"),
    await im.handleDeleteItemRow("Mech", "B1"),
    await im.handleRestoreItemRow({ category: "Mech", item: { code: "B1" } }),
    await im.handleSetItemDefaultRate("B1", 9),
    await im.handleBulkAddItems([{ _status: "ready", name: "X" }]),
  ];
  assert.ok(res.every((r) => r && r.success !== true && (r.success === false || r.failed > 0)), JSON.stringify(res));
  for (const n of ["createItem", "updateItem", "deleteItem", "restoreItem", "fetchItems"]) assert.equal(called(n).length, 0, n);
});

test("#15 archive / restore of one item cannot run twice at once", async () => {
  reset();
  let release;
  script.deleteItem = () => new Promise((r) => { release = () => r({ success: true }); });
  const h = harness({ items: mech() });
  const im = createItemMasterHandlers(h.shell);
  const a = im.handleDeleteItemRow("Mech", "B1");
  const b = await im.handleDeleteItemRow("Mech", "B1");
  const c = await im.handleRestoreItemRow({ category: "Mech", item: { code: "B1" } });
  assert.equal(b.busy, true);
  assert.equal(c.busy, true, "a restore racing the archive of the same item waits");
  release();
  assert.equal((await a).success, true);
  assert.equal(called("deleteItem").length, 1);
  assert.equal(called("restoreItem").length, 0);
});
