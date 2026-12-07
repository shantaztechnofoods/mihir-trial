// Bug hunt 2026-12-07 — Inward + Pending Stock (modules/inward, modules/pending-stock and the
// App.jsx helper they call). Two kinds of test:
//   [LOCK] pins today's correct behaviour so a later change cannot break it silently;
//   [BUG]  reproduces a real bug (fails on main before this PR) and pins the minimal fix.
// Drives the real handler factories with mocked stores, in Supabase mode and in local mode.
// Runs under --experimental-test-module-mocks (second node --test group).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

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
  updatePending: async (id, u) => answer("updatePending", id, u),
  deletePending: async (id) => answer("deletePending", id),
  clearAllPending: async () => answer("clearAllPending"),
  fulfilPendingOnInward: async (code, rows) => answer("fulfilPendingOnInward", code, rows),
} });

const { createInwardHandlers } = await import("../src/modules/inward/handlers.js");
const { createPendingStockHandlers } = await import("../src/modules/pending-stock/handlers.js");
const { makeInFlight } = await import("../src/utils/inFlight.js");

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const pItems = (stock, code = "B1") => ({ Mech: [{ code, name: code, unit: "Kg", stock }] });

// A shell like App.jsx's: plain state object, setters accept a value or an updater.
function harness({ pendingLog = [], items = {}, can = () => true, stockResult = null } = {}) {
  const st = { pendingLog, inward: [] };
  const toasts = [], errors = [], audits = [], stock = [], notified = [];
  let reconciled = 0;
  const setter = (k) => (fn) => { st[k] = typeof fn === "function" ? fn(st[k]) : fn; };
  const shell = {
    canDo: (m, a) => can(m, a), currentUser: { id: "u", role: "super_admin" },
    flashStockError: (m) => errors.push(m), inFlightRef: { current: makeInFlight() },
    items, logAudit: (a) => audits.push(a), notSaved: (w, e) => toasts.push([w, e]),
    notifyMachineComplete: (id, list) => notified.push([id, list.length]),
    pendingLog, reconcileItems: () => { reconciled += 1; },
    setPendingLog: setter("pendingLog"), setInwardLog: setter("inward"), setOutwardLog: () => {},
    undoneEntryMap: null,
    handleUpdateStock: async (cat, code, delta, ev) => { stock.push([code, delta, ev]); return stockResult ? stockResult(code, delta) : { success: true }; },
  };
  return { shell, st, toasts, errors, audits, stock, notified, reconciled: () => reconciled };
}

// ── handleInwardComplete ────────────────────────────────────────────────────

test("[LOCK] inward auto-fill (Supabase): oldest saved rows first, one RPC, audit, rows without an id skipped", async () => {
  reset(true);
  const rows = [
    { id: null, code: "B1", name: "Bolt", pendingQty: 9, issueId: 5 },   // still being saved → skipped
    { id: 1, code: "B1", name: "Bolt", pendingQty: 3, issueQty: 1, issueId: 6, bomKey: "M1" },
    { id: 2, code: "B1", name: "Bolt", pendingQty: 4, issueQty: 0, issueId: 7, bomKey: "M2" },
    { id: 3, code: "ZZ", name: "Other", pendingQty: 4, issueId: 8 },
  ];
  const h = harness({ pendingLog: rows });
  await createInwardHandlers(h.shell).handleInwardComplete("B1", "Mech", 5);
  assert.deepEqual(called("fulfilPendingOnInward").map((c) => c[2]), [[{ id: 1, qty: 3 }, { id: 2, qty: 2 }]]);
  assert.equal(h.stock.length, 0, "the RPC moves the stock — no second client-side movement");
  assert.equal(h.reconciled(), 1);
  assert.deepEqual(h.st.pendingLog.map((p) => [p.id, p.pendingQty]), [[null, 9], [2, 2], [3, 4]]);
  assert.equal(h.st.pendingLog[1].issueQty, 2);
  assert.equal(h.audits.length, 1);
  assert.equal(h.audits[0].type, "pending_fulfilled");
  assert.equal(h.audits[0].qty, 5);
  assert.deepEqual(h.notified.map((n) => n[0]), [6, 7]);
});

