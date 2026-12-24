// Weak point 1 (owner 2026-12-21 18:36, migration 116): Inward, BOM issue and Pending fulfil save the
// stock AND the register row in ONE database call with a retry key. These tests drive the real
// store (atomicStockStore.js, with a scripted Supabase client) and the real handler factories.
// Each [BUG] test fails on main (before this PR the stock moved in one request and the row was a
// second one, and a retry had no key). [LOCK] tests pin the unchanged fallbacks (local mode, a
// database without 116) and the screens' wiring.
// Runs under --experimental-test-module-mocks (second node --test group).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

let SUPA = true;
const rpcCalls = [];
let rpcScript = [];          // answers for c.rpc(), in order; a function answer gets (fn, args)
let NO_CLIENT = false;
const storeCalls = [];
const scripted = (name, ...args) => { storeCalls.push([name, ...args]); return { success: true, entry: { id: 999 }, entries: [] }; };
const reset = (supa = true) => { SUPA = supa; NO_CLIENT = false; rpcCalls.length = 0; rpcScript = []; storeCalls.length = 0; };
const stored = (name) => storeCalls.filter((c) => c[0] === name);

mock.module("../src/config/env.js", { namedExports: {
  isSupabaseEnabled: () => SUPA, SUPABASE_URL: "", SUPABASE_ANON_KEY: "", USE_SUPABASE: true,
  APP_NAME: "t", APP_ENV: "test", IS_PROD: false, ALLOW_DEMO: false, ENABLED_MODULES_ENV: "", ERP_INSTANCE: "",
} });
mock.module("../src/supabase/client.js", { namedExports: {
  getSupabase: () => (NO_CLIENT ? null : {
    rpc: async (fn, args) => {
      rpcCalls.push([fn, args]);
      const a = rpcScript.length ? rpcScript.shift() : { data: { success: true }, error: null, status: 200 };
      if (typeof a === "function") return a(fn, args);
      if (a instanceof Error) throw a;
      return a;
    },
  }),
  probeSupabase: async () => ({ ok: true }),
} });
const realInward = await import("../src/stores/inwardStore.js");
mock.module("../src/stores/inwardStore.js", { namedExports: {
  ...realInward,
  createInward: async (e) => scripted("createInward", e),
  latestInwardId: async () => ({ success: true, id: 0 }),
  findInwardRowAfter: async () => ({ success: true, found: null }),
} });
const realOutward = await import("../src/stores/outwardStore.js");
mock.module("../src/stores/outwardStore.js", { namedExports: {
  ...realOutward,
  createOutward: async (e) => scripted("createOutward", e),
  findOutwardRow: async () => ({ success: true, found: null }),
} });
const realPending = await import("../src/stores/pendingStore.js");
mock.module("../src/stores/pendingStore.js", { namedExports: {
  ...realPending,
  bulkCreatePending: async (rows) => scripted("bulkCreatePending", rows),
  updatePending: async (id, u, cas) => scripted("updatePending", id, u, cas),
  deletePending: async (id, cas) => scripted("deletePending", id, cas),
} });

const store = await import("../src/stores/atomicStockStore.js");
const { createInwardHandlers } = await import("../src/modules/inward/handlers.js");
const { createPendingStockHandlers } = await import("../src/modules/pending-stock/handlers.js");
const { createOutwardHandlers } = await import("../src/modules/outward/handlers.js");
const { tryAtomicIssue, atomicIssueFailMessage } = await import("../src/modules/bom/atomicIssue.js");
const { makeInFlight } = await import("../src/utils/inFlight.js");

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const tick = () => new Promise((r) => setTimeout(r, 0));
const noSleep = { sleep: async () => {} };
const ok = (data) => ({ data, error: null, status: 200 });
const pgErr = (code, message, status = 400) => ({ data: null, error: { code, message }, status });
const netErr = () => ({ data: null, error: { message: "TypeError: Failed to fetch", code: "" }, status: 0 });
const missing = () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.x" }, status: 404 });

