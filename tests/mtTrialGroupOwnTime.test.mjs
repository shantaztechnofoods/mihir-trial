// 2026-12-16 (owner approval 2026-12-16 00:00; bug hunt "locked-modules" finding 7):
// a joined (group) Trial → Ready send recorded the FIRST machine's Trial time on every machine —
// finishTrialWithGroup spread the certificate machine's expected / actual minutes onto each peer.
// Pins: each machine of the group now sends its OWN time, computed exactly like the single-machine
// send (TrialCertificateModal: per-machine deptDurations override, else the workflow setting;
// machineDeptTimer from that machine's departmentEnteredAt). The certificate machine keeps the time
// its popup showed; who / stage / certificate / narration / partly-sent skip are unchanged.
// No DB change: handover_events stores the minutes the app sends (handoverStore.js).
// Guardian (PR #648 review): the DB CHECK handover_narration_when_over (021) refuses an over-target
// hand-over with no reason — so the certificate asks for the reason when ANY joined machine still in
// Trial is over its own target (trialGroupOverrun), and the group send refuses before anything moves.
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
const { machineDeptTimer, trialGroupOverrun } = await import("../src/utils/handoverLogic.js");
const C = await import("../src/modules/trial-certificate/certRules.js");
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
  const tb = machineDeptTimer(b, 120, NOW), tc = machineDeptTimer(c, 600, NOW);
  assert.deepEqual(trialTimeOf(b, WF, NOW), { expectedDurationMinutes: 120, actualDurationMinutes: tb.actualMinutes, overrunMinutes: tb.overrunMinutes });
  assert.deepEqual(trialTimeOf(c, WF, NOW), { expectedDurationMinutes: 600, actualDurationMinutes: tc.actualMinutes, overrunMinutes: tc.overrunMinutes });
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

// ── Guardian case: certificate machine UNDER its target, joined peer OVER its own target ──
const under = T(11, "SZKM1", "2026-12-16T08:30:00Z");   // 1 h in Trial: under the 120-min target
const late  = T(12, "SZKM2", "2026-12-15T03:45:00Z");   // since yesterday: over target
const tUnder = trialTimeOf(under, WF, NOW);

test("fixture: certificate machine is under target, the peer is over its own target", () => {
  assert.equal(tUnder.overrunMinutes, 0);
  assert.ok(trialTimeOf(late, WF, NOW).overrunMinutes > 0);
});

test("certificate asks for the reason when a joined machine is over ITS OWN target (same tcNeedsReason / tcConfirmBlock)", () => {
  const g = trialGroupOverrun([under, late], under, WF, NOW);
  assert.equal(g.isOverrun, true);
  assert.equal(g.overrunMinutes, trialTimeOf(late, WF, NOW).overrunMinutes);
  assert.deepEqual(g.labels, ["M-10 · S/N SZKM2"]);
  assert.equal(C.tcNeedsReason({ isOverrun: false || g.isOverrun, editOnly: false }), true);
  assert.equal(C.tcConfirmBlock({ isOverrun: g.isOverrun, editOnly: false, narration: "" }), C.TC_REASON_REQUIRED_TEXT);
  assert.equal(C.tcNeedsReason({ isOverrun: g.isOverrun, editOnly: true }), false, "a correction still needs no reason");
  // Not counted: the certificate machine itself, a peer already sent (hand-over waiting), a peer under target, no group.
  assert.equal(trialGroupOverrun([late, under], late, WF, NOW).isOverrun, false);
  assert.equal(trialGroupOverrun([under, { ...late, pendingHandoverId: 9 }], under, WF, NOW).isOverrun, false);
  assert.equal(trialGroupOverrun([under, b], under, { dept_durations: { Trial: { minutes: 100000 } } }, NOW).isOverrun, false);
  assert.equal(trialGroupOverrun(null, under, WF, NOW).isOverrun, false);
});

test("group send with an over-target peer and NO reason is refused before anything moves (DB would reject the insert)", async () => {
  const calls = [];
  const r = await finishTrialWithGroup(async (p) => { calls.push(p); return { success: true }; }, [under, late], under,
    { machineId: 11, fromDepartment: "Trial", toDepartment: "Ready", ...tUnder, overrunNarration: "", trialCertificate: {} }, () => "", (x) => trialTimeOf(x, WF, NOW));
  assert.equal(r.success, false);
  assert.match(r.error, /SZKM2: Trial took longer than the target — write the reason to continue\./);
  assert.equal(calls.length, 0);
});

test("with the reason, every over-target machine is sent with it (DB CHECK satisfied on every hand-over)", async () => {
  const calls = [];
  const r = await finishTrialWithGroup(async (p) => { calls.push(p); return { success: true }; }, [under, late], under,
    { machineId: 11, fromDepartment: "Trial", toDepartment: "Ready", ...tUnder, overrunNarration: "waited for flour", trialCertificate: {} }, () => "", (x) => trialTimeOf(x, WF, NOW));
  assert.equal(r.success, true, r.error);
  assert.deepEqual(calls.map((p) => p.machineId), [11, 12]);
  for (const p of calls) {
    const over = Math.max(0, p.actualDurationMinutes - p.expectedDurationMinutes);
    assert.ok(over === 0 || String(p.overrunNarration || "").trim(), `machine ${p.machineId}: overrun ${over} needs a reason`);
  }
  assert.ok(calls[1].actualDurationMinutes > calls[1].expectedDurationMinutes);
  assert.equal(calls[1].overrunNarration, "waited for flour");
});

test("Trial Certificate popup uses the group overrun for the existing reason box", () => {
  const src = readSrc("src/modules/trial-certificate/TrialCertificateModal.jsx");
  assert.match(src, /const groupOver = trialGroupOverrun\(trialGroup, machine, workflow, nowTick\);/);
  assert.match(src, /const needReason = tcNeedsReason\(\{ isOverrun: isOverrun \|\| groupOver\.isOverrun, editOnly \}\);/);
  assert.match(src, /const reasonBlock = tcConfirmBlock\(\{ isOverrun: isOverrun \|\| groupOver\.isOverrun, editOnly, narration \}\);/);
  assert.match(src, /narration: needReason \? narration\.trim\(\) : ""/);
});
