// 2026-12-09 — owner rule (feat/mt-hold-release-only): a machine ON HOLD
// allows ONLY Release. Release needs a written reason (trimmed, 3+ letters),
// saved in history and the audit log, and every logged-in user may release.
// Owner, 2026-12-09 09:48 IST: "होल्ड पर होगा मशीन तो होल्ड से वो निकाल ही पाएगा,
// पर जब निकालेगा तो उसका रीजन लिख के निकालेगा, सिंपल है। वो सबके पास राइट होना चाहिए।"
// Behaviour tests against the real handlers (local mode, no database).
process.env.TZ = "Asia/Kolkata";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };

mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub",
    USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "trial",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, { namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: true }) } });
const PJ = await import("../src/modules/pending-jobs/pendingJobs.js");
mock.module(new URL("../src/modules/pending-jobs/index.js", import.meta.url).href, { namedExports: { ...PJ } });
mock.module(new URL("../src/modules/whatsapp/index.js", import.meta.url).href, { namedExports: { waAlertTime: () => "" } });
const auditUrl = new URL("../src/auth/auditStore.js", import.meta.url).href;
const realAudit = await import(`${auditUrl}?real`);
const audited = [];
mock.module(auditUrl, { namedExports: { ...realAudit, appendAuditWithUser: (e) => { audited.push(e); return e; } } });

const { createMachineTrackerHandlers } = await import("../src/modules/machine-tracker/handlers.js");
const { createTrialCertificateHandlers } = await import("../src/modules/trial-certificate/handlers.js");
const { createOutwardHandlers } = await import("../src/modules/outward/handlers.js");
const R = await import("../src/utils/holdRule.js");

const allow = () => true;
const deny = () => false;
const ADMIN = { id: "u-admin", role: "Admin", username: "admin" };
// 2026-12-11 — real authStore users carry fullName (the hold history now names fullName first; tests/mtLockedItem10a.test.mjs).
const STAFF = { id: "u-staff", role: "Department Staff", username: "elec", fullName: "Elec Staff", name: "Elec Staff", departments: ["Electrical"] };
const HELD = { holdActive: true, holdReason: "Waiting for motor", holdBy: "u-admin", holdAt: "2026-12-09T04:00:00.000Z" };
const machine = (o = {}) => ({ id: 7, bomKey: "M-10", serialNo: "SN-7", stage: "Mechanical", currentDepartment: "Mechanical", status: "active", history: [], ...o });
const handover = (o = {}) => ({ id: 11, machineId: 7, bomKey: "M-10", serialNo: "SN-7", status: "pending", fromDepartment: "Mechanical", toDepartment: "Electrical", sentBy: "u-admin", sentAt: new Date().toISOString(), acceptTimeoutMinutes: 120, ...o });

function mt(over = {}) {
  const state = { audit: [], flashed: [], machineLog: over.machineLog || [] };
  const shell = {
    allUsers: [], attachments: [], authCanDo: allow, bomDefs: {}, currentUser: ADMIN,
    flashSaveError: (t, m) => state.flashed.push(`${t}: ${m}`), handovers: [], items: {}, logAudit: (e) => state.audit.push(e),
    machineLog: [], notSaved: () => {}, pendingHandoverItems: [], rackSlotReservationRef: { current: null }, releaseBusyRef: { current: new Set() },
    rtMach: () => {}, saveFailed: () => {}, sendWhatsApp: () => {}, setAttachments: () => {}, setBomOpenRequest: () => {},
    setChecklistResponses: () => {}, setDeptRatings: () => {}, setHandovers: () => {},
    setMachineLog: (fn) => { state.machineLog = typeof fn === "function" ? fn(state.machineLog) : fn; },
    setPendingHandoverItems: () => {}, settings: {}, stuckRepairDoneRef: { current: new Set() }, transferringRef: { current: new Set() },
    ...over,
  };
  return { h: createMachineTrackerHandlers(shell), state };
}
const B = R.HOLD_BLOCK_MSG;
const quiet = async (fn) => {
  const r = { i: console.info, w: console.warn, e: console.error, l: console.log };
  console.info = console.warn = console.error = console.log = () => {};
  try { return await fn(); } finally { Object.assign(console, { info: r.i, warn: r.w, error: r.e, log: r.l }); }
};

