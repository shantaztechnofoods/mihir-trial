// 2027-01-01 (owner 16:08 IST, part 2 of the fast buttons; migration 125) — ONE server call for Accept and for
// Finish & Transfer ("सर्वर पर 6 से 10 बार की जगह एक ही बार सेव होगा"). These tests prove, with a fake Supabase
// client that counts every request:
//   • a first Finish & Transfer / Accept makes exactly ONE request (the rpc) when migration 125 is applied;
//   • the rows sent are the stores' own row shapes (same columns as the old path);
//   • function missing (PGRST202 / 42883) → the handler falls back to today's request-by-request path, and the
//     "missing" answer is remembered (the next press goes straight to the old path);
//   • refused follow-up rows keep today's "tap to retry" / red "not saved" messages; busy / stale / not-pending
//     answers keep today's texts; a refused accept puts the optimistic card back.
// The SQL side (permissions, parity with the direct path, Production Head rules of 124) is
// tests/db/125_mt_one_save_rpc_tests.sql on local Postgres.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";
import { readFileSync } from "node:fs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
// Long screen timers (e.g. the 2-minute stuck-repair release after a half-saved accept) must not keep the test process alive.
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...rest) => { const t = realSetTimeout(fn, ms, ...rest); if (ms >= 60000 && t && typeof t.unref === "function") t.unref(); return t; };
globalThis.window = globalThis.window || { localStorage: globalThis.localStorage };

// ── A fake Supabase client: rpc answers are scripted, every request is recorded ──
const calls = [];
let rpcAnswer = () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.x" } });
let fromAnswer = () => ({ data: null, error: { code: "XX000", message: "offline in test" } });
function chain(table) {
  const rec = { table, ops: [] }; calls.push({ kind: "from", table, rec });
  const p = new Proxy(function () {}, {
    get(_t, k) {
      if (k === "then") { const r = fromAnswer(rec); return (res, rej) => Promise.resolve(r).then(res, rej); }
      return (...args) => { rec.ops.push([k, args]); return p; };
    },
  });
  return p;
}
const fakeClient = {
  rpc: async (name, args) => { calls.push({ kind: "rpc", name, args }); return rpcAnswer(name, args); },
  from: (t) => chain(t),
  auth: { getUser: async () => ({ data: { user: null } }), getSession: async () => ({ data: { session: null } }) },
  channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: () => {},
};
let supaOn = true;
let clientOn = true;
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: { isSupabaseEnabled: () => supaOn, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub",
    USE_SUPABASE: true, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "trial" },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, { namedExports: { getSupabase: () => (clientOn ? fakeClient : null), probeSupabase: async () => ({ ok: true }) } });
const PJ = await import("../src/modules/pending-jobs/pendingJobs.js");
mock.module(new URL("../src/modules/pending-jobs/index.js", import.meta.url).href, { namedExports: { ...PJ } });
mock.module(new URL("../src/modules/whatsapp/index.js", import.meta.url).href, { namedExports: { waAlertTime: () => "" } });

const O = await import("../src/modules/machine-tracker/oneSave.js");
const { createMachineTrackerHandlers } = await import("../src/modules/machine-tracker/handlers.js");
const F = await import("../src/modules/machine-tracker/fastSave.js");

const quiet = async (fn) => { if (process.env.LOUD) return fn();
  const r = { i: console.info, w: console.warn, e: console.error, l: console.log };
  console.info = console.warn = console.error = console.log = () => {};
  try { return await fn(); } finally { Object.assign(console, { info: r.i, warn: r.w, error: r.e, log: r.l }); }
};
const SIG = "<svg xmlns='http://www.w3.org/2000/svg'><path d='M0 0L9 9'/></svg>";
const reset = () => { calls.length = 0; O._resetOneSaveCache(); F.mtSigIdCache.remember("u-elec", 5); F.mtSigIdCache.remember("u-mech", 6); };

