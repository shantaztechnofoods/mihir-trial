// 2026-12-21 (owner 2026-12-18 19:08 + 2026-12-21 11:38 IST): "बाद में जाके एक ही मशीन बनते, TM और TR" —
// 1. BOM "Always joins with BOM" (mirrored pair id) → machines of paired BOMs with the same serial join by
//    themselves and show no Join button; 2. "Join machine" lists every unpaired, not-joined Active Builds
//    machine in any department (max 3); 3. the chip names the model ("Joined with TM15 · THEPLA … (serial)").
// A joined group goes to Ready only when every machine is accepted in Trial. Pins utils/bomJoinPair.js,
// machineJoinRules.js, the local-mode handlers, the wiring and migration 115 (static). SQL behaviour:
// tests/db/115_mt_bom_join_pair_tests.sql (local Postgres, 53 checks; 41 fail on a 114 build).
// Run:  node --experimental-test-module-mocks --test tests/mtBomJoin115.test.mjs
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

const P = await import("../src/utils/bomJoinPair.js");
const J = { ...(await import("../src/modules/machine-tracker/machineJoinRules.js")), ...(await import("../src/modules/machine-tracker/machineJoinView.js")) };
const { createMachineJoinHandlers } = await import("../src/modules/machine-tracker/machineJoinHandlers.js");
const { createTrialGroupHandlers, finishTrialWithGroup } = await import("../src/modules/machine-tracker/trialGroupHandlers.js");
const { createBomJoinPairHandlers } = await import("../src/modules/bom/bomJoinPairHandlers.js");
const { serialEndingMatch } = await import("../src/modules/machine-tracker/trialGroupRules.js");

const defs = () => ({
  TM15: { label: "THEPLA MAKING MACHINE", joinPairGroup: "p1" },
  TR15: { label: "THEPLA ROASTING MACHINE", joinPairGroup: "p1" },
  "M-10": { label: "KHAKHRA MAKING" }, "R-10": { label: "KHAKHRA ROASTING" }, "X-1": { label: "DOUGH BALL CUTTER" },
  OLD: { label: "OLD", retiredAt: "2026-01-01" },
});
const M = (id, bomKey, serialNo, dept, extra = {}) => ({ id, bomKey, bomLabel: (defs()[bomKey] || {}).label || bomKey, serialNo, stage: dept, currentDepartment: dept, status: "active", pendingHandoverId: null, trialGroupId: null, ...extra });

test("BOM pairing: mirrored pair id, partner lookup, options, problems, apply", () => {
  const d = defs();
  assert.equal(P.bomJoinPartnerKey(d, "TM15"), "TR15");
  assert.equal(P.bomJoinPartnerKey(d, "TR15"), "TM15");
  assert.equal(P.bomJoinPartnerKey(d, "M-10"), "");
  assert.equal(P.isPairedBom(d, "TR15"), true);
  assert.deepEqual(P.bomJoinPairOptions(d, "TM15"), ["M-10", "R-10", "TR15", "X-1"], "archived and itself left out");
  assert.match(P.bomJoinPairProblem(d, "TM15", "TM15"), /itself/);
  assert.match(P.bomJoinPairProblem(d, "TM15", "OLD"), /archived/);
  assert.equal(P.bomJoinPairProblem(d, "TM15", ""), "");
  const d2 = P.applyBomJoinPair(d, "TM15", "X-1", "p2");
  assert.equal(d2.TM15.joinPairGroup, "p2"); assert.equal(d2["X-1"].joinPairGroup, "p2");
  assert.equal(d2.TR15.joinPairGroup, null, "the old partner is unpaired");
  assert.equal(d.TM15.joinPairGroup, "p1", "input not changed");
  const d3 = P.applyBomJoinPair(d2, "X-1", "", null);
  assert.ok(!d3.TM15.joinPairGroup && !d3["X-1"].joinPairGroup);
  // archived partner is not a partner
  assert.equal(P.bomJoinPartnerKey({ A: { joinPairGroup: "g" }, B: { joinPairGroup: "g", retiredAt: "x" } }, "A"), "");
});

