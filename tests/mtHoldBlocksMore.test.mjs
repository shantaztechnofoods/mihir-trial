// 2026-12-09 — owner rule 17 extended (feat/mt-hold-blocks-issue-checklist-files):
// a machine ON HOLD also refuses Report Issue, the During-Work checklist, and
// adding or removing files. Release and viewing stay open.
// Owner, 2026-12-09 12:09 IST, answering "while a machine is on hold, these
// still work: Report Issue, the checklist, adding files — should these be
// blocked too?": "5 नंबर वाला भी करो, 4 नंबर वाला भी".
// Behaviour tests against the real handlers (local mode, no database).
process.env.TZ = "Asia/Kolkata";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
// Local-mode attachments read the file as a data: URL.
globalThis.FileReader = class { readAsDataURL() { this.result = "data:application/pdf;base64,AAAA"; queueMicrotask(() => this.onload && this.onload()); } };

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
mock.module(auditUrl, { namedExports: { ...realAudit, appendAuditWithUser: (e) => e } });

const { createMachineTrackerHandlers } = await import("../src/modules/machine-tracker/handlers.js");
const { createPendingJobsHandlers } = await import("../src/modules/pending-jobs/handlers.js");
const R = await import("../src/utils/holdRule.js");
const B = R.HOLD_BLOCK_MSG;

const ADMIN = { id: "u-admin", role: "Admin", username: "admin" };
const HELD = { holdActive: true, holdReason: "Waiting for motor", holdBy: "u-admin", holdAt: "2026-12-09T04:00:00.000Z" };
const machine = (o = {}) => ({ id: 7, bomKey: "M-10", serialNo: "SN-7", stage: "Mechanical", currentDepartment: "Mechanical", status: "active", history: [], ...o });
const TEMPLATE = { id: "t1", name: "Mechanical during work", department: "Mechanical", stage: "during_work", items: [{ id: "i1", label: "Bolts tight" }] };
const ANSWERS = [{ itemId: "i1", label: "Bolts tight", checked: true, reason: "" }];
const FILE = { name: "drawing.pdf", type: "application/pdf", size: 1024, lastModified: 1 };
const ATT = { id: 501, machineId: 7, department: "Mechanical", fileName: "old.pdf", kind: "document" };

function mt(over = {}) {
  const state = { audit: [], responses: [], attachments: [...(over.attachments || [])], machineLog: over.machineLog || [] };
  const shell = {
    allUsers: [], attachments: state.attachments, authCanDo: () => true, bomDefs: {}, currentUser: ADMIN,
    flashSaveError: () => {}, handovers: [], items: {}, logAudit: (e) => state.audit.push(e),
    machineLog: [], notSaved: () => {}, pendingHandoverItems: [], rackSlotReservationRef: { current: null }, releaseBusyRef: { current: new Set() },
    rtMach: () => {}, saveFailed: () => {}, sendWhatsApp: () => {},
    setAttachments: (fn) => { state.attachments = typeof fn === "function" ? fn(state.attachments) : fn; }, setBomOpenRequest: () => {},
    setChecklistResponses: (fn) => { state.responses = typeof fn === "function" ? fn(state.responses) : fn; }, setDeptRatings: () => {}, setHandovers: () => {},
    setMachineLog: (fn) => { state.machineLog = typeof fn === "function" ? fn(state.machineLog) : fn; },
    setPendingHandoverItems: () => {}, settings: {}, stuckRepairDoneRef: { current: new Set() }, transferringRef: { current: new Set() },
    ...over,
  };
  return { h: createMachineTrackerHandlers(shell), state };
}
function pj(machineLog) {
  const state = { audit: [], items: [] };
  const shell = {
    authCanDo: () => true, call: () => ({ success: true }), currentUser: ADMIN, handleUpdateStock: () => ({ success: true }), issuePendingRef: { current: new Set() },
    items: {}, logAudit: (e) => state.audit.push(e), saveFailed: () => {}, machineLog, pendingHandoverItems: [], receivePartRef: { current: new Set() },
    reconcileItems: () => {}, sendWhatsApp: () => {}, setOutwardLog: () => {},
    setPendingHandoverItems: (fn) => { state.items = typeof fn === "function" ? fn(state.items) : fn; }, settings: {},
  };
  return { h: createPendingJobsHandlers(shell), state };
}
const raiseArgs = { machineId: 7, description: "Motor bracket cracked", assignedDepartment: "Assembly", raisedInDepartment: "Mechanical" };

