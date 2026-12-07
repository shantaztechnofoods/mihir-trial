// Data-safety guards 2026-12-07 (store layer) — cross-device findings C-4, C-6, C-2/C-8 read,
// and the pure clamp rule (C-8 / R-F1) used by handleUpdateStock in src/app/App.jsx.
// Each [GUARD] test fails on main before fix/data-safety-cross-device and passes after it.
// [LOCK] tests pin the unchanged single-device behaviour.
// Runs the real store code against a fake Supabase client (needs --experimental-test-module-mocks).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// Minimal localStorage (auditStore keeps its local copy there).
const mem = new Map();
let QUOTA_FULL = false;
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { if (QUOTA_FULL) { const e = new Error("QuotaExceededError"); e.name = "QuotaExceededError"; throw e; } mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
  clear: () => mem.clear(),
};

let SUPA = true;
let CLIENT = null;
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: { isSupabaseEnabled: () => SUPA, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub", USE_SUPABASE: true, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "" },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => CLIENT, probeSupabase: async () => ({ ok: true }) },
});

const audit = await import("../src/auth/auditStore.js");
const pending = await import("../src/stores/pendingStore.js");
const itemsStore = await import("../src/stores/itemsStore.js");

// Fake builder: records every call; writes resolve to `write`, reads to `read`, insert to `insert`.
function fakeClient({ write = { data: [{ id: 1 }], error: null }, read = { data: null, error: null }, insert = { data: null, error: null } } = {}) {
  const chains = [];
  const builder = (table) => {
    const ops = []; let kind = "read"; const b = {};
    for (const m of ["select", "eq", "neq", "gte", "lte", "not", "is", "in", "order", "limit", "range", "update", "delete", "insert", "upsert"])
      b[m] = (...args) => { if (["update", "delete", "upsert"].includes(m)) kind = "write"; if (m === "insert") kind = "insert"; ops.push({ op: m, args }); return b; };
    const settle = () => Promise.resolve(typeof (kind === "write" ? write : kind === "insert" ? insert : read) === "function"
      ? (kind === "write" ? write : kind === "insert" ? insert : read)()
      : (kind === "write" ? write : kind === "insert" ? insert : read));
    b.single = settle; b.maybeSingle = settle; b.then = (ok, err) => settle().then(ok, err);
    chains.push({ table, ops });
    return b;
  };
  return { from: builder, rpc: async () => ({ data: null, error: null }), __chains: chains };
}
const quiet = async (fn) => { const r = { i: console.info, w: console.warn, e: console.error, l: console.log }; console.info = console.warn = console.error = console.log = () => {}; try { return await fn(); } finally { Object.assign(console, { info: r.i, warn: r.w, error: r.e, log: r.l }); } };
const ops = (c) => c.__chains.flatMap((ch) => ch.ops.map((o) => ({ table: ch.table, ...o })));
const tick = () => new Promise((r) => setTimeout(r, 0));

// ── C-4: audit row save failure is surfaced ─────────────────────────────────

test("[GUARD] C-4 audit: a refused audit_log insert reaches the registered fail listener (red toast)", async () => {
  SUPA = true; mem.clear(); QUOTA_FULL = false;
  CLIENT = fakeClient({ insert: { data: null, error: { message: "permission denied for table audit_log" } } });
  const got = [];
  const off = audit.setAuditFailListener((x) => got.push(x));
  try {
    await quiet(async () => { audit.appendAudit({ type: "stock_adjust", action: "Stock Adjusted: Bolt" }); await tick(); await tick(); });
    assert.equal(got.length, 1);
    assert.match(got[0].message, /permission denied/);
    assert.equal(got[0].entry.action, "Stock Adjusted: Bolt");
    // the unsaved row stays marked so the local cap never drops it
    assert.equal(audit.getAuditLog()[0].syncPending, true);
  } finally { off(); }
});

test("[GUARD] C-4 audit: a thrown insert (network) also reaches the listener", async () => {
  SUPA = true; mem.clear();
  CLIENT = fakeClient({ insert: () => Promise.reject(new Error("Failed to fetch")) });
  const got = [];
  const off = audit.setAuditFailListener((x) => got.push(x));
  try {
    await quiet(async () => { audit.appendAudit({ type: "x", action: "A" }); await tick(); await tick(); });
    assert.equal(got.length, 1);
    assert.match(got[0].message, /Failed to fetch/);
  } finally { off(); }
});

