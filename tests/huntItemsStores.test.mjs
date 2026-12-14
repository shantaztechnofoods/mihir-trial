// 2026-12-07 — bug hunt: Item Master + the data layer (src/stores, src/utils).
//
// Two kinds of test here:
//  * REPRO tests for the real bugs fixed in this PR (each failed on main);
//  * LOCK tests that pin today's behaviour for valid input, so the guards
//    added alongside cannot change what a normal save / load / archive does.
// Mock-based like tests/stores-zero-row.test.mjs (needs
// --experimental-test-module-mocks; scripts/run-tests.mjs picks that up).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

let SB = true;
let CLIENT = null;
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => SB, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co",
    SUPABASE_ANON_KEY: "stub-anon-key", USE_SUPABASE: true, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => CLIENT, probeSupabase: async () => ({ ok: true }) },
});

globalThis.localStorage = {
  _m: new Map(),
  getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
  setItem(k, v) { this._m.set(k, String(v)); },
  removeItem(k) { this._m.delete(k); },
  clear() { this._m.clear(); },
};

const itemsStore   = await import("../src/stores/itemsStore.js");
const outwardStore = await import("../src/stores/outwardStore.js");
const movements    = await import("../src/stores/stockMovementsStore.js");
const { isStaleList } = await import("../src/utils/fetchAll.js");
const { createItemMasterHandlers } = await import("../src/modules/item-master/handlers.js");

// Fake postgrest builder: `respond(chain)` decides each awaited result.
function fakeClient(respond) {
  const chains = [];
  const rpcCalls = [];
  const builder = (table) => {
    const ops = [];
    const b = {};
    for (const m of ["select", "eq", "neq", "is", "in", "not", "order", "limit", "range", "update", "delete", "insert", "upsert"]) {
      b[m] = (...args) => { ops.push({ op: m, args }); return b; };
    }
    const chain = { table, ops };
    chains.push(chain);
    const settle = () => Promise.resolve(respond(chain));
    b.single = () => { ops.push({ op: "single", args: [] }); return settle(); };
    b.maybeSingle = () => { ops.push({ op: "maybeSingle", args: [] }); return settle(); };
    b.then = (ok, err) => settle().then(ok, err);
    return b;
  };
  return {
    from: builder,
    rpc: async (fn, params) => { rpcCalls.push({ fn, params }); return { data: { before_stock: 5, after_stock: 7, status: "safe", available_stock: 7 }, error: null }; },
    __chains: chains, __rpc: rpcCalls,
  };
}
const isWrite = (ch) => ch.ops.some((o) => ["update", "delete", "insert", "upsert"].includes(o.op));

async function quiet(fn) {
  const real = { info: console.info, warn: console.warn, error: console.error, log: console.log, group: console.group, groupEnd: console.groupEnd };
  for (const k of Object.keys(real)) console[k] = () => {};
  try { return await fn(); } finally { Object.assign(console, real); }
}
async function withSupabase(respond, fn) {
  SB = true; CLIENT = fakeClient(respond);
  const client = CLIENT;
  try { return { result: await quiet(fn), client }; } finally { CLIENT = null; }
}
async function local(fn) {
  SB = false; CLIENT = null;
  try { return await quiet(fn); } finally { SB = true; }
}

// ─── outwardStore.updateOutwardRef: the RLS wall (no UPDATE policy) ─────────

test("REPRO updateOutwardRef: rows still visible under the old ref after a 0-row update is a failure (RLS refused)", async () => {
  const { result } = await withSupabase(
    (ch) => (isWrite(ch) ? { data: [], error: null } : { data: [{ id: 41 }], error: null }),
    () => outwardStore.updateOutwardRef("BOM-A", "BOM-B", "B"),
  );
  assert.equal(result.success, false, "a rename the database refused must not report success");
  assert.equal(result.noRows, true);
  assert.match(result.error, /BOM-A/);
});

test("LOCK updateOutwardRef: never-issued BOM (0 rows, none visible) stays a success", async () => {
  const { result } = await withSupabase(
    (ch) => (isWrite(ch) ? { data: [], error: null } : { data: [], error: null }),
    () => outwardStore.updateOutwardRef("BOM-A", "BOM-B", "B"),
  );
  assert.equal(result.success, true);
});