// ── held: each newly blocked action is refused before any write ────────────
test("held: Report Issue is refused, no pending job, no audit", async () => {
  mem.clear();
  const { h, state } = pj([machine(HELD)]);
  const r = await h.handleRaisePendingItem(raiseArgs);
  assert.deepEqual(r, { success: false, error: B });
  assert.equal(state.items.length, 0);
  assert.equal(state.audit.length, 0);
  assert.equal(localStorage.getItem("erp_pending_handover_items"), null, "nothing written to the store");
});

test("held: During-Work checklist (tick / save) is refused, nothing saved", async () => {
  mem.clear();
  const { h, state } = mt({ machineLog: [machine(HELD)] });
  const r = await h.handleSubmitDuringWorkChecklist({ machine: machine(HELD), template: TEMPLATE, answers: ANSWERS });
  assert.deepEqual(r, { success: false, error: B });
  assert.equal(state.responses.length, 0);
  assert.equal(state.audit.length, 0);
});

test("held: the checklist uses the LIVE machine — a stale not-held copy from an open sheet is still refused", async () => {
  const { h, state } = mt({ machineLog: [machine(HELD)] });
  const r = await h.handleSubmitDuringWorkChecklist({ machine: machine(), template: TEMPLATE, answers: ANSWERS });
  assert.deepEqual(r, { success: false, error: B });
  assert.equal(state.responses.length, 0);
});

test("held: the Assembly 'Before Starting Work' checklist is refused too", async () => {
  const m = machine({ ...HELD, stage: "BOM Issued", currentDepartment: "BOM Issued" });
  const { h, state } = mt({ machineLog: [m] });
  const r = await h.handleSubmitDuringWorkChecklist({ machine: m, template: TEMPLATE, answers: ANSWERS, stage: "before_receive", department: "Assembly" });
  assert.deepEqual(r, { success: false, error: B });
  assert.equal(state.responses.length, 0);
});

test("held: adding a file is refused, nothing uploaded", async () => {
  mem.clear();
  const { h, state } = mt({ machineLog: [machine(HELD)] });
  const r = await h.handleUploadAttachment({ machineId: 7, department: "Mechanical", stage: "Mechanical", file: FILE, caption: "", isCustomerVisible: false });
  assert.deepEqual(r, { success: false, error: B });
  assert.equal(state.attachments.length, 0);
  assert.equal(state.audit.length, 0);
  assert.equal(localStorage.getItem("erp_attachments"), null, "nothing written to the store");
});

test("held: removing a file is refused, the file stays", async () => {
  const { h, state } = mt({ machineLog: [machine(HELD)], attachments: [ATT] });
  const r = await h.handleDeleteAttachment(501);
  assert.deepEqual(r, { success: false, error: B });
  assert.deepEqual(state.attachments.map((a) => a.id), [501]);
  assert.equal(state.audit.length, 0);
});

test("held: Release still works (with a reason), then the checklist saves again", async () => {
  const { h, state } = mt({ machineLog: [machine(HELD)] });
  const rel = await h.handleSetMachineHold({ machineId: 7, hold: false, reason: "Motor arrived" });
  assert.equal(rel.success, true, JSON.stringify(rel));
  assert.equal(state.machineLog[0].holdActive, false);
  assert.equal(state.machineLog[0].history[state.machineLog[0].history.length - 1].kind, "hold_released");
  const { h: h2, state: s2 } = mt({ machineLog: state.machineLog });
  const r = await h2.handleSubmitDuringWorkChecklist({ machine: state.machineLog[0], template: TEMPLATE, answers: ANSWERS });
  assert.equal(r.success, true, JSON.stringify(r));
  assert.equal(s2.responses.length, 1);
});

