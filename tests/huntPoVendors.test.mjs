// Bug hunt + hardening for Order Pipeline and Vendors (2026-12-07, findings in the PR body).
// Every "BUG" test reproduces a defect that main had (it fails on the code before the fix); every
// "LOCK" test pins behaviour that was already correct, so a later change cannot break it silently.
// Drives the real handler factories with mocked stores (Supabase mode).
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
const realVendors = await import("../src/stores/vendorsStore.js");
mock.module("../src/stores/vendorsStore.js", { namedExports: {
  ...realVendors,
  createVendor: async (v) => answer("createVendor", v) ,
  updateVendor: async (v) => answer("updateVendor", v),
  archiveVendor: async (v) => answer("archiveVendor", v),
  restoreVendor: async (v) => answer("restoreVendor", v),
} });

const { createOrderPipelineHandlers } = await import("../src/modules/order-pipeline/handlers.js");
const { createVendorsHandlers } = await import("../src/modules/vendors/handlers.js");
const { makeInFlight } = await import("../src/utils/inFlight.js");
const { checkPOStatusChange, checkPOReceive, RECEIVABLE_STATUSES } = await import("../src/modules/order-pipeline/poStatus.js");
const { poLineAmount } = await import("../src/modules/order-pipeline/poMath.js");
const { calculateGSTBreakdown } = await import("../src/utils/gst.js");

// A shell like App.jsx's (same shape as tests/hardenPoPending.test.mjs).
function harness({ pos = [], pendingLog = [], items = {}, role = "super_admin", can = () => true, vendorList = [] } = {}) {
  const st = { pos, pendingLog, items, inward: [], followUps: [], vendorList };
  const toasts = [], errors = [], audits = [];
  const setter = (k) => (fn) => { st[k] = typeof fn === "function" ? fn(st[k]) : fn; };
  const shell = {
    canDo: (m, a) => can(m, a), currentUser: { id: "u", role },
    flashStockError: (m) => errors.push(m), followUps: st.followUps, inFlightRef: { current: makeInFlight() },
    items, logAudit: (a) => audits.push(a), notSaved: (w, e) => toasts.push([w, e]), saveFailed: (w, e) => toasts.push([w, e]),
    notifyMachineComplete: () => {}, pendingLog, pos, receivingRef: { current: new Set() }, reconcileItems: () => {},
    setFollowUps: setter("followUps"), setInwardLog: setter("inward"), setItems: setter("items"),
    setPendingLog: setter("pendingLog"), setPos: setter("pos"), setVendorList: setter("vendorList"), vendorList,
  };
  return { shell, st, toasts, errors, audits };
}

const po = (status, extra = {}) => ({ id: "PO-9", status, vendor: "V", orderedDate: "1 Dec 2026", activityLog: [],
  lineItems: [{ code: "B1", name: "Bolt", category: "Mech", unit: "Nos", qty: 10, rate: 5, amount: 50 }], ...extra });
const mech = (over = {}) => ({ Mech: [{ code: "B1", name: "Bolt", stock: 0, min: 0, trend: [0, 0, 0, 0, 0], history: [], ...over }] });
const ok = () => ({ success: true, inward_ids: [] });

// ═══ Receive: status gate ═══
for (const status of ["draft", "pending", "review", "rejected", undefined]) {
  test(`BUG receive: a ${status || "status-less"} PO cannot be received (no RPC, no stock)`, async () => {
    reset();
    script.receivePO = ok;
    const h = harness({ pos: [po(status)], items: mech() });
    const r = await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-9");
    assert.equal(r.success, false);
    assert.equal(called("receivePO").length, 0, "receive_po was called for a PO that was never approved / ordered");
    assert.equal(called("fetchPOStatus").length, 0);
    assert.equal(h.st.items.Mech[0].stock, 0);
    assert.equal(h.st.pos[0].status, status);
    assert.equal(h.errors.length, 1, "the red toast explains why");
  });
}

