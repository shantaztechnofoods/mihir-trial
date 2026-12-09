// Migration 082 — release from ON HOLD by any active user who can see the
// machine (owner rule 49, 2026-12-09 10:42 IST "HA"). Three parts:
//   1. static checks on supabase/migrations/082_hold_release_any_viewer.sql
//      (the real database behaviour is proven by tests/db/082_hold_release_tests.sql);
//   2. the store call releaseMachineHold() with a mocked Supabase client;
//   3. the real setMachineHold handler in Supabase mode with a mocked store:
//      release → machine_release_hold; fallback to 063 when 082 is not applied;
//      putting ON hold never uses the release RPC.
// Run: node --test --experimental-test-module-mocks tests/holdReleaseRpc082.test.mjs
process.env.TZ = "Asia/Kolkata";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";

const MIG = new URL("../supabase/migrations/", import.meta.url);
const raw = readFileSync(new URL("082_hold_release_any_viewer.sql", MIG), "utf8");
const sql = raw.replace(/--.*$/gm, "");
const fnBody = (() => {
  const a = sql.indexOf("FUNCTION public.machine_release_hold(");
  assert.ok(a >= 0, "machine_release_hold is defined");
  return sql.slice(a, sql.indexOf("$fn$;", a));
})();
const trigBody = (() => {
  const a = sql.indexOf("FUNCTION public.machine_hold_guard()");
  assert.ok(a >= 0, "machine_hold_guard is replaced");
  return sql.slice(a, sql.indexOf("END $$;", a));
})();

// ── 1. migration source ──────────────────────────────────────────────────────
test("082: release RPC is SECURITY DEFINER with a fixed search_path", () => {
  assert.match(fnBody, /SECURITY DEFINER\s+SET search_path = public, pg_temp/);
});

test("082: reason check (3+ letters after trimming spaces, tabs, newlines; max 500), held, finished and Ready checks", () => {
  assert.match(fnBody, /v_why\s+text := regexp_replace\(COALESCE\(p_reason, ''\), '\^\\s\+\|\\s\+\$', '', 'g'\)/);
  assert.match(fnBody, /IF char_length\(v_why\) < 3 THEN/);
  assert.match(fnBody, /IF char_length\(v_why\) > 500 THEN/);
  assert.match(fnBody, /IF NOT v_m\.hold_active THEN\s+RAISE EXCEPTION 'This machine is not on hold'/);
  assert.match(fnBody, /IF v_m\.status = 'completed' OR v_m\.stage = 'Ready' THEN/);
});

test("082: caller must be active and able to SEE the machine (read rule), row locked", () => {
  assert.match(fnBody, /IF v_uid IS NULL OR NOT public\.is_active_user\(\) THEN/);
  assert.match(fnBody, /FROM public\.machine_log WHERE id = p_machine_id FOR UPDATE/);
  assert.match(fnBody, /IF NOT FOUND OR NOT public\.machine_in_scope\(p_machine_id\) THEN/);
});

test("082: only hold_active, hold_reason and one history line change; audit row in the same call", () => {
  const upd = fnBody.match(/UPDATE public\.machine_log\s+SET([\s\S]*?)WHERE id = p_machine_id/);
  assert.ok(upd, "one UPDATE of machine_log");
  const cols = [...upd[1].matchAll(/(\w+)\s*=/g)].map((m) => m[1]).sort();
  assert.deepEqual(cols, ["history", "hold_active", "hold_reason"]);
  assert.match(upd[1], /hold_active = false/);
  assert.match(upd[1], /history\s+= COALESCE\(history, '\[\]'::jsonb\) \|\| jsonb_build_array\(v_entry\)/);
  assert.equal((fnBody.match(/UPDATE public\./g) || []).length, 1, "no other table is updated");
  assert.match(fnBody, /INSERT INTO public\.audit_log[\s\S]*'machine_hold_released'/);
  assert.match(fnBody, /set_config\('erp\.hold_release_rpc', 'on', true\)[\s\S]*UPDATE public\.machine_log[\s\S]*set_config\('erp\.hold_release_rpc', 'off', true\)/);
});

test("082: EXECUTE for authenticated only", () => {
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.machine_release_hold\(bigint, text, text\) FROM PUBLIC, anon;/);
  const grants = [...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.machine_release_hold\([^)]*\) TO ([^;]+);/g)].map((m) => m[1].trim());
  assert.deepEqual(grants, ["authenticated"]);
});

