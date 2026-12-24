// fix/stock-retry-keys-1224 (2026-12-24; owner approval 2026-12-24 10:07, "finish all pending work").
// The 24 Dec morning code review found two holes left by fix/atomic-retry-key (#728):
//   1. BOM issue — the retry key still held the issue / pending qty the drawer works out from LIVE
//      stock. First save lands, answer lost, stock reloads, the qty changes, the second press makes a
//      NEW key → stock issued twice (when stock < 2 × requirement).
//   2. Inward — after a lost answer the same key was kept for a day, so a genuine second identical
//      inward (same day, vendor, item, qty) was skipped as "Already saved".
// Each [BUG] test fails on the old code. Runs under --experimental-test-module-mocks.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const disk = new Map();
globalThis.localStorage = { getItem: (k) => (disk.has(k) ? disk.get(k) : null), setItem: (k, v) => { disk.set(k, String(v)); }, removeItem: (k) => { disk.delete(k); } };

const rpcCalls = [];
const db = { seen: new Map(), moved: [], loseAnswers: 0 };
function runFn(fn, args) {
  if (fn === "inward_save_atomic") { db.moved.push([args.p_item_code, args.p_qty]); return { success: true, item_code: args.p_item_code, after_stock: 10, row: { id: 700 + db.moved.length, item_code: args.p_item_code, qty: args.p_qty } }; }
  if (fn === "bom_issue_atomic") { for (const m of args.p_moves) db.moved.push([m.code, -m.qty]); return { success: true, moves: args.p_moves.map((m) => ({ code: m.code, after_stock: 0 })), outward: { id: 900, issue_id: args.p_outward.issue_id, ref: args.p_outward.ref, items: [] }, pending: [] }; }
  throw new Error(`unexpected ${fn}`);
}
mock.module("../src/config/env.js", { namedExports: {
  isSupabaseEnabled: () => true, SUPABASE_URL: "", SUPABASE_ANON_KEY: "", USE_SUPABASE: true,
  APP_NAME: "t", APP_ENV: "test", IS_PROD: false, ALLOW_DEMO: false, ENABLED_MODULES_ENV: "", ERP_INSTANCE: "",
} });
mock.module("../src/supabase/client.js", { namedExports: {
  getSupabase: () => ({
    rpc: async (fn, args) => {
      rpcCalls.push([fn, args]);
      const key = args.p_client_ref;
      let data;
      if (db.seen.has(key)) data = { ...db.seen.get(key), duplicate: true };
      else { const res = runFn(fn, args); db.seen.set(key, res); data = { ...res, duplicate: false }; }
      if (db.loseAnswers > 0) { db.loseAnswers -= 1; return { data: null, error: { message: "TypeError: Failed to fetch", code: "" }, status: 0 }; }
      return { data, error: null, status: 200 };
    },
    auth: { getSession: async () => ({ data: { session: { user: { id: "u1" } } } }) },
    from: () => ({ select: () => ({ in: async (col, codes) => ({ data: codes.map((code) => ({ code, stock: 5, is_active: true })), error: null }) }) }),
  }),
  probeSupabase: async () => ({ ok: true }),
} });
const realInward = await import("../src/stores/inwardStore.js");
mock.module("../src/stores/inwardStore.js", { namedExports: { ...realInward, createInward: async () => ({ success: true, entry: { id: 1 } }), latestInwardId: async () => ({ success: true, id: 0 }), findInwardRowAfter: async () => ({ success: true, found: null }) } });
const realOutward = await import("../src/stores/outwardStore.js");
mock.module("../src/stores/outwardStore.js", { namedExports: { ...realOutward, createOutward: async () => ({ success: true }), findOutwardRow: async () => ({ success: true, found: null }) } });
const realPending = await import("../src/stores/pendingStore.js");
mock.module("../src/stores/pendingStore.js", { namedExports: { ...realPending, bulkCreatePending: async () => ({ success: true, entries: [] }), updatePending: async () => ({ success: true }), deletePending: async () => ({ success: true }) } });

