// Data-safety guards 2026-12-07 (handler layer) — cross-device findings C-1 (Undo twice),
// C-2 (Stock Correction on stale stock) and C-6 (two devices giving the same pending line).
// Drives the real handler factories with mocked stores, in Supabase mode and local mode.
// [GUARD] fails on main before fix/data-safety-cross-device; [LOCK] pins the unchanged
// single-device behaviour. Runs under --experimental-test-module-mocks.
import { test, mock } from "node:test";
import assert from "node:assert/strict";

let SUPA = true;
const calls = [];
const script = {};
const answer = (name, ...args) => {
  calls.push([name, ...args]);
  const s = script[name];
  if (typeof s === "function") return s(...args);
  if (Array.isArray(s)) return s.length ? s.shift() : { success: true };
  return s || { success: true };
};
const reset = (supa = true) => { SUPA = supa; calls.length = 0; for (const k of Object.keys(script)) delete script[k]; };
const called = (name) => calls.filter((c) => c[0] === name);

mock.module("../src/config/env.js", { namedExports: {
  isSupabaseEnabled: () => SUPA, SUPABASE_URL: "", SUPABASE_ANON_KEY: "", USE_SUPABASE: true,
  APP_NAME: "t", APP_ENV: "test", IS_PROD: false, ALLOW_DEMO: false, ENABLED_MODULES_ENV: "", ERP_INSTANCE: "",
} });
const realPending = await import("../src/stores/pendingStore.js");
mock.module("../src/stores/pendingStore.js", { namedExports: {
  ...realPending,
  updatePending: async (...a) => answer("updatePending", ...a),
  deletePending: async (...a) => answer("deletePending", ...a),
  clearAllPending: async () => answer("clearAllPending"),
  fulfilPendingOnInward: async (...a) => answer("fulfilPendingOnInward", ...a),
} });
const realItems = await import("../src/stores/itemsStore.js");
mock.module("../src/stores/itemsStore.js", { namedExports: {
  ...realItems,
  updateStockAndHistory: async (...a) => answer("updateStockAndHistory", ...a),
  fetchItemStock: async (...a) => answer("fetchItemStock", ...a),
} });
const realAudit = await import("../src/auth/auditStore.js");
mock.module("../src/auth/auditStore.js", { namedExports: {
  ...realAudit,
  fetchRecentAuditByType: async (...a) => answer("fetchRecentAuditByType", ...a),
  fetchRecentAuditByTypeChecked: async (...a) => answer("fetchRecentAuditByTypeChecked", ...a),
} });

const { createInwardHandlers } = await import("../src/modules/inward/handlers.js");
const { createPendingStockHandlers } = await import("../src/modules/pending-stock/handlers.js");
const { createItemMasterHandlers } = await import("../src/modules/item-master/handlers.js");
const { makeInFlight } = await import("../src/utils/inFlight.js");

const quiet = async (fn) => { const r = { i: console.info, w: console.warn, e: console.error, l: console.log }; console.info = console.warn = console.error = console.log = () => {}; try { return await fn(); } finally { Object.assign(console, { info: r.i, warn: r.w, error: r.e, log: r.l }); } };

function harness({ pendingLog = [], items = {}, role = "super_admin" } = {}) {
  const st = { pendingLog, inward: [], items };
  const toasts = [], errors = [], audits = [], stock = [];
  let reconciled = 0;
  const setter = (k) => (fn) => { st[k] = typeof fn === "function" ? fn(st[k]) : fn; };
  const shell = {
    canDo: () => true, currentUser: { id: "u", role, fullName: "Admin B" },
    flashStockError: (m) => errors.push(m), inFlightRef: { current: makeInFlight() },
    items, logAudit: (a) => audits.push(a), notSaved: (w, e) => toasts.push([w, e]), saveFailed: () => {},
    notifyMachineComplete: () => {}, pendingLog, reconcileItems: () => { reconciled += 1; },
    setPendingLog: setter("pendingLog"), setInwardLog: setter("inward"), setOutwardLog: () => {}, setItems: setter("items"),
    setArchivedItems: () => {}, undoneEntryMap: null,
    handleUpdateStock: async (cat, code, delta, ev) => { stock.push([code, delta, ev]); return { success: true }; },
  };
  return { shell, st, toasts, errors, audits, stock, reconciled: () => reconciled };
}

// ── C-1: Undo cannot reverse the same entry twice across devices ──────────────

const now = Date.now();
const inwardEntry = { id: 501, code: "B1", item: "Bolt", unit: "Nos", qty: 4, createdAt: new Date(now - 60 * 60 * 1000).toISOString(), date: "07 Dec 2026" };
const undoItems = () => ({ Mech: [{ code: "B1", name: "Bolt", unit: "Nos", stock: 20 }] });

