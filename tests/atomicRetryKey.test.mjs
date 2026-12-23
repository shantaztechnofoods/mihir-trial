// fix/atomic-retry-key (2026-12-23; owner approval 2026-12-21 18:36, weak-points work, migration 116).
// The 22 Dec code review found that Inward, BOM issue and Pending "Give material" made a NEW retry key
// on every Save press: when the first answer was lost and the user pressed Save again, the database
// saw a new key and moved the stock a second time. These tests drive the real handlers and the real
// store against a scripted database that behaves like migration 116 (a key it has seen replays the
// first answer with duplicate:true and moves nothing). Each [BUG] test fails on the old code.
// Runs under --experimental-test-module-mocks (second node --test group).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// ── a localStorage that survives a "reload" (memory of the module is reset, storage is not) ──
const disk = new Map();
globalThis.localStorage = {
  getItem: (k) => (disk.has(k) ? disk.get(k) : null),
  setItem: (k, v) => { disk.set(k, String(v)); },
  removeItem: (k) => { disk.delete(k); },
};

let SUPA = true;
let SESSION_USER = "u1";   // the signed-in user (the key scope comes from the session)
const rpcCalls = [];
// The scripted database: keys it has committed, stock it moved, and how many answers to "lose".
const db = { seen: new Map(), moved: [], loseAnswers: 0, stockReads: [], readFails: false };
const resetDb = () => { db.seen.clear(); db.moved.length = 0; db.loseAnswers = 0; db.stockReads.length = 0; db.readFails = false; rpcCalls.length = 0; };
const FRESH_STOCK = 123;   // what the items table holds "now" (a replay must show this, not the old after_stock)

function runFn(fn, args) {
  if (fn === "inward_save_atomic") { db.moved.push([args.p_item_code, args.p_qty]); return { success: true, item_code: args.p_item_code, after_stock: 10 + db.moved.length, row: { id: 700 + db.moved.length, item_code: args.p_item_code, qty: args.p_qty } }; }
  if (fn === "bom_issue_atomic") { for (const m of args.p_moves) db.moved.push([m.code, -m.qty]); return { success: true, moves: args.p_moves.map((m) => ({ code: m.code, after_stock: 40 })), outward: { id: 900, issue_id: args.p_outward.issue_id, ref: args.p_outward.ref, items: [] }, pending: [] }; }
  if (fn === "pending_fulfil_atomic") { db.moved.push([`pending:${args.p_pending_id}`, -args.p_qty]); return { success: true, item_code: "B1", remaining: args.p_expected_pending_qty - args.p_qty, after_stock: 46 }; }
  throw new Error(`unexpected ${fn}`);
}

mock.module("../src/config/env.js", { namedExports: {
  isSupabaseEnabled: () => SUPA, SUPABASE_URL: "", SUPABASE_ANON_KEY: "", USE_SUPABASE: true,
  APP_NAME: "t", APP_ENV: "test", IS_PROD: false, ALLOW_DEMO: false, ENABLED_MODULES_ENV: "", ERP_INSTANCE: "",
} });
mock.module("../src/supabase/client.js", { namedExports: {
  getSupabase: () => ({
    rpc: async (fn, args) => {
      rpcCalls.push([fn, args]);
      const key = args.p_client_ref;
      let data;
      if (db.seen.has(key)) data = { ...db.seen.get(key), duplicate: true };       // 116: replay, move nothing
      else { const res = runFn(fn, args); db.seen.set(key, res); data = { ...res, duplicate: false }; }
      if (db.loseAnswers > 0) { db.loseAnswers -= 1; return { data: null, error: { message: "TypeError: Failed to fetch", code: "" }, status: 0 }; }
      return { data, error: null, status: 200 };
    },
    auth: { getSession: async () => ({ data: { session: { user: { id: SESSION_USER } } } }) },
    from: (table) => ({ select: () => ({ in: async (col, codes) => { db.stockReads.push([table, col, codes]); if (db.readFails) throw new Error("offline"); return { data: codes.map((code) => ({ code, stock: FRESH_STOCK, is_active: true })), error: null }; } }) }),
  }),
  probeSupabase: async () => ({ ok: true }),
} });
const realInward = await import("../src/stores/inwardStore.js");
mock.module("../src/stores/inwardStore.js", { namedExports: {
  ...realInward,
  createInward: async () => ({ success: true, entry: { id: 1 } }),
  latestInwardId: async () => ({ success: true, id: 0 }),
  findInwardRowAfter: async () => ({ success: true, found: null }),
} });
const realOutward = await import("../src/stores/outwardStore.js");
mock.module("../src/stores/outwardStore.js", { namedExports: { ...realOutward, createOutward: async () => ({ success: true }), findOutwardRow: async () => ({ success: true, found: null }) } });
const realPending = await import("../src/stores/pendingStore.js");
mock.module("../src/stores/pendingStore.js", { namedExports: {
  ...realPending,
  bulkCreatePending: async () => ({ success: true, entries: [] }),
  updatePending: async () => ({ success: true }),
  deletePending: async () => ({ success: true }),
} });