// ── the pure rule ──────────────────────────────────────────────────────────
test("holdRule: the block message, the release reason (trimmed, 3+ letters) and who may release", () => {
  assert.equal(B, "Machine is on hold — release it first");
  assert.equal(R.holdBlockMsg(machine(HELD)), B);
  assert.equal(R.holdBlockMsg(machine()), "");
  assert.equal(R.holdBlockMsg(null), "");
  assert.equal(R.releaseReasonError(""), "Write why the hold is being released.");
  assert.equal(R.releaseReasonError("   \n\t "), "Write why the hold is being released.");
  assert.equal(R.releaseReasonError(undefined), "Write why the hold is being released.");
  assert.match(R.releaseReasonError(" ab "), /at least 3 letters/);
  assert.equal(R.releaseReasonError(" abc "), "");
  assert.equal(R.mayReleaseHold(STAFF, machine(HELD)), true, "plain staff, other department: yes");
  assert.equal(R.mayReleaseHold({ id: "x" }, machine(HELD)), true, "any logged-in user");
  assert.equal(R.mayReleaseHold(null, machine(HELD)), false, "not logged in");
  assert.equal(R.mayReleaseHold(STAFF, machine()), false, "not on hold");
  assert.equal(R.mayReleaseHold(STAFF, machine({ ...HELD, status: "completed" })), false, "finished machine");
  // refuseIfHeld / releaseRefusal: the one-line handler guards
  assert.equal(R.refuseIfHeld(machine()), null);
  assert.deepEqual(R.refuseIfHeld(machine(HELD)), { success: false, error: B });
  assert.deepEqual(R.refuseIfHeld(machine(HELD), null, true), { success: false, error: `SN-7: ${B}` });
  const seen = []; R.refuseIfHeld(machine(HELD), (m) => seen.push(m)); assert.deepEqual(seen, [B], "notify runs once with the message");
  assert.deepEqual(R.releaseRefusal(machine(), STAFF, "motor arrived"), { success: false, error: "This machine is not on hold." });
  assert.match(R.releaseRefusal(machine(HELD), STAFF, " ab ").error, /at least 3 letters/);
  assert.equal(R.releaseRefusal(machine(HELD), STAFF, "motor arrived"), null);
});

// ── every blocked action on a held machine ─────────────────────────────────
test("held: Start production is refused and nothing moves", () => {
  const m = machine({ ...HELD, stage: "BOM Issued", currentDepartment: "BOM Issued" });
  const { h, state } = mt({ machineLog: [m] });
  const r = h.handleStartProduction([7]);
  assert.equal(r.success, false);
  assert.match(r.error, /Machine is on hold — release it first/);
  assert.equal(state.machineLog[0].stage, "BOM Issued");
  assert.equal(state.audit.length, 0);
});

test("held: admin Change stage is refused before any write", async () => {
  const { h, state } = mt({ machineLog: [machine(HELD)] });
  const r = await h.handleUpdateMachineStage(7, "Electrical");
  assert.deepEqual(r, { success: false, error: B });
  assert.equal(state.machineLog[0].stage, "Mechanical");
  assert.ok(state.flashed.some((f) => f.includes(B)));
});

test("held: Finish & Transfer and Accept stay refused", async () => {
  const { h } = mt({ machineLog: [machine(HELD)] });
  const f = await quiet(() => h.handleFinishTransfer({ machineId: 7, fromDepartment: "Mechanical", toDepartment: "Electrical", signatureSvg: "<svg/>" }));
  assert.equal(f.success, false);
  assert.match(f.error, /ON HOLD — release the hold before transferring/);
  const { h: h2 } = mt({ machineLog: [machine({ ...HELD, pendingHandoverId: 11 })], handovers: [handover()] });
  const a = await quiet(() => h2.handleAcceptHandover({ handoverId: 11, signatureSvg: "<svg/>" }));
  assert.equal(a.success, false);
  assert.match(a.error, /ON HOLD — release the hold before accepting/);
});

test("held: fill a rack slot (assign) is refused", async () => {
  const { h, state } = mt({ machineLog: [machine({ ...HELD, stage: "BOM Issued", currentDepartment: "BOM Issued" })] });
  const r = await h.handleAssignRackSlot(7, "SRM-M-1");
  assert.deepEqual(r, { success: false, error: B });
  assert.equal(state.machineLog[0].rackSlot, undefined);
});

test("held: remove from rack is refused", async () => {
  const held = machine({ ...HELD, stage: "BOM Issued", currentDepartment: "BOM Issued", issueId: 5 });
  const o = createOutwardHandlers({
    authCanDo: allow, currentUser: ADMIN, flashSaveError: () => {}, handleUpdateStock: () => ({ success: true }), handovers: [], items: {},
    logAudit: () => {}, machineLog: [held], notSaved: () => {}, outwardLog: [], pendingLog: [], rackSlotReservationRef: { current: null },
    reconcileItems: () => {}, saveFailed: () => {}, setItems: () => {}, setMachineLog: () => {}, setOutwardLog: () => {},
    setPendingHandoverItems: () => {}, setPendingLog: () => {},
  });
  const r = await o.handleRemoveRackMachine(7);
  assert.deepEqual(r, { success: false, error: B });
});