const store = await import("../src/stores/atomicStockStore.js");
const attemptStore = await import("../src/stores/stockSaveAttempt.js");
const { createInwardHandlers } = await import("../src/modules/inward/handlers.js");
const { createOutwardHandlers } = await import("../src/modules/outward/handlers.js");
const { bomSaveAttempt, bomAttemptId, bomAttemptKey, clearBomAttempt, BOM_ATTEMPT_MAX_AGE_MS, closeBomAttempt } = await import("../src/modules/bom/atomicIssue.js");
const ia = await import("../src/modules/inward/inwardAttempt.js");
const { makeInFlight } = await import("../src/utils/inFlight.js");
store.ATOMIC_RETRY_DELAYS_MS.splice(0, store.ATOMIC_RETRY_DELAYS_MS.length, 0, 0);

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const keysOf = (fn) => rpcCalls.filter(([f]) => f === fn).map(([, a]) => a.p_client_ref);
const fresh = () => { db.seen.clear(); db.moved.length = 0; db.loseAnswers = 0; rpcCalls.length = 0; disk.clear(); attemptStore.__resetStockSaveAttemptMemoryForTest(); store.__resetAtomicMissingForTest(); };
function shell() {
  const st = { pendingLog: [], inward: [], outward: [] };
  const setter = (k) => (fn) => { st[k] = typeof fn === "function" ? fn(st[k]) : fn; };
  return {
    canDo: () => true, authCanDo: () => true, currentUser: { id: "u1", role: "super_admin", fullName: "Boss" },
    flashStockError: () => {}, flashSaveError: () => {}, inFlightRef: { current: makeInFlight() }, items: {}, logAudit: () => {},
    notSaved: () => {}, saveFailed: () => {}, notifyMachineComplete: () => {}, pendingLog: [], reconcileItems: () => {},
    setPendingLog: setter("pendingLog"), setInwardLog: setter("inward"), setOutwardLog: setter("outward"),
    setItems: () => {}, setMachineLog: () => {}, setPendingHandoverItems: () => {}, machineLog: [], handovers: [], outwardLog: [],
    rackSlotReservationRef: { current: null }, undoneEntryMap: null,
    handleUpdateStock: async () => ({ success: true }), applyServerStock: () => {},
  };
}

// ════════════════════════════ 1. BOM issue: stable key per attempt ════════════════════════════
// The drawer's lines: required 3; the issue qty is min(required, stock) — exactly BOMDrawer's `enriched`.
let tick = 0;
const bomPress = (stock, attemptId) => {
  tick += 1;
  const issueQty = Math.min(3, stock), pendingQty = 3 - issueQty;
  const lines = [{ code: "B1", required: 3, available: stock, issueQty, pendingQty }];
  const entry = { id: 1766500000000 + tick, type: "bom", date: "24 Dec 2026", ref: "M-1", label: "Kettle", units: 1, note: "—", serialNo: "SN-9",
    items: [{ code: "B1", name: "Bolt", issueQty, pendingQty, required: 3 }] };
  const pending = pendingQty > 0 ? [{ code: "B1", name: "Bolt", category: "Mech", pendingQty, issueQty }] : [];
  const attempt = bomSaveAttempt({ attemptId, bomKey: "M-1", units: 1, serialNo: "SN-9", destination: "direct", lines, issueQtys: {} });
  return createOutwardHandlers(shell()).handleAddOutwardAtomic(entry, pending, [{ category: "Mech", code: "B1", qty: issueQty, name: "Bolt" }], attempt);
};

test("[BUG] BOM issue: same attempt, stock changes between taps (5 → 2 after the lost first save) → SAME key → issued ONCE", async () => {
  fresh();
  db.loseAnswers = 3;                         // the first save lands; all 3 answers are lost
  const a = await bomPress(5, "att-1");       // issues 3 of 3
  assert.equal(a.unknown, true);
  const b = await bomPress(2, "att-1");       // stock reloaded: 5 - 3 = 2 → issue 2, pending 1
  const keys = keysOf("bom_issue_atomic");
  assert.equal(new Set(keys).size, 1, `one key for the attempt (got ${[...new Set(keys)].join(", ")})`);
  assert.deepEqual(db.moved, [["B1", -3]], "stock issued once, not 3 + 2");
  assert.equal(b.success, true); assert.equal(b.duplicate, true);
});