function harness({ pendingLog = [], items = {} } = {}) {
  const st = { pendingLog, inward: [], outward: [] };
  const errors = [], audits = [], stock = [], applied = [], toasts = [], failed = [];
  let reconciled = 0;
  const setter = (k) => (fn) => { st[k] = typeof fn === "function" ? fn(st[k]) : fn; };
  const shell = {
    canDo: () => true, authCanDo: () => true, currentUser: { id: "u", role: "super_admin", fullName: "Boss" },
    flashStockError: (m) => errors.push(m), flashSaveError: (w, m) => errors.push(`${w}: ${m}`),
    inFlightRef: { current: makeInFlight() }, items, logAudit: (a) => audits.push(a),
    notSaved: (w, e) => toasts.push([w, e]), saveFailed: (w, e) => failed.push([w, e]),
    notifyMachineComplete: () => {}, pendingLog, reconcileItems: () => { reconciled += 1; },
    setPendingLog: setter("pendingLog"), setInwardLog: setter("inward"), setOutwardLog: setter("outward"),
    setItems: () => {}, setMachineLog: () => {}, setPendingHandoverItems: () => {},
    machineLog: [], handovers: [], outwardLog: [], rackSlotReservationRef: { current: null }, undoneEntryMap: null,
    handleUpdateStock: async (cat, code, delta, ev) => { stock.push([code, delta, ev]); return { success: true }; },
    applyServerStock: (cat, code, delta, ev, after) => applied.push([code, delta, ev, after]),
  };
  return { shell, st, errors, audits, stock, applied, toasts, failed, reconciled: () => reconciled };
}

// ═════════════════════════════════ store ═════════════════════════════════
test("[BUG] store: a lost answer is retried with the SAME key, and the replayed first answer is returned", async () => {
  reset(); store.__resetAtomicMissingForTest();
  rpcScript = [netErr(), new Error("socket hang up"), ok({ success: true, duplicate: true, after_stock: 7 })];
  const r = await store.inwardSaveAtomic("inward-key-0001", { itemCode: "B1", qty: 2, row: {} }, noSleep);
  assert.equal(r.success, true);
  assert.equal(r.duplicate, true);
  assert.equal(rpcCalls.length, 3);
  assert.deepEqual(new Set(rpcCalls.map(([, a]) => a.p_client_ref)), new Set(["inward-key-0001"]), "every try carries the same key");
  assert.ok(rpcCalls.every(([fn]) => fn === "inward_save_atomic"));
});

test("[BUG] store: a refusal from the database is final (no retry) and nothing is claimed saved", async () => {
  reset(); store.__resetAtomicMissingForTest();
  rpcScript = [pgErr("23514", "Insufficient stock for B1")];
  const r = await store.bomIssueAtomic("bom-key-0001", { moves: [{ code: "B1", qty: 5 }], outward: { ref: "M-1" } }, noSleep);
  assert.equal(r.success, false);
  assert.match(r.error, /Insufficient stock/);
  assert.equal(rpcCalls.length, 1);
  assert.ok(!r.unknown);
});

test("store: PT409 from pending_fulfil_atomic is a conflict", async () => {
  reset(); store.__resetAtomicMissingForTest();
  rpcScript = [pgErr("PT409", "Already given on another device", 409)];
  const r = await store.pendingFulfilAtomic("fulfil-key-001", { pendingId: 5, qty: 1, expectedPendingQty: 3 }, noSleep);
  assert.equal(r.conflict, true);
  assert.deepEqual(rpcCalls[0][1], { p_client_ref: "fulfil-key-001", p_pending_id: 5, p_qty: 1, p_expected_pending_qty: 3, p_label: null });
});