test("held: send from rack (rack release) is refused", async () => {
  const { h } = mt({ machineLog: [machine({ ...HELD, stage: "Assembly", currentDepartment: "Assembly", pendingHandoverId: 11 })],
    handovers: [handover({ fromDepartment: "Assembly", toDepartment: "Mechanical", releaseRequired: true, releasedAt: null })] });
  const r = await h.handleReleaseHandover(11);
  assert.deepEqual(r, { success: false, error: B });
});

test("held: pull back (admin) and sender Undo are refused", async () => {
  const { h } = mt({ machineLog: [machine({ ...HELD, pendingHandoverId: 11 })], handovers: [handover()] });
  const a = await h.handlePullBackHandover({ handoverId: 11, reason: "wrong department" });
  assert.deepEqual(a, { success: false, error: B });
  const { h: h2 } = mt({ currentUser: { ...ADMIN, role: "Department Staff" }, machineLog: [machine({ ...HELD, pendingHandoverId: 11 })], handovers: [handover()] });
  const s = await quiet(() => h2.handlePullBackHandover({ handoverId: 11, bySender: true }));
  assert.deepEqual(s, { success: false, error: B });
});

test("held: Trial Certificate edit is refused", async () => {
  let log = [machine({ ...HELD, stage: "Trial", currentDepartment: "Trial", trialCertificate: { a: 1 } })];
  const audit = [];
  const t = createTrialCertificateHandlers({ authCanDo: allow, currentUser: ADMIN, logAudit: (e) => audit.push(e), machineLog: log, setMachineLog: (fn) => { log = fn(log); } });
  const r = await t.handleUpdateTrialCertificate(7, { trialByName: "X" });
  assert.deepEqual(r, { success: false, error: B });
  assert.deepEqual(log[0].trialCertificate, { a: 1 });
  assert.equal(audit.length, 0);
});

// ── Release ────────────────────────────────────────────────────────────────
test("release with an empty, blank or 2-letter reason is refused; the machine stays on hold", async () => {
  for (const reason of [undefined, "", "    ", " ok "]) {
    const { h, state } = mt({ machineLog: [machine(HELD)] });
    const r = await h.handleSetMachineHold({ machineId: 7, hold: false, reason });
    assert.equal(r.success, false, JSON.stringify(reason));
    assert.match(r.error, /Write why the hold is being released|at least 3 letters/);
    assert.equal(state.machineLog[0].holdActive, true);
  }
});

test("release with a reason works for a plain staff role (no Machines rights, other department)", async () => {
  audited.length = 0;
  const { h, state } = mt({ currentUser: STAFF, authCanDo: deny, machineLog: [machine(HELD)] });
  const r = await h.handleSetMachineHold({ machineId: 7, hold: false, reason: "  Motor arrived  " });
  assert.deepEqual(r, { success: true });
  const m = state.machineLog[0];
  assert.equal(m.holdActive, false);
  const last = m.history[m.history.length - 1];
  assert.equal(last.kind, "hold_released");
  assert.match(last.note, /Released from ON HOLD by Elec Staff: Motor arrived$/);
  const a = audited.find((e) => e.type === "machine_hold_released");
  assert.ok(a, "audited");
  assert.equal(a.details.reason, "Motor arrived");
  assert.match(a.action, /— Motor arrived$/);
});

test("putting ON HOLD still needs the Machines right and the department (unchanged)", async () => {
  const { h, state } = mt({ currentUser: STAFF, authCanDo: deny, machineLog: [machine()] });
  const r = await h.handleSetMachineHold({ machineId: 7, hold: true, reason: "No power" });
  assert.equal(r.success, false);
  assert.match(r.error, /permission/);
  assert.equal(state.machineLog[0].holdActive, undefined);
  const can = (_m, a) => a === "finishTransfer";
  const { h: h2 } = mt({ currentUser: STAFF, authCanDo: can, machineLog: [machine()] });
  const r2 = await h2.handleSetMachineHold({ machineId: 7, hold: true, reason: "No power" });
  assert.deepEqual(r2, { success: false, error: "This machine is not in your department." });
});