test("LOCK updateOutwardRef: rows renamed → success, one UPDATE keyed on ref, no probe read", async () => {
  const { result, client } = await withSupabase(
    (ch) => (isWrite(ch) ? { data: [{ id: 1 }, { id: 2 }], error: null } : { data: [{ id: 1 }], error: null }),
    () => outwardStore.updateOutwardRef("BOM-A", "BOM-B", "B"),
  );
  assert.equal(result.success, true);
  assert.equal(client.__chains.length, 1, "a working rename makes exactly one request");
  const up = client.__chains[0].ops;
  assert.deepEqual(up.find((o) => o.op === "update").args[0], { ref: "BOM-B", label: "B" });
  assert.deepEqual(up.find((o) => o.op === "eq").args, ["ref", "BOM-A"]);
});

test("LOCK updateOutwardRef: a probe that errors keeps the old answer (success)", async () => {
  const { result } = await withSupabase(
    (ch) => (isWrite(ch) ? { data: [], error: null } : { data: null, error: { message: "timeout" } }),
    () => outwardStore.updateOutwardRef("BOM-A", "BOM-B", "B"),
  );
  assert.equal(result.success, true);
});

test("LOCK updateOutwardRef local mode renames every matching row", async () => {
  localStorage.clear();
  localStorage.setItem("erp_outward", JSON.stringify([{ ref: "BOM-A", label: "A" }, { ref: "X", label: "x" }]));
  const r = await local(() => outwardStore.updateOutwardRef("BOM-A", "BOM-B", "B"));
  assert.equal(r.success, true);
  assert.deepEqual(JSON.parse(localStorage.getItem("erp_outward")), [{ ref: "BOM-B", label: "B" }, { ref: "X", label: "x" }]);
});

// ─── itemsStore.fetchItems: a failed refetch is flagged stale ───────────────

test("REPRO fetchItems: a failed Supabase load returns the cache flagged stale", async () => {
  localStorage.clear();
  localStorage.setItem("erp_items", JSON.stringify({ Parts: [{ code: "BOLT", stock: 3 }] }));
  const { result } = await withSupabase(() => ({ data: null, error: { code: "08006", message: "fetch failed" } }), () => itemsStore.fetchItems());
  assert.equal(isStaleList(result), true, "the old cache must be marked so realtime keeps the live list");
  assert.deepEqual(Object.keys(result), ["Parts"], "flag is non-enumerable — first-load code sees the same object");
  assert.equal(JSON.stringify(result), JSON.stringify({ Parts: [{ code: "BOLT", stock: 3 }] }));
});

test("LOCK fetchItems: a good load is not stale and groups by category", async () => {
  localStorage.clear();
  const { result } = await withSupabase(
    () => ({ data: [{ id: 1, code: "A", category: "Parts", stock: 4, min_stock: 1 }], error: null }),
    () => itemsStore.fetchItems(),
  );
  assert.equal(isStaleList(result), false);
  assert.equal(result.Parts[0].code, "A");
  assert.equal(result.Parts[0].stock, 4);
});

test("LOCK fetchItems local mode: corrupt cache JSON loads as {} instead of crashing", async () => {
  localStorage.clear();
  localStorage.setItem("erp_items", "{not json");
  const g = await local(() => itemsStore.fetchItems());
  assert.deepEqual(g, {});
});

test("App: realtime items/movements refetch keeps the live list on a stale (failed) load; the reject path is unchanged", () => {
  const app = readFileSync(new URL("../src/app/App.jsx", import.meta.url), "utf8");
  assert.match(app, /const rtItems = useCallback\(\(\) => reconcileItems\(\{ keepLiveOnFail: true \}\), \[reconcileItems\]\);/);
  assert.match(app, /onItemsChange:\s+rtItems,/);
  assert.match(app, /onMovementsChange: rtItems,/);
  assert.match(app, /if \(i && !\(keepLive && isStaleList\(i\)\)\) setItems\((adoptShared\()?i\)?\);/);  // perf/smooth-ops: adoptShared wrapper allowed, stale guard kept
  assert.match(app, /reconcileItems\(\);\s+\/\/ revert optimistic UI to DB truth/);
});

// ─── itemsStore.updateItem (Supabase) ───────────────────────────────────────

test("REPRO updateItem: 0 rows (PGRST116 from .single()) says which item and why", async () => {
  const { result } = await withSupabase(
    () => ({ data: null, error: { code: "PGRST116", message: "Cannot coerce the result to a single JSON object" } }),
    () => itemsStore.updateItem("BOLT", "Parts", { id: 9, code: "BOLT", name: "Bolt" }, "Parts"),
  );
  assert.equal(result.success, false);
  assert.equal(result.noRows, true);
  assert.match(result.error, /Item BOLT was not updated — no such row, or it is not visible to this user/);
});