test("store: three lost answers → unknown (the caller reloads, never claims success)", async () => {
  reset(); store.__resetAtomicMissingForTest();
  rpcScript = [netErr(), netErr(), pgErr("", "Bad gateway", 502)];
  const r = await store.inwardSaveAtomic("inward-key-0002", { itemCode: "B1", qty: 1 }, noSleep);
  assert.equal(r.success, false);
  assert.equal(r.unknown, true);
  assert.equal(rpcCalls.length, 3);
});

test("[LOCK] store: no migration 116 (PGRST202) → missing, remembered; local mode / no client → missing", async () => {
  reset(); store.__resetAtomicMissingForTest();
  rpcScript = [missing()];
  assert.equal((await store.inwardSaveAtomic("inward-key-0003", { itemCode: "B1", qty: 1 }, noSleep)).missing, true);
  assert.equal((await store.inwardSaveAtomic("inward-key-0004", { itemCode: "B1", qty: 1 }, noSleep)).missing, true);
  assert.equal(rpcCalls.length, 1, "the second call does not ask again");
  store.__resetAtomicMissingForTest();
  reset(false);
  assert.equal((await store.inwardSaveAtomic("inward-key-0005", { itemCode: "B1", qty: 1 })).missing, true);
  assert.equal(rpcCalls.length, 0, "local mode never calls the database");
  reset(); NO_CLIENT = true;
  assert.equal((await store.inwardSaveAtomic("inward-key-0006", { itemCode: "B1", qty: 1 })).missing, true);
});

test("store: keys are unique, 8-120 chars, prefixed by kind", () => {
  const a = store.newStockSaveKey("inward"), b = store.newStockSaveKey("inward");
  assert.notEqual(a, b);
  assert.ok(a.startsWith("inward-") && a.length >= 8 && a.length <= 120);
  assert.equal(store.isFinalRpcError({ code: "42501" }, 403), true);
  assert.equal(store.isFinalRpcError({ code: "" }, 0), false);
  assert.equal(store.isFinalRpcError({ code: "" }, 503), false);
});

// ═════════════════════════════════ Inward ═════════════════════════════════
const inwardEntry = { id: 111, createdAt: "2026-12-21T10:00:00Z", date: "21 Dec 2026", vendor: "Acme", item: "Bolt", code: "B1", unit: "Nos", qty: 4, notes: "—" };

test("[BUG] Inward: ONE database call saves stock + row; the row is not inserted a second time; same audit row", async () => {
  reset(); store.__resetAtomicMissingForTest();
  rpcScript = [ok({ success: true, after_stock: 14, row: { id: 77, event_date: "2026-12-21", vendor: "Acme", item_code: "B1", item_name: "Bolt", unit: "Nos", qty: 4, notes: "—", created_at: "2026-12-21T10:00:01Z" } })];
  const h = harness();
  const { handleInwardSave, handleAddInward } = createInwardHandlers(h.shell);
  const res = await handleInwardSave({ category: "Mech", code: "B1", qty: 4, entry: inwardEntry });
  assert.equal(res.success, true);
  assert.equal(h.stock.length, 0, "no separate record_stock_movement call");
  assert.deepEqual(h.applied, [["B1", 4, "Inward", 14]], "the screen shows the stock the database answered");
  const [fn, args] = rpcCalls[0];
  assert.equal(fn, "inward_save_atomic");
  assert.equal(args.p_item_code, "B1"); assert.equal(args.p_qty, 4);
  assert.equal(args.p_row.vendor, "Acme"); assert.equal(args.p_row.item_name, "Bolt");
  await handleAddInward(inwardEntry, res.saved);
  assert.equal(stored("createInward").length, 0, "the stored row is adopted, never inserted again");
  assert.equal(h.st.inward[0].id, 77);
  assert.equal(h.audits.filter((a) => a.type === "inward_manual").length, 1);
  assert.equal(h.audits[0].action, "Manual Inward: Bolt × 4");
});

