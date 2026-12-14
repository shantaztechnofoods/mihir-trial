// 2026-12-14 (owner 13:48 / 13:54 / 13:57 IST): machines come as M + R pairs, trialled together, so in
// Trial they are JOINED (a group — a 3rd machine may join later) and ONE Trial Certificate covers them;
// saving it sends every machine of the group to Ready. Pins trialGroupRules.js (pairing logic),
// trialGroupHandlers.js (local mode + the group Ready send), the certificate shape (trialGroupCert.jsx),
// the wiring, and migration 104 (static). The SQL behaviour is proven in
// tests/db/104_mt_trial_group_join_tests.sql (local Postgres, 34 checks; 22+ fail on a 103 build).
// Run:  node --experimental-test-module-mocks --test tests/mtTrialGroup104.test.mjs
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
const { tcJoinedMachines, tcJoinedSerialsText, tcWithGroup } = await import("../src/modules/trial-certificate/trialGroupCert.js");

const T = (id, bomKey, serialNo, extra = {}) => ({ id, bomKey, bomLabel: bomKey, serialNo, stage: "Trial", currentDepartment: "Trial", status: "active", pendingHandoverId: null, trialGroupId: null, ...extra });
const m10 = T(1, "M-10", "SZKM101026159");
const r10 = T(2, "R-10", "SZKR101126159");
const m15 = T(3, "M-15", "SZKM151026160");
const elec = T(4, "R-15", "SZKR151126160", { stage: "Electrical", currentDepartment: "Electrical" });
const sent = T(5, "M-20", "SZKM201026161", { pendingHandoverId: 77 });
const ready = T(6, "R-20", "SZKR201126161", { stage: "Ready", currentDepartment: "Ready", status: "completed" });
const d10 = T(7, "D-10", "SZKD101226159");
const log0 = [m10, r10, m15, elec, sent, ready, d10];

test("serial ending match: the M + R of one set share the ending", () => {
  assert.equal(R.serialEndingMatch("SZKM101026159", "SZKR101126159"), 5);
  assert.equal(R.serialEndingMatch("SZKM101026159", "SZKM151026160"), 0);
  assert.equal(R.serialEndingMatch("", "X"), 0);
});

test("only a machine accepted in Trial may join", () => {
  assert.equal(R.inTrialAccepted(m10), true);
  assert.equal(R.inTrialAccepted(elec), false);
  assert.equal(R.inTrialAccepted(sent), false, "hand-over waiting");
  assert.equal(R.inTrialAccepted(ready), false);
});

test("join candidates: every OTHER Trial machine, matching serial ending first", () => {
  const rows = R.trialJoinCandidates(log0, m10);
  assert.deepEqual(rows.map((r) => r.machine.id), [7, 2, 3], "D-10 and R-10 (both end 26159) first, by serial, then any Trial machine");
  assert.equal(rows[0].suggested, true);
  assert.equal(rows.find((r) => r.machine.id === 3).suggested, false);
  assert.ok(!rows.some((r) => [4, 5, 6].includes(r.machine.id)), "not in Trial / sent / Ready never offered");
  assert.deepEqual(R.trialJoinCandidates(log0, elec), [], "a machine not in Trial offers nothing");
});

test("group of N: a joined machine offers only single machines, never another group; cap 3", () => {
  const g = "g1";
  const log = [{ ...m10, trialGroupId: g }, { ...r10, trialGroupId: g }, m15, d10, { ...T(8, "M-30", "A1"), trialGroupId: "g2" }, { ...T(9, "R-30", "A2"), trialGroupId: "g2" }];
  const ids = R.trialJoinCandidates(log, log[0]).map((r) => r.machine.id);
  assert.deepEqual(ids.sort(), [3, 7], "the 3rd machine may join; members of another group may not");
  const three = [...log.slice(0, 2), { ...d10, trialGroupId: g }, m15];
  assert.deepEqual(R.trialJoinCandidates(three, three[0]), [], `group already has ${R.TRIAL_GROUP_MAX}`);
  assert.equal(R.TRIAL_GROUP_MAX, 3);
  assert.deepEqual(R.trialGroupMembers(three, three[1]).map((x) => x.id), [2, 1, 7], "the machine itself first, then by id");
  assert.deepEqual(R.trialGroupPartners(three, three[0]).map((x) => x.id), [2, 7]);
});

