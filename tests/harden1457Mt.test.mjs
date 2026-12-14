// Hardening 2026-12-14 (owner 14:57 "make the code strong where it is weak") — Machine Tracker.
// Start Production saves every picked rack machine with Promise.all(machineAppendHistory)
// and had no rejection handler: ONE thrown save (network drop inside supabase-js, a bug in
// a row mapper) skipped the whole .then — the screen showed Assembly, the database kept
// BOM Issued, and the operator never saw "not saved" (the 2026-10-29 Start Production
// loss, through a different door). settle() turns the throw into { success:false }.
// Fails on main: no toast and an unhandled rejection.
process.env.TZ = "Asia/Kolkata";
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
const PJ = await import("../src/modules/pending-jobs/pendingJobs.js");
mock.module(new URL("../src/modules/pending-jobs/index.js", import.meta.url).href, { namedExports: { ...PJ } });
mock.module(new URL("../src/modules/whatsapp/index.js", import.meta.url).href, { namedExports: { waAlertTime: () => "" } });
const machinesUrl = new URL("../src/stores/machinesStore.js", import.meta.url).href;
const realMachines = await import(`${machinesUrl}?real`);
// Machine 7 throws, machine 8 saves.
mock.module(machinesUrl, { namedExports: { ...realMachines,
  appendMachineHistory: async (id) => { if (id === 7) throw new Error("Failed to fetch"); return { success: true }; } } });

const { createMachineTrackerHandlers } = await import("../src/modules/machine-tracker/handlers.js");

const unhandled = [];
process.on("unhandledRejection", (e) => unhandled.push(e));
const tick = () => new Promise((r) => setTimeout(r, 0));
const quiet = async (fn) => {
  const r = { i: console.info, w: console.warn, e: console.error, l: console.log };
  console.info = console.warn = console.error = console.log = () => {};
  try { return await fn(); } finally { Object.assign(console, { info: r.i, warn: r.w, error: r.e, log: r.l }); }
};
const rack = (id, sn) => ({ id, bomKey: "SRM-60", serialNo: sn, stage: "BOM Issued", currentDepartment: "BOM Issued", status: "active", rackSlot: null, history: [] });

test("Start Production: a thrown save shows 'not saved' for that machine (not a silent loss)", async () => {
  const machines = [rack(7, "SN-7"), rack(8, "SN-8")];
  const state = { flashed: [], failed: [], machineLog: machines };
  const h = createMachineTrackerHandlers({
    allUsers: [], attachments: [], authCanDo: () => true, bomDefs: {}, currentUser: { id: "u-admin", role: "Admin", username: "admin" },
    flashSaveError: (t, m) => state.flashed.push(`${t}: ${m}`), handovers: [], items: {}, logAudit: () => {},
    machineLog: machines, notSaved: () => {}, pendingHandoverItems: [], rackSlotReservationRef: { current: null }, releaseBusyRef: { current: new Set() },
    rtMach: () => {}, saveFailed: (w, x) => state.failed.push([w, x]), sendWhatsApp: () => {}, setAttachments: () => {}, setBomOpenRequest: () => {},
    setChecklistResponses: () => {}, setDeptRatings: () => {}, setHandovers: () => {},
    setMachineLog: (fn) => { state.machineLog = typeof fn === "function" ? fn(state.machineLog) : fn; },
    setPendingHandoverItems: () => {}, settings: {}, stuckRepairDoneRef: { current: new Set() }, transferringRef: { current: new Set() },
  });
  unhandled.length = 0;
  await quiet(async () => {
    const r = h.handleStartProduction([7, 8]);
    assert.notEqual(r?.success, false, JSON.stringify(r));
    await tick(); await tick();
  });
  assert.ok(state.flashed.some((m) => m.startsWith("Start Production: SN-7") && m.includes("Failed to fetch")), JSON.stringify(state.flashed));
  assert.ok(!state.flashed.some((m) => m.includes("SN-8")), "the machine that saved gets no toast");
  assert.equal(state.failed.length, 1);
  assert.equal(unhandled.length, 0);
});