// Watcher 2026-12-24 (MEDIUM): the lost-answer hint tells the user to RELOAD; the attempt id lived only in
// memory, so after a reload / reopen the same unsaved issue got a new key and could be issued twice.
test("[BUG] BOM issue: lost answer → page reload / drawer reopened → same target → SAME key → issued ONCE", async () => {
  fresh();
  const target = { userKey: "u1", bomKey: "M-1", serialNo: "SN-9", destination: "direct" };
  db.loseAnswers = 3;
  const a = await bomPress(9, bomAttemptId({ current: null }, target));   // first drawer: saved, answer lost
  assert.equal(a.unknown, true);
  attemptStore.__resetStockSaveAttemptMemoryForTest(); store.__resetAtomicMissingForTest();   // reload: memory gone, localStorage kept
  const b = await bomPress(6, bomAttemptId({ current: null }, target));   // a NEW drawer (new ref) for the same machine
  assert.equal(new Set(keysOf("bom_issue_atomic")).size, 1, "the same unsaved attempt keeps its key across a reload");
  assert.deepEqual(db.moved, [["B1", -3]], "issued once");
  assert.equal(b.duplicate, true);
});

test("bomAttemptId: kept per user + BOM + serial + destination; cleared by a confirmed save; a day-old record is not reused", () => {
  const mem = new Map(); const st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  const t = { userKey: "u1", bomKey: "M-1", serialNo: "S1", destination: "rack" };
  const r1 = { current: null };
  const id = bomAttemptId(r1, t, { storage: st, now: 1000 });
  assert.equal(bomAttemptId({ current: null }, t, { storage: st, now: 2000 }), id, "reopen / reload → same id");
  assert.notEqual(bomAttemptId({ current: null }, { ...t, serialNo: "S2" }, { storage: st, now: 2000 }), id, "another serial → another attempt");
  assert.notEqual(bomAttemptId({ current: null }, { ...t, destination: "direct" }, { storage: st, now: 2000 }), id, "another destination → another attempt");
  assert.notEqual(bomAttemptId({ current: null }, { ...t, userKey: "u2" }, { storage: st, now: 2000 }), id, "another user never gets it");
  assert.notEqual(bomAttemptId(r1, { ...t, serialNo: "S3" }, { storage: st, now: 2000 }), id, "the same drawer changing its target starts a new attempt");
  const r2 = { current: null }; bomAttemptId(r2, t, { storage: st, now: 2000 });
  clearBomAttempt(r2, { storage: st });
  assert.equal(mem.has(bomAttemptKey(t)), false, "confirmed save drops the stored attempt");
  assert.notEqual(bomAttemptId({ current: null }, t, { storage: st, now: 3000 }), id, "after a confirmed save the next issue is new");
  const fresh1 = bomAttemptId({ current: null }, { ...t, bomKey: "M-2" }, { storage: st, now: 1000 });
  assert.notEqual(bomAttemptId({ current: null }, { ...t, bomKey: "M-2" }, { storage: st, now: 1000 + BOM_ATTEMPT_MAX_AGE_MS + 1 }), fresh1, "a day old → new");
});

test("[LOCK] BOM issue: a new attempt (drawer opened again / after a confirmed save) gets a new key", async () => {
  fresh();
  await bomPress(9, "att-1");
  await bomPress(6, "att-2");
  assert.equal(new Set(keysOf("bom_issue_atomic")).size, 2);
  assert.equal(db.moved.length, 2, "two real issues, two movements");
});

test("bomAttemptId: made once, kept for every retry; a cleared ref (confirmed save) or a new drawer gets a new one", () => {
  const ref = { current: null };
  const a = bomAttemptId(ref);
  assert.equal(bomAttemptId(ref), a);
  ref.current = null;
  assert.notEqual(bomAttemptId(ref), a);
  assert.notEqual(bomAttemptId({ current: null }), bomAttemptId({ current: null }));
});