// ── non-held flows are unchanged ───────────────────────────────────────────
test("not held: Start production, Change stage, Trial Certificate and putting ON HOLD work as before", async () => {
  const rack = machine({ stage: "BOM Issued", currentDepartment: "BOM Issued" });
  const { h, state } = mt({ machineLog: [rack] });
  const s = h.handleStartProduction([7]);
  assert.equal(s.success, true);
  assert.equal(state.machineLog[0].stage, "Assembly");

  const { h: h2, state: st2 } = mt({ machineLog: [machine()] });
  const c = await quiet(() => h2.handleUpdateMachineStage(7, "Electrical"));
  assert.deepEqual(c, { success: true });
  assert.equal(st2.machineLog[0].stage, "Electrical");

  let log = [machine({ stage: "Trial", currentDepartment: "Trial" })];
  const t = createTrialCertificateHandlers({ authCanDo: allow, currentUser: ADMIN, logAudit: () => {}, machineLog: log, setMachineLog: (fn) => { log = fn(log); } });
  const tc = await quiet(() => t.handleUpdateTrialCertificate(7, { trialByName: "X" }));
  assert.equal(tc.success, true);
  assert.equal(log[0].trialCertificate.trialByName, "X");

  const { h: h3, state: st3 } = mt({ machineLog: [machine()] });
  const hold = await h3.handleSetMachineHold({ machineId: 7, hold: true, reason: "Waiting for QC" });
  assert.deepEqual(hold, { success: true });
  assert.equal(st3.machineLog[0].holdActive, true);
  assert.equal(st3.machineLog[0].holdReason, "Waiting for QC");
});

test("not held: rack release, pull back and remove pass the hold check (refused only for their own old reasons)", async () => {
  const { h } = mt({ machineLog: [machine()], handovers: [handover()] });
  const rel = await h.handleReleaseHandover(11);
  assert.equal(rel.error, "This machine is not waiting on the rack.", "old message, not the hold one");
  const o = createOutwardHandlers({
    authCanDo: allow, currentUser: ADMIN, flashSaveError: () => {}, handleUpdateStock: () => ({ success: true }), handovers: [], items: {},
    logAudit: () => {}, machineLog: [machine()], notSaved: () => {}, outwardLog: [], pendingLog: [], rackSlotReservationRef: { current: null },
    reconcileItems: () => {}, saveFailed: () => {}, setItems: () => {}, setMachineLog: () => {}, setOutwardLog: () => {},
    setPendingHandoverItems: () => {}, setPendingLog: () => {},
  });
  const rm = await o.handleRemoveRackMachine(7);
  assert.match(rm.error, /not on rack/);
  const { h: h2 } = mt({ machineLog: [machine({ pendingHandoverId: 11 })], handovers: [handover()] });
  const pb = await quiet(() => h2.handlePullBackHandover({ handoverId: 11, reason: "wrong department" }));
  assert.notEqual(pb.error, B, "pull back is not refused for hold");
});

// ── the screen: disabled with the reason, Release for everyone ─────────────
test("screen: blocked buttons are disabled with the hold reason; Release is open to every user and needs a reason", () => {
  // 2026-12-17: the Fill rack ("assign") and Start Production ("start", "remove") popups moved verbatim to StartProductionModals.jsx (pure move)
  const P = readSrc("src/modules/machine-tracker/MachinePage.jsx") + "\n" + readSrc("src/modules/machine-tracker/StartProductionModals.jsx");
  const parts = readSrc("src/modules/machine-tracker/parts.jsx");
  assert.match(P, /import \{ holdBlockMsg, releaseReasonError, mayReleaseHold \} from "\.\.\/\.\.\/utils\/holdRule\.js";/);
  for (const kind of ["stage", "cert", "pullback", "remove", "send", "assign", "start"]) {
    assert.ok(P.includes(`data-hold-blocked={holdBlockMsg(`) && new RegExp(`\\? "${kind}" : undefined`).test(P), `data-hold-blocked ${kind}`);
  }
  assert.match(P, /data-hold-blocked=\{rackHeld \? "remove" : undefined\}/);
  assert.match(P, /ok: assembleOk && !rackHeld,/);
  assert.match(P, /ok: sendOk && !rackHeld,/);
  assert.match(P, /const whyErr = holdModal\.release \? releaseReasonError\(holdModal\.reason\) : holdReasonError/);
  assert.match(P, /Reason for release <span className="text-red-500">\*<\/span>/);
  assert.ok(!P.includes('holdModal.release ? "Note (optional)"'), "release note is no longer optional");
  assert.match(parts, /disabled=\{!!heldMsg\} title=\{heldMsg \|\| undefined\}/);
});