test("LOCK updateItem: other errors keep their message; duplicate code keeps the friendly text", async () => {
  let r = await withSupabase(() => ({ data: null, error: { code: "42501", message: "permission denied" } }),
    () => itemsStore.updateItem("BOLT", "Parts", { id: 9, code: "BOLT", name: "Bolt" }, "Parts"));
  assert.deepEqual(r.result, { success: false, error: "permission denied" });
  r = await withSupabase(() => ({ data: null, error: { code: "23505", message: "duplicate key value violates unique constraint \"items_code_key\"" } }),
    () => itemsStore.updateItem("BOLT", "Parts", { id: 9, code: "BOLT", name: "Bolt" }, "Parts"));
  assert.equal(r.result.error, 'Item code "BOLT" is already used by another item.');
});

test("LOCK updateItem: a good save is one id-keyed UPDATE with no stock column", async () => {
  const { result, client } = await withSupabase(
    () => ({ data: { id: 9, code: "BOLT", name: "Bolt M8", category: "Parts", stock: 5, min_stock: 2 }, error: null }),
    () => itemsStore.updateItem("BOLT", "Parts", { id: 9, code: "BOLT", name: "Bolt M8", min: 2, stock: 999 }, "Parts"),
  );
  assert.equal(result.success, true);
  assert.equal(result.item.stock, 5);
  const ops = client.__chains[0].ops;
  const row = ops.find((o) => o.op === "update").args[0];
  assert.equal("stock" in row, false);
  assert.deepEqual(ops.find((o) => o.op === "eq").args, ["id", 9]);
});

// ─── stockMovementsStore.recordMovement ─────────────────────────────────────

test("REPRO recordMovement: a non-number quantity never reaches the RPC", async () => {
  for (const bad of [NaN, Infinity, "5", undefined, null]) {
    const { result, client } = await withSupabase(() => ({ data: null, error: null }), () => movements.recordMovement("BOLT", "purchase_in", bad));
    assert.equal(result.success, false, `qty ${String(bad)} must be refused`);
    assert.equal(client.__rpc.length, 0);
  }
});

test("LOCK recordMovement: a real quantity calls record_stock_movement with the same params", async () => {
  const { result, client } = await withSupabase(() => ({ data: null, error: null }),
    () => movements.recordMovement("BOLT", "production_issue", -2, { referenceType: "BOM", referenceId: "B-1", notes: "n" }));
  assert.equal(result.success, true);
  assert.equal(result.after_stock, 7);
  assert.equal(client.__rpc.length, 1);
  assert.equal(client.__rpc[0].fn, "record_stock_movement");
  assert.deepEqual(
    { ...client.__rpc[0].params, p_user_id: undefined, p_user_name: undefined },
    { p_item_code: "BOLT", p_movement_type: "production_issue", p_qty: -2, p_reference_type: "BOM", p_reference_id: "B-1", p_notes: "n", p_user_id: undefined, p_user_name: undefined },
  );
});

// ─── itemsStore local mode (offline dev) ────────────────────────────────────

const seed = (grouped, archived) => {
  localStorage.clear();
  localStorage.setItem("erp_items", JSON.stringify(grouped));
  if (archived) localStorage.setItem("erp_items_archived", JSON.stringify(archived));
};
const stored = () => JSON.parse(localStorage.getItem("erp_items"));

test("REPRO local createItem: a code already used (active or archived) is refused, like items_code_key", async () => {
  seed({ Parts: [{ code: "BOLT", name: "Bolt", stock: 1 }] }, [{ category: "Parts", item: { code: "OLD", archived: true } }]);
  let r = await local(() => itemsStore.createItem("Parts", { code: "BOLT", name: "Bolt 2", stock: 0 }));
  assert.equal(r.success, false);
  assert.match(r.error, /already used/);
  r = await local(() => itemsStore.createItem("Electrical", { code: "OLD", name: "Old twin", stock: 0 }));
  assert.equal(r.success, false);
  assert.equal(stored().Parts.length, 1);
  assert.equal(stored().Electrical, undefined);
});

test("LOCK local createItem: a new code saves with an Opening history row", async () => {
  seed({ Parts: [{ code: "BOLT", name: "Bolt", stock: 1 }] });
  const r = await local(() => itemsStore.createItem("Parts", { code: "NUT", name: "Nut", stock: 4 }));
  assert.equal(r.success, true);
  assert.equal(r.item.history[0].event, "Opening");
  assert.deepEqual(stored().Parts.map((i) => i.code), ["BOLT", "NUT"]);
});