function statefulShell({ handovers, machineLog, user, over = {} }) {
  const st = { handovers, machineLog, items: [], checklists: [], ratings: [], audit: [], flashes: [], failed: [] };
  const upd = (key) => (fn) => { st[key] = typeof fn === "function" ? fn(st[key]) : fn; };
  const shell = {
    allUsers: [], attachments: [], authCanDo: () => true, bomDefs: {}, currentUser: user,
    flashSaveError: (t, m) => st.flashes.push([t, m]), handovers, items: {}, logAudit: (e) => st.audit.push(e), machineLog, notSaved: () => {}, pendingHandoverItems: [],
    rackSlotReservationRef: { current: null }, releaseBusyRef: { current: new Set() }, rtMach: () => {}, saveFailed: (w, e) => st.failed.push([w, e]), sendWhatsApp: () => {},
    setAttachments: () => {}, setBomOpenRequest: () => {}, setChecklistResponses: upd("checklists"), setDeptRatings: upd("ratings"),
    setHandovers: upd("handovers"), setMachineLog: upd("machineLog"), setPendingHandoverItems: upd("items"),
    settings: {}, stuckRepairDoneRef: { current: new Set() }, transferringRef: { current: new Set() }, inFlightRef: { current: null },
    ...over,
  };
  return { h: createMachineTrackerHandlers(shell), st, shell };
}
const MECH = { id: "u-mech", role: "Production", username: "mech", fullName: "Mech Man" };
const ELEC = { id: "u-elec", role: "Production", username: "elec", fullName: "Elec Head" };
const machine = (o = {}) => ({ id: 7, bomKey: "M-10", serialNo: "SN-7", stage: "Mechanical", currentDepartment: "Mechanical", status: "active", history: [], pendingHandoverId: null, ...o });
const handover = (o = {}) => ({ id: 11, machineId: 7, bomKey: "M-10", serialNo: "SN-7", status: "pending", fromDepartment: "Mechanical", toDepartment: "Electrical", sentBy: "u-mech", sentAt: new Date().toISOString(), acceptTimeoutMinutes: 120, ...o });
const finishArgs = (o = {}) => ({ machineId: 7, fromDepartment: "Mechanical", toDepartment: "Electrical", expectedDurationMinutes: 60, actualDurationMinutes: 50,
  overrunNarration: "", workedBy: ["u-mech"], mainEmployeeId: "u-mech", mainEmployeeSignatureSvg: SIG, sendKey: "k-" + Math.random(),
  owedItems: [{ description: "Motor on order", itemCode: "MOT-1", qty: 1 }], ...o });
const hRow = (o = {}) => ({ id: 901, machine_id: 7, bom_key: "M-10", serial_no: "SN-7", from_department: "Mechanical", to_department: "Electrical", sent_by: "u-mech", status: "pending", sent_at: new Date().toISOString(), accept_timeout_minutes: 120, ...o });
const jobRow = (o = {}) => ({ id: 77, machine_id: 7, raised_in_handover_id: 901, kind: "owed", description: "Motor on order", status: "open", ...o });

// ── Finish & Transfer ────────────────────────────────────────────────────────
test("finish: migration 125 applied → ONE request (the rpc) for the whole send; rows in the stores' own shapes", async () => {
  reset();
  rpcAnswer = (name) => (name === O.FINISH_RPC ? { data: { ok: true, handover: hRow(), machine: null, signature_id: 6, audits: [true], checklist: null, jobs: [{ ok: true, row: jobRow(), audit_ok: true }] }, error: null } : { error: { code: "PGRST202" } });
  const { h, st } = statefulShell({ handovers: [], machineLog: [machine()], user: MECH });
  let started = 0;
  const r = await quiet(() => h.handleFinishTransfer(finishArgs({ onStarted: () => { started += 1; } })));
  assert.equal(r.success, true, r.error);
  assert.equal(started, 1, "the sheet closes once");
  assert.deepEqual(calls.map((c) => c.kind + ":" + (c.name || c.table)), ["rpc:mt_finish_transfer_v1"], "exactly one server request");
  const p = calls[0].args.p;
  assert.equal(p.machine_id, 7); assert.equal(p.from_department, "Mechanical"); assert.equal(p.expected_stage, "Mechanical");
  assert.equal(p.handover.machine_id, 7); assert.equal(p.handover.sent_by, "u-mech"); assert.equal(p.handover.to_department, "Electrical"); assert.equal(p.handover.status, "pending");
  assert.equal(p.signature_svg, SIG, "the Main Employee is the caller → the stored signature is refreshed in the same call");
  assert.equal(p.history_entry.note, "Finished Mechanical → Electrical (awaiting accept)");
  assert.equal(p.audits[0].type, "handover_sent");
  assert.equal(p.jobs.length, 1); assert.equal(p.jobs[0].row.kind, "owed"); assert.equal(p.jobs[0].row.assigned_department, "Mechanical"); assert.equal(p.jobs[0].audit.type, "pending_item_raised");
  const m = st.machineLog.find((x) => x.id === 7);
  assert.equal(m.pendingHandoverId, 901); assert.equal(m.history.length, 1);
  assert.equal(st.handovers[0].id, 901);
  assert.equal(st.items[0].id, 77);
  assert.equal(st.audit.length, 0, "audit rows written by the database are not inserted a second time (local copy only)");
});

