// 2026-12-15 (daily sweep, #617 joined Trial machines M + R; owner approval 2026-12-15 15:54):
// Finish & Transfer on a joined group sent M to Ready, R failed (network), and Ready ACCEPTED M
// before Finish was pressed again. Before the fix: the retry said "M ... is not waiting in Trial
// any more" for ever, and Unjoin was refused even for Admin — R was stuck in Trial.
// Pins: a retry sends only the machines still waiting in Trial (trialGroupSentToReady skips the
// rest); Admin / Super Admin may Unjoin a machine of a partly sent group (only that machine leaves);
// a Trial user, or a partner moved anywhere but Ready, is still refused exactly as before.
// DB side: migration 109 (tests/db/109_mt_trial_group_leave_partly_sent_tests.sql, local Postgres).
// Run:  node --experimental-test-module-mocks --test tests/mtTrialGroupPartialFinish.test.mjs
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readSrc } from "./helpers/source.mjs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: { isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "x", SUPABASE_ANON_KEY: "x", USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "t", APP_ENV: "test" },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: false }) },
});

const R = await import("../src/modules/machine-tracker/trialGroupRules.js");
const { createTrialGroupHandlers, finishTrialWithGroup } = await import("../src/modules/machine-tracker/trialGroupHandlers.js");

const T = (id, bomKey, serialNo, extra = {}) => ({ id, bomKey, bomLabel: bomKey, serialNo, stage: "Trial", currentDepartment: "Trial", status: "active", pendingHandoverId: null, trialGroupId: "g1", ...extra });
const READY = { stage: "Ready", currentDepartment: "Ready", status: "completed", pendingHandoverId: null };
const mReady = T(1, "M-10", "SZKM101026159", READY);          // sent + accepted by Ready
const rStuck = T(2, "R-10", "SZKR101126159");                 // still accepted in Trial
const ADMIN = { id: "a1", role: "Admin" };
const SA = { id: "s1", role: "super_admin" };
const TRIAL_USER = { id: "u1", role: "dept_staff", departments: ["Trial"] };

function shellWith(machineLog, user) {
  const audit = [];
  let state = machineLog;
  const shell = { currentUser: user, machineLog, logAudit: (e) => audit.push(e), canDo: (m, a) => m === "machines" && a === "finishTransfer", setMachineLog: (fn) => { state = fn(state); } };
  return { shell, audit, get: () => state };
}

test("retry of Finish after Ready accepted the partner: only the machine still in Trial is sent, same group certificate", async () => {
  const log = [mReady, rStuck];
  const calls = [];
  const r = await finishTrialWithGroup(async (p) => { calls.push(p); return { success: true }; }, log, rStuck,
    { machineId: 2, fromDepartment: "Trial", toDepartment: "Ready", trialCertificate: { trialByName: "Ravi" } });
  assert.equal(r.success, true, r.error);
  assert.deepEqual(calls.map((c) => c.machineId), [2]);
  assert.deepEqual(r.sent, [2]);
  assert.deepEqual(calls[0].trialCertificate.trialGroup.machines.map((m) => m.serialNo), ["SZKR101126159", "SZKM101026159"], "the certificate still lists both machines");
});

test("retry still skips a partner whose Ready hand-over is waiting (unchanged), and still stops for a partner moved elsewhere", async () => {
  const waiting = T(1, "M-10", "SZKM101026159", { pendingHandoverId: 50 });
  const calls = [];
  const r = await finishTrialWithGroup(async (p) => { calls.push(p.machineId); return { success: true }; }, [waiting, rStuck], rStuck, { machineId: 2, trialCertificate: {} });
  assert.equal(r.success, true); assert.deepEqual(calls, [2]);
  const elec = T(1, "M-10", "SZKM101026159", { stage: "Electrical", currentDepartment: "Electrical" });
  let n = 0;
  const r2 = await finishTrialWithGroup(async () => { n++; return { success: true }; }, [elec, rStuck], rStuck, { machineId: 2, trialCertificate: {} });
  assert.equal(r2.success, false); assert.match(r2.error, /not waiting in Trial any more/); assert.equal(n, 0);
});

test("rules: trialGroupSentToReady / canLeavePartlySentTrialGroup", () => {
  assert.equal(R.trialGroupSentToReady(mReady), true);
  assert.equal(R.trialGroupSentToReady(T(1, "M", "x", { pendingHandoverId: 9 })), true);
  assert.equal(R.trialGroupSentToReady(rStuck), false);
  assert.equal(R.trialGroupSentToReady(T(1, "M", "x", { stage: "Electrical", currentDepartment: "Electrical" })), false);
  const log = [mReady, rStuck];
  assert.equal(R.canLeaveTrialGroup(log, rStuck), false, "the normal rule is unchanged");
  assert.equal(R.canLeavePartlySentTrialGroup(log, rStuck, ADMIN), true);
  assert.equal(R.canLeavePartlySentTrialGroup(log, rStuck, SA), true);
  assert.equal(R.canLeavePartlySentTrialGroup(log, rStuck, TRIAL_USER), false);
  assert.equal(R.canLeavePartlySentTrialGroup(log, mReady, ADMIN), false, "the machine already sent cannot leave");
  assert.equal(R.canLeavePartlySentTrialGroup([T(1, "M", "x"), rStuck], rStuck, ADMIN), false, "nothing sent: normal Unjoin applies");
});

test("Unjoin (local): Admin can unjoin the stuck machine; only it leaves; Trial user still refused", async () => {
  const s = shellWith([mReady, rStuck], ADMIN);
  const r = await createTrialGroupHandlers(s.shell).handleLeaveTrialGroup({ machineId: 2 });
  assert.equal(r.success, true, r.error);
  assert.deepEqual(s.get().map((x) => x.trialGroupId), ["g1", null], "the Ready machine keeps its group (same as the database)");
  assert.equal(s.audit[0].type, "machine_pair_unjoined");
  const s2 = shellWith([mReady, rStuck], TRIAL_USER);
  assert.match((await createTrialGroupHandlers(s2.shell).handleLeaveTrialGroup({ machineId: 2 })).error, /no longer/);
  // A normal group of 2 (nothing sent) still dissolves exactly as before.
  const s3 = shellWith([T(1, "M-10", "a"), T(2, "R-10", "b")], ADMIN);
  assert.equal((await createTrialGroupHandlers(s3.shell).handleLeaveTrialGroup({ machineId: 2 })).success, true);
  assert.deepEqual(s3.get().map((x) => x.trialGroupId), [null, null]);
});

test("wiring: Unjoin button uses the partly-sent rule; migration 109 replaces leave_trial_group only", () => {
  assert.match(readSrc("src/modules/machine-tracker/TrialGroupControls.jsx"), /canLeaveTrialGroup\(machineLog, machine\) \|\| canLeavePartlySentTrialGroup\(machineLog, machine, api\.currentUser\)/);
  const sql = readFileSync(new URL("../supabase/migrations/109_mt_trial_group_leave_partly_sent.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.leave_trial_group\(p_machine_id bigint\)[\s\S]*SECURITY DEFINER SET search_path = public, pg_temp/);
  assert.match(sql, /v_user\.role_key IN \('super_admin', 'Admin'\)/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.leave_trial_group\(bigint\) FROM PUBLIC, anon;/);
  assert.doesNotMatch(sql, /\bDELETE FROM\b|\bTRUNCATE\b|\bDROP (TABLE|FUNCTION|COLUMN|POLICY)\b|\bALTER TABLE\b|\b(CREATE|ALTER) POLICY\b/i);
});