test("[BUG] Inward: refused → nothing saved, red toast, stock reloaded, page stops (success:false)", async () => {
  reset(); store.__resetAtomicMissingForTest();
  rpcScript = [pgErr("42501", "You do not have permission to save an inward", 403)];
  const h = harness();
  const res = await createInwardHandlers(h.shell).handleInwardSave({ category: "Mech", code: "B1", qty: 4, entry: inwardEntry });
  assert.equal(res.success, false);
  assert.equal(h.applied.length, 0);
  assert.match(h.errors[0], /^Bolt: You do not have permission/);
  assert.equal(h.reconciled(), 1);
});

test("[LOCK] Inward: local mode and a database without 116 run the old handleUpdateStock path unchanged", async () => {
  for (const supa of [false, true]) {
    reset(supa); store.__resetAtomicMissingForTest();
    if (supa) rpcScript = [missing()];
    const h = harness();
    const { handleInwardSave, handleAddInward } = createInwardHandlers(h.shell);
    const res = await handleInwardSave({ category: "Mech", code: "B1", qty: 4, entry: inwardEntry });
    assert.equal(res.success, true);
    assert.deepEqual(h.stock, [["B1", 4, "Inward"]]);
    await handleAddInward(inwardEntry, res.saved || null);
    await tick();
    assert.equal(stored("createInward").length, supa ? 1 : 0, supa ? "old path inserts the row" : "local mode has no database insert");
  }
});

// ══════════════════════════════ Pending fulfil ═════════════════════════════
const pRow = (id, qty) => ({ id, issueId: 9, code: "B1", name: "Bolt", category: "Mech", bomKey: "M-1", date: "2026-12-21", pendingQty: qty, issueQty: 0 });
const items = { Mech: [{ code: "B1", name: "Bolt", stock: 50 }] };

test("[BUG] Give Material: ONE database call (stock + row, compare-and-set); no separate stock move or row write", async () => {
  reset(); store.__resetAtomicMissingForTest();
  rpcScript = [ok({ success: true, remaining: 6, after_stock: 46 })];
  const h = harness({ pendingLog: [pRow(5, 10)], items });
  const r = await createPendingStockHandlers(h.shell).handleFulfillPending({ ...pRow(5, 10) }, 4);
  assert.equal(r.success, true); assert.equal(r.issuedQty, 4);
  assert.equal(h.stock.length, 0); assert.equal(stored("updatePending").length + stored("deletePending").length, 0);
  assert.deepEqual(rpcCalls[0][1], { p_client_ref: rpcCalls[0][1].p_client_ref, p_pending_id: 5, p_qty: 4, p_expected_pending_qty: 10, p_label: "Fulfill: M-1" });
  assert.deepEqual(h.applied, [["B1", -4, "Fulfill: M-1", 46]]);
  assert.equal(h.st.pendingLog[0].pendingQty, 6);
  assert.equal(h.audits.filter((a) => a.type === "pending_fulfilled").length, 1);
  assert.equal(h.audits[0].action, "Fulfilled: Bolt × 4");
});

test("[BUG] Give Material: another device already gave → conflict, nothing moved, line unchanged on screen", async () => {
  reset(); store.__resetAtomicMissingForTest();
  rpcScript = [pgErr("PT409", "Already given on another device — 6 still pending", 409)];
  const h = harness({ pendingLog: [pRow(5, 10)], items });
  const r = await createPendingStockHandlers(h.shell).handleFulfillPending({ ...pRow(5, 10) }, 4);
  assert.equal(r.success, false); assert.equal(r.conflict, true);
  assert.equal(h.stock.length, 0, "no stock moved, so nothing to put back");
  assert.equal(h.st.pendingLog[0].pendingQty, 10);
  assert.match(h.errors[0], /Already given on another device — no stock was taken/);
  assert.equal(h.audits.length, 0);
});

