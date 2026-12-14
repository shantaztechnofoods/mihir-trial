// Hardening 2026-12-14 (owner 14:57 "make the code strong where it is weak") — outward.
// A store call that THROWS (network drop inside supabase-js, a bug in toRow) used to
// skip the whole `.then(...)` of three fire-and-forget saves at BOM Outward:
//   1 handleAddOutward → bulkCreatePending (shortfall lines for Pending Stock)
//   2 raiseNotIssuedJobs → createPendingItem (part not issued → pending job)
//   3 raiseNotIssuedJobs → createPendingItem (pending item added at Outward)
// The line was lost and nobody saw a "not saved" toast. Wrapped in settle(), the
// existing red toast shows. Each test fails on main (no toast, unhandled rejection).
import test, { mock } from "node:test";
import assert from "node:assert/strict";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };

mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => true, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub",
    USE_SUPABASE: true, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "trial",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, { namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: true }) } });

const pendingUrl = new URL("../src/stores/pendingStore.js", import.meta.url).href;
const itemsUrl = new URL("../src/stores/pendingItemsStore.js", import.meta.url).href;
const outwardUrl = new URL("../src/stores/outwardStore.js", import.meta.url).href;
const realPending = await import(`${pendingUrl}?real`);
const realItems = await import(`${itemsUrl}?real`);
const realOutward = await import(`${outwardUrl}?real`);
mock.module(pendingUrl, { namedExports: { ...realPending, bulkCreatePending: async () => { throw new Error("Failed to fetch"); } } });
mock.module(itemsUrl, { namedExports: { ...realItems, createPendingItem: async () => { throw new Error("Failed to fetch"); } } });
mock.module(outwardUrl, { namedExports: { ...realOutward,
  createOutward: async (e) => ({ success: true, entry: e }), findOutwardRow: async () => ({ success: true, found: null }) } });

const { createOutwardHandlers } = await import("../src/modules/outward/handlers.js");

const tick = () => new Promise((r) => setTimeout(r, 0));
const quiet = async (fn) => {
  const r = { i: console.info, w: console.warn, e: console.error, l: console.log };
  console.info = console.warn = console.error = console.log = () => {};
  try { return await fn(); } finally { Object.assign(console, { info: r.i, warn: r.w, error: r.e, log: r.l }); }
};
// A rejection nobody handles fails this file; collect them instead and assert none.
const unhandled = [];
process.on("unhandledRejection", (e) => unhandled.push(e));

function handlers() {
  const state = { flashed: [], failed: [], jobs: [] };
  const h = createOutwardHandlers({
    authCanDo: () => true, currentUser: { id: "u-store", role: "Store Manager" },
    flashSaveError: (t, m) => state.flashed.push(`${t}: ${m}`), handleUpdateStock: () => ({ success: true }), handovers: [], items: {},
    logAudit: () => {}, machineLog: [], notSaved: () => {}, outwardLog: [], pendingLog: [], rackSlotReservationRef: { current: null },
    reconcileItems: () => {}, saveFailed: (what, err) => state.failed.push([what, err]), setItems: () => {}, setMachineLog: () => {},
    setOutwardLog: () => {}, setPendingHandoverItems: (fn) => { state.jobs = fn(state.jobs); }, setPendingLog: () => {},
  });
  return { h, state };
}

test("1 shortfall lines: a thrown bulkCreatePending shows the red 'not saved' toast", async () => {
  unhandled.length = 0;
  const { h, state } = handlers();
  await quiet(async () => {
    await h.handleAddOutward({ id: "iss-1", ref: "SRM-60", label: "SRM 60", date: "14 Dec 2026", type: "bom", serialNo: "S1" },
      [{ code: "P-1", name: "Bolt", pendingQty: 2 }]);
    await tick(); await tick();
  });
  assert.ok(state.flashed.some((m) => m.startsWith("Pending Stock shortfall:") && m.includes("Failed to fetch")), JSON.stringify(state.flashed));
  assert.ok(state.failed.some(([w]) => w === "Pending bulk-create"));
  assert.equal(unhandled.length, 0);
});

test("2+3 pending jobs at Outward: a thrown createPendingItem shows the toast, nothing is added", async () => {
  unhandled.length = 0;
  const { h, state } = handlers();
  await quiet(async () => {
    h.raiseNotIssuedJobs({ machineId: 7, bomKey: "SRM-60", serialNo: "S1",
      notIssued: [{ code: "P-2", name: "Motor", qty: 1 }],
      extraPending: [{ itemName: "Cable", qty: 1, critical: true }] });
    await tick(); await tick();
  });
  assert.ok(state.flashed.some((m) => m.startsWith("Pending job not saved:") && m.includes("Motor")), JSON.stringify(state.flashed));
  assert.ok(state.flashed.some((m) => m.startsWith("Pending item not saved:") && m.includes("Cable")), JSON.stringify(state.flashed));
  assert.deepEqual(state.jobs, []);
  assert.equal(unhandled.length, 0);
});
