// 2026-12-09 — hardening H2 (null rows). One null row in a cached or fetched
// list used to white-screen the whole app: erp_machines = [null] crashed the
// sidebar badge (App.jsx, `m.status` of null). Rows are now cleaned ONCE where
// the stores load: readLocalJson (every localStorage list), fetchAllRows (every
// Supabase list), the items cache (grouped) and the BOM cache (keyed).
//
// This file feeds [null, 7, "x", [1], {row}] through EVERY exported list loader,
// in local mode, in Supabase mode, and in Supabase mode with a failed fetch
// (the local-cache fallback), and expects only object rows back.
import { test, mock } from "node:test";
import assert from "node:assert/strict";

let SUPA = false;
let CLIENT = null;
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => SUPA, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co",
    SUPABASE_ANON_KEY: "stub-anon-key", USE_SUPABASE: true, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => CLIENT, probeSupabase: async () => ({ ok: true }) },
});
globalThis.localStorage = { _m: new Map(), getItem(k) { return this._m.has(k) ? this._m.get(k) : null; }, setItem(k, v) { this._m.set(k, String(v)); }, removeItem(k) { this._m.delete(k); }, clear() { this._m.clear(); } };

const S = {
  machines:   await import("../src/stores/machinesStore.js"),
  handovers:  await import("../src/stores/handoverStore.js"),
  pendingIt:  await import("../src/stores/pendingItemsStore.js"),
  checklists: await import("../src/stores/checklistsStore.js"),
  atts:       await import("../src/stores/attachmentsStore.js"),
  ratings:    await import("../src/stores/ratingsStore.js"),
  pending:    await import("../src/stores/pendingStore.js"),
  pos:        await import("../src/stores/posStore.js"),
  inward:     await import("../src/stores/inwardStore.js"),
  outward:    await import("../src/stores/outwardStore.js"),
  vendors:    await import("../src/stores/vendorsStore.js"),
  followups:  await import("../src/stores/followupsStore.js"),
  items:      await import("../src/stores/itemsStore.js"),
  boms:       await import("../src/stores/bomsStore.js"),
};

// Every list loader the App hydrates from, with its localStorage key.
const LIST_LOADERS = [
  ["erp_machines",               () => S.machines.fetchMachines()],
  ["erp_handovers",              () => S.handovers.fetchHandovers()],
  ["erp_pending_handover_items", () => S.pendingIt.fetchPendingItems()],
  ["erp_checklist_templates",    () => S.checklists.fetchTemplates()],
  ["erp_checklist_responses",    () => S.checklists.fetchResponses()],
  ["erp_attachments",            () => S.atts.fetchAllAttachments()],
  ["erp_dept_ratings",           () => S.ratings.fetchRatings()],
  ["erp_pending",                () => S.pending.fetchPending()],
  ["erp_pos",                    () => S.pos.fetchPOs()],
  ["erp_inward",                 () => S.inward.fetchInward()],
  ["erp_outward",                () => S.outward.fetchOutward()],
  ["erp_vendors",                () => S.vendors.listVendors()],
  ["erp_followups",              () => S.followups.fetchFollowUps()],
];

const GOOD = { id: 1, key: "k1", code: "C1", category: "Cat", name: "n1", machine_id: 1, machineId: 1, status: "active", items: [] };
const DIRTY = [null, 7, "x", [1], GOOD, undefined];
const isRow = (x) => !!x && typeof x === "object" && !Array.isArray(x);

function seedLocal() {
  localStorage.clear();
  for (const [key] of LIST_LOADERS) localStorage.setItem(key, JSON.stringify(DIRTY));
  localStorage.setItem("erp_items", JSON.stringify({ Cat: [null, { code: "C1", name: "n1", stock: 1, min: 0 }, 5], Empty: [] }));
  localStorage.setItem("erp_bomdefs", JSON.stringify({ B1: { label: "B1", items: [] }, BAD: null, STR: "x" }));
}