test("[LOCK] inward auto-fill: an RPC refusal changes nothing on screen and shows the red toast", async () => {
  reset(true);
  script.fulfilPendingOnInward = [{ success: false, error: "only 1 still pending" }];
  const rows = [{ id: 1, code: "B1", pendingQty: 3, issueId: 6 }];
  const h = harness({ pendingLog: rows });
  await createInwardHandlers(h.shell).handleInwardComplete("B1", "Mech", 5);
  assert.deepEqual(h.st.pendingLog, rows);
  assert.equal(h.audits.length, 0);
  assert.deepEqual(h.toasts.map((t) => t[0]), ["Inward: pending fulfil"]);
});

test("[LOCK] inward auto-fill does nothing for 0 / NaN / negative qty or a missing category", async () => {
  for (const [cat, q] of [["Mech", 0], ["Mech", NaN], ["Mech", -3], ["", 5], [null, 5]]) {
    reset(true);
    const h = harness({ pendingLog: [{ id: 1, code: "B1", pendingQty: 3, issueId: 6 }] });
    await createInwardHandlers(h.shell).handleInwardComplete("B1", cat, q);
    assert.equal(calls.length + h.stock.length + h.audits.length, 0, `${cat}/${q}`);
    assert.equal(h.st.pendingLog[0].pendingQty, 3);
  }
});

test("[LOCK] inward auto-fill (local mode): stock leaves through handleUpdateStock; a refused move keeps the shortfall", async () => {
  reset(false);
  const rows = [{ code: "B1", pendingQty: 3, issueId: 6, bomKey: "M1", date: "1 Dec 2026" }];
  const ok = harness({ pendingLog: rows });
  await createInwardHandlers(ok.shell).handleInwardComplete("B1", "Mech", 2);
  assert.deepEqual(ok.stock, [["B1", -2, "Auto-fulfill pending"]]);
  assert.equal(ok.st.pendingLog[0].pendingQty, 1);
  reset(false);
  const bad = harness({ pendingLog: rows, stockResult: () => ({ success: false, error: "x" }) });
  await createInwardHandlers(bad.shell).handleInwardComplete("B1", "Mech", 2);
  assert.equal(bad.st.pendingLog[0].pendingQty, 3);
  assert.equal(bad.audits.length, 0);
});

test("[BUG] inward auto-fill: decimal quantities never leave a ghost 0.00000000000000006 shortfall", async () => {
  // 0.7 - 0.4 = 0.29999999999999993 in JavaScript. The second row got that as its fill qty,
  // so 5.5e-17 stayed "pending" (locally AND in pending_log via the RPC) and the machine never
  // got "All materials issued".
  for (const supa of [true, false]) {
    reset(supa);
    const rows = [
      { id: 1, code: "W", name: "Wire", pendingQty: 0.4, issueId: 7, bomKey: "M1", date: "1 Dec 2026" },
      { id: 2, code: "W", name: "Wire", pendingQty: 0.3, issueId: 8, bomKey: "M2", date: "1 Dec 2026" },
    ];
    const h = harness({ pendingLog: rows });
    await createInwardHandlers(h.shell).handleInwardComplete("W", "Mech", 0.7);
    if (supa) assert.deepEqual(called("fulfilPendingOnInward")[0][2], [{ id: 1, qty: 0.4 }, { id: 2, qty: 0.3 }]);
    assert.deepEqual(h.st.pendingLog, [], `no ghost row (${supa ? "Supabase" : "local"})`);
    assert.deepEqual(h.notified, [[7, 0], [8, 0]], "both machines get 'All materials issued'");
  }
});

