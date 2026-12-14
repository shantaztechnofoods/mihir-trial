// 2026-12-09 (hardening H1) — a failed refetch must never replace live screen
// state with the older localStorage copy.
//
// On weak wifi a store loader's error path returns the local cache. Since
// 2026-12-06 that copy is flagged `stale` (fetchAll.markStaleList /
// markStaleMap, non-enumerable, so JSON / spreads / first load are unchanged)
// and the realtime refresh callbacks keep the current list when they see it.
// The 6 Dec fix covered items, machines and hand-overs only; this file makes
// the rule structural for every store and every refresh callback:
//
//  1. GUARD  every exported fetch* / list* / load* in src/stores returns a
//            marked copy whenever it falls back to the cache AFTER a network
//            call (returns before the first `await` are local mode / no client).
//  2. GUARD  every realtime refresh in src/app/App.jsx that goes through
//            latestRef checks isStaleList() before setting state, and every
//            latestRef table has such a callback.
//  3. UNIT   each loader: failed load → stale copy equal to the cache; good
//            load → not stale.
//  4. UNIT   offline refresh right after a fresh save keeps the saved row
//            (the exact rt* apply function is taken from App.jsx).
//
// Mock-based (needs --experimental-test-module-mocks; scripts/run-tests.mjs
// picks that up from the mock.module call).
import { adoptShared } from "../src/realtime/shareStructure.js";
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

const { isStaleList, markStaleList, markStaleMap } = await import("../src/utils/fetchAll.js");
const { makeLatest } = await import("../src/utils/inFlight.js");
const posStore = await import("../src/stores/posStore.js");
const inwardStore = await import("../src/stores/inwardStore.js");
const outwardStore = await import("../src/stores/outwardStore.js");
const pendingStore = await import("../src/stores/pendingStore.js");
const followupsStore = await import("../src/stores/followupsStore.js");
const vendorsStore = await import("../src/stores/vendorsStore.js");
const ratingsStore = await import("../src/stores/ratingsStore.js");
const checklistsStore = await import("../src/stores/checklistsStore.js");
const pendingItemsStore = await import("../src/stores/pendingItemsStore.js");
const attachmentsStore = await import("../src/stores/attachmentsStore.js");
const bomsStore = await import("../src/stores/bomsStore.js");
const settingsStore = await import("../src/stores/settingsStore.js");
const machinesStore = await import("../src/stores/machinesStore.js");
const handoverStore = await import("../src/stores/handoverStore.js");
const itemsStore = await import("../src/stores/itemsStore.js");

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ─── helpers ────────────────────────────────────────────────────────────────

// Fake postgrest client: every awaited query / rpc answers with respond().
function fakeClient(respond) {
  const builder = (table) => {
    const b = {};
    for (const m of ["select", "eq", "neq", "is", "in", "not", "order", "limit", "range", "update", "delete", "insert", "upsert"]) b[m] = () => b;
    const settle = () => Promise.resolve(respond(table));
    b.single = settle; b.maybeSingle = settle;
    b.then = (ok, err) => settle().then(ok, err);
    return b;
  };
  return { from: builder, rpc: async (fn) => respond(`rpc:${fn}`) };
}
const NET_DOWN = { data: null, error: { code: "08006", message: "TypeError: Failed to fetch" } };

async function quiet(fn) {
  const real = { info: console.info, warn: console.warn, error: console.error, log: console.log };
  for (const k of Object.keys(real)) console[k] = () => {};
  try { return await fn(); } finally { Object.assign(console, real); }
}
async function withSupabase(respond, fn) {
  SB = true; CLIENT = fakeClient(respond);
  try { return await quiet(fn); } finally { CLIENT = null; }
}