const store = await import("../src/stores/atomicStockStore.js");
const attempt = await import("../src/stores/stockSaveAttempt.js");
const { createInwardHandlers } = await import("../src/modules/inward/handlers.js");
const { createPendingStockHandlers } = await import("../src/modules/pending-stock/handlers.js");
const { createOutwardHandlers } = await import("../src/modules/outward/handlers.js");
const { makeInFlight } = await import("../src/utils/inFlight.js");

// The store retries a lost answer itself (3 tries); 0 ms waits keep the test fast.
store.ATOMIC_RETRY_DELAYS_MS.splice(0, store.ATOMIC_RETRY_DELAYS_MS.length, 0, 0);

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const keysOf = (fn) => rpcCalls.filter(([f]) => f === fn).map(([, a]) => a.p_client_ref);
const fresh = () => { SESSION_USER = "u1"; resetDb(); disk.clear(); attempt.__resetStockSaveAttemptMemoryForTest(); store.__resetAtomicMissingForTest(); SUPA = true; };
const reload = () => { attempt.__resetStockSaveAttemptMemoryForTest(); store.__resetAtomicMissingForTest(); };   // page reload: memory gone, localStorage kept

function harness({ pendingLog = [], items = {}, user = "u1" } = {}) {
  const st = { pendingLog, inward: [], outward: [] };
  const errors = [], audits = [], applied = [], stock = [];
  let reconciled = 0;
  const setter = (k) => (fn) => { st[k] = typeof fn === "function" ? fn(st[k]) : fn; };
  const shell = {
    canDo: () => true, authCanDo: () => true, currentUser: { id: user, role: "super_admin", fullName: "Boss" },
    flashStockError: (m) => errors.push(m), flashSaveError: (w, m) => errors.push(`${w}: ${m}`),
    inFlightRef: { current: makeInFlight() }, items, logAudit: (a) => audits.push(a),
    notSaved: (w, e) => errors.push(`${w}: ${e}`), saveFailed: () => {},
    notifyMachineComplete: () => {}, pendingLog, reconcileItems: () => { reconciled += 1; },
    setPendingLog: setter("pendingLog"), setInwardLog: setter("inward"), setOutwardLog: setter("outward"),
    setItems: () => {}, setMachineLog: () => {}, setPendingHandoverItems: () => {},
    machineLog: [], handovers: [], outwardLog: [], rackSlotReservationRef: { current: null }, undoneEntryMap: null,
    handleUpdateStock: async (cat, code, delta, ev) => { stock.push([code, delta, ev]); return { success: true }; },
    applyServerStock: (cat, code, delta, ev, after) => applied.push([code, delta, ev, after]),
  };
  return { shell, st, errors, audits, applied, stock, reconciled: () => reconciled };
}

// The Inward page builds a new entry (new id / time) on every press — exactly as InwardPage does.
let tick = 0;
const inwardPress = (h, { code = "B1", qty = 4, vendor = "Acme", notes = "—" } = {}) => {
  tick += 1;
  const entry = { id: 1766400000000 + tick, createdAt: new Date(1766400000000 + tick).toISOString(), date: "23 Dec 2026", vendor, item: "Bolt", code, unit: "Nos", qty, notes };
  return createInwardHandlers(h.shell).handleInwardSave({ category: "Mech", code, qty, entry });
};

// ════════════════════════════════════ Inward ════════════════════════════════════
test("[BUG] Inward: Save pressed again after a lost answer → the SAME key → stock moves ONCE, 'already saved'", async () => {
  fresh();
  const h = harness();
  db.loseAnswers = 3;                                   // the first press saves, but all 3 answers are lost
  const first = await inwardPress(h);
  assert.equal(first.success, false, "no answer → the page stays on the form");
  assert.equal(db.moved.length, 1, "the database did save it");
  const second = await inwardPress(h);                  // the user presses Save again
  const keys = keysOf("inward_save_atomic");
  assert.equal(new Set(keys).size, 1, `every try and every press sends the same key (got ${keys.join(", ")})`);
  assert.equal(db.moved.length, 1, "stock moved ONCE, not twice");
  assert.equal(second.success, true);
  assert.equal(second.duplicate, true, "the page shows 'Already saved'");
  assert.deepEqual(h.applied, [["B1", 4, "Inward", FRESH_STOCK]], "the screen shows the stock the database holds NOW (read fresh), not the old replayed value");
  assert.deepEqual(db.stockReads, [["items", "code", ["B1"]]]);
  assert.equal(second.saved.id, 701, "the stored row is adopted (not inserted again)");
});