test("[LOCK] Give Material: without 116 the old two-step path runs (move, then compare-and-set row write)", async () => {
  reset(); store.__resetAtomicMissingForTest();
  rpcScript = [missing()];
  const h = harness({ pendingLog: [pRow(5, 10)], items });
  const r = await createPendingStockHandlers(h.shell).handleFulfillPending({ ...pRow(5, 10) }, 4);
  assert.equal(r.success, true);
  assert.deepEqual(h.stock, [["B1", -4, "Fulfill: M-1"]]);
  assert.equal(stored("updatePending").length, 1);
  assert.deepEqual(stored("updatePending")[0][3], { expectedPendingQty: 10 });
});

test("[BUG] Give All: one atomic call per row; a refused row moves nothing, the others still go", async () => {
  reset(); store.__resetAtomicMissingForTest();
  rpcScript = [ok({ success: true, remaining: 0, after_stock: 47 }), pgErr("23514", "Insufficient stock for B2")];
  const log = [pRow(5, 3), { ...pRow(6, 2), code: "B2", name: "Nut" }];
  const h = harness({ pendingLog: log, items: { Mech: [{ code: "B1", stock: 50 }, { code: "B2", stock: 50 }] } });
  const r = await createPendingStockHandlers(h.shell).handleFulfillGroup(9, [
    { id: 5, code: "B1", name: "Bolt", category: "Mech", bomKey: "M-1", canIssue: 3 },
    { id: 6, code: "B2", name: "Nut", category: "Mech", bomKey: "M-1", canIssue: 2 },
  ]);
  assert.equal(r.success, true); assert.equal(r.issuedLines, 1); assert.equal(r.failedLines, 1);
  assert.equal(rpcCalls.length, 2);
  assert.equal(h.stock.length, 0, "no separate moves and no 'Fulfill undone' put-back");
  assert.deepEqual(h.st.pendingLog.map((p) => p.id), [6], "row 5 done, row 6 untouched");
});

// ═════════════════════════════════ BOM issue ═════════════════════════════════
const bomEntry = { id: 1766300000000, type: "bom", date: "21 Dec 2026", ref: "M-1", label: "Kettle", units: 1, note: "—", serialNo: "SN-1",
  items: [{ code: "B1", name: "Bolt", issueQty: 3 }, { code: "B2", name: "Nut", issueQty: 0, criticalInput: { notIssued: true } }] };
const moves = [{ category: "Mech", code: "B1", qty: 3, name: "Bolt" }];
const shortRows = [{ code: "B3", name: "Washer", category: "Mech", unit: "Nos", pendingQty: 2, issueQty: 1 }];

test("[BUG] BOM issue: ONE database call saves every line + outward row + shortfall rows; they are adopted, not inserted again", async () => {
  reset(); store.__resetAtomicMissingForTest();
  rpcScript = [ok({ success: true, moves: [{ code: "B1", after_stock: 47 }],
    outward: { id: 501, issue_id: 1766300000000, event_date: "2026-12-21", type: "bom", ref: "M-1", label: "Kettle", units: 1, items: bomEntry.items, serial_no: "SN-1" },
    pending: [{ id: 801, issue_id: 1766300000000, bom_key: "M-1", code: "B3", pending_qty: 2, issue_qty: 1 }] })];
  const h = harness();
  const { handleAddOutwardAtomic, handleAddOutward } = createOutwardHandlers(h.shell);
  const ar = await handleAddOutwardAtomic(bomEntry, shortRows, moves);
  assert.equal(ar.handled, true); assert.equal(ar.success, true);
  const [fn, args] = rpcCalls[0];
  assert.equal(fn, "bom_issue_atomic");
  assert.deepEqual(args.p_moves, [{ code: "B1", qty: 3 }]);
  assert.equal(args.p_outward.ref, "M-1"); assert.equal(args.p_outward.issue_id, 1766300000000); assert.equal(args.p_outward.items.length, 2);
  assert.equal(args.p_pending[0].bom_key, "M-1"); assert.equal(args.p_pending[0].issue_id, 1766300000000); assert.equal(args.p_pending[0].serial_no, "SN-1");
  assert.deepEqual(h.applied, [["B1", -3, "BOM: M-1", 47]]);
  assert.equal(h.stock.length, 0);
  const saved = await handleAddOutward(bomEntry, shortRows, ar.saved);
  await tick();
  assert.equal(saved.success, true);
  assert.equal(stored("createOutward").length, 0, "outward row not inserted again");
  assert.equal(stored("bulkCreatePending").length, 0, "shortfall rows not inserted again");
  assert.equal(h.st.pendingLog[0].id, 801, "the shortfall row carries its database id at once");
  assert.equal(h.audits.filter((a) => a.type === "outward_bom").length, 1, "same audit row as before");
});