test("joined line says where the partner is now (owner 2026-12-21 13:36)", () => {
  assert.equal(J.joinedWhere(M(1, "TR15", "S", "Electrical")), "in Electrical");
  assert.equal(J.joinedWhere(M(1, "TR15", "S", "Mechanical", { pendingHandoverId: 3 })), "in Mechanical (handing over)");
  assert.equal(J.joinedWhere(M(1, "TR15", "S", "Ready", { status: "completed" })), "in Ready");
  assert.equal(J.joinedWhere(M(1, "TR15", "S", "BOM Issued")), "on the rack");
  assert.equal(J.joinedWhere(M(1, "TR15", "S", "Ready", { status: "completed", dispatch: { gatePassNo: "GP-1" } })), "dispatched");
});

test("merged card rows: one row per join group present in the list, members in issue order (owner 13:42)", () => {
  const { joinedCardRows, memberHidesReadyFinish } = J;
  const list = [M(3, "B", "s3", "Mechanical", { trialGroupId: "g" }), M(2, "X-1", "s2", "Assembly"), M(1, "A", "s1", "Trial", { trialGroupId: "g" }), M(4, "C", "s4", "Trial", { trialGroupId: "h" })];
  const rows = joinedCardRows(list);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0].members.map((m) => m.id), [1, 3], "members in issue order, at the place of the first one listed");
  assert.equal(rows[1].machine.id, 2);
  assert.equal(rows[2].machine.id, 4, "a group with one member in the list stays a normal card");
  assert.equal(memberHidesReadyFinish({ groupId: "g" }, "Ready"), true);
  assert.equal(memberHidesReadyFinish({ groupId: "g" }, "Trial"), false);
  assert.equal(memberHidesReadyFinish(null, "Ready"), false);
  assert.deepEqual(J.mergedGroupOf(list, list[0]), { groupId: "g" });
  assert.equal(J.mergedGroupOf(list, list[3]), null, "alone in the list: a normal card");
  assert.equal(J.mergedGroupOf(list, list[1]), null);
});

test("chip label names the model, not only the serial", () => {
  const tr = M(2, "TR15", "SZTM6000625", "Trial");
  assert.equal(J.machineJoinLabel(M(1, "TM15", "SZTM6000625", "Trial"), defs()), "TM15 · THEPLA MAKING MACHINE (SZTM6000625)");
  assert.equal(J.machineJoinLabel({ ...tr, bomLabel: "" }, defs()), "TR15 · THEPLA ROASTING MACHINE (SZTM6000625)", "falls back to the BOM label");
  assert.equal(J.machineJoinLabel({ id: 9, bomKey: "Q", serialNo: "" }, {}), "Q (#9)");
});

test("paired auto-join plan: same serial + paired BOM, rack machines included, each used once", () => {
  const d = defs();
  const log = [
    M(1, "TM15", "SZTM6000625", "BOM Issued"),            // on the rack at issue
    M(2, "TR15", " sztm6000625", "Assembly"),             // same serial, other case / space
    M(3, "TR15", "SZTM6000999", "Assembly"),              // other serial
    M(4, "TM15", "SZTM6000777", "Mechanical"),
    M(5, "TR15", "SZTM6000777", "Ready", { status: "completed" }),   // Ready: never
    M(6, "M-10", "SZTM6000625", "Trial"),                 // same serial but unpaired BOM
    M(7, "TM15", "SZTM6000888", "Trial", { trialGroupId: "g" }),
    M(8, "TR15", "SZTM6000888", "Trial"),                 // partner already joined elsewhere
    M(9, "X-1", "SZX9", "Trial", { trialGroupId: "g" }),  // 7's real group partner
  ];
  const plan = J.pairedAutoJoinPlan(log, d).map((p) => [p.a.id, p.b.id]);
  assert.deepEqual(plan, [[1, 2]]);
  assert.deepEqual(J.pairedAutoJoinPlan(log, { ...d, TM15: { label: "x" } }), [], "no plan when the BOMs are not paired");
});

test("paired auto-join never joins a machine already sent on from Trial to Ready (watcher #717 re-review)", () => {
  const d = { TM15: { label: "T", joinPairGroup: "p1" }, TR15: { label: "R", joinPairGroup: "p1" } };
  const sent = { id: 1, bomKey: "TM15", serialNo: "SZ55", stage: "Trial", currentDepartment: "Trial", status: "active", pendingHandoverId: 77 };
  const issued = { id: 2, bomKey: "TR15", serialNo: "SZ55", stage: "BOM Issued", status: "active" };
  assert.deepEqual(J.pairedAutoJoinPlan([sent, issued], d), [], "TM15 waiting for Ready must not be joined with the new TR15");
  assert.deepEqual(J.pairedAutoJoinPlan([{ ...sent, pendingHandoverId: null }, issued], d).map((p) => [p.a.id, p.b.id]), [[1, 2]], "accepted in Trial (not sent) still joins");
  assert.match(readFileSync(new URL("../supabase/migrations/115_mt_bom_join_pair.sql", import.meta.url), "utf8"), /IF public\.machine_join_sent_on\(OLD\) THEN RETURN NEW; END IF;/, "the Ready guard skips a machine already sent on");
});