test("finish: function missing → today's request-by-request path runs, and the answer is remembered", async () => {
  reset();
  rpcAnswer = () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.mt_finish_transfer_v1(p) in the schema cache" } });
  fromAnswer = () => ({ data: null, error: { code: "XX000", message: "offline in test" } });
  const { h } = statefulShell({ handovers: [], machineLog: [machine()], user: MECH });
  const r = await quiet(() => h.handleFinishTransfer(finishArgs()));
  assert.equal(calls[0].kind, "rpc", "the one call is tried first");
  assert.ok(calls.slice(1).some((c) => c.kind === "from" && c.table === "handover_events"), "then the old path writes handover_events itself");
  assert.equal(r.success, false, "the fake old path is offline, so it fails the old way");
  assert.equal(O.oneSaveReady("finish"), false, "missing is remembered for the session");
  calls.length = 0;
  const { h: h2 } = statefulShell({ handovers: [], machineLog: [machine()], user: MECH });
  await quiet(() => h2.handleFinishTransfer(finishArgs()));
  assert.ok(!calls.some((c) => c.kind === "rpc" && c.name === O.FINISH_RPC), "the next press goes straight to the old path");
});

test("finish: busy / stale / duplicate answers keep today's messages; nothing is left marked busy", async () => {
  for (const [ans, re] of [
    [{ data: { ok: false, code: "busy" }, error: null }, /Another operator just moved this machine/],
    [{ data: { ok: false, code: "stale", stage: "Electrical" }, error: null }, /now in Electrical — please refresh/],
    [{ data: null, error: { code: "23505", message: "duplicate key value violates unique constraint \"handover_events_one_pending\"" } }, /just sent from another phone/],
    [{ data: null, error: { code: "23514", message: "new row violates check constraint \"handover_narration_when_over\"" } }, /Narration required/],
  ]) {
    reset(); rpcAnswer = () => ans;
    const { h, shell } = statefulShell({ handovers: [], machineLog: [machine()], user: MECH });
    const r = await quiet(() => h.handleFinishTransfer(finishArgs()));
    assert.equal(r.success, false); assert.match(r.error, re);
    assert.equal(calls.length, 1, "one request, no fallback after a definite database answer");
    assert.equal(shell.transferringRef.current.has(7), false);
  }
});

test("finish: a follow-up row the database refused → Sent, with the same tap-to-retry task", async () => {
  reset();
  rpcAnswer = () => ({ data: { ok: true, handover: hRow(), audits: [true], checklist: null, jobs: [{ ok: false, error: "new row violates row-level security policy", code: "42501" }] }, error: null });
  const { h, st } = statefulShell({ handovers: [], machineLog: [machine()], user: MECH });
  const r = await quiet(() => h.handleFinishTransfer(finishArgs()));
  assert.equal(r.success, true);
  assert.equal(r.failedSaves.length, 1); assert.equal(r.failedSaves[0].kind, "job"); assert.equal(r.failedSaves[0].label, "Motor on order");
  assert.equal(typeof r.retryFailedSaves, "function");
  assert.deepEqual(st.failed.map((f) => f[0]), ["Pending item"]);
});

test("finish: a retry of an attempted send does NOT use the one call (the old adopt-first path handles it)", async () => {
  reset();
  rpcAnswer = () => ({ data: null, error: { message: "Failed to fetch" } });   // ambiguous: answer lost
  fromAnswer = () => ({ data: null, error: { code: "XX000", message: "offline in test" } });
  const { h } = statefulShell({ handovers: [], machineLog: [machine()], user: MECH });
  const args = finishArgs();
  const r1 = await quiet(() => h.handleFinishTransfer(args));
  assert.equal(r1.success, false); assert.match(r1.error, /check the connection/);
  calls.length = 0;
  await quiet(() => h.handleFinishTransfer(args));
  assert.ok(!calls.some((c) => c.kind === "rpc" && c.name === O.FINISH_RPC), "same send key → the old idempotent path (looks for the earlier hand-over first)");
});

test("finish: no Supabase client → the old path runs ONCE (the re-run never tries the one call again, no loop)", async () => {
  reset(); clientOn = false;
  try {
    const { h } = statefulShell({ handovers: [], machineLog: [machine()], user: MECH });
    const r = await quiet(() => Promise.race([h.handleFinishTransfer(finishArgs()), new Promise((res) => realSetTimeout(() => res("HUNG"), 8000))]));
    assert.notEqual(r, "HUNG", "the send must finish");
    assert.equal(typeof r.success, "boolean");
  } finally { clientOn = true; }
});