test("[BUG] BOM issue: refused → handled, NOTHING moved, toast + stock reload; the drawer aborts the new machine", async () => {
  reset(); store.__resetAtomicMissingForTest();
  rpcScript = [pgErr("23514", "Insufficient stock for B1 — on hand 2")];
  const h = harness();
  const ar = await createOutwardHandlers(h.shell).handleAddOutwardAtomic(bomEntry, [], moves);
  assert.deepEqual([ar.handled, ar.success], [true, false]);
  assert.equal(h.applied.length, 0); assert.equal(h.reconciled(), 1);
  assert.match(h.errors[0], /^M-1 · SN-1: Insufficient stock/);
  const aborted = [], failedMsgs = [];
  const done = await tryAtomicIssue({ onIssueAtomic: async () => ar, moves, payload: {}, createdMachine: { id: 42 },
    onAbortMachine: async (id) => aborted.push(id), onSaved: () => assert.fail("not saved"), onFailed: (m) => failedMsgs.push(m) });
  assert.equal(done, true);
  assert.deepEqual(aborted, [42]);
  assert.match(failedMsgs[0], /^Issue aborted — stock movement failed:\nInsufficient stock/);
});

test("[BUG] BOM issue: a lost answer keeps the machine (the save may have landed) and asks to reload", async () => {
  const aborted = [], msgs = [];
  const done = await tryAtomicIssue({ onIssueAtomic: async () => ({ handled: true, success: false, error: "no answer", unknown: true }), moves, payload: {},
    createdMachine: { id: 42 }, onAbortMachine: async (id) => aborted.push(id), onSaved: () => {}, onFailed: (m) => msgs.push(m) });
  assert.equal(done, true); assert.deepEqual(aborted, []);
  assert.match(msgs[0], /reload the page and check the stock/);
  assert.equal(atomicIssueFailMessage({ error: "x" }), "Issue aborted — stock movement failed:\nx");
});

test("[LOCK] BOM issue: local mode / no 116 → not handled, the drawer's old moves run", async () => {
  reset(false);
  assert.deepEqual(await createOutwardHandlers(harness().shell).handleAddOutwardAtomic(bomEntry, [], moves), { handled: false });
  reset(); store.__resetAtomicMissingForTest(); rpcScript = [missing()];
  assert.deepEqual(await createOutwardHandlers(harness().shell).handleAddOutwardAtomic(bomEntry, [], moves), { handled: false });
  assert.equal(await tryAtomicIssue({ onIssueAtomic: null, moves, payload: {} }), false);
  assert.equal(await tryAtomicIssue({ onIssueAtomic: async () => ({ handled: false }), moves, payload: {} }), false);
});