test("join list: unpaired, not-joined Active Builds machines in ANY department; paired / joined / rack / Ready / sent left out", () => {
  const d = defs();
  const me = M(1, "M-10", "SZKM10A", "Trial");
  const log = [
    me,
    M(2, "R-10", "SZKR10A", "Electrical"),
    M(12, "X-1", "SZX9", "Mechanical"),
    M(3, "X-1", "SZX1", "Assembly"),
    M(4, "X-1", "SZX2", "Trial", { pendingHandoverId: 9 }),           // sent on to Ready
    M(5, "TR15", "SZTM6000625", "Trial"),                              // paired BOM
    M(6, "R-10", "SZKR10B", "Trial", { trialGroupId: "g1" }),          // already joined
    M(7, "M-10", "SZKM10C", "Trial", { trialGroupId: "g1" }),
    M(8, "X-1", "SZX3", "BOM Issued"),                                 // rack
    M(9, "X-1", "SZX4", "Ready", { status: "completed" }),
    M(10, "R-10", "SZKR10D", "Mechanical", { pendingHandoverId: 11 }), // being handed over Mechanical → Electrical: still Active Build
  ];
  const ids = J.machineJoinCandidates(log, me, d, { endingMatch: serialEndingMatch }).map((r) => r.machine.id).sort((a, b) => a - b);
  assert.deepEqual(ids, [2, 3, 10, 12]);
  const row = J.machineJoinCandidates(log, me, d).find((r) => r.machine.id === 2);
  assert.equal(row.dept, "Electrical");
  assert.equal(J.canShowJoinMachine(log, M(5, "TR15", "S", "Trial"), d), false, "paired BOM: no Join machine");
  assert.equal(J.canShowJoinMachine(log, M(11, "X-1", "S", "Assembly", { holdActive: true }), d), false, "on hold: no Join");
  assert.equal(J.canShowJoinMachine(log, M(8, "X-1", "S", "BOM Issued"), d), false, "rack: no Join");
  assert.equal(J.canShowJoinMachine(log, M(12, "X-1", "SZX9", "Mechanical"), d), false, "the button stays on the Trial card (compact phone cards); the list covers every department");
  assert.equal(J.canShowJoinMachine(log, M(1, "M-10", "SZKM10A", "Trial", { pendingHandoverId: 4 }), d), false, "sent on from Trial: no Join");
  const cross = [M(31, "M-10", "a", "Mechanical", { trialGroupId: "x" }), M(32, "R-10", "b", "Trial", { trialGroupId: "x" })];
  assert.equal(J.canShowJoinMachine(cross, cross[0], d), false, "joined, but no machine can be joined: no Join (owner 13:42)");
  assert.equal(J.canShowJoinMachine([...cross, M(33, "X-1", "c", "Assembly")], cross[0], d), true, "a joined machine in any department may add a 3rd when one is eligible");
  // group of 3 is full; group of 2 may add one
  const full = [M(1, "M-10", "a", "Trial", { trialGroupId: "g" }), M(2, "R-10", "b", "Mechanical", { trialGroupId: "g" }), M(3, "X-1", "c", "Assembly", { trialGroupId: "g" }), M(4, "X-1", "d", "Assembly")];
  assert.equal(J.canShowJoinMachine(full, full[0], d), false);
  assert.deepEqual(J.machineJoinCandidates(full, full[0], d), []);
  assert.deepEqual(J.machineJoinCandidates([full[0], full[1], full[3]], full[1], d).map((r) => r.machine.id), [4]);
});

test("unjoin rule across departments; never on a paired machine; not after one is sent to Ready", () => {
  const d = defs();
  const a = M(1, "M-10", "a", "Mechanical", { trialGroupId: "g" }), b = M(2, "R-10", "b", "Trial", { trialGroupId: "g" });
  assert.equal(J.canLeaveMachineGroup([a, b], a, d), true);
  assert.equal(J.canLeaveMachineGroup([a, { ...b, pendingHandoverId: 5 }], a, d), false, "b sent on to Ready");
  const p = M(3, "TM15", "s", "Trial", { trialGroupId: "h" }), q = M(4, "TR15", "s", "Assembly", { trialGroupId: "h" });
  assert.equal(J.canLeaveMachineGroup([p, q], p, d), false);
});