test("tryAtomicIssue: a confirmed save clears the attempt ref; a failed one keeps it for the retry", async () => {
  const { tryAtomicIssue } = await import("../src/modules/bom/atomicIssue.js");
  const ref = { current: "att-x" };
  await tryAtomicIssue({ onIssueAtomic: async () => ({ handled: true, success: false, unknown: true, error: "x" }), moves: [], payload: {}, attemptRef: ref, onSaved: () => {}, onFailed: () => {} });
  assert.equal(ref.current, "att-x", "lost answer → same attempt for the retry");
  let seen = null;
  await tryAtomicIssue({ onIssueAtomic: async (m, p, a) => { seen = a; return { handled: true, success: true, saved: {} }; }, moves: [], payload: {}, attempt: { attemptId: "att-x" }, attemptRef: ref, onSaved: () => {}, onFailed: () => {} });
  assert.deepEqual(seen, { attemptId: "att-x" }, "the attempt reaches onIssueAtomic");
  assert.equal(ref.current, null, "confirmed → next issue is a new attempt");
});

test("bomSaveAttempt: stock-derived qty / snapshot left out; the user's own choices kept", () => {
  const base = { attemptId: "a", bomKey: "M-1", units: 2, serialNo: "S", destination: "rack", rackSlot: "R1-1" };
  const l = (available) => [{ code: "B1", required: 6, available, issueQty: Math.min(6, available), pendingQty: Math.max(0, 6 - available), status: "x", inv: { stock: available } }];
  const f = attemptStore.stockSaveFingerprint;
  assert.equal(f(bomSaveAttempt({ ...base, lines: l(10) })), f(bomSaveAttempt({ ...base, lines: l(4) })), "live stock does not change the attempt");
  assert.notEqual(f(bomSaveAttempt({ ...base, lines: l(10), issueQtys: { B1: 5 } })), f(bomSaveAttempt({ ...base, lines: l(10), issueQtys: { B1: 4 } })), "a qty the user typed does");
  assert.notEqual(f(bomSaveAttempt({ ...base, lines: l(10) })), f(bomSaveAttempt({ ...base, lines: l(10), isChecked: () => false })), "unticking a line does");
  assert.notEqual(f(bomSaveAttempt({ ...base, lines: l(10) })), f(bomSaveAttempt({ ...base, attemptId: "b", lines: l(10) })), "a new attempt does");
  assert.notEqual(f(bomSaveAttempt({ ...base, lines: l(10) })), f(bomSaveAttempt({ ...base, serialNo: "T", lines: l(10) })), "another serial does");
});

test("[LOCK] BOMDrawer wiring: one attempt id per issue attempt, passed to the atomic save, dropped after a confirmed save", () => {
  const D = read("src/modules/bom/BOMDrawer.jsx");
  assert.match(D, /const issueAttemptRef = useRef\(null\);/);
  assert.match(D, /bomSaveAttempt\(\{ attemptId: bomAttemptId\(issueAttemptRef, \{ userKey, bomKey, serialNo, destination: finalDest \}\), bomKey, units, serialNo, destination: finalDest, rackSlot: issueRackSlot, lines: enriched, issueQtys, isChecked: isItemChecked, skipped: skippedCodes \}\)/);
  assert.match(D, /attempt: bomSaveAttempt\(\{ attemptId: bomAttemptId\(issueAttemptRef, [^\n]*\}\), createdMachine, onAbortMachine, attemptRef: issueAttemptRef/);
  assert.match(D, /attemptRef: issueAttemptRef, onSaved: \(saved\) => outwardSave\.track\(saved\)/);
  assert.match(read("src/modules/outward/OutwardPage.jsx"), /onAddOutwardAtomic\(bomEntryOf\(data, id\), data\.pending, moves, attempt\)/);
  assert.match(read("src/modules/outward/OutwardPage.jsx"), /onIssueAtomic=\{onAddOutwardAtomic \? handleBOMIssueAtomic : null\} userKey=\{userKey\}/);
  assert.match(D, /onIssueAtomic = null, userKey = "", onCreateMachineFirst/);
  assert.match(read("src/modules/outward/handlers.js"), /pending: rows\.map\(pendingToRow\), attempt \}\)/);
});