// Supabase fake: every select answers with the dirty rows (as PostgREST never
// would, but a proxy / mock / bad cache layer might), or fails every read.
function fakeClient({ failAll = false } = {}) {
  const builder = () => {
    const b = {};
    for (const m of ["select", "eq", "neq", "is", "in", "order", "limit", "range", "gte", "lte", "not"]) b[m] = () => b;
    const settle = () => failAll
      ? Promise.resolve({ data: null, error: { code: "42501", message: "denied" } })
      : Promise.resolve({ data: [null, { ...GOOD, id: 2, key: "k2", code: "C2" }, "x"], error: null });
    b.single = settle; b.maybeSingle = settle; b.then = (ok, err) => settle().then(ok, err);
    return b;
  };
  return { from: builder, rpc: async () => ({ data: null, error: { code: "42883", message: "no fn" } }), storage: { from: () => ({}) } };
}

async function quiet(fn) {
  const real = { info: console.info, warn: console.warn, error: console.error };
  console.info = () => {}; console.warn = () => {}; console.error = () => {};
  try { return await fn(); } finally { Object.assign(console, real); }
}

const assertRows = (label, list) => {
  assert.ok(Array.isArray(list), `${label}: not an array`);
  assert.ok(list.length >= 1, `${label}: the good row was lost`);
  assert.deepEqual(list.filter((x) => !isRow(x)), [], `${label}: kept a null / non-object row`);
};

for (const [mode, setup] of [
  ["local mode", () => { SUPA = false; CLIENT = null; }],
  ["Supabase mode", () => { SUPA = true; CLIENT = fakeClient(); }],
  ["Supabase mode, failed fetch (local-cache fallback)", () => { SUPA = true; CLIENT = fakeClient({ failAll: true }); }],
]) {
  test(`every store list loader drops null rows: ${mode}`, async () => {
    seedLocal(); setup();
    for (const [key, load] of LIST_LOADERS) assertRows(`${key} (${mode})`, await quiet(load));
  });

  test(`items loader drops null rows inside each category: ${mode}`, async () => {
    seedLocal(); setup();
    const g = await quiet(() => S.items.fetchItems());
    assert.ok(g && typeof g === "object");
    for (const [cat, list] of Object.entries(g)) if (Array.isArray(list) && list.length) assertRows(`items.${cat}`, list);
  });

  test(`BOM loader drops null / non-object definitions: ${mode}`, async () => {
    seedLocal(); setup();
    const g = await quiet(() => S.boms.fetchBOMs());
    for (const [k, def] of Object.entries(g)) assert.ok(isRow(def), `bom ${k} is not an object`);
    assert.ok(Object.keys(g).length >= 1, "the good BOM was lost");
  });
}

test("a clean local list comes back unchanged (same rows, same order)", async () => {
  SUPA = false; CLIENT = null; localStorage.clear();
  const rows = [{ id: 3 }, { id: 1 }, { id: 2 }];
  localStorage.setItem("erp_machines", JSON.stringify(rows));
  assert.deepEqual(await quiet(() => S.machines.fetchMachines()), rows);
});

// 2026-12-09 — merged with #537 (stale-fallback): rows are cleaned INSIDE getLocal,
// before markStaleList / markStaleMap, so a failed fetch over a DIRTY cache still
// returns a list that is both clean and marked stale (the realtime refetch keeps
// the live list). cleanRows makes a new array, so cleaning after marking would
// have dropped the hidden flag.
test("failed fetch over a dirty cache: rows cleaned AND the stale mark kept", async () => {
  const { isStaleList } = await import("../src/utils/fetchAll.js");
  seedLocal(); SUPA = true; CLIENT = fakeClient({ failAll: true });
  for (const [key, load] of LIST_LOADERS) {
    const list = await quiet(load);
    assertRows(`${key} (stale)`, list);
    assert.equal(isStaleList(list), true, `${key}: stale mark lost after cleaning`);
  }
  const items = await quiet(() => S.items.fetchItems());
  assert.equal(items.stale, true, "items: stale mark lost");
  assert.deepEqual(items.Hardware ?? items.Cat?.filter((x) => !isRow(x)) ?? [], []);
  const boms = await quiet(() => S.boms.fetchBOMs());
  assert.equal(boms.stale, true, "BOMs: stale mark lost");
  assert.deepEqual(Object.keys(boms), ["B1"]);
});