// Body of `export async function NAME(...) {` up to the closing `}` at column 0
// (the house style of every store file).
function exportedLoaders(src) {
  const out = [];
  const re = /^export async function ((?:fetch|list|load)\w*)\s*\(/gm;
  let m;
  while ((m = re.exec(src))) {
    const start = m.index;
    const end = src.indexOf("\n}", start);
    assert.ok(end > start, `could not find the end of ${m[1]}`);
    out.push({ name: m[1], body: src.slice(start, end + 2) });
  }
  return out;
}
const CACHE_READ = /\b(getLocal\w*|getSettingsLocal|staleSettingsLocal|readLocalJson)\s*\(/;
const MARKED = /\b(markStaleList|markStaleMap|staleSettingsLocal)\s*\(/;

// `return …` statements (to the end of their line) in a function body.
const returnsIn = (body) => body.split("\n").flatMap((line) => {
  const i = line.search(/\breturn\b/);
  return i >= 0 ? [line.slice(i)] : [];
});

// ─── 1. GUARD: every store loader marks its cache fallback ──────────────────

// A loader listed here may return its cache after a network call without the
// stale marker. Give the reason; delete the line when it is fixed.
const UNMARKED_FALLBACK_ALLOW = {
  // (empty — every loader marks its fallback since H1, 2026-12-09)
};

test("guard: every store fetch*/list*/load* that falls back to the cache after a network call marks it stale", () => {
  const files = readdirSync(new URL("../src/stores/", import.meta.url)).filter((f) => f.endsWith(".js"));
  const offenders = [];
  let fallbacks = 0;
  for (const f of files) {
    const src = read(`src/stores/${f}`);
    for (const { name, body } of exportedLoaders(src)) {
      const firstAwait = body.search(/\bawait\b/);
      if (firstAwait < 0) continue;
      for (const r of returnsIn(body.slice(firstAwait))) {
        if (!CACHE_READ.test(r)) continue;
        fallbacks++;
        if (MARKED.test(r) || UNMARKED_FALLBACK_ALLOW[`${f}::${name}`]) continue;
        offenders.push(`src/stores/${f} ${name}: ${r.trim().slice(0, 120)}`);
      }
    }
  }
  assert.ok(fallbacks >= 18, `scanner found only ${fallbacks} cache fallbacks; the pattern may have stopped matching`);
  assert.deepEqual(offenders, [], "wrap the cache in markStaleList(...) / markStaleMap(...) so a refetch keeps the live list");
});

test("guard: the scanner catches an unmarked fallback (self-test)", () => {
  const sample = [
    "export async function fetchThings() {",
    "  if (!isSupabaseEnabled()) return getLocal();",
    "  const c = getSupabase(); if (!c) return getLocal();",
    "  const { data, error } = await fetchAllRows(() => c.from(\"t\").select(\"*\"));",
    "  if (error) { console.error(\"[t] failed\", error); return getLocal(); }",
    "  return data;",
    "}",
  ].join("\n");
  const [{ body }] = exportedLoaders(sample);
  const after = returnsIn(body.slice(body.search(/\bawait\b/))).filter((r) => CACHE_READ.test(r));
  assert.equal(after.length, 1, "only the post-network fallback is checked");
  assert.equal(MARKED.test(after[0]), false);
});

// ─── 2. GUARD: every realtime refresh callback checks the marker ────────────

const APP = read("src/app/App.jsx");
// const rtX = useCallback(() => { latestRef.current.KEY(FETCHER(), APPLY); }, []);
const RT_RE = /const (rt\w+)\s*=\s*useCallback\(\(\) => \{ latestRef\.current\.(\w+)\((\w+)\(\), ([\s\S]*?)\); \}, \[\]\);/g;
const rtCallbacks = [...APP.matchAll(RT_RE)].map((m) => ({ name: m[1], key: m[2], fetcher: m[3], apply: m[4] }));

test("guard: every latestRef realtime refresh in App.jsx skips a stale (failed) refetch", () => {
  assert.ok(rtCallbacks.length >= 15, `found only ${rtCallbacks.length} rt* callbacks; the pattern may have stopped matching`);
  const missing = rtCallbacks.filter((c) => !/isStaleList\(/.test(c.apply)).map((c) => `${c.name} (${c.fetcher})`);
  assert.deepEqual(missing, [], "add `!isStaleList(x)` to the apply function so a failed refetch keeps the live list");
});

test("guard: every latestRef table has a stale-checked refresh (items via reconcileItems)", () => {
  const init = APP.match(/latestRef\.current = \{([^}]*)\}/);
  assert.ok(init, "latestRef init object not found");
  const keys = [...init[1].matchAll(/(\w+): makeLatest\(\)/g)].map((m) => m[1]);
  assert.ok(keys.length >= 16, `latestRef has only ${keys.length} tables`);
  const covered = new Set(rtCallbacks.filter((c) => /isStaleList\(/.test(c.apply)).map((c) => c.key));
  // items goes through reconcileItems({ keepLiveOnFail: true }) (2026-12-07).
  assert.match(APP, /latestRef\.current\.items\(fetchItems\(\), \(i\) => \{ if \(i && !\(keepLive && isStaleList\(i\)\)\) setItems\((adoptShared\()?i\)?\); \}\);/);  // perf/smooth-ops: adoptShared wrapper allowed, stale guard kept
  assert.match(APP, /const rtItems = useCallback\(\(\) => reconcileItems\(\{ keepLiveOnFail: true \}\), \[reconcileItems\]\);/);
  covered.add("items");
  assert.deepEqual(keys.filter((k) => !covered.has(k)), [], "every latestRef table needs a refresh that checks isStaleList");
});

test("guard: every rt* fetcher is a store loader that marks its fallback", () => {
  const marked = new Set();
  for (const f of readdirSync(new URL("../src/stores/", import.meta.url)).filter((x) => x.endsWith(".js"))) {
    for (const { name, body } of exportedLoaders(read(`src/stores/${f}`))) if (MARKED.test(body)) marked.add(name);
  }
  const unmarked = rtCallbacks.map((c) => c.fetcher).filter((n) => !marked.has(n));
  assert.deepEqual(unmarked, [], "the loader behind this refresh never returns a stale-marked copy");
});

// ─── 3. UNIT: each loader flags a failed load and only a failed load ────────

const LIST_LOADERS = [
  ["fetchPOs", posStore.fetchPOs, "erp_pos"],
  ["fetchInward", inwardStore.fetchInward, "erp_inward"],
  ["fetchOutward", outwardStore.fetchOutward, "erp_outward"],
  ["fetchPending", pendingStore.fetchPending, "erp_pending"],
  ["fetchFollowUps", followupsStore.fetchFollowUps, "erp_followups"],
  ["listVendors", vendorsStore.listVendors, "erp_vendors"],
  ["fetchRatings", ratingsStore.fetchRatings, "erp_dept_ratings"],
  ["fetchTemplates", checklistsStore.fetchTemplates, "erp_checklist_templates"],
  ["fetchResponses", checklistsStore.fetchResponses, "erp_checklist_responses"],
  ["fetchPendingItems", pendingItemsStore.fetchPendingItems, "erp_pending_handover_items"],
  ["fetchAllAttachments", attachmentsStore.fetchAllAttachments, "erp_attachments"],
  ["fetchMachines", machinesStore.fetchMachines, "erp_machines"],
  ["fetchHandovers", handoverStore.fetchHandovers, "erp_handovers"],
];

for (const [name, load, key] of LIST_LOADERS) {
  test(`${name}: a failed load returns the cache flagged stale, otherwise unchanged`, async () => {
    localStorage.clear();
    const cache = [{ id: "OLD-1", machineId: "M1" }];
    localStorage.setItem(key, JSON.stringify(cache));
    const r = await withSupabase(() => NET_DOWN, () => load());
    assert.equal(isStaleList(r), true, "the fallback copy must be marked");
    assert.ok(Array.isArray(r));
    assert.equal(JSON.stringify(r), JSON.stringify(cache), "the marker is invisible to JSON");
    assert.deepEqual(Object.keys(r), ["0"], "the marker is non-enumerable");
    assert.equal(localStorage.getItem(key), JSON.stringify(cache), "a failed load never rewrites the cache");
  });
  test(`${name}: a good load is not stale`, async () => {
    localStorage.clear();
    const r = await withSupabase(() => ({ data: [], error: null }), () => load());
    assert.equal(isStaleList(r), false);
  });
  test(`${name}: local mode returns the plain cache (unchanged behaviour)`, async () => {
    localStorage.clear();
    localStorage.setItem(key, JSON.stringify([{ id: "L1" }]));
    SB = false;
    try { const r = await quiet(() => load()); assert.equal(isStaleList(r), false); assert.equal(r[0].id, "L1"); } finally { SB = true; }
  });
}

test("fetchAttachmentsForMachine: a failed load returns that machine's cached rows flagged stale", async () => {
  localStorage.clear();
  localStorage.setItem("erp_attachments", JSON.stringify([{ id: 1, machineId: "M1" }, { id: 2, machineId: "M2" }]));
  const r = await withSupabase(() => NET_DOWN, () => attachmentsStore.fetchAttachmentsForMachine("M1"));
  assert.equal(isStaleList(r), true);
  assert.deepEqual([...r], [{ id: 1, machineId: "M1" }]);
});

test("fetchBOMs / fetchItems: a failed load returns the cached map flagged stale; keys unchanged", async () => {
  for (const [load, key, cache] of [
    [bomsStore.fetchBOMs, "erp_bomdefs", { "BOM-A": { label: "A", items: [] } }],
    [itemsStore.fetchItems, "erp_items", { Parts: [{ code: "BOLT", stock: 3 }] }],
  ]) {
    localStorage.clear();
    localStorage.setItem(key, JSON.stringify(cache));
    const r = await withSupabase(() => NET_DOWN, () => load());
    assert.equal(isStaleList(r), true, key);
    assert.deepEqual(Object.keys(r), Object.keys(cache), key);
    assert.equal(JSON.stringify(r), JSON.stringify(cache), key);
  }
  localStorage.clear();
  const ok = await withSupabase(() => ({ data: [], error: null }), () => bomsStore.fetchBOMs());
  assert.equal(isStaleList(ok), false);
});

test("loadSettings: an rpc / table error returns the cached settings flagged stale; no cache stays null", async () => {
  localStorage.clear();
  localStorage.setItem("erp_settings", JSON.stringify({ companyName: "Shantaz" }));
  const r = await withSupabase(() => NET_DOWN, () => settingsStore.loadSettings());
  assert.equal(isStaleList(r), true);
  assert.equal(r.companyName, "Shantaz");
  assert.deepEqual(Object.keys(r), ["companyName"]);
  // get_org_settings missing → table read also fails
  const r2 = await withSupabase((t) => (t === "rpc:get_org_settings" ? { data: null, error: { code: "PGRST202", message: "could not find the function" } } : NET_DOWN), () => settingsStore.loadSettings());
  assert.equal(isStaleList(r2), true);
  localStorage.clear();
  assert.equal(await withSupabase(() => NET_DOWN, () => settingsStore.loadSettings()), null);
  const good = await withSupabase((t) => (t === "rpc:get_org_settings" ? { data: { companyName: "X" }, error: null } : NET_DOWN), () => settingsStore.loadSettings());
  assert.equal(isStaleList(good), false);
  assert.equal(good.companyName, "X");
});

// ─── 4. UNIT: offline refresh right after a fresh save keeps the row ────────

// Runs the rt* apply function exactly as written in App.jsx (isStaleList and
// the setter injected) on the promise the store loader returns.
function runRtApply(name, fetchResult, setterName) {
  const cb = rtCallbacks.find((c) => c.name === name);
  assert.ok(cb, `${name} not found in App.jsx`);
  const calls = [];
  // perf/smooth-ops: rt* now pass an updater (adoptShared); with no list on screen yet it adopts the fresh list itself.
  const deps = { isStaleList, adoptShared, [setterName]: (v) => calls.push(typeof v === "function" ? v(undefined) : v), setSettings: (v) => calls.push(v), mergeRemoteSettings: (p, x) => ({ ...p, ...x }) };
  const apply = new Function(...Object.keys(deps), `return (${cb.apply});`)(...Object.values(deps));
  return makeLatest()(fetchResult, apply).then(() => calls);
}

test("offline refresh after a fresh PO save keeps the new PO on screen (rtPos)", async () => {
  localStorage.clear();
  const old = { id: "PO-OLD", poNumber: "PO-1", status: "pending" };
  localStorage.setItem("erp_pos", JSON.stringify([old]));           // cache = last good load
  let screen = [old];
  // 1. Save a new PO (online). Supabase mode does not rewrite the cache.
  const saved = await withSupabase(() => ({ data: { id: "PO-NEW", po_number: "PO-2", status: "pending" }, error: null }), () => posStore.createPO({ id: "PO-NEW", poNumber: "PO-2", items: [] }));
  assert.equal(saved.success, true);
  screen = [saved.po, ...screen];
  // 2. Wifi drops; a realtime event triggers rtPos → fetchPOs fails → cache.
  SB = true; CLIENT = fakeClient(() => NET_DOWN);
  const calls = await quiet(() => runRtApply("rtPos", posStore.fetchPOs(), "setPos"));
  CLIENT = null;
  for (const v of calls) screen = v;
  assert.equal(calls.length, 0, "a stale refetch must not call setPos");
  assert.deepEqual(screen.map((p) => p.id), ["PO-NEW", "PO-OLD"], "the PO saved seconds ago is still on screen");
});

test("offline refresh after a fresh inward / pending save keeps the row (rtInward, rtPending)", async () => {
  for (const [rt, load, key, setter] of [
    ["rtInward", inwardStore.fetchInward, "erp_inward", "setInwardLog"],
    ["rtPending", pendingStore.fetchPending, "erp_pending", "setPendingLog"],
  ]) {
    localStorage.clear();
    localStorage.setItem(key, JSON.stringify([{ id: "OLD" }]));
    const screen = [{ id: "NEW" }, { id: "OLD" }];
    SB = true; CLIENT = fakeClient(() => NET_DOWN);
    const calls = await quiet(() => runRtApply(rt, load(), setter));
    CLIENT = null;
    assert.equal(calls.length, 0, `${rt}: stale refetch ignored`);
    assert.deepEqual(screen.map((x) => x.id), ["NEW", "OLD"]);
  }
});

test("a good refetch still replaces the list (rt* behaviour unchanged when online)", async () => {
  const setters = {
    rtPos: "setPos", rtInward: "setInwardLog", rtOutward: "setOutwardLog", rtPending: "setPendingLog",
    rtMach: "setMachineLog", rtHandovers: "setHandovers", rtTemplates: "setChecklistTemplates",
    rtVendors: "setVendorList", rtFollowUps: "setFollowUps", rtPendingItems: "setPendingHandoverItems",
    rtResponses: "setChecklistResponses", rtRatings: "setDeptRatings", rtAttachments: "setAttachments",
  };
  for (const [rt, setter] of Object.entries(setters)) {
    const fresh = [{ id: "A" }];
    const calls = await runRtApply(rt, Promise.resolve(fresh), setter);
    assert.equal(calls.length, 1, `${rt} applies a good list`);
    assert.equal(calls[0], fresh);
    assert.equal((await runRtApply(rt, Promise.resolve(markStaleList(fresh)), setter)).length, 0, `${rt} ignores a stale list`);
  }
  assert.equal((await runRtApply("rtBoms", Promise.resolve({ A: {} }), "setBomDefs")).length, 1);
  assert.equal((await runRtApply("rtBoms", Promise.resolve(markStaleMap({ A: {} })), "setBomDefs")).length, 0);
  assert.equal((await runRtApply("rtBoms", Promise.resolve({}), "setBomDefs")).length, 0, "empty map still ignored, as before");
  assert.equal((await runRtApply("rtSettings", Promise.resolve({ a: 1 }), "setSettings")).length, 1);
  assert.equal((await runRtApply("rtSettings", Promise.resolve(markStaleMap({ a: 1 })), "setSettings")).length, 0);
});