test("[BUG] inward auto-fill: two lines of one machine with the same item code reduce only their OWN row", async () => {
  // The local reducer keyed rows by issueId::code, so the fill qty of row 11 was also taken off
  // row 12 (1 - 2 < 0 → row 12 vanished from the screen while the database still had it).
  reset(true);
  const rows = [
    { id: 11, code: "B1", pendingQty: 4, issueQty: 0, issueId: 9, bomKey: "M" },
    { id: 12, code: "B1", pendingQty: 1, issueQty: 0, issueId: 9, bomKey: "M" },
  ];
  const h = harness({ pendingLog: rows });
  await createInwardHandlers(h.shell).handleInwardComplete("B1", "Mech", 2);
  assert.deepEqual(called("fulfilPendingOnInward")[0][2], [{ id: 11, qty: 2 }]);
  assert.deepEqual(h.st.pendingLog.map((p) => [p.id, p.pendingQty]), [[11, 2], [12, 1]]);
});

test("[BUG] inward auto-fill: a network error from the RPC is a red toast, never an unhandled rejection", async () => {
  // InwardPage calls onInwardComplete without await, so a throw here was an unhandled
  // promise rejection with no message to the store keeper.
  reset(true);
  script.fulfilPendingOnInward = () => { throw new Error("Failed to fetch"); };
  const rows = [{ id: 1, code: "B1", pendingQty: 3, issueId: 6 }];
  const h = harness({ pendingLog: rows });
  await assert.doesNotReject(createInwardHandlers(h.shell).handleInwardComplete("B1", "Mech", 2));
  assert.deepEqual(h.st.pendingLog, rows);
  assert.equal(h.audits.length, 0);
  assert.equal(h.toasts.length, 1);
  assert.equal(h.toasts[0][0], "Inward: pending fulfil");
  assert.match(h.toasts[0][1], /Failed to fetch/);
});

// ── handleFulfillPending / handleFulfillGroup ───────────────────────────────

test("[LOCK] Give Material: clamps to stock and shortfall; NaN / 0 / negative issue nothing", async () => {
  reset(true);
  const row = { id: 11, code: "B1", category: "Mech", pendingQty: 4, issueQty: 0, issueId: 9, bomKey: "M" };
  for (const q of [NaN, 0, -2, "abc"]) {
    const h = harness({ pendingLog: [row], items: pItems(50) });
    const r = await createPendingStockHandlers(h.shell).handleFulfillPending(row, q);
    assert.equal(r.success, false, String(q));
    assert.equal(h.stock.length, 0);
  }
  const h = harness({ pendingLog: [row], items: pItems(3) });
  const r = await createPendingStockHandlers(h.shell).handleFulfillPending(row, 10);
  assert.equal(r.issuedQty, 3, "never more than on hand");
  assert.deepEqual(called("updatePending").map((c) => c[1]), [11]);
  assert.equal(h.st.pendingLog[0].pendingQty, 1);
  assert.equal(h.audits[0].type, "pending_fulfilled");
});

test("[LOCK] Give Material (Supabase): a row without a database id is refused and no stock moves", async () => {
  reset(true);
  const row = { id: null, code: "B1", category: "Mech", pendingQty: 4, issueId: 9, bomKey: "M" };
  const h = harness({ pendingLog: [row], items: pItems(50) });
  const r = await createPendingStockHandlers(h.shell).handleFulfillPending(row, 2);
  assert.equal(r.success, false);
  assert.equal(h.stock.length, 0);
});

test("[BUG] Give Material on the 2nd of two lines with the same item code saves and reduces THAT line only", async () => {
  // The row was found by issueId + code, so the first line (id 11) was updated in the database
  // and BOTH lines were reduced on screen, while the operator pressed Give on line 12.
  reset(true);
  const rows = [
    { id: 11, code: "B1", category: "Mech", pendingQty: 4, issueQty: 0, issueId: 9, bomKey: "M" },
    { id: 12, code: "B1", category: "Mech", pendingQty: 3, issueQty: 0, issueId: 9, bomKey: "M" },
  ];
  const h = harness({ pendingLog: rows, items: pItems(50) });
  const r = await createPendingStockHandlers(h.shell).handleFulfillPending(rows[1], 3);
  assert.equal(r.success, true);
  assert.equal(r.issuedQty, 3);
  assert.deepEqual(called("deletePending").map((c) => c[1]), [12]);
  assert.equal(called("updatePending").length, 0);
  assert.deepEqual(h.st.pendingLog.map((p) => [p.id, p.pendingQty]), [[11, 4]]);
});