// ── not held: the same flows are unchanged ─────────────────────────────────
test("not held: Report Issue raises the job and audits as before", async () => {
  mem.clear();
  const { h, state } = pj([machine()]);
  const r = await h.handleRaisePendingItem(raiseArgs);
  assert.equal(r.success, true, JSON.stringify(r));
  assert.equal(state.items.length, 1);
  assert.equal(state.items[0].description, "Motor bracket cracked");
  assert.ok(state.audit.some((a) => a.type === "pending_item_raised"));
});

test("not held: During-Work checklist saves and audits as before", async () => {
  mem.clear();
  const { h, state } = mt({ machineLog: [machine()] });
  const r = await h.handleSubmitDuringWorkChecklist({ machine: machine(), template: TEMPLATE, answers: ANSWERS });
  assert.equal(r.success, true, JSON.stringify(r));
  assert.equal(state.responses.length, 1);
  assert.ok(state.audit.some((a) => a.type === "checklist_submitted_during_work"));
});

test("not held: adding and removing a file work and audit as before", async () => {
  mem.clear();
  const { h, state } = mt({ machineLog: [machine()] });
  const up = await h.handleUploadAttachment({ machineId: 7, department: "Mechanical", stage: "Mechanical", file: FILE, caption: "", isCustomerVisible: false });
  assert.equal(up.success, true, JSON.stringify(up));
  assert.equal(state.attachments.length, 1);
  assert.ok(state.audit.some((a) => a.type === "attachment_uploaded"));
  const { h: h2, state: s2 } = mt({ machineLog: [machine()], attachments: [ATT] });
  const del = await h2.handleDeleteAttachment(501);
  assert.equal(del.success, true, JSON.stringify(del));
  assert.equal(s2.attachments.length, 0);
  assert.ok(s2.audit.some((a) => a.type === "attachment_deleted"));
});

test("a file of another (not held) machine can still be removed while machine 7 is held", async () => {
  const other = { ...ATT, id: 502, machineId: 8 };
  const { h, state } = mt({ machineLog: [machine(HELD), machine({ id: 8, serialNo: "SN-8" })], attachments: [other] });
  const r = await h.handleDeleteAttachment(502);
  assert.equal(r.success, true, JSON.stringify(r));
  assert.equal(state.attachments.length, 0);
});

// ── screen: the buttons are disabled with the reason ───────────────────────
test("screen: Report Issue, During-Work Checks and file add / remove are disabled on a held machine with the reason", () => {
  const src = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  for (const k of ["issue", "checklist", "file"]) {
    assert.ok(src.includes(`data-hold-blocked={holdBlockMsg(m) ? "${k}" : undefined}`) || src.includes(`data-hold-blocked={holdBlockMsg(machine) ? "${k}" : undefined}`), `data-hold-blocked "${k}" present`);
  }
  assert.ok(/data-staff-issue=\{m\.id\}[^\n]*disabled=\{!!holdBlockMsg\(m\)\}/.test(src), "staff Report Issue disabled when held");
  assert.ok(/data-staff-during=\{m\.id\}[^\n]*disabled=\{!!holdBlockMsg\(m\)\}/.test(src), "staff During-Work Checks disabled when held");
  assert.ok(/capture=\{b\.cap\} disabled=\{!!holdBlockMsg\(machine\)\}/.test(src), "file input disabled when held");
  assert.equal((src.match(/aria-label="Delete (voice note|file)">×<\/button>/g) || []).length, 2);
  assert.equal((src.match(/data-hold-blocked=\{holdBlockMsg\(machine\) \? "file" : undefined\}/g) || []).length, 3, "Add photo / Add file label + two × buttons");
});