// ── Accept ───────────────────────────────────────────────────────────────────
test("accept: migration 125 applied → ONE request; card, machine, jobs, rating updated from the answer", async () => {
  reset();
  rpcAnswer = (name) => (name === O.ACCEPT_RPC ? { data: { ok: true, already_moved: false, audit_ok: true,
    handover: hRow({ id: 11, status: "accepted", accepted_by: "u-elec", accepted_at: new Date().toISOString() }),
    jobs: [{ key: "fault:oil", ok: true, row: jobRow({ id: 78, kind: "fault", description: "Oil leak" }), audit_ok: true }], checklist: null,
    rating: { ok: true, row: { id: 5, machine_id: 7, department: "Mechanical", handover_id: 11, rating: 5 }, audit_ok: true } }, error: null } : { error: { code: "PGRST202" } });
  const { h, st } = statefulShell({ handovers: [handover()], machineLog: [machine({ pendingHandoverId: 11 })], user: ELEC });
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG, pendingItemsToRaise: [{ description: "Oil leak" }], acceptTeamMembers: ["Ravi"] }));
  assert.equal(r.success, true, r.error);
  assert.equal(r.raisedJobs, 1);
  assert.deepEqual(calls.map((c) => c.kind + ":" + (c.name || c.table)), ["rpc:mt_accept_handover_v1"], "exactly one server request");
  const p = calls[0].args.p;
  assert.equal(p.handover_id, 11); assert.equal(p.accept.accepted_by, "u-elec"); assert.equal(p.accept.accepted_signature_svg, SIG); assert.equal(p.accept.accepted_by_name, "Ravi");
  assert.equal(p.accept.accepted_by_signature_id, 5, "the cached stored-signature id, no extra read");
  assert.equal(p.machine_updates.stage, "Electrical"); assert.equal(p.machine_updates.pending_handover_id, null);
  assert.equal(p.jobs[0].row.kind, "fault"); assert.equal(p.jobs[0].row.assigned_department, "Mechanical");
  assert.equal(p.rating.row.department, "Mechanical");
  const m = st.machineLog.find((x) => x.id === 7);
  assert.equal(m.stage, "Electrical"); assert.equal(m.pendingHandoverId, null); assert.equal(m.history.length, 1);
  assert.equal(st.handovers[0].status, "accepted");
  assert.equal(st.ratings.length, 1); assert.equal(st.items[0].id, 78);
  assert.equal(st.audit.length, 0, "database-written audit rows are not inserted again");
});

test("accept: function missing → today's path (handover_events update) runs; remembered", async () => {
  reset();
  rpcAnswer = () => ({ data: null, error: { code: "42883", message: "function public.mt_accept_handover_v1(jsonb) does not exist" } });
  fromAnswer = () => ({ data: null, error: { code: "XX000", message: "offline in test" } });
  const { h } = statefulShell({ handovers: [handover()], machineLog: [machine({ pendingHandoverId: 11 })], user: ELEC });
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG }));
  assert.equal(calls[0].kind, "rpc");
  assert.ok(calls.slice(1).some((c) => c.kind === "from" && c.table === "handover_events" && c.rec.ops.some(([op]) => op === "update")), "the old accept update runs");
  assert.equal(r.success, false);
  assert.equal(O.oneSaveReady("accept"), false);
});

test("accept: not pending / refused → the optimistic card is put back, today's message", async () => {
  for (const [ans, re] of [
    [{ data: { ok: false, code: "not_pending" }, error: null }, /no longer pending/],
    [{ data: null, error: { code: "42501", message: "new row violates row-level security policy for table \"handover_events\"" } }, /row-level security/],
  ]) {
    reset(); rpcAnswer = () => ans;
    const { h, st } = statefulShell({ handovers: [handover()], machineLog: [machine({ pendingHandoverId: 11 })], user: ELEC });
    let started = 0;
    const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG, onStarted: () => { started += 1; } }));
    assert.equal(r.success, false); assert.match(r.error, re);
    assert.equal(started, 1);
    assert.equal(st.handovers[0].status, "pending", "card put back");
    assert.equal(st.machineLog[0].stage, "Mechanical");
    assert.equal(calls.length, 1);
  }
});