test("REPRO local updateItem: history is kept when the edit carries none", async () => {
  seed({ Parts: [{ code: "BOLT", name: "Bolt", stock: 5, history: [{ event: "Opening", qty: 5 }] }] });
  const r = await local(() => itemsStore.updateItem("BOLT", "Parts", { code: "BOLT", name: "Bolt M8", stock: 5 }, "Parts"));
  assert.equal(r.success, true);
  assert.deepEqual(stored().Parts[0].history, [{ event: "Opening", qty: 5 }]);
});

test("REPRO local updateItem: editing never changes stock (owner rule 39), same as Supabase", async () => {
  seed({ Parts: [{ code: "BOLT", name: "Bolt", stock: 5, status: "safe", trend: [5, 5, 5, 5, 5] }] });
  const r = await local(() => itemsStore.updateItem("BOLT", "Parts", { code: "BOLT", name: "Bolt", stock: 999, status: "safe" }, "Parts"));
  assert.equal(stored().Parts[0].stock, 5);
  assert.equal(r.item.stock, 5);
});

test("REPRO local updateItem: changing the code to one another item holds is refused", async () => {
  seed({ Parts: [{ code: "BOLT", name: "Bolt", stock: 1 }, { code: "NUT", name: "Nut", stock: 1 }] });
  const r = await local(() => itemsStore.updateItem("BOLT", "Parts", { code: "NUT", name: "Bolt", stock: 1 }, "Parts"));
  assert.equal(r.success, false);
  assert.deepEqual(stored().Parts.map((i) => i.code), ["BOLT", "NUT"], "nothing moved");
});

test("LOCK local updateItem: a normal edit / category move / code change saves as before", async () => {
  seed({ Parts: [{ code: "BOLT", name: "Bolt", stock: 5, min: 1 }] });
  const r = await local(() => itemsStore.updateItem("BOLT", "Parts", { code: "BOLT-8", name: "Bolt M8", stock: 5, min: 2, history: [] }, "Hardware"));
  assert.equal(r.success, true);
  assert.deepEqual(stored().Parts, []);
  assert.deepEqual(stored().Hardware, [{ code: "BOLT-8", name: "Bolt M8", stock: 5, min: 2, history: [] }]);
});

test("LOCK local archive: deleteItem moves the row to the archived key, never drops it", async () => {
  seed({ Parts: [{ code: "BOLT", name: "Bolt", stock: 5 }] });
  const r = await local(() => itemsStore.deleteItem("Parts", "BOLT"));
  assert.deepEqual(r, { success: true, mode: "archived" });
  assert.deepEqual(stored().Parts, []);
  const arch = JSON.parse(localStorage.getItem("erp_items_archived"));
  assert.equal(arch[0].item.code, "BOLT");
  assert.equal(arch[0].item.stock, 5);
  assert.equal(arch[0].item.archived, true);
});

test("LOCK local archive then restore brings the same row back", async () => {
  seed({ Parts: [{ code: "BOLT", name: "Bolt", stock: 5 }] });
  await local(() => itemsStore.deleteItem("Parts", "BOLT"));
  const r = await local(() => itemsStore.restoreItem("Parts", "BOLT"));
  assert.equal(r.success, true);
  assert.equal(stored().Parts[0].code, "BOLT");
  assert.equal(stored().Parts[0].stock, 5);
  assert.deepEqual(JSON.parse(localStorage.getItem("erp_items_archived")), []);
});

test("REPRO local restoreItem: an active twin with the same code is never replaced", async () => {
  seed({ Parts: [{ code: "BOLT", name: "New bolt", stock: 9 }] }, [{ category: "Parts", item: { code: "BOLT", name: "Old bolt", stock: 1, archived: true } }]);
  const r = await local(() => itemsStore.restoreItem("Parts", "BOLT"));
  assert.equal(r.success, false);
  assert.equal(stored().Parts.length, 1);
  assert.equal(stored().Parts[0].name, "New bolt", "the live item must still be there");
  assert.equal(JSON.parse(localStorage.getItem("erp_items_archived")).length, 1, "the archived row stays archived");
});

test("local archive on a corrupt category value reports not-found instead of crashing", async () => {
  seed({ Parts: "corrupt" });
  const r = await local(() => itemsStore.deleteItem("Parts", "BOLT"));
  assert.equal(r.success, false);
});

// ─── handleInventoryCorrection ──────────────────────────────────────────────

function shellFor(items, role = "super_admin") {
  const calls = { setItems: [], audit: [], failed: [] };
  let state = items;
  const shell = {
    currentUser: { role }, items,
    logAudit: (e) => calls.audit.push(e),
    notSaved: () => {}, saveFailed: (...a) => calls.failed.push(a),
    setArchivedItems: () => {},
    setItems: (fn) => { calls.setItems.push(fn); state = typeof fn === "function" ? fn(state) : fn; },
  };
  return { h: createItemMasterHandlers(shell), calls, state: () => state };
}