test("Trial → Ready of a joined group waits until every machine is accepted in Trial", async () => {
  const d = defs();
  const t = M(1, "TM15", "SZTM6000625", "Trial", { trialGroupId: "g" });
  const m = M(2, "TR15", "SZTM6000625", "Mechanical", { trialGroupId: "g" });
  const msg = J.joinedGroupWaitMessage([t, m], t, d);
  assert.match(msg, /TR15 · THEPLA ROASTING MACHINE \(SZTM6000625\) is still in Mechanical/);
  assert.match(msg, /go to Ready together/);
  assert.match(J.joinedGroupWaitMessage([t, { ...m, pendingHandoverId: 4 }], t, d), /being handed over from Mechanical/);
  assert.equal(J.joinedGroupWaitMessage([t, { ...m, stage: "Trial", currentDepartment: "Trial" }], t, d), "");
  assert.equal(J.joinedGroupWaitMessage([t], M(9, "X-1", "s", "Trial"), d), "", "single machine: unchanged");
  // finishTrialWithGroup (unchanged, the safety net behind the card check) still refuses before anything moves
  const calls = [];
  const r = await finishTrialWithGroup(async (p) => { calls.push(p.machineId); return { success: true }; }, [t, m], t, { machineId: 1, trialCertificate: {} });
  assert.equal(r.success, false); assert.match(r.error, /not waiting in Trial any more/); assert.deepEqual(calls, []);
  // single machine: exactly one call, as before
  const single = M(5, "X-1", "S", "Trial");
  const r2 = await finishTrialWithGroup(async (p) => { calls.push(p.machineId); return { success: true }; }, [single], single, { machineId: 5, trialCertificate: {} });
  assert.equal(r2.success, true); assert.deepEqual(calls, [5]);
});

function shellFor(log0, bomDefs = defs(), user = { id: "u1", role: "Admin", roleKey: "Admin", departments: [] }) {
  let log = log0.map((x) => ({ ...x }));
  const audits = [];
  const shell = {
    currentUser: user, canDo: () => true, bomDefs,
    get machineLog() { return log; },
    setMachineLog: (f) => { log = typeof f === "function" ? f(log) : f; },
    logAudit: (e) => audits.push(e),
  };
  return { shell, get: () => log, audits };
}

test("local mode: Join machine across departments (local write + audit), max 3, paired refused, Unjoin", async () => {
  const s = shellFor([M(1, "M-10", "a", "Mechanical"), M(2, "R-10", "b", "Electrical"), M(3, "X-1", "c", "Assembly"), M(4, "X-1", "d", "Assembly"), M(5, "TR15", "e", "Assembly")]);
  const t0 = createTrialGroupHandlers(s.shell); const trial = { join: t0.handleJoinTrialGroup, leave: t0.handleLeaveTrialGroup };
  let h = createMachineJoinHandlers(s.shell, trial);
  const r = await h.handleJoinMachines({ machineId: 1, partnerId: 2 });
  assert.equal(r.success, true);
  const gid = s.get()[0].trialGroupId; assert.ok(gid); assert.equal(s.get()[1].trialGroupId, gid);
  assert.equal(s.get()[0].currentDepartment, "Mechanical", "department untouched");
  assert.equal(s.audits.at(-1).type, "machine_pair_joined"); assert.equal(s.audits.at(-1).details.anyDepartment, true);
  h = createMachineJoinHandlers(s.shell, trial);
  assert.equal((await h.handleJoinMachines({ machineId: 1, partnerId: 3 })).success, true);
  h = createMachineJoinHandlers(s.shell, trial);
  assert.match((await h.handleJoinMachines({ machineId: 1, partnerId: 4 })).error, /At most 3/);
  assert.match((await h.handleJoinMachines({ machineId: 4, partnerId: 5 })).error, /paired BOM automatically/);
  // Unjoin from a 3-group: only that machine leaves
  assert.equal((await h.handleLeaveMachineGroup({ machineId: 3 })).success, true);
  assert.deepEqual(s.get().map((x) => !!x.trialGroupId), [true, true, false, false, false]);
  h = createMachineJoinHandlers(s.shell, trial);
  assert.equal((await h.handleLeaveMachineGroup({ machineId: 2 })).success, true);
  assert.deepEqual(s.get().map((x) => !!x.trialGroupId), [false, false, false, false, false], "a 2-group dissolves");
  assert.equal(s.audits.filter((a) => a.type === "machine_pair_unjoined").length, 2);
});