test("082: trigger keeps every 055 check and opens only the RPC release way", () => {
  assert.match(trigBody, /current_setting\('erp\.hold_release_rpc', true\), ''\) = 'on'/);
  assert.match(trigBody, /current_user NOT IN \('anon', 'authenticated', 'authenticator'\)/);
  assert.match(trigBody, /AND OLD\.hold_active AND NOT NEW\.hold_active/);
  assert.match(trigBody, /NEW\.hold_by IS NOT DISTINCT FROM OLD\.hold_by/);
  assert.match(trigBody, /NEW\.hold_at IS NOT DISTINCT FROM OLD\.hold_at/);
  for (const keep of [
    "public.is_service_caller()", "public.has_permission('machines', 'finishTransfer')", "public.has_permission('machines', 'updateStage')",
    "'You do not have permission to put a machine on hold or release it'", "'Write why the machine is being put on hold'",
    "NEW.hold_by := auth.uid();", "NEW.hold_at := now();", "'This machine is already on hold'",
  ]) assert.ok(trigBody.includes(keep), `trigger still has: ${keep}`);
});

test("082: additive — CREATE OR REPLACE only, nothing dropped, no policy touched; rollback is documentation", () => {
  for (const m of sql.matchAll(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/gi)) assert.ok(m[1], "every function is CREATE OR REPLACE");
  assert.doesNotMatch(sql, /\bDROP\b/i);
  assert.doesNotMatch(sql, /\b(CREATE|ALTER)\s+POLICY\b/i);
  assert.doesNotMatch(sql, /\bALTER\s+TABLE\b/i);
  assert.doesNotMatch(sql, /\b(TRUNCATE|DELETE\s+FROM)\b/i);
  assert.doesNotMatch(sql, /machine_append_history/, "063 is not changed");
  assert.ok(existsSync(new URL("082_hold_release_any_viewer_rollback.sql", MIG)));
  assert.match(readFileSync(new URL("082_hold_release_any_viewer_rollback.sql", MIG), "utf8"), /DOCUMENTATION ONLY\. NEVER RUN THIS FILE/);
  assert.equal(readdirSync(MIG).filter((f) => /^082_/.test(f)).length, 2);
  assert.ok(existsSync(new URL("../tests/db/082_hold_release_tests.sql", import.meta.url)), "database role tests exist");
});

// ── 2 + 3 share mocks (Supabase mode switchable) ─────────────────────────────
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
let CLIENT = null;
let SUPA = true;
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => SUPA, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub",
    USE_SUPABASE: true, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "trial",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, { namedExports: { getSupabase: () => CLIENT, probeSupabase: async () => ({ ok: true }) } });
const machinesUrl = new URL("../src/stores/machinesStore.js", import.meta.url).href;
const realMachines = await import(`${machinesUrl}?real`);
const fake = { release: null, append: null };
const calls = { release: [], append: [] };
mock.module(machinesUrl, { namedExports: { ...realMachines,
  releaseMachineHold: async (id, a) => { calls.release.push([id, a]); return fake.release ? fake.release(id, a) : { success: true }; },
  appendMachineHistory: async (id, a) => { calls.append.push([id, a]); return fake.append ? fake.append(id, a) : { success: true, audited: true }; },
} });
const PJ = await import("../src/modules/pending-jobs/pendingJobs.js");
mock.module(new URL("../src/modules/pending-jobs/index.js", import.meta.url).href, { namedExports: { ...PJ } });
mock.module(new URL("../src/modules/whatsapp/index.js", import.meta.url).href, { namedExports: { waAlertTime: () => "" } });
const auditUrl = new URL("../src/auth/auditStore.js", import.meta.url).href;
const realAudit = await import(`${auditUrl}?real`);
const audited = [];
mock.module(auditUrl, { namedExports: { ...realAudit, appendAuditWithUser: (e, o) => { audited.push([e, o]); return e; } } });
const { createMachineTrackerHandlers } = await import("../src/modules/machine-tracker/handlers.js");

const quiet = async (fn) => {
  const r = { i: console.info, w: console.warn, e: console.error, l: console.log };
  console.info = console.warn = console.error = console.log = () => {};
  try { return await fn(); } finally { Object.assign(console, r); }
};