test("[GUARD] C-1 Undo: a marker written on another device (fresh DB read) refuses and moves no stock", async () => {
  reset(true);
  script.fetchRecentAuditByTypeChecked = { ok: true, rows: [{ type: "stock_entry_undone", ref: "inward:501", user_name: "Admin A", ts: new Date(now - 60000).toISOString(), details: { idFinal: true, undoneBy: "Admin A", undoneAt: new Date(now - 60000).toISOString() } }] };
  const h = harness({ items: undoItems() });
  const r = await quiet(() => createInwardHandlers(h.shell).handleUndoStockEntry("inward", inwardEntry, "wrong qty"));
  assert.equal(r.success, false);
  assert.equal(r.alreadyUndone, true);
  assert.match(r.error, /Already undone by Admin A/);
  assert.equal(h.stock.length, 0, "no second stock reversal");
  assert.equal(h.audits.length, 0);
  assert.equal(called("fetchRecentAuditByTypeChecked")[0][1], "stock_entry_undone");
});

test("[GUARD] C-1 Undo: a failed marker read refuses (never treated as 'not undone')", async () => {
  reset(true);
  script.fetchRecentAuditByTypeChecked = { ok: false, error: "timeout" };
  const h = harness({ items: undoItems() });
  const r = await quiet(() => createInwardHandlers(h.shell).handleUndoStockEntry("inward", inwardEntry, "wrong qty"));
  assert.equal(r.success, false);
  assert.match(r.error, /Could not check/);
  assert.equal(h.stock.length, 0);
});

test("[LOCK] C-1 Undo: no marker anywhere → the undo runs exactly as before", async () => {
  reset(true);
  script.fetchRecentAuditByTypeChecked = { ok: true, rows: [{ type: "stock_entry_undone", ref: "inward:999", details: { idFinal: true } }] };
  const h = harness({ items: undoItems() });
  const r = await quiet(() => createInwardHandlers(h.shell).handleUndoStockEntry("inward", inwardEntry, "wrong qty"));
  assert.equal(r.success, true);
  assert.deepEqual(h.stock, [["B1", -4, "Undo Inward entry (stock adjust)"]]);
  assert.equal(h.audits.length, 1);
  assert.equal(h.audits[0].ref, "inward:501");
});

test("[LOCK] C-1 Undo: local mode makes no extra read", async () => {
  reset(false);
  const h = harness({ items: undoItems() });
  const r = await quiet(() => createInwardHandlers(h.shell).handleUndoStockEntry("inward", inwardEntry, "wrong qty"));
  assert.equal(r.success, true);
  assert.equal(called("fetchRecentAuditByTypeChecked").length, 0);
  assert.equal(h.stock.length, 1);
});

// ── C-2: Super Admin Stock Correction starts from the live stock ──────────────

const corrItems = () => ({ Mech: [{ code: "B1", name: "Bolt", stock: 40, min: 5, trend: [40, 40], history: [] }] });

test("[GUARD] C-2 correction: screen 40, database 45, counted 50 → moves +5 (not +10) and reconciles", async () => {
  reset(true);
  script.fetchItemStock = { ok: true, stock: 45 };
  script.updateStockAndHistory = { success: true, newStock: 50 };
  const h = harness({ items: corrItems() });
  const r = await quiet(() => createItemMasterHandlers(h.shell).handleInventoryCorrection("Mech", "B1", 50, "audit count"));
  assert.equal(r.success, true);
  assert.equal(called("updateStockAndHistory")[0][3], 5, "delta from the live stock");
  assert.equal(h.st.items.Mech[0].stock, 50, "owner intent: stock = the counted number");
  assert.ok(h.reconciled() >= 1, "re-read after the correction");
  assert.deepEqual(h.audits[0].oldValue, { stock: 45 });
});

test("[GUARD] C-2 correction: a failed live read changes nothing", async () => {
  reset(true);
  script.fetchItemStock = { ok: false, error: "timeout" };
  const h = harness({ items: corrItems() });
  const r = await quiet(() => createItemMasterHandlers(h.shell).handleInventoryCorrection("Mech", "B1", 50, "x"));
  assert.equal(r.success, false);
  assert.match(r.error, /Could not read the live stock/);
  assert.equal(called("updateStockAndHistory").length, 0);
  assert.equal(h.st.items.Mech[0].stock, 40);
});

test("[GUARD] C-2 correction: the database already holds the counted number → no zero movement sent", async () => {
  reset(true);
  script.fetchItemStock = { ok: true, stock: 50 };
  const h = harness({ items: corrItems() });
  const r = await quiet(() => createItemMasterHandlers(h.shell).handleInventoryCorrection("Mech", "B1", 50, "x"));
  assert.equal(r.success, false);
  assert.equal(r.unchanged, true);
  assert.match(r.error, /already 50/);
  assert.equal(called("updateStockAndHistory").length, 0);
});