test("who may join: Admin, Super Admin, Finish & Transfer in Trial; not Assembly staff", () => {
  const ft = (m, a) => m === "machines" && a === "finishTransfer";
  assert.equal(R.canJoinTrialGroup({ currentUser: { role: "Admin" }, canDo: () => false }), true);
  assert.equal(R.canJoinTrialGroup({ currentUser: { role: "super_admin" }, canDo: () => false }), true);
  assert.equal(R.canJoinTrialGroup({ currentUser: { role: "dept_staff" }, canDo: ft, myDepartments: ["Trial"] }), true);
  assert.equal(R.canJoinTrialGroup({ currentUser: { role: "dept_staff" }, canDo: ft, myDepartments: ["Assembly"] }), false);
  assert.equal(R.canJoinTrialGroup({ currentUser: { role: "dept_staff" }, canDo: () => false, myDepartments: ["Trial"] }), false);
  assert.equal(R.canJoinTrialGroup({ currentUser: { role: "Production" }, canDo: (m, a) => ft(m, a) || a === "updateStage", unscoped: R.trialGroupUnscoped((m, a) => ft(m, a) || a === "updateStage") }), true);
});

test("certificate shape: same data + { trialGroup: { id, machines[] } }; single machine unchanged", () => {
  const cert = { trialDate: "2026-12-14", trialByName: "Ravi", checkPoints: { a: true } };
  assert.equal(R.groupCertificate(cert, [m10]), cert, "single machine: exactly as before");
  const g = R.groupCertificate(cert, [{ ...m10, trialGroupId: "g1" }, { ...r10, trialGroupId: "g1" }]);
  assert.equal(g.trialDate, "2026-12-14"); assert.equal(g.trialByName, "Ravi"); assert.deepEqual(g.checkPoints, { a: true });
  assert.deepEqual(g.trialGroup, { id: "g1", machines: [
    { id: 1, bomKey: "M-10", bomLabel: "M-10", serialNo: "SZKM101026159" },
    { id: 2, bomKey: "R-10", bomLabel: "R-10", serialNo: "SZKR101126159" }] });
  assert.equal(tcJoinedMachines(g).length, 2);
  assert.equal(tcJoinedSerialsText(g), "M-10 SZKM101026159 + R-10 SZKR101126159");
  assert.equal(tcJoinedSerialsText(cert), "", "single certificate prints no joined line");
  assert.deepEqual(tcWithGroup(cert, [{ ...m10, trialGroupId: "g1" }, { ...r10, trialGroupId: "g1" }]).trialGroup, g.trialGroup, "form preview = saved shape");
});

function shellWith(machineLog, user = { id: "u1", role: "dept_staff", departments: ["Trial"] }) {
  const audit = [];
  let state = machineLog;
  const shell = {
    currentUser: user, machineLog, logAudit: (e) => audit.push(e),
    canDo: (m, a) => m === "machines" && a === "finishTransfer",
    setMachineLog: (fn) => { state = fn(state); },
  };
  return { shell, audit, get: () => state };
}

test("handleJoinTrialGroup (local): both get one group id, audit machine_pair_joined with both serials", async () => {
  const s = shellWith(log0);
  const { handleJoinTrialGroup } = createTrialGroupHandlers(s.shell);
  const r = await handleJoinTrialGroup({ machineId: 1, partnerId: 2 });
  assert.equal(r.success, true);
  const a = s.get().find((x) => x.id === 1), b = s.get().find((x) => x.id === 2);
  assert.ok(a.trialGroupId && a.trialGroupId === b.trialGroupId);
  assert.equal(s.get().filter((x) => x.trialGroupId).length, 2);
  assert.equal(s.audit.length, 1);
  assert.equal(s.audit[0].type, "machine_pair_joined");
  assert.deepEqual(s.audit[0].details.serials, ["SZKM101026159", "SZKR101126159"]);
});