// ── 2. store ─────────────────────────────────────────────────────────────────
function fakeClient(answers) {
  const rpcCalls = [];
  return { rpcCalls, rpc: async (name, args) => { rpcCalls.push({ name, args }); return answers.shift() || { data: null, error: { message: "no answer" } }; } };
}
const APPEND_OPTS = { entries: [{ note: "Released" }], fullHistory: [{ note: "Released" }], updates: { holdActive: false, holdReason: "" }, audit: { type: "machine_hold_released", action: "x" } };
const okAppend = { data: { ok: true, stale: false, audited: true, machine: { id: 7, hold_active: false, history: [] } }, error: null };

test("store: releaseMachineHold calls machine_release_hold with the trimmed reason and date only", async () => {
  realMachines._resetReleaseRpcCache(); SUPA = true;
  CLIENT = fakeClient([{ data: { ok: true, audited: true, machine: { id: 7, bom_key: "M-10", stage: "Mechanical", hold_active: false, history: [{ note: "r" }] } }, error: null }]);
  const r = await quiet(() => realMachines.releaseMachineHold(7, { reason: "  part arrived ", date: "9 Dec 2026", ...APPEND_OPTS }));
  assert.deepEqual(CLIENT.rpcCalls, [{ name: "machine_release_hold", args: { p_machine_id: 7, p_reason: "part arrived", p_date: "9 Dec 2026" } }]);
  assert.equal(r.success, true); assert.equal(r.rpc, true); assert.equal(r.released, true); assert.equal(r.audited, true);
  assert.equal(r.machine.holdActive, false);
  assert.deepEqual(r.machine.history, [{ note: "r" }]);
});

test("store: a database refusal is passed on as the error (no fallback)", async () => {
  realMachines._resetReleaseRpcCache(); SUPA = true;
  CLIENT = fakeClient([{ data: null, error: { code: "42501", message: "Not allowed to release this machine" } }]);
  const r = await quiet(() => realMachines.releaseMachineHold(7, { reason: "part arrived", ...APPEND_OPTS }));
  assert.equal(r.success, false);
  assert.match(r.error, /Not allowed to release/);
  assert.equal(CLIENT.rpcCalls.length, 1);
});

test("store: 082 not applied (function missing) → the 063 release, remembered for the session", async () => {
  realMachines._resetAppendRpcCache(); realMachines._resetReleaseRpcCache(); SUPA = true;
  CLIENT = fakeClient([{ data: null, error: { code: "PGRST202", message: "Could not find the function public.machine_release_hold" } }, okAppend, okAppend]);
  const r1 = await quiet(() => realMachines.releaseMachineHold(7, { reason: "part arrived", ...APPEND_OPTS }));
  const r2 = await quiet(() => realMachines.releaseMachineHold(7, { reason: "part arrived", ...APPEND_OPTS }));
  assert.equal(r1.success, true); assert.equal(r2.success, true);
  assert.deepEqual(CLIENT.rpcCalls.map((c) => c.name), ["machine_release_hold", "machine_append_history", "machine_append_history"]);
  assert.deepEqual(CLIENT.rpcCalls[1].args.p_updates, { hold_active: false, hold_reason: "" });
  assert.deepEqual(CLIENT.rpcCalls[1].args.p_entries, APPEND_OPTS.entries);
  realMachines._resetReleaseRpcCache();
});

test("store: a reason under 3 letters keeps the 063 release (the database would refuse it)", async () => {
  realMachines._resetAppendRpcCache(); realMachines._resetReleaseRpcCache(); SUPA = true;
  CLIENT = fakeClient([okAppend]);
  const r = await quiet(() => realMachines.releaseMachineHold(7, { reason: " ok ", ...APPEND_OPTS }));
  assert.equal(r.success, true);
  assert.deepEqual(CLIENT.rpcCalls.map((c) => c.name), ["machine_append_history"]);
});

test("store: local mode never calls the database (unchanged local path)", async () => {
  realMachines._resetReleaseRpcCache(); SUPA = false;
  CLIENT = fakeClient([]);
  const r = await quiet(() => realMachines.releaseMachineHold(7, { reason: "part arrived", ...APPEND_OPTS }));
  assert.equal(r.success, true);
  assert.equal(CLIENT.rpcCalls.length, 0);
  SUPA = true;
});

