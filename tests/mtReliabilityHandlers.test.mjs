// 2026-12-15 (owner 23:27, "fix the small coding bugs without changing logic") — Machine Tracker
// reliability, handler side. Harness = the locked-modules bug-hunt repro (mocked machinesStore,
// same pattern as tests/harden1457Mt.test.mjs). Every test fails on main @ 1bd136b:
//   * a refused / thrown Change stage left the refused stage on screen (no rollback);
//   * a failed Start Production (Assemble) left the machine in Assembly and never refetched;
//   * two Assemble calls from one render wrote two production_started audits;
//   * a thrown Hold save rejected (dialog stuck on "Saving…") and skipped the rollback;
//   * a local machine with history: null crashed Change stage ("m.history is not iterable").
process.env.TZ = "Asia/Kolkata";
import test, { mock } from "node:test";
import assert from "node:assert/strict";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };

let SUPA = true;
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => SUPA, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub",
    USE_SUPABASE: true, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "trial",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, { namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: true }) } });
const PJ = await import("../src/modules/pending-jobs/pendingJobs.js");
mock.module(new URL("../src/modules/pending-jobs/index.js", import.meta.url).href, { namedExports: { ...PJ } });
mock.module(new URL("../src/modules/whatsapp/index.js", import.meta.url).href, { namedExports: { waAlertTime: () => "" } });
const machinesUrl = new URL("../src/stores/machinesStore.js", import.meta.url).href;
const realMachines = await import(`${machinesUrl}?real`);
const db = { append: async () => ({ success: true }) };
mock.module(machinesUrl, { namedExports: { ...realMachines,
  appendMachineHistory: (...a) => db.append(...a), releaseMachineHold: (...a) => db.append(...a), fetchMachineLockState: async () => null } });

const { createMachineTrackerHandlers } = await import("../src/modules/machine-tracker/handlers.js");

const tick = () => new Promise((r) => setTimeout(r, 0));
const quiet = async (fn) => {
  const k = ["info", "warn", "error", "log"]; const o = k.map((x) => console[x]);
  k.forEach((x) => { console[x] = () => {}; });
  try { return await fn(); } finally { k.forEach((x, i) => { console[x] = o[i]; }); }
};
const shellFor = (machines, state) => ({
  allUsers: [], attachments: [], authCanDo: () => true, bomDefs: {}, currentUser: { id: "u-admin", role: "Admin", username: "admin" },
  flashSaveError: (t, m) => state.flashed.push(`${t}: ${m}`), handovers: [], items: {}, logAudit: (e) => state.audit.push(e.type),
  machineLog: machines, notSaved: () => {}, pendingHandoverItems: [], rackSlotReservationRef: { current: null }, releaseBusyRef: { current: new Set() },
  rtMach: () => { state.rt++; },   // weak wifi: the refetch answer may be dropped, so the rollback must not rely on it
  saveFailed: () => {}, sendWhatsApp: () => {}, setAttachments: () => {}, setBomOpenRequest: () => {},
  setChecklistResponses: () => {}, setDeptRatings: () => {}, setHandovers: () => {},
  setMachineLog: (fn) => { state.machineLog = typeof fn === "function" ? fn(state.machineLog) : fn; },
  setPendingHandoverItems: () => {}, settings: {}, stuckRepairDoneRef: { current: new Set() }, transferringRef: { current: new Set() },
});
const mech = (id) => ({ id, bomKey: "M-10", serialNo: `SN-${id}`, stage: "Mechanical", currentDepartment: "Mechanical", departmentEnteredAt: "2026-12-15T04:00:00.000Z", status: "active", history: [{ stage: "Mechanical", date: "15 Dec 2026" }] });
const rack = (id) => ({ id, bomKey: "M-10", serialNo: `SN-${id}`, stage: "BOM Issued", currentDepartment: "BOM Issued", status: "active", rackSlot: null, history: [] });
const fresh = (machines) => ({ flashed: [], audit: [], rt: 0, machineLog: machines });