test("handleJoinTrialGroup refusals: not in Trial, same machine, other group, wrong department", async () => {
  const s = shellWith(log0);
  const { handleJoinTrialGroup } = createTrialGroupHandlers(s.shell);
  assert.match((await handleJoinTrialGroup({ machineId: 1, partnerId: 4 })).error, /not waiting in Trial/);
  assert.match((await handleJoinTrialGroup({ machineId: 1, partnerId: 5 })).error, /not waiting in Trial/);
  assert.match((await handleJoinTrialGroup({ machineId: 1, partnerId: 1 })).error, /another machine/);
  const g = [{ ...m10, trialGroupId: "g1" }, { ...r10, trialGroupId: "g1" }, { ...m15, trialGroupId: "g2" }, { ...d10, trialGroupId: "g2" }];
  const s2 = shellWith(g);
  assert.match((await createTrialGroupHandlers(s2.shell).handleJoinTrialGroup({ machineId: 1, partnerId: 3 })).error, /already joined with other machines/);
  const s3 = shellWith(log0, { id: "u2", role: "dept_staff", departments: ["Assembly"] });
  assert.match((await createTrialGroupHandlers(s3.shell).handleJoinTrialGroup({ machineId: 1, partnerId: 2 })).error, /Only Trial/);
  assert.equal(s.audit.length + s2.audit.length + s3.audit.length, 0);
});

test("handleLeaveTrialGroup (local): group of 3 keeps 2; group of 2 dissolves; refused once sent on", async () => {
  const g3 = [{ ...m10, trialGroupId: "g1" }, { ...r10, trialGroupId: "g1" }, { ...d10, trialGroupId: "g1" }];
  const s = shellWith(g3);
  assert.equal((await createTrialGroupHandlers(s.shell).handleLeaveTrialGroup({ machineId: 7 })).success, true);
  assert.deepEqual(s.get().map((x) => x.trialGroupId), ["g1", "g1", null]);
  assert.equal(s.audit[0].type, "machine_pair_unjoined");
  const g2 = [{ ...m10, trialGroupId: "g1" }, { ...r10, trialGroupId: "g1" }];
  const s2 = shellWith(g2);
  assert.equal((await createTrialGroupHandlers(s2.shell).handleLeaveTrialGroup({ machineId: 2 })).success, true);
  assert.deepEqual(s2.get().map((x) => x.trialGroupId), [null, null], "one left on its own: single again");
  const gs = [{ ...m10, trialGroupId: "g1", pendingHandoverId: 9 }, { ...r10, trialGroupId: "g1" }];
  const s3 = shellWith(gs);
  assert.match((await createTrialGroupHandlers(s3.shell).handleLeaveTrialGroup({ machineId: 2 })).error, /no longer/);
});

test("finishTrialWithGroup: single machine = one call, unchanged payload", async () => {
  const calls = [];
  const payload = { machineId: 3, fromDepartment: "Trial", toDepartment: "Ready", trialCertificate: { trialDate: "d" } };
  const r = await finishTrialWithGroup(async (p) => { calls.push(p); return { success: true }; }, log0, m15, payload);
  assert.equal(r.success, true);
  assert.deepEqual(calls, [payload]);
});

test("finishTrialWithGroup: joined pair → ONE certificate on both, BOTH sent to Ready", async () => {
  const log = [{ ...m10, trialGroupId: "g1" }, { ...r10, trialGroupId: "g1" }, m15];
  const calls = [];
  const cert = { trialDate: "2026-12-14", trialByName: "Ravi" };
  const r = await finishTrialWithGroup(async (p) => { calls.push(p); return { success: true, handover: { id: calls.length } }; }, log, log[1],
    { machineId: 2, fromDepartment: "Trial", toDepartment: "Ready", trialCertificate: cert });
  assert.equal(r.success, true); assert.equal(r.group, 2); assert.deepEqual(r.sent, [2, 1]);
  assert.deepEqual(calls.map((c) => c.machineId), [2, 1], "the machine the form was filled on goes first");
  assert.ok(calls.every((c) => c.fromDepartment === "Trial" && c.toDepartment === "Ready"));
  assert.equal(calls[0].trialCertificate, calls[1].trialCertificate, "the SAME certificate object on both");
  assert.deepEqual(calls[0].trialCertificate.trialGroup.machines.map((m) => m.serialNo), ["SZKR101126159", "SZKM101026159"]);
  assert.equal(calls[0].trialCertificate.trialByName, "Ravi");
});