test("local mode: both in Trial → the existing Trial join is used (unchanged path)", async () => {
  const s = shellFor([M(1, "M-10", "a", "Trial"), M(2, "R-10", "b", "Trial")]);
  const trial = createTrialGroupHandlers(s.shell);
  let used = 0;
  const h = createMachineJoinHandlers(s.shell, { join: (a) => { used++; return trial.handleJoinTrialGroup(a); }, leave: trial.handleLeaveTrialGroup });
  assert.equal((await h.handleJoinMachines({ machineId: 1, partnerId: 2 })).success, true);
  assert.equal(used, 1);
  assert.match(s.audits.at(-1).action, /^Trial machines joined/);
});

test("local mode: paired auto-join (local write + audit machine_pair_auto_joined); refuses a non-pair", async () => {
  const s = shellFor([M(1, "TM15", "SZTM6000625", "BOM Issued"), M(2, "TR15", "SZTM6000625", "Assembly"), M(3, "M-10", "SZTM6000625", "Assembly")]);
  const h = createMachineJoinHandlers(s.shell, {});
  assert.match((await h.handleAutoJoinPaired({ machineId: 1, partnerId: 3 })).error, /not a paired BOM/);
  const r = await h.handleAutoJoinPaired({ machineId: 2, partnerId: 1 });
  assert.equal(r.success, true);
  assert.ok(s.get()[0].trialGroupId && s.get()[0].trialGroupId === s.get()[1].trialGroupId);
  assert.equal(s.get()[2].trialGroupId, null);
  assert.equal(s.audits.at(-1).type, "machine_pair_auto_joined");
  assert.equal(s.get()[0].stage, "BOM Issued", "stage untouched");
});

test("local mode: BOM pairing handler writes both BOMs (mirrored), dissolves the old pair, audits; permission", async () => {
  let bd = defs();
  const audits = [];
  const sh = { get bomDefs() { return bd; }, setBomDefs: (f) => { bd = typeof f === "function" ? f(bd) : f; }, logAudit: (e) => audits.push(e), canDo: () => true };
  const { handleSetBomJoinPair } = createBomJoinPairHandlers(sh);
  const r = await handleSetBomJoinPair("X-1", "TM15");
  assert.equal(r.success, true);
  assert.equal(P.bomJoinPartnerKey(bd, "X-1"), "TM15"); assert.equal(P.bomJoinPartnerKey(bd, "TM15"), "X-1");
  assert.equal(P.bomJoinPartnerKey(bd, "TR15"), "", "old partner unpaired");
  assert.equal(audits.at(-1).type, "bom_join_pair_updated");
  assert.match((await createBomJoinPairHandlers(sh).handleSetBomJoinPair("X-1", "X-1")).error, /itself/);
  const no = createBomJoinPairHandlers({ ...sh, canDo: () => false, bomDefs: bd, setBomDefs: sh.setBomDefs });
  assert.match((await no.handleSetBomJoinPair("X-1", "")).error, /BOM edit permission/);
  assert.equal((await createBomJoinPairHandlers(sh).handleSetBomJoinPair("X-1", "")).success, true);
  assert.equal(P.bomJoinPartnerKey(bd, "TM15"), "");
});