// ════════════════════════════ 2. Inward: key tied to one form-fill attempt ════════════════════════════
const inwardPress = (attempt, { code = "B1", qty = 4, vendor = "Acme" } = {}) => {
  tick += 1;
  const entry = { id: 1766500000000 + tick, createdAt: new Date(1766500000000 + tick).toISOString(), date: "24 Dec 2026", vendor, item: "Bolt", code, unit: "Nos", qty, notes: "—" };
  return createInwardHandlers(shell()).handleInwardSave({ category: "Mech", code, qty, entry, attempt });
};

test("[BUG] Inward: after a lost answer, a NEW entry with the same values (same day/vendor/item/qty) is a new key → stock moves, not 'Already saved'", async () => {
  fresh();
  db.loseAnswers = 3;
  const lost = await inwardPress("ia-1");               // saved, answer lost; the user checks the stock and starts again
  assert.equal(lost.success, false);
  const second = await inwardPress("ia-2");             // a genuine second delivery (new form-fill attempt)
  assert.equal(second.success, true);
  assert.equal(second.duplicate, false, "a real second inward is never skipped as 'Already saved'");
  assert.equal(db.moved.length, 2, "both deliveries moved stock");
});

test("[LOCK] Inward: retries of the SAME unsaved attempt keep the key (stock moves once); the record is dropped after 'Already saved'", async () => {
  fresh();
  db.loseAnswers = 3;
  await inwardPress("ia-1");
  const r = await inwardPress("ia-1");
  assert.equal(new Set(keysOf("inward_save_atomic")).size, 1);
  assert.equal(db.moved.length, 1);
  assert.equal(r.duplicate, true);
  assert.equal([...disk.keys()].filter((k) => k.startsWith(attemptStore.STOCK_SAVE_ATTEMPT_PREFIX)).length, 0, "confirmed → no key left behind");
  // Same attempt but the user changed the qty → a new key (as before).
  rpcCalls.length = 0; db.loseAnswers = 3;
  await inwardPress("ia-3", { qty: 4 }); await inwardPress("ia-3", { qty: 5 });
  assert.equal(new Set(keysOf("inward_save_atomic")).size, 2);
});

test("inwardAttempt: a restored draft keeps its attempt; an empty form or an old record gets a new one", () => {
  const mem = new Map(); const s = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  ia.writeInwardAttempt(s, "u1", "ia-keep", 1000);
  assert.equal(ia.initialInwardAttempt(s, "u1", true, 2000), "ia-keep", "reload of the same unsaved entry");
  assert.notEqual(ia.initialInwardAttempt(s, "u1", false, 2000), "ia-keep", "empty form = new attempt");
  assert.notEqual(ia.initialInwardAttempt(s, "u2", true, 2000), "ia-keep", "another user never gets it");
  assert.notEqual(ia.initialInwardAttempt(s, "u1", true, 1000 + ia.INWARD_ATTEMPT_MAX_AGE_MS + 1), "ia-keep", "a day-old attempt is not reused");
  assert.notEqual(ia.newInwardAttemptId(5), ia.newInwardAttemptId(5), "ids never repeat");
  assert.equal(ia.readInwardAttempt(null, "u1"), "", "no storage → none");
  mem.set(ia.inwardAttemptKey("u3"), "{bad json"); assert.equal(ia.readInwardAttempt(s, "u3"), "", "a broken record → none");
});

test("[LOCK] InwardPage wiring: attempt sent with the save; new attempt after success, Clear, or an emptied form", () => {
  const I = read("src/modules/inward/InwardPage.jsx");
  assert.match(I, /useState\(\(\) => initialInwardAttempt\(draftStorage\(\), userKey, !!restored\)\)/);
  assert.match(I, /onInwardSave\(\{ category: selectedItem\.category, code: selectedItem\.code, qty: n, entry: entryDraft, attempt: saveAttempt \}\)/);
  assert.match(I, /clearInwardDraft\(draftStorage\(\), userKey\);\n      newSaveAttempt\(\);/, "new attempt after a confirmed save");
  assert.match(I, /setDraftNote\(""\); newSaveAttempt\(\); clearInwardDraft\(draftStorage\(\), userKey\); clearInwardSaveKey\(\); \}\}>Clear<\/Btn>/, "Clear = new attempt");
  assert.match(I, /if \(attemptSentRef\.current && !selectedCode && !qty && !notes\) newSaveAttempt\(\);/, "emptied form = new attempt");
  assert.match(read("src/modules/inward/handlers.js"), /row: inwardToRow\(\{ \.\.\.\(entry \|\| \{\}\), code, qty \}\), attempt \}\)/);
});