test("[GUARD] C-4 audit: a saved insert raises no message and clears the unsynced flag", async () => {
  SUPA = true; mem.clear();
  CLIENT = fakeClient({ insert: { data: null, error: null, status: 201 } });
  const got = [];
  const off = audit.setAuditFailListener((x) => got.push(x));
  try {
    await quiet(async () => { audit.appendAudit({ type: "x", action: "A" }); await tick(); await tick(); });
    assert.equal(got.length, 0);
    assert.equal(audit.getAuditLog().length, 1);
    assert.equal(audit.getAuditLog()[0].syncPending, undefined);
    assert.equal(ops(CLIENT).filter((o) => o.op === "insert").length, 1);
  } finally { off(); }
});

// ── C-4: local audit cache is capped (Supabase mode), unsynced rows kept, quota surfaced ──

test("[GUARD] C-4 audit cap: Supabase mode keeps the newest 2000 rows plus every unsynced older row", async () => {
  SUPA = true; mem.clear(); QUOTA_FULL = false;
  CLIENT = fakeClient({ insert: () => new Promise(() => {}) });   // insert never answers
  const old = Array.from({ length: 2500 }, (_, i) => ({ id: i, ts: "2026-01-01", type: "t", action: `old ${i}`, ...(i === 2300 || i === 2499 ? { syncPending: true } : {}) }));
  mem.set("erp_audit", JSON.stringify(old));
  await quiet(async () => { audit.appendAudit({ type: "t", action: "new" }); });
  const list = audit.getAuditLog();
  assert.equal(list.length, audit.AUDIT_LOCAL_CAP + 2, "2000 newest + 2 unsynced older rows");
  assert.equal(list[0].action, "new");
  assert.ok(list.some((a) => a.id === 2300) && list.some((a) => a.id === 2499), "unsynced rows are never capped");
  assert.ok(!list.some((a) => a.id === 2200), "a synced row past the cap is dropped");
});

test("[LOCK] C-4 audit cap: local mode (localStorage is the record) is never capped", async () => {
  SUPA = false; mem.clear(); QUOTA_FULL = false;
  mem.set("erp_audit", JSON.stringify(Array.from({ length: 2100 }, (_, i) => ({ id: i, type: "t" }))));
  await quiet(async () => { audit.appendAudit({ type: "t", action: "new" }); });
  assert.equal(audit.getAuditLog().length, 2101);
  SUPA = true;
});

test("[GUARD] C-4 audit: a full device (quota error) shows a message instead of dropping silently", async () => {
  SUPA = false; mem.clear(); QUOTA_FULL = true;
  const got = [];
  const off = audit.setAuditFailListener((x) => got.push(x));
  try {
    await quiet(async () => { audit.appendAudit({ type: "t", action: "new" }); });
    assert.equal(got.length, 1);
    assert.equal(got[0].message, audit.AUDIT_QUOTA_MSG);
  } finally { off(); QUOTA_FULL = false; SUPA = true; }
});