test("watcher #717: a group of ONE (partner deleted) is not joined — the re-issued partner joins its survivor", async () => {
  const d = defs();
  const survivor = M(1, "TM15", "SZTM7", "Assembly", { trialGroupId: "old" });
  const reissued = M(3, "TR15", "SZTM7", "Assembly");
  assert.equal(J.effGroupOf([survivor, reissued], survivor), "", "alone in its group = not joined");
  assert.equal(J.effGroupOf([survivor, M(2, "TR15", "x", "Assembly", { trialGroupId: "old" })], survivor), "old");
  assert.deepEqual(J.pairedAutoJoinPlan([survivor, reissued], d).map((p) => [p.a.id, p.b.id]), [[1, 3]]);
  const s = shellFor([survivor, reissued]);
  const r = await createMachineJoinHandlers(s.shell, {}).handleAutoJoinPaired({ machineId: 1, partnerId: 3 });
  assert.equal(r.success, true);
  assert.ok(s.get()[0].trialGroupId && s.get()[0].trialGroupId !== "old" && s.get()[0].trialGroupId === s.get()[1].trialGroupId);
  // Join machine: a lone machine joins like an unjoined one
  const s2 = shellFor([M(5, "X-1", "a", "Trial", { trialGroupId: "lone" }), M(6, "R-10", "b", "Trial")]);
  let used = 0;
  const h2 = createMachineJoinHandlers(s2.shell, { join: () => { used++; return { success: true }; }, leave: () => ({ success: true }) });
  assert.equal((await h2.handleJoinMachines({ machineId: 6, partnerId: 5 })).success, true);
  assert.equal(used, 0, "a lone old group id goes through join_machine_group, not the Trial join");
  assert.ok(s2.get()[0].trialGroupId && s2.get()[0].trialGroupId === s2.get()[1].trialGroupId && s2.get()[0].trialGroupId !== "lone");
  assert.equal(J.machineJoinCandidates([M(7, "M-10", "c", "Trial"), M(5, "X-1", "a", "Assembly", { trialGroupId: "lone" })], M(7, "M-10", "c", "Trial"), d).map((x) => x.machine.id).join(), "5", "a lone machine is listed in Join machine");
});

test("watcher #717: Unjoin checks the pairing BEFORE the Trial unjoin; missing migration says 'needs a database update'", async () => {
  const s = shellFor([M(1, "TM15", "S", "Trial", { trialGroupId: "g" }), M(2, "TR15", "S", "Trial", { trialGroupId: "g" })]);
  let left = 0;
  const h = createMachineJoinHandlers(s.shell, { join: () => ({ success: true }), leave: () => { left++; return { success: true }; } });
  const r = await h.handleLeaveMachineGroup({ machineId: 1 });
  assert.equal(r.success, false); assert.match(r.error, /Always joins with BOM/); assert.equal(left, 0);
  const st = await import("../src/stores/machineJoinStore.js");
  assert.equal(st.needsDbUpdate({ code: "PGRST202", message: "Could not find the function public.join_machine_group(p_machine_id, p_partner_id) in the schema cache" }), true);
  assert.equal(st.needsDbUpdate({ code: "55000", message: "These machines are already joined" }), false);
  assert.equal(st.DB_UPDATE_TEXT, "This needs a database update. Ask the admin.");
  assert.deepEqual(await st.fetchTrialGroupMembers(1), { success: true, local: true, rows: [] }, "local mode: nothing to read");
  const C = await import("../src/modules/machine-tracker/groupMembersCache.js");
  const log = [M(1, "X-1", "a", "Trial", { trialGroupId: "g" })];
  assert.equal(C.withGroupMembers(log, log[0]), log, "local mode: the list is complete");
  assert.equal(C.hasFreshGroup(log[0]), true);
});