test("[BUG] Inward: same entry → same key; changed qty / item / vendor → a NEW key", async () => {
  fresh();
  const h = harness();
  db.loseAnswers = 3; await inwardPress(h, { qty: 4 });
  db.loseAnswers = 3; await inwardPress(h, { qty: 4 });
  const k4 = keysOf("inward_save_atomic");
  assert.equal(new Set(k4).size, 1, "an unchanged form keeps its key");
  rpcCalls.length = 0;
  await inwardPress(h, { qty: 5 });
  const k5 = keysOf("inward_save_atomic")[0];
  assert.notEqual(k5, k4[0], "a changed quantity is a new save → a new key");
  assert.equal(db.moved.length, 2, "qty 4 once + qty 5 once");
  rpcCalls.length = 0;
  await inwardPress(h, { qty: 5, code: "B2" });
  await inwardPress(h, { qty: 5, code: "B2", vendor: "Other" });
  const [kItem, kVendor] = keysOf("inward_save_atomic");
  assert.ok(kItem !== k5 && kVendor !== kItem, "a changed item or vendor is a new key too");
});

test("[BUG] Inward: page reload while the save is still pending → the same key is used", async () => {
  fresh();
  db.loseAnswers = 3;
  await inwardPress(harness());                          // answer lost, form (draft) kept
  const before = keysOf("inward_save_atomic")[0];
  reload();                                              // memory gone, localStorage kept
  const after = await inwardPress(harness());            // restored draft, Save pressed
  assert.equal(keysOf("inward_save_atomic").at(-1), before, "the key survived the reload");
  assert.equal(db.moved.length, 1, "stock moved once");
  assert.equal(after.duplicate, true);
});

test("[LOCK] Inward: a confirmed save, or Clear, makes the next save a new key (a real second delivery moves stock)", async () => {
  fresh();
  const h = harness();
  const a = await inwardPress(h);
  const b = await inwardPress(h);                        // same values, but the first was confirmed
  assert.ok(a.success && b.success && !a.duplicate && !b.duplicate);
  assert.equal(db.moved.length, 2, "two real deliveries, two movements");
  const [ka, kb] = keysOf("inward_save_atomic");
  assert.notEqual(ka, kb);
  // Clear after a lost answer → the next save is a new one.
  db.loseAnswers = 3; await inwardPress(h, { qty: 9 });
  const lost = keysOf("inward_save_atomic").at(-1);
  await attempt.clearInwardSaveKey();                    // what the Inward page's Clear calls
  await inwardPress(h, { qty: 9 });
  assert.notEqual(keysOf("inward_save_atomic").at(-1), lost, "Clear = a new key");
  // A duplicate answer is a confirmation too: the record is dropped.
  assert.equal(disk.size, 0, "nothing left behind after confirmed saves");
});

test("[LOCK] Inward: another login on the same phone never reuses this user's key", async () => {
  fresh();
  db.loseAnswers = 3; SESSION_USER = "u1"; await inwardPress(harness());
  SESSION_USER = "u2"; await inwardPress(harness());
  SESSION_USER = "u1";
  const [k1, k2] = [...new Set(keysOf("inward_save_atomic"))];
  assert.ok(k1 && k2 && k1 !== k2);
});

test("[LOCK] Inward: local mode keeps the old handleUpdateStock path and stores no key", async () => {
  fresh(); SUPA = false;
  const h = harness();
  const r = await inwardPress(h);
  assert.equal(r.success, true);
  assert.deepEqual(h.stock, [["B1", 4, "Inward"]]);
  assert.equal(rpcCalls.length, 0); assert.equal(disk.size, 0);
});

// ══════════════════════════════ Pending "Give material" ══════════════════════════════
const pRow = (id, qty) => ({ id, issueId: 9, code: "B1", name: "Bolt", category: "Mech", bomKey: "M-1", date: "2026-12-21", pendingQty: qty, issueQty: 0 });
const items = { Mech: [{ code: "B1", name: "Bolt", stock: 50 }] };