test("finishTrialWithGroup: a problem on any machine stops the send before anything moves", async () => {
  const log = [{ ...m10, trialGroupId: "g1" }, { ...r10, trialGroupId: "g1", holdActive: true }];
  let n = 0;
  const r = await finishTrialWithGroup(async () => { n++; return { success: true }; }, log, log[0], { machineId: 1, trialCertificate: {} });
  assert.equal(r.success, false); assert.match(r.error, /ON HOLD/); assert.equal(n, 0);
  const r2 = await finishTrialWithGroup(async () => { n++; return { success: true }; }, [{ ...m10, trialGroupId: "g1" }, { ...r10, trialGroupId: "g1" }], m10,
    { machineId: 1, trialCertificate: {} }, (x) => (x.id === 2 ? "1 open job" : ""));
  assert.equal(r2.success, false); assert.match(r2.error, /SZKR101126159: 1 open job/); assert.equal(n, 0);
});

test("finishTrialWithGroup: a machine already sent (half-finished send) is skipped; a later failure is reported", async () => {
  const log = [{ ...m10, trialGroupId: "g1" }, { ...r10, trialGroupId: "g1", pendingHandoverId: 50 }];
  const calls = [];
  const r = await finishTrialWithGroup(async (p) => { calls.push(p.machineId); return { success: true }; }, log, log[0], { machineId: 1, trialCertificate: {} });
  assert.equal(r.success, true); assert.deepEqual(calls, [1]);
  const log2 = [{ ...m10, trialGroupId: "g1" }, { ...r10, trialGroupId: "g1" }];
  const r2 = await finishTrialWithGroup(async (p) => (p.machineId === 1 ? { success: true } : { success: false, error: "net down" }), log2, log2[0], { machineId: 1, trialCertificate: {} });
  assert.equal(r2.success, false); assert.equal(r2.partial, true); assert.match(r2.error, /1 of 2 joined machines were sent to Ready.*SZKR101126159.*net down/);
});

test("wiring: MachinePage, App, store, certificate sheets, migration 104", () => {
  const mp = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(mp, /finishTrialWithGroup\(onFinishTransfer, machineLog, machine, \{/);
  assert.match(mp, /<TrialGroupControls machine=\{m\} machineLog=\{machineLog\} api=\{trialGroupApi\} \/>/);
  assert.match(mp, /<TrialGroupControls machine=\{machine\} machineLog=\{machineLog\} api=\{trialGroupApi\} \/>/);
  assert.match(mp, /trialGroup=\{trialGroupMembers\(machineLog, trialCertModal\.machine\)\}/);
  const app = readSrc("src/app/App.jsx");
  assert.match(app, /createTrialGroupHandlers\(shell\)/);
  assert.match(app, /trialGroupApi=\{trialGroupApi\}/);
  const store = readSrc("src/stores/machinesStore.js");
  assert.match(store, /trialGroupId:\s+r\.trial_group_id \|\| null/);
  assert.match(store, /c\.rpc\("join_trial_group"/); assert.match(store, /c\.rpc\("leave_trial_group"/);
  assert.match(readSrc("src/modules/trial-certificate/TrialCertificateSheet.jsx"), /<TcJoinedMachines cert=\{c\} \/>/);
  assert.match(readSrc("src/modules/trial-certificate/SrmCertificateSheet.jsx"), /<TcJoinedMachines cert=\{c\} \/>/);
  assert.match(readSrc("src/modules/trial-certificate/TrialCertificateModal.jsx"), /<TcJoinedBanner members=\{trialGroup\} \/>/);
  const sql = readFileSync(new URL("../supabase/migrations/104_mt_trial_group_join.sql", import.meta.url), "utf8");
  assert.match(sql, /ADD COLUMN IF NOT EXISTS trial_group_id uuid;/);
  assert.match(sql, /FUNCTION public\.join_trial_group\(p_machine_id bigint, p_partner_id bigint\)[\s\S]*SECURITY DEFINER SET search_path = public, pg_temp/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.join_trial_group\(bigint, bigint\) FROM PUBLIC, anon;/);
  assert.match(sql, /'machine_pair_joined'/); assert.match(sql, /'machine_pair_unjoined'/);
  assert.doesNotMatch(sql, /\bDELETE FROM\b|\bTRUNCATE\b|DROP TABLE/i);
});
