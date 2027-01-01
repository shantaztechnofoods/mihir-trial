// 2027-01-01 (owner 09:43 + 09:51 IST, migration 119) — the receiving department (Mechanical staff and heads) takes
// its machine off the rack: "Take from rack" opens the same Accept popup; Confirm Acceptance releases + accepts.
// Pure gate, store (local + Supabase RPC, missing-function fallback), handler, and source wiring.
// Browser: tests/e2e/mech-take-from-rack.mjs. Database: tests/db/119_mt_take_from_rack_tests.sql.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
let SB = false; let CLIENT = null;
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: { isSupabaseEnabled: () => SB, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub",
    USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "trial" },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, { namedExports: { getSupabase: () => CLIENT, supabase: null } });

const RT = await import("../src/utils/rackTake.js");
const HS = await import("../src/stores/handoverStore.js");
const { createTakeFromRack } = await import("../src/modules/machine-tracker/takeFromRack.js");

const parked = { id: 22, machineId: 7, status: "pending", releaseRequired: true, releasedAt: null, fromDepartment: "Assembly", toDepartment: "Mechanical" };
const can = (acts) => (m, a) => m === "machines" && acts.includes(a);

test("gate: the receiving department (own department + Accept machine) may take; others may not", () => {
  assert.equal(RT.mayTakeFromRack({ canDo: can(["accept", "finishTransfer"]), departments: ["Mechanical"], handover: parked }), true);
  assert.equal(RT.mayTakeFromRack({ canDo: can(["accept"]), departments: ["Electrical"], handover: parked }), false);
  assert.equal(RT.mayTakeFromRack({ canDo: can(["accept"]), departments: ["Assembly"], handover: parked }), false, "the sender cannot");
  assert.equal(RT.mayTakeFromRack({ canDo: can(["finishTransfer"]), departments: ["Mechanical"], handover: parked }), false, "no Accept machine");
  assert.equal(RT.mayTakeFromRack({ canDo: can(["release"]), departments: [], handover: parked }), false, "release alone: Send off rack only (it could not accept)");
  assert.equal(RT.mayTakeFromRack({ canDo: can(["configDept", "accept"]), departments: ["Electrical"], handover: parked }), false, "configDept outside the department: no take (crate too)");
  assert.equal(RT.mayTakeFromRack({ canDo: can(["configDept", "accept"]), departments: ["Mechanical"], handover: parked }), true);
  assert.equal(RT.mayTakeFromRack({ canDo: can([]), departments: [], isAdmin: true, handover: parked }), true, "admin");
  for (const h of [{ ...parked, releasedAt: "2027-01-01T04:00:00Z" }, { ...parked, status: "accepted" }, { ...parked, releaseRequired: false }, null])
    assert.equal(RT.mayTakeFromRack({ canDo: can(["accept"]), departments: ["Mechanical"], handover: h }), false);
});

test("missing migration is remembered for the tab only (no retry loop)", () => {
  const s = new Map(); const store = { getItem: (k) => s.get(k) ?? null, setItem: (k, v) => s.set(k, v) };
  assert.equal(RT.takeRpcOff(store), false);
  RT.markTakeRpcOff(store);
  assert.equal(RT.takeRpcOff(store), true);
  assert.equal(RT.takeRpcOff(null), false);
});