test("[BUG] Give material: pressed again after a lost answer → same key → stock moves ONCE, 'already saved', audit kept", async () => {
  fresh();
  const h = harness({ pendingLog: [pRow(5, 10)], items });
  db.loseAnswers = 3;
  const r1 = await createPendingStockHandlers(h.shell).handleFulfillPending(pRow(5, 10), 4);
  assert.equal(r1.success, false);
  const r2 = await createPendingStockHandlers(h.shell).handleFulfillPending(pRow(5, 10), 4);
  assert.equal(new Set(keysOf("pending_fulfil_atomic")).size, 1, "one key for the logical save");
  assert.equal(db.moved.length, 1, "stock out ONCE");
  assert.equal(r2.success, true); assert.equal(r2.duplicate, true);
  assert.deepEqual(h.applied, [["B1", -4, "Fulfill: M-1", FRESH_STOCK]], "stock shown = fresh database stock");
  assert.equal(h.st.pendingLog[0].pendingQty, 6, "the line shows what the database holds");
  assert.equal(h.audits.filter((a) => a.type === "pending_fulfilled").length, 1, "one audit row (the first answer never reached the app)");
});

test("[BUG] Give material: changing the quantity gives a new key", async () => {
  fresh();
  const h = harness({ pendingLog: [pRow(5, 10)], items });
  db.loseAnswers = 3; await createPendingStockHandlers(h.shell).handleFulfillPending(pRow(5, 10), 4);
  db.loseAnswers = 3; await createPendingStockHandlers(h.shell).handleFulfillPending(pRow(5, 10), 4);
  db.loseAnswers = 3; await createPendingStockHandlers(h.shell).handleFulfillPending(pRow(5, 10), 3);
  const keys = keysOf("pending_fulfil_atomic");
  assert.equal(new Set(keys.slice(0, 6)).size, 1, "same qty → same key");
  assert.notEqual(keys.at(-1), keys[0], "qty 3 instead of 4 → new key");
});

test("[BUG] Give All: a row given by a lost-answer press is not given twice", async () => {
  fresh();
  const log = [pRow(5, 3)];
  const h = harness({ pendingLog: log, items });
  const line = { id: 5, code: "B1", name: "Bolt", category: "Mech", bomKey: "M-1", canIssue: 3 };
  db.loseAnswers = 3;
  await createPendingStockHandlers(h.shell).handleFulfillGroup(9, [line]);
  const r = await createPendingStockHandlers(harness({ pendingLog: log, items }).shell).handleFulfillGroup(9, [line]);
  assert.equal(db.moved.length, 1);
  assert.equal(r.success, true); assert.equal(r.duplicate, true);
});

// ══════════════════════════════════ BOM issue ══════════════════════════════════
const bomPress = (h, qty = 3) => {
  tick += 1;
  const entry = { id: 1766400000000 + tick, type: "bom", date: "23 Dec 2026", ref: "M-1", label: "Kettle", units: 1, note: "—", serialNo: "",
    items: [{ code: "B1", name: "Bolt", issueQty: qty }] };
  return createOutwardHandlers(h.shell).handleAddOutwardAtomic(entry, [], [{ category: "Mech", code: "B1", qty, name: "Bolt" }]);
};

test("[BUG] BOM issue: pressed again after a lost answer → same key → every line moves ONCE", async () => {
  fresh();
  const h = harness();
  db.loseAnswers = 3;
  const a = await bomPress(h);
  assert.deepEqual([a.handled, a.success, a.unknown], [true, false, true]);
  const b = await bomPress(h);
  assert.equal(new Set(keysOf("bom_issue_atomic")).size, 1, "the new issue id of the second press does not make a new key");
  assert.deepEqual(db.moved, [["B1", -3]], "moved once");
  assert.equal(b.success, true); assert.equal(b.duplicate, true);
  assert.deepEqual(h.applied, [["B1", -3, "BOM: M-1", FRESH_STOCK]], "stock shown = fresh database stock");
  assert.equal(b.saved.outward.ref, "M-1", "the stored outward row is adopted");
  rpcCalls.length = 0;
  await bomPress(h, 2);
  assert.equal(db.moved.length, 2, "a changed quantity is a new issue with a new key");
});