for (const status of RECEIVABLE_STATUSES) {
  test(`LOCK receive: a ${status} PO is received exactly as before`, async () => {
    reset();
    script.receivePO = ok;
    const h = harness({ pos: [po(status)], items: mech() });
    const r = await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-9");
    assert.equal(r.success, true);
    assert.deepEqual(called("receivePO")[0][2].lines, [{ code: "B1", qty: 10, received: 10 }]);
    assert.equal(h.st.items.Mech[0].stock, 10);
    assert.equal(h.st.pos[0].status, "received");
    assert.equal(h.audits.filter((a) => a.type === "po_received").length, 1);
  });
}

test("LOCK checkPOReceive: exactly approved / ordered / overdue are receivable; received says 'already received'", () => {
  assert.deepEqual([...RECEIVABLE_STATUSES], ["approved", "ordered", "overdue"]);
  assert.deepEqual(checkPOReceive("received"), { ok: false, error: "already received" });
  for (const s of ["draft", "pending", "review", "rejected", "", null, undefined]) assert.equal(checkPOReceive(s).ok, false, String(s));
});

test("LOCK every Mark Received button is shown only on a receivable status", () => {
  const pipe = read("src/modules/order-pipeline/OrderPipelinePage.jsx");
  assert.match(pipe, /\["ordered","overdue"\]\.includes\(viewPO\.status\) && canDo\("pipeline","receive"\)/);
  const detail = read("src/modules/order-pipeline/PODetailModal.jsx");
  assert.match(detail, /\["approved","ordered"\]\.includes\(po\.status\) && \(\s*<button onClick=\{\(\) => \{ setConfirmDelete\(false\); onMarkReceived\(\);/);
});

test("BUG receive: the pipeline.receive permission is checked inside the handler", async () => {
  reset();
  script.receivePO = ok;
  const h = harness({ pos: [po("ordered")], items: mech(), can: (m, a) => !(m === "pipeline" && a === "receive") });
  const r = await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-9");
  assert.equal(r.success, false);
  assert.equal(called("receivePO").length, 0);
  assert.equal(h.st.items.Mech[0].stock, 0);
});

// ═══ Receive: twice / over-ordered / junk qty ═══
test("LOCK receive twice: the second receive (fresh state) is refused and adds nothing", async () => {
  reset();
  script.receivePO = ok;
  const h = harness({ pos: [po("ordered")], items: mech() });
  assert.equal((await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-9")).success, true);
  const again = harness({ pos: h.st.pos, items: h.st.items });
  const r = await createOrderPipelineHandlers(again.shell).handleReceivePO("PO-9");
  assert.equal(r.success, false);
  assert.equal(called("receivePO").length, 1);
  assert.equal(again.st.items.Mech[0].stock, 10);
});

test("LOCK receive twice: a double tap while the first receive is saving writes once", async () => {
  reset();
  let release;
  script.receivePO = () => new Promise((r) => { release = () => r(ok()); });
  const h = harness({ pos: [po("ordered")], items: mech() });
  const op = createOrderPipelineHandlers(h.shell);
  const p1 = op.handleReceivePO("PO-9");
  await tick(); await tick();
  const r2 = await op.handleReceivePO("PO-9");
  assert.equal(r2.success, false);
  release();
  assert.equal((await p1).success, true);
  assert.equal(called("receivePO").length, 1);
  assert.equal(h.st.items.Mech[0].stock, 10);
});

test("LOCK receive twice: another device already received it → refused before receive_po", async () => {
  reset();
  script.receivePO = ok;
  script.fetchPOStatus = "received";
  const h = harness({ pos: [po("ordered")], items: mech() });
  const r = await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-9");
  assert.equal(r.success, false);
  assert.equal(called("receivePO").length, 0);
});

test("LOCK receive: more than ordered is clamped to the ordered qty (stock, RPC and inward row)", async () => {
  reset();
  script.receivePO = ok;
  const h = harness({ pos: [po("ordered")], items: mech() });
  const r = await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-9", [999]);
  assert.equal(r.success, true);
  assert.deepEqual(called("receivePO")[0][2].lines, [{ code: "B1", qty: 10, received: 10 }]);
  assert.equal(h.st.items.Mech[0].stock, 10);
  assert.deepEqual(h.st.inward.map((e) => e.qty), [10]);
});

test("LOCK receive: negative / junk / NaN typed qty counts as 0 — never NaN or negative stock", async () => {
  for (const bad of [-5, "abc", NaN, Infinity * -1]) {
    reset();
    script.receivePO = ok;
    const h = harness({ pos: [po("ordered")], items: mech({ stock: 3 }) });
    await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-9", [bad]);
    const lines = called("receivePO")[0][2].lines;
    assert.deepEqual(lines, [{ code: "B1", qty: 0, received: 0 }], String(bad));
    assert.equal(h.st.items.Mech[0].stock, 3, String(bad));
    assert.equal(h.st.inward.length, 0, "nothing arrived → no inward row");
  }
});

test("LOCK receive: a failed receive_po changes nothing on screen", async () => {
  reset();
  script.receivePO = { success: false, error: "offline" };
  const h = harness({ pos: [po("ordered")], items: mech() });
  const r = await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-9");
  assert.equal(r.success, false);
  assert.equal(h.st.items.Mech[0].stock, 0);
  assert.equal(h.st.pos[0].status, "ordered");
  assert.equal(h.audits.length, 0, "no po_received audit for a receive that did not happen");
});

// ═══ Receive / reverse: crash risks on partial item rows ═══
test("BUG receive: an item row without a trend array no longer throws inside the stock update", async () => {
  reset();
  script.receivePO = ok;
  const h = harness({ pos: [po("ordered")], items: mech({ trend: undefined }) });
  const r = await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-9");
  assert.equal(r.success, true);
  assert.equal(h.st.items.Mech[0].stock, 10);
  assert.deepEqual(h.st.items.Mech[0].trend, [10]);
});

test("BUG receive: a text stock is added as a number (\"5\" + 10 = 15, not \"510\")", async () => {
  reset();
  script.receivePO = ok;
  const h = harness({ pos: [po("ordered")], items: mech({ stock: "5" }) });
  await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-9");
  assert.equal(h.st.items.Mech[0].stock, 15);
  assert.equal(h.st.items.Mech[0].history[0].change, 10);
});

test("LOCK receive: a normal item row gets the same trend / history as before", async () => {
  reset();
  script.receivePO = ok;
  const h = harness({ pos: [po("ordered")], items: mech({ stock: 2, trend: [1, 2, 3, 4, 2] }) });
  await createOrderPipelineHandlers(h.shell).handleReceivePO("PO-9");
  const it = h.st.items.Mech[0];
  assert.deepEqual(it.trend, [2, 3, 4, 2, 12]);
  assert.equal(it.history[0].change, 10); assert.equal(it.history[0].qty, 12);
  assert.equal(it.lastPurchaseRate, 5);
});

test("BUG reverse: an item row without a trend array no longer throws", async () => {
  reset();
  const rec = po("received", { activityLog: [{ action: "Received", added: { B1: 10 }, fills: [] }] });
  const h = harness({ pos: [rec], items: mech({ stock: 10, trend: undefined }) });
  const r = await createOrderPipelineHandlers(h.shell).handleReverseReceive("PO-9", "test");
  assert.equal(r.success, true);
  assert.equal(h.st.items.Mech[0].stock, 0);
});

// ═══ Status transitions ═══
test("BUG update: an approved / ordered PO cannot be sent back to draft / pending / review", async () => {
  for (const from of ["approved", "ordered"]) for (const to of ["draft", "pending", "review"]) {
    reset();
    const h = harness({ pos: [po(from)] });
    const r = await createOrderPipelineHandlers(h.shell).handleUpdatePO("PO-9", { status: to });
    assert.equal(r.success, false, `${from} → ${to}`);
    assert.equal(called("updatePO").length, 0, `${from} → ${to}`);
    assert.equal(h.st.pos[0].status, from);
  }
});

test("LOCK update: the wizard's own saves still work (draft ↔ pending ↔ review, rejected re-submitted)", async () => {
  const pairs = [["draft", "pending"], ["pending", "draft"], ["review", "pending"], ["pending", "review"], ["rejected", "pending"], ["rejected", "draft"]];
  for (const [from, to] of pairs) {
    reset();
    const h = harness({ pos: [po(from)] });
    const r = await createOrderPipelineHandlers(h.shell).handleUpdatePO("PO-9", { status: to, notes: "x" });
    assert.equal(r.success, true, `${from} → ${to}`);
    assert.equal(h.st.pos[0].status, to);
  }
});

test("BUG+LOCK checkPOStatusChange: the full allowed / refused matrix (approved / ordered never go back to approval)", () => {
  const S = ["draft", "pending", "review", "rejected", "approved", "ordered", "received"];
  const allowed = {
    draft:    ["pending", "review", "rejected", "approved"],
    pending:  ["draft", "review", "rejected", "approved"],
    review:   ["draft", "pending", "rejected", "approved"],
    rejected: ["draft", "pending", "review", "approved"],
    approved: ["rejected", "ordered"],
    ordered:  [],
    received: [],
  };
  for (const from of S) for (const to of S) {
    if (from === to) { assert.equal(checkPOStatusChange(from, to).ok, true); continue; }
    assert.equal(checkPOStatusChange(from, to).ok, allowed[from].includes(to), `${from} → ${to}`);
  }
  // A plain edit without a status is never a status change.
  for (const from of S) assert.equal(checkPOStatusChange(from, undefined).ok, true);
});

test("LOCK confirm order: only an approved PO can be confirmed; a double tap makes one follow-up", async () => {
  for (const s of ["draft", "pending", "rejected", "ordered", "received"]) {
    reset();
    const h = harness({ pos: [po(s)] });
    const r = await createOrderPipelineHandlers(h.shell).handleConfirmOrder("PO-9", "10 Dec 2026");
    assert.equal(r.success, false, s);
    assert.equal(called("createFollowUp").length, 0, s);
  }
  reset();
  const h = harness({ pos: [po("approved")] });
  const op = createOrderPipelineHandlers(h.shell);
  const [a, b] = await Promise.all([op.handleConfirmOrder("PO-9", "10 Dec 2026"), op.handleConfirmOrder("PO-9", "10 Dec 2026")]);
  assert.equal([a, b].filter((x) => x.success).length, 1);
  assert.equal(called("createFollowUp").length, 1);
  assert.equal(h.audits.filter((x) => x.type === "po_ordered").length, 1);
});

// ═══ Create PO ═══
test("BUG create: a PO row with a missing / numeric id no longer crashes the next PO number", async () => {
  reset();
  script.createPO = { success: true };
  const h = harness({ pos: [{ id: null, status: "pending" }, { id: 7, status: "pending" }, { id: "PO-12", status: "pending" }] });
  const r = await createOrderPipelineHandlers(h.shell).handleCreatePO({ vendor: "V", lineItems: [], amount: 0 });
  assert.equal(r.success, true);
  assert.equal(r.id, "PO-13");
});

test("LOCK create: one PO per double tap, audit only after the save", async () => {
  reset();
  script.createPO = { success: true };
  const h = harness({ pos: [{ id: "PO-3", status: "pending" }] });
  const op = createOrderPipelineHandlers(h.shell);
  const [a, b] = await Promise.all([op.handleCreatePO({ vendor: "V", lineItems: [], amount: 0 }), op.handleCreatePO({ vendor: "V", lineItems: [], amount: 0 })]);
  assert.equal([a, b].filter((x) => x.success).length, 1);
  assert.equal(called("createPO").length, 1);
  assert.equal(h.audits.filter((x) => x.type === "po_created").length, 1);
});

// ═══ Rate / total arithmetic ═══
test("LOCK poLineAmount: a saved numeric amount is used unchanged", () => {
  assert.equal(poLineAmount({ qty: 3, rate: 0.1, amount: 3 * 0.1 }), 3 * 0.1);
  assert.equal(poLineAmount({ qty: 10, rate: 5, amount: 50 }), 50);
  assert.equal(poLineAmount({ qty: 10, rate: 5, amount: 0 }), 0, "a stored 0 stays 0 (it is not recomputed)");
  assert.equal(poLineAmount({ qty: 2, rate: 5, amount: "12.5" }), 12.5);
});

test("BUG poLineAmount: a line without an amount counts as qty × rate, never NaN", () => {
  assert.equal(poLineAmount({ qty: 4, rate: 2.5 }), 10);
  assert.equal(poLineAmount({ qty: "4", rate: "2.5", amount: "" }), 10);
  assert.equal(poLineAmount({ qty: 4 }), 0);
  assert.equal(poLineAmount({ qty: "x", rate: 5, amount: null }), 0);
  assert.equal(poLineAmount(null), 0);
  const lines = [{ qty: 10, rate: 5, amount: 50 }, { qty: 4, rate: 2.5 }];
  const subtotal = lines.reduce((s, l) => s + poLineAmount(l), 0);
  assert.equal(subtotal, 60);
  assert.ok(Number.isNaN(lines.reduce((s, l) => s + l.amount, 0)), "the old sum (s + l.amount) was NaN");
  const g = calculateGSTBreakdown(subtotal, "local_gst_18", lines);
  assert.ok(Number.isFinite(g.total) && g.total >= subtotal);
});

test("GUARD the PO wizard and PO detail sum / show lines through poLineAmount (no bare l.amount)", () => {
  const modal = read("src/modules/order-pipeline/POModal.jsx");
  assert.match(modal, /const subtotal = form\.lineItems\.reduce\(\(s, l\) => s \+ poLineAmount\(l\), 0\);/);
  for (const f of ["src/modules/order-pipeline/POModal.jsx", "src/modules/order-pipeline/PODetailModal.jsx"]) {
    const src = read(f);
    assert.doesNotMatch(src, /li\.amount\.toLocaleString|li\.rate\.toLocaleString/, f);
  }
  const h = read("src/modules/order-pipeline/handlers.js");
  assert.equal((h.match(/const item = asStockRow\(row\);/g) || []).length, 2, "receive and reverse read the item row through asStockRow");
});

// ═══ Vendors ═══
const vendor = { id: "v1", name: "Acme", archived: false };

test("BUG vendors: a double tap on Add Vendor creates one vendor", async () => {
  reset();
  const waiting = [];
  script.createVendor = () => new Promise((r) => { waiting.push(() => r({ success: true, vendor: { id: `v${waiting.length}`, name: "New" } })); });
  const h = harness({ vendorList: [] });
  const vh = createVendorsHandlers(h.shell);
  const p1 = vh.handleAddVendor({ name: "New" });
  const p2 = vh.handleAddVendor({ name: "New" });
  await tick(); await tick();
  waiting.forEach((go) => go());
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.success, true);
  assert.equal(r2.success, false);
  assert.equal(r2.busy, true);
  assert.equal(called("createVendor").length, 1);
  assert.equal(h.st.vendorList.length, 1);
  assert.equal(h.audits.filter((a) => a.type === "vendor_add").length, 1);
});

test("BUG vendors: add / edit / archive / restore / import check the vendors.* permission inside the handler", async () => {
  reset();
  const h = harness({ vendorList: [vendor, { ...vendor, id: "v2", archived: true }], can: () => false });
  const vh = createVendorsHandlers(h.shell);
  assert.equal((await vh.handleAddVendor({ name: "X" })).success, false);
  assert.equal((await vh.handleEditVendor({ ...vendor, name: "Y" })).success, false);
  assert.equal((await vh.handleDeleteVendor("v1")).success, false);
  assert.equal((await vh.handleRestoreVendor({ ...vendor, id: "v2", archived: true })).success, false);
  const imp = await vh.handleBulkAddVendors([{ name: "Z", _status: "ready" }]);
  assert.equal(imp.imported, 0); assert.equal(imp.failed, 1);
  assert.equal(calls.length, 0, "no vendor store call without permission");
  assert.equal(h.audits.length, 0);
});

test("LOCK vendors: with permission, add / edit / archive / restore / import work as before", async () => {
  reset();
  script.createVendor = (v) => ({ success: true, vendor: { ...v, id: v.id || "v9" } });
  script.updateVendor = (v) => ({ success: true, vendor: v });
  script.archiveVendor = (v) => ({ success: true, vendor: { ...v, archived: true } });
  script.restoreVendor = (v) => ({ success: true, vendor: { ...v, archived: false } });
  const h = harness({ vendorList: [vendor] });
  const vh = createVendorsHandlers(h.shell);
  assert.equal((await vh.handleAddVendor({ name: "B" })).success, true);
  assert.equal((await vh.handleEditVendor({ ...vendor, phone: "1" })).success, true);
  assert.equal((await vh.handleDeleteVendor("v1")).mode, "archived");
  assert.equal(h.st.vendorList.find((v) => v.id === "v1").archived, true);
  assert.equal((await vh.handleRestoreVendor(h.st.vendorList.find((v) => v.id === "v1"))).success, true);
  const imp = await vh.handleBulkAddVendors([{ name: "C", _status: "ready" }]);
  assert.equal(imp.imported, 1);
  assert.deepEqual(h.audits.map((a) => a.type), ["vendor_add", "vendor_edit", "vendor_archived", "vendor_restored", "vendor_add"]);
});

test("LOCK vendors: archiving a vendor with POs never deletes or touches its POs (no orphan)", async () => {
  reset();
  script.archiveVendor = (v) => ({ success: true, vendor: { ...v, archived: true } });
  const pos = [{ id: "PO-1", vendor: "Acme", vendorId: "v1", status: "ordered" }, { id: "PO-2", vendor: "acme ", status: "received" }];
  const h = harness({ vendorList: [vendor], pos });
  const r = await createVendorsHandlers(h.shell).handleDeleteVendor("v1");
  assert.equal(r.mode, "archived");
  assert.deepEqual(calls.map((c) => c[0]), ["archiveVendor"], "archive only — no delete, no PO write");
  assert.equal(h.st.pos, pos, "the PO list is not touched");
  assert.match(h.audits[0].action, /referenced by POs/);
  const code = read("src/modules/vendors/handlers.js").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.doesNotMatch(code, /\bdeleteVendor\b|\bsetPos\b/, "vendors handlers never hard-delete a vendor or write POs");
});

test("LOCK vendors: a failed save adds nothing and writes no audit row", async () => {
  reset();
  script.createVendor = { success: false, error: "offline" };
  script.archiveVendor = { success: false, error: "offline" };
  const h = harness({ vendorList: [vendor] });
  const vh = createVendorsHandlers(h.shell);
  assert.equal((await vh.handleAddVendor({ name: "B" })).success, false);
  assert.equal((await vh.handleDeleteVendor("v1")).success, false);
  assert.equal(h.st.vendorList.length, 1);
  assert.equal(h.st.vendorList[0].archived, false);
  assert.equal(h.audits.length, 0);
});