test("[GUARD] C-2 correction: another movement landed between read and save → warned with the real number", async () => {
  reset(true);
  script.fetchItemStock = { ok: true, stock: 45 };
  script.updateStockAndHistory = { success: true, newStock: 47 };
  const h = harness({ items: corrItems() });
  const r = await quiet(() => createItemMasterHandlers(h.shell).handleInventoryCorrection("Mech", "B1", 50, "x"));
  assert.equal(r.mismatch, true);
  assert.match(h.errors[0], /database now holds 47, not 50/);
});

test("[LOCK] C-2 correction: same stock on screen and in the database → same delta as before", async () => {
  reset(true);
  script.fetchItemStock = { ok: true, stock: 40 };
  script.updateStockAndHistory = { success: true, newStock: 50 };
  const h = harness({ items: corrItems() });
  const r = await quiet(() => createItemMasterHandlers(h.shell).handleInventoryCorrection("Mech", "B1", 50, "x"));
  assert.equal(r.success, true);
  assert.equal(called("updateStockAndHistory")[0][3], 10);
  assert.equal(h.errors.length, 0);
});

test("[LOCK] C-2 correction: local mode makes no read and behaves as before", async () => {
  reset(false);
  const h = harness({ items: corrItems() });
  const r = await quiet(() => createItemMasterHandlers(h.shell).handleInventoryCorrection("Mech", "B1", 50, "x"));
  assert.equal(r.success, true);
  assert.equal(called("fetchItemStock").length, 0);
  assert.equal(h.st.items.Mech[0].stock, 50);
  assert.equal(h.audits[0].qty, 10);
});

// ── C-6: two devices giving the same pending line ────────────────────────────

const pRow = () => ({ id: 11, code: "B1", name: "Bolt", category: "Mech", pendingQty: 10, issueQty: 0, issueId: 7, bomKey: "M1" });
const pItems = () => ({ Mech: [{ code: "B1", name: "Bolt", stock: 50 }] });

test("[GUARD] C-6 Give Material: the pending save is compare-and-set on the qty the screen read", async () => {
  reset(true);
  const h = harness({ pendingLog: [pRow()], items: pItems() });
  const r = await quiet(() => createPendingStockHandlers(h.shell).handleFulfillPending(pRow(), 5));
  assert.equal(r.success, true);
  const up = called("updatePending")[0];
  assert.deepEqual(up[3], { expectedPendingQty: 10 });
});

test("[GUARD] C-6 Give Material: conflict → stock put back, 'Already given on another device', line unchanged", async () => {
  reset(true);
  script.updatePending = { success: false, conflict: true, noRows: true, error: "Already given on another device — refresh and check the line." };
  const h = harness({ pendingLog: [pRow()], items: pItems() });
  const r = await quiet(() => createPendingStockHandlers(h.shell).handleFulfillPending(pRow(), 5));
  assert.equal(r.success, false);
  assert.equal(r.conflict, true);
  assert.deepEqual(h.stock, [["B1", -5, "Fulfill: M1"], ["B1", 5, "Fulfill undone (not saved): M1"]]);
  assert.match(h.errors[0], /Already given on another device/);
  assert.equal(h.st.pendingLog[0].pendingQty, 10);
  assert.equal(h.audits.length, 0);
});

test("[GUARD] C-6 Give Material (full line → delete) is compare-and-set too", async () => {
  reset(true);
  script.deletePending = { success: false, conflict: true, error: "x" };
  const h = harness({ pendingLog: [pRow()], items: pItems() });
  const r = await quiet(() => createPendingStockHandlers(h.shell).handleFulfillPending(pRow(), 10));
  assert.deepEqual(called("deletePending")[0][2], { expectedPendingQty: 10 });
  assert.equal(r.conflict, true);
  assert.equal(h.stock.at(-1)[1], 10, "stock returned");
});

test("[GUARD] C-6 Issue All Available: a conflicting row gets its stock back with the clear message", async () => {
  reset(true);
  script.updatePending = { success: false, conflict: true, error: "x" };
  const h = harness({ pendingLog: [pRow()], items: pItems() });
  const r = await quiet(() => createPendingStockHandlers(h.shell).handleFulfillGroup(7, [{ ...pRow(), canIssue: 4 }]));
  assert.equal(r.success, false);
  assert.deepEqual(called("updatePending")[0][3], { expectedPendingQty: 10 });
  assert.deepEqual(h.stock.map((s) => s[1]), [-4, 4]);
  assert.match(h.errors[0], /Already given on another device/);
  assert.equal(h.toasts.length, 0, "a conflict is not a network 'Not saved' toast");
});

test("[LOCK] C-6 a plain save failure still uses the red 'Not saved' toast and returns the stock", async () => {
  reset(true);
  script.updatePending = { success: false, error: "network" };
  const h = harness({ pendingLog: [pRow()], items: pItems() });
  const r = await quiet(() => createPendingStockHandlers(h.shell).handleFulfillPending(pRow(), 5));
  assert.equal(r.success, false);
  assert.deepEqual(h.toasts[0], ["Pending update", "network"]);
  assert.equal(h.stock.at(-1)[1], 5);
});