test("[GUARD] C-4: App wires the audit fail listener to the existing notSaved toast", () => {
  const app = fs.readFileSync(new URL("../src/app/App.jsx", import.meta.url), "utf8");
  assert.match(app, /setAuditFailListener\(\(\{ entry, message \}\) => \{[\s\S]{0,200}notSaved\("Audit", message\)/);
});

// ── C-6: pending row update is compare-and-set when the caller says so ─────

test("[GUARD] C-6 pendingStore.updatePending with expectedPendingQty: conditional on qty, zero rows = conflict", async () => {
  SUPA = true;
  CLIENT = fakeClient({ write: { data: [], error: null } });
  const r = await quiet(() => pending.updatePending(7, { pendingQty: 5, issueQty: 5 }, { expectedPendingQty: 10 }));
  assert.equal(r.success, false);
  assert.equal(r.conflict, true);
  assert.match(r.error, /Already given on another device/);
  const o = ops(CLIENT);
  assert.ok(o.some((x) => x.op === "eq" && x.args[0] === "id" && x.args[1] === 7));
  const lo = o.find((x) => x.op === "gte" && x.args[0] === "pending_qty");
  const hi = o.find((x) => x.op === "lte" && x.args[0] === "pending_qty");
  assert.ok(lo && hi, "the WHERE carries the expected pending_qty");
  assert.ok(lo.args[1] <= 10 && hi.args[1] >= 10 && hi.args[1] - lo.args[1] < 0.001);
});

test("[GUARD] C-6 pendingStore.deletePending with expectedPendingQty: conditional, zero rows = conflict", async () => {
  SUPA = true;
  CLIENT = fakeClient({ write: { data: [], error: null } });
  const r = await quiet(() => pending.deletePending(7, { expectedPendingQty: 5 }));
  assert.equal(r.conflict, true);
  assert.ok(ops(CLIENT).some((x) => x.op === "gte" && x.args[0] === "pending_qty"));
});

test("[LOCK] C-6 pendingStore without the option: same query and same zero-row message as before", async () => {
  SUPA = true;
  CLIENT = fakeClient({ write: { data: [], error: null } });
  const r = await quiet(() => pending.updatePending(7, { pendingQty: 5 }));
  assert.equal(r.success, false);
  assert.equal(r.conflict, undefined);
  assert.match(r.error, /was not updated/);
  assert.ok(!ops(CLIENT).some((x) => x.op === "gte" || x.op === "lte"));
  CLIENT = fakeClient();
  assert.equal((await quiet(() => pending.updatePending(7, { pendingQty: 5 }, { expectedPendingQty: 10 }))).success, true);
});

// ── C-2 / C-8: live stock read ─────────────────────────────────────────────

test("[GUARD] itemsStore.fetchItemStock reads items.stock by code; a failure is reported, never 0", async () => {
  SUPA = true;
  CLIENT = fakeClient({ read: { data: { stock: "45" }, error: null } });
  assert.deepEqual(await quiet(() => itemsStore.fetchItemStock("B1")), { ok: true, stock: 45 });
  assert.ok(ops(CLIENT).some((x) => x.table === "items" && x.op === "eq" && x.args[0] === "code" && x.args[1] === "B1"));
  CLIENT = fakeClient({ read: { data: null, error: { message: "timeout" } } });
  assert.deepEqual(await quiet(() => itemsStore.fetchItemStock("B1")), { ok: false, error: "timeout" });
  SUPA = false;
  assert.deepEqual(await itemsStore.fetchItemStock("B1"), { ok: true, stock: null });
  SUPA = true;
});

// ── C-8 / R-F1: the clamp rule handleUpdateStock follows ────────────────────

test("[GUARD] C-8 clamp rule: a shrunk stock-out needs a live check; full move when the DB has enough, refuse when short", async () => {
  const g = await import("../src/utils/stockClampGuard.js");
  // screen 3, issue 5 → clamp would send -3
  assert.equal(g.needsLiveCheck({ supabase: true, hasItem: true, delta: -5, beforeStock: 3 }), true);
  assert.equal(g.needsLiveCheck({ supabase: true, hasItem: true, delta: -5, beforeStock: 8 }), false, "normal issue: no extra read");
  assert.equal(g.needsLiveCheck({ supabase: true, hasItem: true, delta: -2, beforeStock: 7.12345 }), false, "4-decimal rounding is not a clamp");
  assert.equal(g.needsLiveCheck({ supabase: true, hasItem: true, delta: -5, beforeStock: 3, rechecked: true }), false, "one re-check per call");
  assert.equal(g.needsLiveCheck({ supabase: false, hasItem: true, delta: -5, beforeStock: 3 }), false, "local mode unchanged");
  assert.equal(g.needsLiveCheck({ supabase: true, hasItem: true, delta: 5, beforeStock: 3 }), false, "stock-in unchanged");
  assert.deepEqual(g.planAfterLiveRead({ ok: true, stock: 8 }, -5), { action: "full", liveStock: 8 });
  const short = g.planAfterLiveRead({ ok: true, stock: 3 }, -5);
  assert.equal(short.action, "refuse"); assert.match(short.error, /only 3 in stock, 5 requested/);
  // R-F1: clamp-to-zero never reaches the RPC
  const zero = g.planAfterLiveRead({ ok: true, stock: 0 }, -5);
  assert.equal(zero.action, "refuse"); assert.match(zero.error, /no stock on hand/);
  assert.equal(g.planAfterLiveRead({ ok: false, error: "timeout" }, -5).action, "refuse", "a failed read never shrinks the move");
});

test("[GUARD] C-8 App.jsx: handleUpdateStock asks the clamp rule BEFORE the optimistic update and the RPC", () => {
  const app = fs.readFileSync(new URL("../src/app/App.jsx", import.meta.url), "utf8");
  const start = app.indexOf("const handleUpdateStock = async");
  const body = app.slice(start, app.indexOf("// ── BOM / Outward handlers ──", start));
  const guard = body.indexOf("needsLiveCheck(");
  assert.ok(guard > 0, "guard present");
  assert.ok(guard < body.indexOf("itemsRef.current = { ...cur"), "before the optimistic stock write");
  assert.ok(guard < body.indexOf("updateStockAndHistory(category, code, actualDelta"), "before the RPC");
  assert.match(body, /planAfterLiveRead\(await fetchItemStock\(code\), delta\)/);
});