for (const [label, append] of [
  ["refused", async () => ({ success: false, error: "Failed to fetch" })],
  ["stale", async () => ({ success: false, stale: true })],
  ["thrown", async () => { throw new Error("Failed to fetch"); }],
]) {
  test(`Change stage (${label}): the screen goes back to the stage the database kept`, async () => {
    SUPA = true; db.append = append;
    const machines = [mech(1)];
    const state = fresh(machines);
    const h = createMachineTrackerHandlers(shellFor(machines, state));
    const r = await quiet(() => h.handleUpdateMachineStage(1, "Electrical"));
    assert.equal(r.success, false);
    const m = state.machineLog[0];
    assert.equal(m.stage, "Mechanical");
    assert.equal(m.currentDepartment, "Mechanical");
    assert.equal(m.departmentEnteredAt, "2026-12-15T04:00:00.000Z");
    assert.deepEqual(m.history, machines[0].history);
    assert.ok(state.flashed.length >= 1, "the existing error message is still shown");
    assert.equal(state.audit.length, 0);
  });
}

test("Change stage: a successful save is unchanged (no rollback)", async () => {
  SUPA = true; db.append = async () => ({ success: true });
  const machines = [mech(2)];
  const state = fresh(machines);
  const h = createMachineTrackerHandlers(shellFor(machines, state));
  const r = await quiet(() => h.handleUpdateMachineStage(2, "Electrical"));
  assert.equal(r.success, true);
  assert.equal(state.machineLog[0].stage, "Electrical");
});

test("Change stage: old local data with history: null does not crash", async () => {
  SUPA = false;
  const machines = [{ ...mech(3), history: null }];
  const state = fresh(machines);
  const h = createMachineTrackerHandlers(shellFor(machines, state));
  const r = await quiet(() => h.handleUpdateMachineStage(3, "Electrical"));
  assert.equal(r.success, true);
  assert.equal(state.machineLog[0].stage, "Electrical");
  assert.deepEqual(state.machineLog[0].history.map((e) => e.stage), ["Electrical"]);
});

test("Assemble: a failed save puts the machine back on the rack and refetches", async () => {
  SUPA = true; db.append = async (id) => (id === 10 ? { success: false, error: "Failed to fetch" } : { success: true });
  const machines = [rack(10), rack(11)];
  const state = fresh(machines);
  const h = createMachineTrackerHandlers(shellFor(machines, state));
  await quiet(async () => { const r = h.handleStartProduction([10, 11]); assert.equal(r.success, true); await tick(); await tick(); });
  const byId = Object.fromEntries(state.machineLog.map((m) => [m.id, m]));
  assert.equal(byId[10].stage, "BOM Issued");
  assert.equal(byId[10].currentDepartment, "BOM Issued");
  assert.deepEqual(byId[10].history, []);
  assert.equal(byId[11].stage, "Assembly", "the machine that saved stays in Assembly");
  assert.ok(state.rt >= 1, "refetched after the failure");
  assert.ok(state.flashed.some((f) => f.includes("SN-10") && f.includes("Failed to fetch")), "the existing error message is still shown");
});

test("Assemble: a second call while the first is saving is ignored (one audit, no false 'stale' message)", async () => {
  SUPA = true;
  let calls = 0;
  db.append = async () => (++calls === 1 ? { success: true } : { success: false, stale: true });
  const machines = [rack(20)];
  const state = fresh(machines);
  const h = createMachineTrackerHandlers(shellFor(machines, state));   // one render's handlers (same closure machineLog)
  let second;
  await quiet(async () => { h.handleStartProduction([20]); second = h.handleStartProduction([20]); await tick(); await tick(); });
  assert.equal(second.busy, true);
  assert.equal(state.audit.filter((t) => t === "production_started").length, 1);
  assert.equal(state.flashed.length, 0);
  assert.equal(calls, 1);
  // Released once the first save settled: a later start of another machine works.
  const again = await quiet(async () => createMachineTrackerHandlers(shellFor([rack(21)], fresh([rack(21)]))).handleStartProduction([21]));
  assert.equal(again.success, true);
});

test("Hold: a thrown save resolves as a failure and rolls the hold back", async () => {
  SUPA = true; db.append = async () => { throw new Error("Failed to fetch"); };
  const machines = [mech(30)];
  const state = fresh(machines);
  const h = createMachineTrackerHandlers(shellFor(machines, state));
  const r = await quiet(() => h.handleSetMachineHold({ machineId: 30, hold: true, reason: "motor late" }));
  assert.equal(r.success, false);
  assert.match(r.error, /Failed to fetch/);
  assert.ok(!state.machineLog[0].holdActive, "hold rolled back on screen");
  assert.deepEqual(state.machineLog[0].history, machines[0].history);
});
