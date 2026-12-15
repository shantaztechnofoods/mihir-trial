// 2026-12-16 (owner approval 2026-12-16 00:00; bug hunt "locked-modules" finding 7):
// a joined (group) Trial → Ready send recorded the FIRST machine's Trial time on every machine —
// finishTrialWithGroup spread the certificate machine's expected / actual minutes onto each peer.
// Pins: each machine of the group now sends its OWN time, computed exactly like the single-machine
// send (TrialCertificateModal: per-machine deptDurations override, else the workflow setting;
// machineDeptTimer from that machine's departmentEnteredAt). The certificate machine keeps the time
// its popup showed; who / stage / certificate / narration / partly-sent skip are unchanged.
// No DB change: handover_events stores the minutes the app sends (handoverStore.js).
// Run:  node --experimental-test-module-mocks --test tests/mtTrialGroupOwnTime.test.mjs
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: { isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "x", SUPABASE_ANON_KEY: "x", USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "t", APP_ENV: "test" },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: false }) },
});

const H = await import("../src/modules/machine-tracker/trialGroupHandlers.js");
const { machineDeptTimer } = await import("../src/utils/handoverLogic.js");
const { finishTrialWithGroup, trialTimeOf } = H;

// Wednesday 2026-12-16 15:00 IST — a working day, well inside working hours.
const NOW = Date.parse("2026-12-16T09:30:00Z");
const WF = { dept_durations: { Trial: { minutes: 120 } } };
const T = (id, serialNo, enteredAt, extra = {}) => ({ id, bomKey: "M-10", bomLabel: "M-10", serialNo, stage: "Trial", currentDepartment: "Trial", status: "active", pendingHandoverId: null, trialGroupId: "g1", departmentEnteredAt: enteredAt, ...extra });
const a = T(1, "SZKM101026159", "2026-12-16T03:45:00Z");                                       // in Trial since 09:15 IST
const b = T(2, "SZKM101026160", "2026-12-16T08:00:00Z");                                       // in Trial since 13:30 IST
const c = T(3, "SZKM101026161", "2026-12-15T05:00:00Z", { deptDurations: { Trial: { minutes: 600 } } });   // own target override

const timeA = trialTimeOf(a, WF, NOW);
const send = async (log, machine) => {
  const calls = [];
  const res = await finishTrialWithGroup(async (p) => { calls.push(p); return { success: true }; }, log, machine,
    { machineId: machine.id, fromDepartment: "Trial", toDepartment: "Ready", ...timeA, overrunNarration: "fan noise", trialCertificate: { trialByName: "Ravi" } },
    () => "", (x) => trialTimeOf(x, WF, NOW));
  return { res, calls };
};

test("trialTimeOf is the single-send formula: machineDeptTimer from the machine's own entry, per-machine target first", () => {
  assert.deepEqual(trialTimeOf(b, WF, NOW), { expectedDurationMinutes: 120, actualDurationMinutes: machineDeptTimer(b, 120, NOW).actualMinutes });
  assert.deepEqual(trialTimeOf(c, WF, NOW), { expectedDurationMinutes: 600, actualDurationMinutes: machineDeptTimer(c, 600, NOW).actualMinutes });
  assert.equal(trialTimeOf(T(9, "x", null), {}, NOW).expectedDurationMinutes, 0);
});

test("joined trial: every machine records its OWN trial time (was: the first machine's)", async () => {
  const { res, calls } = await send([a, b, c], a);
  assert.equal(res.success, true, res.error);
  assert.deepEqual(calls.map((p) => p.machineId), [1, 2, 3]);
  const tb = trialTimeOf(b, WF, NOW), tc = trialTimeOf(c, WF, NOW);
  assert.notEqual(tb.actualDurationMinutes, timeA.actualDurationMinutes, "fixture: the machines really entered Trial at different times");
  assert.equal(calls[0].actualDurationMinutes, timeA.actualDurationMinutes);
  assert.equal(calls[0].expectedDurationMinutes, 120);
  assert.equal(calls[1].actualDurationMinutes, tb.actualDurationMinutes);
  assert.equal(calls[1].expectedDurationMinutes, 120);
  assert.equal(calls[2].actualDurationMinutes, tc.actualDurationMinutes);
  assert.equal(calls[2].expectedDurationMinutes, 600);
});

test("everything else about the group send is unchanged: same certificate, departments, narration; partly-sent machine skipped", async () => {
  const { calls } = await send([a, b, c], a);
  for (const p of calls) {
    assert.equal(p.fromDepartment, "Trial"); assert.equal(p.toDepartment, "Ready"); assert.equal(p.overrunNarration, "fan noise");
    assert.deepEqual(p.trialCertificate, calls[0].trialCertificate);
    assert.equal(p.trialCertificate.trialGroup.machines.length, 3);
  }
  const sentB = { ...b, pendingHandoverId: 77 };   // already sent to Ready by an earlier half-finished send
  const r2 = await send([a, sentB, c], a);
  assert.deepEqual(r2.calls.map((p) => p.machineId), [1, 3]);
  assert.equal(r2.calls[1].actualDurationMinutes, trialTimeOf(c, WF, NOW).actualDurationMinutes);
});

test("single machine and callers without timeFor: payload passed through exactly as before", async () => {
  const solo = { ...a, trialGroupId: null };
  const calls = [];
  const payload = { machineId: 1, ...timeA, trialCertificate: {} };
  await finishTrialWithGroup(async (p) => { calls.push(p); return { success: true }; }, [solo], solo, payload, () => "", (x) => trialTimeOf(x, WF, NOW));
  assert.equal(calls[0], payload);
  const legacy = [];
  await finishTrialWithGroup(async (p) => { legacy.push(p); return { success: true }; }, [a, b], a, { machineId: 1, actualDurationMinutes: 5, expectedDurationMinutes: 9, trialCertificate: {} });
  assert.deepEqual(legacy.map((p) => p.actualDurationMinutes), [5, 5]);
});

test("Machine Tracker passes each machine's own time into the group send", () => {
  const src = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(src, /finishTrialWithGroup\(onFinishTransfer, machineLog, machine,[\s\S]{0,900}?\(x\) => trialTimeOf\(x, workflow, nowTick\)\)/);
});