test("wiring: App, BOM edit + create, MachinePage wait, controls, store, migration 115", () => {
  const app = readSrc("src/app/App.jsx");
  assert.match(app, /createMachineJoinHandlers\(shell, \{ join: handleJoinTrialGroup, leave: handleLeaveTrialGroup \}\)/);
  assert.match(app, /onJoinAny: handleJoinMachines, onLeaveAny: handleLeaveMachineGroup, bomDefs/);
  assert.match(app, /<PairedAutoJoin machineLog=\{machineLog\} bomDefs=\{bomDefs\} onAutoJoin=\{handleAutoJoinPaired\}/);
  assert.match(app, /onSetJoinPair: guarded\.setBomJoinPair/);
  assert.match(readSrc("src/modules/bom/BomTrialReport.jsx"), /<BomJoinPairStep bomKey=\{bomKey\}/);
  assert.match(readSrc("src/modules/bom/BOMDrawer.jsx"), /onSetJoinPair=\{onSetJoinPair\}/);
  const ow = readSrc("src/modules/outward/OutwardPage.jsx");
  assert.match(ow, /<BomJoinPairSelect bomKey=/); assert.match(ow, /onSetJoinPair\(bomKey, createJoinPair, \{ afterCreate: true \}\)/);
  const mp = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.ok(mp.split("\n").length <= 5800, "MachinePage.jsx stays under its 5800-line cap");
  const tgc = readSrc("src/modules/machine-tracker/TrialGroupControls.jsx");
  assert.match(tgc, /if \(paired\) return badge;/, "paired machine: no Join / Unjoin");
  assert.match(tgc, /<span className="font-black">Joined with: <\/span><span className="font-bold">\{machineJoinLabel\(x, bomDefs\)\}<\/span>/);
  assert.match(tgc, /— now \{joinedWhere\(x\)\}/);
  assert.match(tgc, /data-trial-joined-partner=\{x\.id\} onClick=\{\(\) => go\(x\)\}/);
  assert.match(mp, /\}\} \/>\)\.reduce\(joinedCardReducer\(tabList\.slice\(0, cardRows\.shown\)\), \[\]\)\.map\(joinedCardElement\(\{ bomDefs, canFinish: canFinishTransfer\(canDo\) && !!onFinishTransfer, onFinishReady: openFinishModal \}\)\)(\}|\.reduce\(\(acc, el, _i, all\) => \(_i === all\.length - 1 \? \(deptGroupOn \? withDeptHeadings\(all, tabList\.slice\(0, cardRows\.shown\))/);   // 2026-12-23 (owner 18:22, MT audit fix 13): the joined cards may be followed only by the department headings pass
  assert.match(mp, /const member = mergedGroupOf\(tabList\.slice\(0, cardRows\.shown\), machine\);/);
  assert.match(mp, /!memberHidesReadyFinish\(member, nextDepartment\(machine\.currentDepartment \|\| machine\.stage\)\)/);
  assert.match(mp, /<MyWorkPanel renderJoined=\{\(jm\) => <TrialGroupBadge machine=\{jm\}/);
  assert.match(tgc, /min-h-\[44px\]/);
  assert.match(readSrc("src/stores/bomsStore.js"), /joinPairGroup:\s+typeof r\.join_pair_group === "string"/);
  const st = readSrc("src/stores/machineJoinStore.js");
  for (const fn of ["bom_set_join_pair", "join_machine_group", "leave_machine_group", "auto_join_paired_machine"]) assert.match(st, new RegExp(`"${fn}"`));
  assert.match(st, /if \(!isSupabaseEnabled\(\)\) return \{ success: true, local: true \};/);
  const sql = readFileSync(new URL("../supabase/migrations/115_mt_bom_join_pair.sql", import.meta.url), "utf8");
  assert.match(sql, /ADD COLUMN IF NOT EXISTS join_pair_group text;/);
  for (const sig of ["bom_set_join_pair\\(text, text\\)", "auto_join_paired_machine\\(bigint\\)", "join_machine_group\\(bigint, bigint\\)", "leave_machine_group\\(bigint\\)"]) {
    assert.match(sql, new RegExp(`REVOKE ALL ON FUNCTION public\\.${sig} FROM PUBLIC, anon;`));
    assert.match(sql, new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${sig} TO authenticated;`));
  }
  assert.equal((sql.match(/SECURITY DEFINER SET search_path = public, pg_temp/g) || []).length, 9);
  assert.doesNotMatch(sql, /\bDELETE FROM\b|\bTRUNCATE\b|DROP TABLE|DROP COLUMN|CREATE POLICY|ALTER POLICY|DROP POLICY/i);
  assert.doesNotMatch(sql, /FUNCTION public\.(join_trial_group|leave_trial_group)\(/, "104 / 109 functions not replaced");
  // watcher #717: the DB refuses Trial → Ready of one member while a partner is not in Trial; scoped users read the group
  assert.match(sql, /CREATE TRIGGER joined_group_ready_guard BEFORE INSERT ON public\.handover_events/);
  assert.match(sql, /CREATE TRIGGER joined_group_ready_guard BEFORE UPDATE OF stage, status ON public\.machine_log/);
  assert.match(sql, /FUNCTION public\.trial_group_members\(p_machine_id bigint\)[\s\S]*SECURITY DEFINER SET search_path = public, pg_temp[\s\S]*machine_in_scope\(p_machine_id\)/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.trial_group_members\(bigint\) TO authenticated;/);
  assert.match(mp, /if \(!hasFreshGroup\(machine\)\) \{ ensureGroupMembers\(machine\)\.then\(\(\) => openFinishModal\(machine\)\); return; \}/);
  assert.match(mp, /joinedGroupWaitMessage\(withGroupMembers\(machineLog, machine\), machine, bomDefs\)/);
  assert.match(tgc, /const log = useGroupMembers\(machineLog, machine\);/);
});