// ════════════════ leftovers 1224b (owner 2026-12-24 10:07, item 4): narrower BOM attempt window ════════════════
// Risk: no serial + a lost answer that really saved + the user gives up → a genuine identical issue within 24 h was
// sent with the same key and treated as "Already saved" (stock not issued). Now: 30 minutes, and a normal drawer
// close with no serial drops the stored attempt. Reload-retry protection stays. Each [BUG] fails on main 4e6349a.
test("[BUG] BOM attempt kept 30 minutes, not 24 h: 31 min later the same target is a NEW attempt; 29 min later the same", () => {
  assert.equal(BOM_ATTEMPT_MAX_AGE_MS, 30 * 60 * 1000);
  const mem = new Map(); const st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  const t = { userKey: "u1", bomKey: "M-9", serialNo: "", destination: "direct" };
  const id = bomAttemptId({ current: null }, t, { storage: st, now: 0 });
  assert.equal(bomAttemptId({ current: null }, t, { storage: st, now: 29 * 60 * 1000 }), id, "reload within 30 min → same key (retry protection kept)");
  const id2 = bomAttemptId({ current: null }, { ...t, bomKey: "M-8" }, { storage: st, now: 0 });
  assert.notEqual(bomAttemptId({ current: null }, { ...t, bomKey: "M-8" }, { storage: st, now: 31 * 60 * 1000 }), id2, "31 min later → new key");
});

test("[BUG] BOM drawer closed normally with NO serial → stored attempt dropped → the next identical issue is new", () => {
  const mem = new Map(); const st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  const t = { userKey: "u1", bomKey: "M-7", serialNo: "", destination: "rack" };
  const ref = { current: null };
  const id = bomAttemptId(ref, t, { storage: st, now: 1000 });   // pressed, answer lost (saved on the server)
  assert.equal(typeof closeBomAttempt, "function");
  assert.equal(closeBomAttempt(ref, "", { storage: st }), true, "no serial → dropped");
  assert.equal(mem.has(bomAttemptKey(t)), false);
  assert.notEqual(bomAttemptId({ current: null }, t, { storage: st, now: 2000 }), id, "reopened later → a new attempt, not 'Already saved'");
});

test("[LOCK] BOM drawer close WITH a serial keeps the attempt; a reload (no close) keeps it too", () => {
  const mem = new Map(); const st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  const t = { userKey: "u1", bomKey: "M-6", serialNo: "SN-6", destination: "rack" };
  const ref = { current: null };
  const id = bomAttemptId(ref, t, { storage: st, now: 1000 });
  assert.equal(closeBomAttempt(ref, "SN-6", { storage: st }), false);
  assert.equal(bomAttemptId({ current: null }, t, { storage: st, now: 2000 }), id, "serial set → kept");
  const t2 = { ...t, serialNo: "", bomKey: "M-5" };
  const id5 = bomAttemptId({ current: null }, t2, { storage: st, now: 1000 });
  assert.equal(bomAttemptId({ current: null }, t2, { storage: st, now: 5000 }), id5, "reload = new ref, nothing closed → same key");
});

test("[BUG] BOMDrawer wiring: ✕ Close, Cancel and phone Back go through closeDrawer (closeBomAttempt with the serial)", () => {
  const D = read("src/modules/bom/BOMDrawer.jsx");
  assert.match(D, /const closeDrawer = \(\) => \{ closeBomAttempt\(issueAttemptRef, serialNo\); if \(onClose\) onClose\(\); \};/);
  assert.match(D, /useBackGuard\(\{ active: canIssueStock, dirty: true, busy: issuing, onLeave: closeDrawer \}\)/);
  assert.match(D, /onClick=\{closeDrawer\}[^\n]*✕ Close<\/button>/);
  assert.match(D, /onClick=\{closeDrawer\}[^\n]*>Cancel<\/button>/);
  assert.doesNotMatch(D, /<button onClick=\{onClose\}/, "no close button skips it");
});