// ═══════════════════════════════ wiring (static) ═══════════════════════════════
test("[LOCK] wiring: pages ask the atomic save first and keep the old path as the fallback", () => {
  const D = read("src/modules/bom/BOMDrawer.jsx");
  assert.ok(D.indexOf("await tryAtomicIssue(") > 0 && D.indexOf("await tryAtomicIssue(") < D.indexOf("const results = await Promise.all(moves.map"), "atomic save before the one-by-one moves");
  assert.match(D, /onIssueAtomic = null/);
  const O = read("src/modules/outward/OutwardPage.jsx");
  assert.match(O, /onIssueAtomic=\{onAddOutwardAtomic \? handleBOMIssueAtomic : null\}/);
  assert.match(O, /const entry = bomEntryOf\(data, id\);/);
  // fix/stock-retry-keys-1224 (2026-12-24): the drawer's save attempt rides along (the retry key), same entry.
  assert.match(O, /onAddOutwardAtomic\(bomEntryOf\(data, id\), data\.pending, moves, attempt\)/, "the atomic save stores the very same entry");
  const I = read("src/modules/inward/InwardPage.jsx");
  // fix/stock-retry-keys-1224 (2026-12-24): the form-fill attempt id rides along (the retry key), same entry.
  assert.match(I, /onInwardSave\s*\n?\s*\? await onInwardSave\(\{ category: selectedItem\.category, code: selectedItem\.code, qty: n, entry: entryDraft, attempt: saveAttempt \}\)\s*\n\s*: await handleUpdateStock\(selectedItem\.category, selectedItem\.code, n, "Inward"\);/);
  assert.match(I, /onAddInward\(entry, \(res && res\.saved\) \|\| null\)/);
  const A = read("src/app/App.jsx");
  assert.match(A, /onInwardSave=\{handleInwardSave\}/);
  assert.match(A, /onAddOutwardAtomic: handleAddOutwardAtomic/);
  assert.match(A, /^ {4}applyServerStock,$/m);
});

test("[LOCK] migration 116 / 117: additive, rollback files present, no data deleted outside the fulfil row", () => {
  for (const f of ["116_atomic_stock_saves", "117_audit_stamp_and_anon_revoke"]) {
    const sql = read(`supabase/migrations/${f}.sql`);
    assert.ok(fs.existsSync(new URL(`../supabase/migrations/${f}_rollback.sql`, import.meta.url)), `${f}_rollback.sql exists`);
    assert.doesNotMatch(sql, /\b(DROP TABLE|DROP POLICY|TRUNCATE|ALTER POLICY|DROP COLUMN)\b/i);
    assert.match(sql, /Owner approval: 2026-12-21 18:36/);
  }
  const m116 = read("supabase/migrations/116_atomic_stock_saves.sql");
  assert.deepEqual((m116.match(/DELETE FROM public\.\w+/g) || []), ["DELETE FROM public.pending_log"], "only the fulfilled pending row, as the old path did");
  for (const fn of ["inward_save_atomic", "bom_issue_atomic", "pending_fulfil_atomic"]) {
    assert.match(m116, new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon;`));
    assert.match(m116, new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) TO authenticated, service_role;`));
  }
  assert.match(m116, /REVOKE ALL ON public\.stock_save_requests FROM PUBLIC, anon, authenticated;/);
  const m117 = read("supabase/migrations/117_audit_stamp_and_anon_revoke.sql");
  assert.match(m117, /NEW\.ts := now\(\);/);
  for (const f of ["public.has_permission(text,text)", "public.is_active_user()", "public.is_super_admin()", "public.can_view_page(text)"]) assert.ok(m117.includes(`'${f}'`), f);
  assert.ok(!m117.includes("is_service_caller()'"), "is_service_caller stays executable for anon");
  // The app never sends ts, so the server time changes no client insert.
  assert.doesNotMatch(read("src/auth/auditStore.js").slice(0, read("src/auth/auditStore.js").indexOf("function tryWriteToSupabase")), /\bts:/);
});

test("[LOCK] DB tests for 116/117 exist and cover every role", () => {
  const t = read("tests/db/116_117_weak_points_tests.sql");
  for (const who of [":SA", ":ADM", ":STORE", ":PM", ":PRD", ":DEPT", ":PH", ":OFF", "pg_temp.as_user_j(''"]) assert.ok(t.includes(who), who);
});