test("REPRO handleInventoryCorrection: a negative or non-number target is refused before any write", async () => {
  for (const bad of [-1, NaN, "7", undefined]) {
    const { h, calls } = shellFor({ Parts: [{ code: "BOLT", name: "Bolt", stock: 5, min: 1, trend: [5] }] });
    const r = await local(() => h.handleInventoryCorrection("Parts", "BOLT", bad, "count"));
    assert.equal(r.success, false, `target ${String(bad)} must be refused`);
    assert.equal(calls.setItems.length, 0);
    assert.equal(calls.audit.length, 0);
  }
});

test("REPRO handleInventoryCorrection: an item with no trend no longer crashes the state update", async () => {
  const { h, state } = shellFor({ Parts: [{ code: "BOLT", name: "Bolt", stock: 5, min: 1 }] });
  const r = await local(() => h.handleInventoryCorrection("Parts", "BOLT", 3, "count"));
  assert.equal(r.success, true);
  assert.equal(state().Parts[0].stock, 3);
  assert.deepEqual(state().Parts[0].trend, [3]);
});

test("LOCK handleInventoryCorrection: valid correction sets stock, history, audit exactly as before", async () => {
  const { h, calls, state } = shellFor({ Parts: [{ code: "BOLT", name: "Bolt", stock: 5, min: 1, trend: [1, 2, 3, 4, 5], history: [] }] });
  const r = await local(() => h.handleInventoryCorrection("Parts", "BOLT", 8, "recount"));
  assert.deepEqual(r, { success: true });
  const it = state().Parts[0];
  assert.equal(it.stock, 8);
  assert.deepEqual(it.trend, [2, 3, 4, 5, 8]);
  assert.equal(it.history[0].change, 3);
  assert.equal(it.history[0].event, "Correction: recount");
  assert.equal(calls.audit[0].type, "inventory_correction");
  assert.equal(calls.audit[0].qty, 3);
});

test("LOCK handleInventoryCorrection: only a Super Admin", async () => {
  const { h, calls } = shellFor({ Parts: [{ code: "BOLT", name: "Bolt", stock: 5, min: 1, trend: [5] }] }, "admin");
  const r = await local(() => h.handleInventoryCorrection("Parts", "BOLT", 8, "recount"));
  assert.equal(r.success, false);
  assert.equal(calls.setItems.length, 0);
});

// ─── Static guards over src/stores ──────────────────────────────────────────

const STORES = new URL("../src/stores/", import.meta.url);
const storeFiles = readdirSync(STORES).filter((f) => f.endsWith(".js"));

test("GUARD every exported store function that reaches Supabase checks isSupabaseEnabled() (localStorage fallback stays)", () => {
  const offenders = [];
  for (const f of storeFiles) {
    const s = readFileSync(new URL(f, STORES), "utf8");
    const re = /^export (?:async )?function (\w+)/gm;
    const starts = [];
    let m;
    while ((m = re.exec(s))) starts.push([m[1], m.index]);
    starts.forEach(([name, at], k) => {
      const body = s.slice(at, k + 1 < starts.length ? starts[k + 1][1] : s.length);
      // explainZeroRowUpdate is pure; the slice runs into its private async helper.
      if (name === "explainZeroRowUpdate") return;
      if (/getSupabase\(\)/.test(body) && !/isSupabaseEnabled\(\)/.test(body)) offenders.push(`${f}:${name}`);
    });
  }
  assert.deepEqual(offenders, []);
});

test("GUARD master data is never hard-deleted by a store (items, vendors, BOMs, checklist templates)", () => {
  const hits = [];
  for (const f of storeFiles) {
    const s = readFileSync(new URL(f, STORES), "utf8");
    for (const t of ["items", "vendors", "bom_definitions", "checklist_templates"]) {
      if (new RegExp(`from\\("${t}"\\)\\s*\\.delete\\(`).test(s)) hits.push(`${f}:${t}`);
    }
  }
  assert.deepEqual(hits, []);
});

test("GUARD store localStorage reads cannot crash on corrupt JSON (no bare JSON.parse outside try)", () => {
  for (const f of storeFiles) {
    const s = readFileSync(new URL(f, STORES), "utf8");
    const lines = s.split("\n");
    lines.forEach((line, i) => {
      if (!/JSON\.parse\(/.test(line)) return;
      const ctx = lines.slice(Math.max(0, i - 4), i + 1).join("\n");
      assert.match(ctx, /try\s*\{/, `${f}:${i + 1} JSON.parse must sit inside a try`);
    });
  }
});