// ── 3. handler in Supabase mode ──────────────────────────────────────────────
const PROD = { id: "u-prod", role: "Production", username: "mech", name: "Mech User", departments: ["Mechanical"] };
const HELD = { holdActive: true, holdReason: "Waiting for motor", holdBy: "u-admin", holdAt: "2026-12-09T04:00:00.000Z" };
const machine = (o = {}) => ({ id: 7, bomKey: "M-10", serialNo: "SN-7", stage: "Mechanical", currentDepartment: "Mechanical", status: "active", history: [], ...o });
function mt(over = {}) {
  const state = { audit: [], machineLog: over.machineLog || [] };
  const shell = {
    allUsers: [], attachments: [], authCanDo: () => true, bomDefs: {}, currentUser: PROD,
    flashSaveError: () => {}, handovers: [], items: {}, logAudit: (e) => state.audit.push(e),
    machineLog: [], notSaved: () => {}, pendingHandoverItems: [], rackSlotReservationRef: { current: null }, releaseBusyRef: { current: new Set() },
    rtMach: () => {}, saveFailed: () => {}, sendWhatsApp: () => {}, setAttachments: () => {}, setBomOpenRequest: () => {},
    setChecklistResponses: () => {}, setDeptRatings: () => {}, setHandovers: () => {},
    setMachineLog: (fn) => { state.machineLog = typeof fn === "function" ? fn(state.machineLog) : fn; },
    setPendingHandoverItems: () => {}, settings: {}, stuckRepairDoneRef: { current: new Set() }, transferringRef: { current: new Set() },
    ...over,
  };
  return { h: createMachineTrackerHandlers(shell), state };
}
const reset = () => { calls.release.length = 0; calls.append.length = 0; audited.length = 0; fake.release = null; fake.append = null; SUPA = true; };

test("handler: release goes through releaseMachineHold with reason, date and the 063 fallback options", async () => {
  reset();
  const dbRow = { id: 7, history: [{ note: "Released from ON HOLD by Mech User: motor fitted" }], holdActive: false, holdReason: "", holdBy: "u-admin", holdAt: HELD.holdAt };
  fake.release = async () => ({ success: true, rpc: true, released: true, audited: true, machine: dbRow });
  const { h, state } = mt({ machineLog: [machine(HELD)] });
  const r = await quiet(() => h.handleSetMachineHold({ machineId: 7, hold: false, reason: "  motor fitted " }));
  assert.equal(r.success, true, r.error);
  assert.equal(calls.append.length, 0, "the handler does not call 063 itself");
  assert.equal(calls.release.length, 1);
  const [id, a] = calls.release[0];
  assert.equal(id, 7);
  assert.equal(a.reason, "motor fitted");
  assert.ok(a.date, "display date is sent");
  assert.deepEqual(a.updates, { holdActive: false, holdReason: "" });
  assert.equal(a.entries.length, 1); assert.equal(a.entries[0].kind, "hold_released");
  assert.equal(a.audit.type, "machine_hold_released");
  assert.equal(state.machineLog[0].holdActive, false);
  assert.deepEqual(state.machineLog[0].history, dbRow.history, "screen shows the database row");
  assert.equal(audited.length, 1);
  assert.deepEqual(audited[0][1], { mirror: false }, "database already wrote the audit row");
});

test("handler: database refuses the release → screen rolled back, error shown", async () => {
  reset();
  fake.release = async () => ({ success: false, error: "Machine not found" });
  const { h, state } = mt({ machineLog: [machine(HELD)] });
  const r = await quiet(() => h.handleSetMachineHold({ machineId: 7, hold: false, reason: "motor fitted" }));
  assert.equal(r.success, false);
  assert.equal(r.error, "Machine not found");
  assert.equal(state.machineLog[0].holdActive, true);
  assert.equal(state.machineLog[0].holdReason, "Waiting for motor");
  assert.equal(audited.length, 0);
});

test("handler: putting ON HOLD never uses the release path", async () => {
  reset();
  const { h } = mt({ machineLog: [machine()] });
  const r = await quiet(() => h.handleSetMachineHold({ machineId: 7, hold: true, reason: "waiting part" }));
  assert.equal(r.success, true, r.error);
  assert.equal(calls.release.length, 0);
  assert.equal(calls.append.length, 1);
  assert.deepEqual(calls.append[0][1].updates, { holdActive: true, holdReason: "waiting part" });
});

test("handler: local mode release touches no store call (unchanged)", async () => {
  reset(); SUPA = false;
  const { h, state } = mt({ machineLog: [machine(HELD)] });
  const r = await quiet(() => h.handleSetMachineHold({ machineId: 7, hold: false, reason: "motor fitted" }));
  assert.equal(r.success, true, r.error);
  assert.equal(calls.release.length + calls.append.length, 0);
  assert.equal(state.machineLog[0].holdActive, false);
  SUPA = true;
});