test("[LOCK] Give Material (local mode, no ids): a single line still matches by issueId + code", async () => {
  reset(false);
  const row = { code: "B1", category: "Mech", pendingQty: 4, issueQty: 0, issueId: 9, bomKey: "M" };
  const h = harness({ pendingLog: [row, { ...row, code: "B2" }], items: { Mech: [{ code: "B1", stock: 50 }, { code: "B2", stock: 50 }] } });
  const r = await createPendingStockHandlers(h.shell).handleFulfillPending(row, 1);
  assert.equal(r.success, true);
  assert.deepEqual(h.st.pendingLog.map((p) => [p.code, p.pendingQty]), [["B1", 3], ["B2", 4]]);
});

test("[LOCK] Issue All: NaN / negative canIssue issue nothing and move no stock", async () => {
  reset(true);
  const rows = [{ id: 11, code: "B1", category: "Mech", pendingQty: 4, issueQty: 0, issueId: 9, bomKey: "M" }];
  const h = harness({ pendingLog: rows, items: pItems(50) });
  const r = await createPendingStockHandlers(h.shell).handleFulfillGroup(9, [{ ...rows[0], canIssue: NaN }, { ...rows[0], canIssue: -1 }]);
  assert.equal(r.success, false);
  assert.equal(h.stock.length, 0);
  assert.equal(h.st.pendingLog[0].pendingQty, 4);
});

test("[LOCK] Issue All: a pending row never goes below zero, even when asked for more", async () => {
  reset(false);
  const rows = [{ id: 11, code: "B1", category: "Mech", pendingQty: 2, issueQty: 0, issueId: 9, bomKey: "M" }];
  const h = harness({ pendingLog: rows, items: pItems(50) });
  const r = await createPendingStockHandlers(h.shell).handleFulfillGroup(9, [{ ...rows[0], canIssue: 7 }]);
  assert.equal(r.issuedQty, 2);
  assert.deepEqual(h.stock.map((s) => s[1]), [-2]);
  assert.deepEqual(h.st.pendingLog, []);
});

// ── handleUndoStockEntry (inward) ──────────────────────────────────────────

test("[LOCK] Undo inward: no reason, or an item not in the list, changes nothing", async () => {
  reset(true);
  const entry = { id: 5, code: "B1", item: "B1", qty: 2, unit: "Kg", createdAt: new Date().toISOString() };
  const h = harness({ items: pItems(10) });
  const ih = createInwardHandlers(h.shell);
  assert.equal((await ih.handleUndoStockEntry("inward", entry, "   ")).success, false);
  const h2 = harness({ items: pItems(10, "OTHER") });
  assert.equal((await createInwardHandlers(h2.shell).handleUndoStockEntry("inward", entry, "wrong qty")).success, false);
  assert.equal(h.stock.length + h2.stock.length + h.audits.length + h2.audits.length, 0);
});

// ── notifyMachineComplete (App.jsx) ─────────────────────────────────────────

test("[BUG] notifyMachineComplete: a machine row without history cannot crash the state update; a thrown save is a toast", () => {
  const app = read("src/app/App.jsx");
  const body = app.slice(app.indexOf("const notifyMachineComplete = (issueId, newLog) => {"), app.indexOf("// ── Phase A — Department Workflow handlers"));
  assert.ok(body.length > 100);
  assert.doesNotMatch(body, /\bm\.history\.some\(/, "every history read is guarded with (m.history || [])");
  assert.match(body, /\.catch\(\(e\) => notSaved\(/);
});