test("accept: already moved by another device → accepted, machine not moved twice, no acceptance audit", async () => {
  reset();
  rpcAnswer = () => ({ data: { ok: true, already_moved: true, audit_ok: null, handover: hRow({ id: 11, status: "accepted", accepted_by: "u-elec" }), jobs: [], checklist: null, rating: { ok: true, row: { id: 6, department: "Mechanical" }, audit_ok: true } }, error: null });
  const { h, st } = statefulShell({ handovers: [handover()], machineLog: [machine({ pendingHandoverId: 11 })], user: ELEC });
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG }));
  assert.equal(r.success, true);
  assert.equal(st.machineLog[0].history.length, 0, "no second history line");
  assert.ok(!st.audit.some((e) => e.type === "handover_accepted"));
});

test("accept: a half-saved accept (resume) keeps today's path — no one call", async () => {
  reset();
  rpcAnswer = () => { throw new Error("must not be called"); };
  fromAnswer = () => ({ data: null, error: { code: "XX000", message: "offline in test" } });
  const { h } = statefulShell({ handovers: [handover({ status: "accepted", acceptedBy: "u-elec", acceptedAt: new Date().toISOString() })], machineLog: [machine({ pendingHandoverId: 11 })], user: ELEC });
  await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG }));
  assert.ok(!calls.some((c) => c.kind === "rpc" && c.name === O.ACCEPT_RPC));
});

test("local mode (no Supabase): neither handler loads the one call", async () => {
  reset(); supaOn = false;
  try {
    const { h } = statefulShell({ handovers: [handover()], machineLog: [machine({ pendingHandoverId: 11 })], user: ELEC });
    await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG }));
    const { h: h2 } = statefulShell({ handovers: [], machineLog: [machine()], user: MECH });
    await quiet(() => h2.handleFinishTransfer(finishArgs()));
    assert.deepEqual(calls, [], "no server request at all in local mode");
  } finally { supaOn = true; }
});

// ── Pure helpers + wiring ────────────────────────────────────────────────────
test("missing-function and definite-error detection", () => {
  assert.equal(O.isMissingFunctionError({ code: "PGRST202" }), true);
  assert.equal(O.isMissingFunctionError({ code: "42883" }), true);
  assert.equal(O.isMissingFunctionError({ message: "Could not find the function public.mt_accept_handover_v1" }), true);
  assert.equal(O.isMissingFunctionError({ code: "42501", message: "permission denied" }), false);
  assert.equal(O.isDefiniteDbError({ code: "23505" }), true);
  assert.equal(O.isDefiniteDbError({ code: "PGRST301" }), true);
  assert.equal(O.isDefiniteDbError({ message: "Failed to fetch" }), false);
  assert.equal(O.isDefiniteDbError(new TypeError("network")), false);
});

test("wiring: handlers use the one call only for a first send / a fresh accept with Supabase on; migration + rollback exist", () => {
  const H = readSrc("src/modules/machine-tracker/handlers.js").replace(/ \/\/ .*$/gm, "");   // code only: a call left inside a comment must fail
  assert.match(H, /const oneSave = !retryOfSend && !adopt && !finishArgs\.oldPath && isSupabaseEnabled\(\)/);
  assert.match(H, /if \(!resumeAccept && isSupabaseEnabled\(\)\) \{ const one = await loadOneSave\(\)/);
  assert.match(H, /return finishTransferInner\(guard, \{ \.\.\.finishArgs, onStarted: null, oldPath: true \}\)/, "missing → the same send re-runs on the old path, once (never loops)");
  const S = readFileSync(new URL("../supabase/migrations/125_mt_one_save_rpc.sql", import.meta.url), "utf8");
  for (const f of ["public.mt_finish_transfer_v1(jsonb)", "public.mt_accept_handover_v1(jsonb)"]) {
    assert.ok(S.includes(`REVOKE ALL ON FUNCTION ${f} FROM PUBLIC, anon;`), f + " revoked from anon");
    assert.ok(S.includes(`GRANT EXECUTE ON FUNCTION ${f} TO authenticated;`), f + " granted to authenticated");
  }
  assert.equal((S.replace(/--.*$/gm, "").match(/SECURITY DEFINER/g) || []).length, 0, "INVOKER only: the caller's RLS decides, never wider");
  assert.equal((S.match(/SET search_path = public, pg_temp/g) || []).length, 4);
  assert.ok(!/\b(DROP|ALTER) (TABLE|POLICY)|CREATE POLICY|TRUNCATE|DELETE FROM/i.test(S.replace(/--.*$/gm, "")), "additive: no table / policy change");
  assert.ok(readFileSync(new URL("../supabase/migrations/125_mt_one_save_rpc_rollback.sql", import.meta.url), "utf8").includes("DROP FUNCTION"));
});