test("store: local mode stamps the release; Supabase calls mt_take_from_rack; a missing function reports missing", async () => {
  SB = false; mem.clear(); localStorage.setItem("erp_handovers", JSON.stringify([parked]));
  const a = await HS.takeFromRack(22, { releasedBy: "u1" });
  assert.equal(a.success, true); assert.ok(a.handover.releasedAt); assert.equal(a.slotCleared, false);
  SB = true;
  let called = null;
  CLIENT = { rpc: async (fn, args) => { called = { fn, args }; return { data: { id: 22, machine_id: 7, status: "pending", release_required: true, released_at: "2027-01-01T04:13:00Z", released_by: "u1", to_department: "Mechanical" }, error: null }; } };
  const b = await HS.takeFromRack(22, { releasedBy: "u1" });
  assert.deepEqual(called, { fn: "mt_take_from_rack", args: { p_handover_id: 22 } });
  assert.equal(b.success, true); assert.equal(b.slotCleared, true); assert.equal(b.handover.releasedAt, "2027-01-01T04:13:00Z");
  CLIENT = { rpc: async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.mt_take_from_rack(p_handover_id) in the schema cache" } }) };
  const c = await HS.takeFromRack(22, {});
  assert.equal(c.success, false); assert.equal(c.missing, true);
  CLIENT = { rpc: async () => ({ data: null, error: { code: "42501", message: "Only the Mechanical department can take this machine from the rack" } }) };
  const d = await HS.takeFromRack(22, {});
  assert.equal(d.success, false); assert.ok(!d.missing); assert.match(d.error, /Only the Mechanical department/);
  SB = false; CLIENT = null;
});

test("handler: refuses other departments and held machines; Supabase take mirrors the emptied rack unit + same audit event", async () => {
  const audits = []; let hs = [parked]; let ml = [{ id: 7, bomKey: "M-10", serialNo: "SN-7", rackSlot: "M-10-1#2", holdActive: false }];
  const shell = (user, machines = ml) => ({ authCanDo: can(["accept", "finishTransfer"]), currentUser: user, handovers: hs, machineLog: machines, logAudit: (e) => audits.push(e),
    releaseBusyRef: { current: new Set() }, saveFailed: () => {}, setHandovers: (f) => { hs = f(hs); }, setMachineLog: (f) => { ml = f(ml); } });
  const clear = async () => ({ success: true });
  const ele = createTakeFromRack(shell({ id: "e1", role: "dept_staff", departments: ["Electrical"] }), { clearRackSlot: clear });
  assert.match((await ele(22)).error, /Only the Mechanical department/);
  const held = createTakeFromRack(shell({ id: "m1", role: "dept_staff", departments: ["Mechanical"] }, [{ ...ml[0], holdActive: true }]), { clearRackSlot: clear });
  assert.equal((await held(22)).success, false);
  SB = true;
  CLIENT = { rpc: async () => ({ data: { id: 22, machine_id: 7, status: "pending", release_required: true, released_at: "2027-01-01T04:13:00Z", released_by: "m1", to_department: "Mechanical" }, error: null }) };
  const take = createTakeFromRack(shell({ id: "m1", role: "dept_staff", departments: ["Mechanical"] }), { clearRackSlot: async () => { throw new Error("must not run: the DB emptied the slot"); } });
  const r = await take(22);
  assert.equal(r.success, true);
  assert.equal(hs[0].releasedAt, "2027-01-01T04:13:00Z"); assert.equal(hs[0].status, "pending", "accept is separate");
  assert.equal(ml[0].rackSlot, null);
  assert.deepEqual(audits.map((a) => a.type), ["rack_slot_released", "handover_released"]);
  assert.equal(audits[1].details.via, "take_from_rack");
  SB = false; CLIENT = null;
});

test("source: Take from rack opens the SAME Accept popup; release only on Confirm Acceptance; Send off rack unchanged", () => {
  const P = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  const D = readSrc("src/modules/machine-tracker/deptTake.jsx");
  assert.match(P, /\{!faceCanSend && faceHo && \(deptTake\.mayTake\(faceHo\) \? <CrateTakeButton slotId=\{sl\.id\} h=\{faceHo\} machine=\{m\} held=\{holdBlockMsg\(m\)\} disabled=\{!!acceptModal\} onOpen=\{\(x\) => openAcceptModal\(\{ \.\.\.x, takeFromRack: true \}\)\} \/> : myDepartments\.includes\(faceHo\.toDepartment\) \? <div data-rack-head-note/);
  assert.match(P, /if \(handover\.takeFromRack && deptTake\.parked\(handover\)\) return deptTake\.releaseThenAccept\(handover, setAcceptModal\);/);
  assert.ok(P.indexOf("deptTake.parked(handover)") > P.indexOf("const submitAcceptHandover = async"), "the release is inside the Accept confirm");
  assert.ok(P.indexOf("deptTake.parked(handover)") > P.indexOf("if (!sigSvg) {", P.indexOf("const submitAcceptHandover = async")), "after the signature / people / checklist checks");
  assert.match(P, /handover\.takeFromRack \? takeAcceptTitle\(handover, /);
  assert.match(P, /<>Accept into \{handover\.toDepartment\}<\/>/);
  assert.match(D, /return `Take from rack\$\{slot\} and accept into /);
  assert.match(D, /resumingRef\.current = true;\n    try \{ await latest\.current\.submit\(\); \} finally \{ resumingRef\.current = false; \}/, "the same confirm runs again with the released hand-over");
  assert.doesNotMatch(D, /busy: false \} : prev\)\);\n    \/\/ The sheet|\{ \.\.\.prev, busy: false \} : prev\)\);\n    for \(/, "busy is NOT turned off between the release and the accept (Cancel stays disabled)");
  assert.match(P, /if \(!acceptModal \|\| \(acceptModal\.busy && !deptTake\.resuming\(\)\)\) return;/);
  assert.doesNotMatch(D, /[\u{1F300}-\u{1FAFF}]/u, "no emoji");
  assert.match(D, /min-h-\[44px\]/);
  // Production Head / Admin path untouched
  assert.match(P, /const canTakeFromRack = canReleaseFromRack && !!onReleaseHandover;/);
  assert.match(P, /const canSendFromRack = canDo\("machines", "release"\) \|\| isAdminUser;/);
  const H = readSrc("src/modules/machine-tracker/handlers.js");
  assert.match(H, /if \(!authCanDo\("machines", "release"\) && !isAdmin\) return \{ success: false, error: "Only an admin or a production head can transfer a machine off the rack\." \};/);
  const A = readSrc("src/app/App.jsx");
  assert.match(A, /takeFromRack: {6}G\.guard\(\(id\) => `take:\$\{id\}`, handleTakeFromRack\)/);
  assert.match(A, /onTakeFromRack=\{guarded\.takeFromRack\}/);
});

test("owner 11:05: Work to complete shows each job once on the department board (not the ones already on my machine cards)", async () => {
  const { onceLists } = await import("../src/modules/pending-jobs/jobWork.js");
  const j = (id) => ({ id });
  const all = { forMe: [j(1), j(2)], iRaised: [j(2), j(3)], onMine: [j(2), j(4)] };
  assert.deepEqual(onceLists(all, false), all, "other places unchanged");
  assert.deepEqual(onceLists(all, true), { forMe: [j(1)], iRaised: [j(3)], onMine: [] });
  const W = readSrc("src/modules/pending-jobs/WorkToComplete.jsx");
  assert.match(W, /const lists = useMemo\(\(\) => onceLists\(all, once\), \[all, once\]\);/);
  assert.match(W, /TABS\.filter\(\(\[k\]\) => !once \|\| k !== "onMine"\)/);
  assert.match(readSrc("src/modules/machine-tracker/MachinePage.jsx"), /<WorkToComplete once items=\{pendingHandoverItems\}/);
});