// Watcher (2026-12-23): BOMDrawer's issued lines carry the live item snapshot (`inv` with its stock,
// `available`, `status`). After a lost answer the handler calls reconcileItems(), so the drawer's next
// press is built from the NEW stock — that snapshot must not make a new key, or the stock moves twice.
test("[BUG] BOM issue: the stock snapshot on each line (inv / available / status) changing after a lost answer keeps the SAME key", async () => {
  fresh();
  const h = harness();
  const press = (stock) => {
    tick += 1;
    const entry = { id: 1766400000000 + tick, type: "bom", date: "23 Dec 2026", ref: "M-1", label: "Kettle", units: 1, note: "—", serialNo: "",
      items: [{ code: "B1", name: "Bolt", issueQty: 3, required: 3, available: stock, status: stock >= 3 ? "green" : "orange", inv: { code: "B1", stock, category: "Mech" } }] };
    return createOutwardHandlers(h.shell).handleAddOutwardAtomic(entry, [], [{ category: "Mech", code: "B1", qty: 3, name: "Bolt" }]);
  };
  db.loseAnswers = 3;
  const a = await press(50);
  assert.equal(a.unknown, true);
  const b = await press(47);   // the first save landed: the reloaded stock is 3 lower
  assert.equal(new Set(keysOf("bom_issue_atomic")).size, 1, "the reloaded stock snapshot does not make a new key");
  assert.deepEqual(db.moved, [["B1", -3]], "moved once");
  assert.equal(b.duplicate, true);
});

// ══════════════════════════════════ store helpers ══════════════════════════════════
test("stockSaveAttempt: fingerprint ignores the per-press id / date / key, keeps everything else; old records expire", () => {
  const f = attempt.stockSaveFingerprint;
  assert.equal(f({ p_client_ref: "a", p_row: { event_date: "2026-12-22", qty: 1, vendor: "A" } }),
               f({ p_row: { vendor: "A", qty: 1, event_date: "2026-12-23" }, p_client_ref: "b" }));
  assert.notEqual(f({ p_outward: { issue_id: 1, ref: "M-1", units: 1 } }), f({ p_outward: { issue_id: 1, ref: "M-1", units: 2 } }));
  const mem = new Map(); const s = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  attempt.__resetStockSaveAttemptMemoryForTest();
  let n = 0; const mk = () => `inward-test-${++n}`;
  const k1 = attempt.stockSaveKeyFor("inward:x", "fp", mk, { storage: s, now: 1000 });
  assert.equal(attempt.stockSaveKeyFor("inward:x", "fp", mk, { storage: s, now: 2000 }), k1);
  attempt.__resetStockSaveAttemptMemoryForTest();
  assert.notEqual(attempt.stockSaveKeyFor("inward:x", "fp", mk, { storage: s, now: 1000 + attempt.STOCK_SAVE_ATTEMPT_MAX_AGE_MS + 1 }), k1, "a day-old record is not reused");
  // confirm only drops its own key
  const k3 = attempt.stockSaveKeyFor("inward:x", "fp2", mk, { storage: s, now: 5000 });
  attempt.confirmStockSave("inward:x", "some-older-key", { storage: s, now: 5000 });
  assert.equal(attempt.stockSaveKeyFor("inward:x", "fp2", mk, { storage: s, now: 5000 }), k3, "a newer attempt is kept");
});

test("[LOCK] wiring: the screens use the once-per-logical-save calls, never a fresh key per press", () => {
  for (const [f, fn] of [["src/modules/inward/handlers.js", "inwardSaveOnce"], ["src/modules/outward/handlers.js", "bomIssueOnce"], ["src/modules/pending-stock/handlers.js", "pendingFulfilOnce"]]) {
    const src = read(f);
    assert.match(src, new RegExp(`atomic\\.${fn}\\(\\{ `), `${f} uses ${fn}`);
    assert.doesNotMatch(src, /newStockSaveKey\(/, `${f} makes no key per press`);
  }
  const I = read("src/modules/inward/InwardPage.jsx");
  assert.match(I, /clearInwardDraft\(draftStorage\(\), userKey\); clearInwardSaveKey\(\); \}\}>Clear<\/Btn>/, "Clear drops the save key");
  assert.match(I, /import\("\.\.\/\.\.\/stores\/stockSaveAttempt\.js"\)\.then\(\(m\) => m\.clearInwardSaveKey\(\)\)/);
  assert.match(I, /Already saved · /);
  assert.match(read("src/modules/pending-stock/PendingPage.jsx"), /Already saved — \$\{e\.name\}/);
  assert.match(read("src/modules/outward/OutwardPage.jsx"), /if \(r\.duplicate\) showToast\(`Already saved · \$\{data\.bomKey\}`/);
});

test("[LOCK] replay: if the fresh stock read fails, the replayed value is kept (nothing is written)", async () => {
  fresh();
  const h = harness();
  db.loseAnswers = 3; await inwardPress(h);
  db.readFails = true;
  const r = await inwardPress(h);
  assert.equal(r.duplicate, true);
  assert.equal(db.moved.length, 1);
  assert.deepEqual(h.applied, [["B1", 4, "Inward", 11]], "the first save's stock is shown when the fresh read fails");
});
