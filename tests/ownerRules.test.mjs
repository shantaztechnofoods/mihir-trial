// LOGIC LOCK — the owner's business rules (2026-12-07).
//
// The owner's biggest complaint: "after 4 days the old logic has changed".
// This file pins every business rule the owner decided, one test per rule.
// Each test name IS the rule in plain English, plus the date the owner
// decided it when known. The full list, one line per rule, is
// docs/OWNER-RULES.md.
//
// Changing a rule needs the owner's yes in chat; update the test and
// docs/OWNER-RULES.md in the same PR. Never loosen a test to make it pass.
//
// Where possible a test runs the real exported helper or handler (with stubs
// for the screen state); otherwise it makes a precise source assertion.
// A rule that main does NOT follow yet is marked `todo` with the reason: it
// runs, it is reported, it does not fail npm test. When the fix lands, remove
// the `todo` in the same PR so the rule is locked from then on.
process.env.TZ = "America/New_York";   // the factory calendar must not depend on the device zone
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readSrc } from "./helpers/source.mjs";

// ── stubs ──────────────────────────────────────────────────────────────────
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(),
};
// One env mock for the whole file: local mode by default, Supabase mode only
// inside withSupabase() (stores read isSupabaseEnabled() on every call).
let SB = false;
let CLIENT = null;
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => SB, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub",
    USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "trial",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => CLIENT, probeSupabase: async () => ({ ok: true }) },
});
// The module index files re-export .jsx screens, which node cannot load:
// hand the handlers the real pure helpers instead.
const PJ = await import("../src/modules/pending-jobs/pendingJobs.js");
mock.module(new URL("../src/modules/pending-jobs/index.js", import.meta.url).href, { namedExports: { ...PJ } });
mock.module(new URL("../src/modules/whatsapp/index.js", import.meta.url).href, { namedExports: { waAlertTime: () => "" } });

const L = await import("../src/utils/handoverLogic.js");
const UX = await import("../src/modules/machine-tracker/mtUx.js");
const RS = await import("../src/utils/rackSlots.js");
const CK = await import("../src/utils/checklistLogic.js");
const AR = await import("../src/utils/archive.js");
const WD = await import("../src/utils/workDays.js");
const UE = await import("../src/auth/userEditLogic.js");
const RM = await import("../src/modules/order-pipeline/receiveMath.js");
const SU = await import("../src/utils/stockEntryUndo.js");
const RP = await import("../src/utils/readyPopup.js");
const IS = await import("../src/utils/idleStock.js");
const HP = await import("../src/utils/haptics.js");
const TC = await import("../src/modules/trial-certificate/certRules.js");
const { DEFAULT_ROLES } = await import("../src/auth/authStore.js");
const itemsStore = await import("../src/stores/itemsStore.js");
const { createMachineTrackerHandlers } = await import("../src/modules/machine-tracker/handlers.js");
const { createOutwardHandlers } = await import("../src/modules/outward/handlers.js");

const ist = (s) => Date.parse(s + "+05:30");
const H = 60 * 60 * 1000;
const MIN = 60 * 1000;
const TUE = "2026-12-08";   // a Tuesday (weekly off)
const quiet = async (fn) => {
  const r = { i: console.info, w: console.warn, e: console.error, l: console.log };
  console.info = console.warn = console.error = console.log = () => {};
  try { return await fn(); } finally { Object.assign(console, { info: r.i, warn: r.w, error: r.e, log: r.l }); }
};
const slice = (src, a, b) => {
  const i = src.indexOf(a); const j = src.indexOf(b, i + 1);
  assert.ok(i >= 0, `marker not found: ${a}`); assert.ok(j > i, `end marker not found after ${a}: ${b}`);
  return src.slice(i, j);
};
const canDoFrom = (role) => (mod, act) => !!DEFAULT_ROLES[role]?.actions?.[mod]?.[act];
const allow = () => true;

// A Machine Tracker handler set over stub screen state (local mode).
function mtHandlers(over = {}) {
  const state = { audit: [], flashed: [] };
  const shell = {
    allUsers: [], attachments: [], authCanDo: allow, bomDefs: {}, currentUser: { id: "u-admin", role: "Admin", username: "admin" },
    flashSaveError: (t, m) => state.flashed.push(`${t}: ${m}`), handovers: [], items: {}, logAudit: (e) => state.audit.push(e),
    machineLog: [], notSaved: () => {}, pendingHandoverItems: [], rackSlotReservationRef: { current: null }, releaseBusyRef: { current: false },
    rtMach: () => {}, saveFailed: () => {}, sendWhatsApp: () => {}, setAttachments: () => {}, setBomOpenRequest: (r) => { state.bomOpen = r; },
    setChecklistResponses: () => {}, setDeptRatings: () => {}, setHandovers: () => {}, setMachineLog: () => {}, setPendingHandoverItems: () => {},
    settings: {}, stuckRepairDoneRef: { current: new Set() }, transferringRef: { current: new Set() },
    ...over,
  };
  return { h: createMachineTrackerHandlers(shell), state, shell };
}
const machine = (o = {}) => ({ id: 7, bomKey: "M-10", serialNo: "SN-7", stage: "Electrical", currentDepartment: "Electrical", status: "active", history: [], ...o });
const handover = (o = {}) => ({ id: 11, machineId: 7, bomKey: "M-10", serialNo: "SN-7", status: "pending", fromDepartment: "Mechanical", toDepartment: "Electrical", sentBy: "u-mech", sentAt: new Date().toISOString(), ...o });
const SIG = "<svg xmlns='http://www.w3.org/2000/svg'><path d='M0 0L9 9'/></svg>";

// ═════════════════════════════════════════════════════════════════════════
// 1. Rack, BOM issue and short parts
// ═════════════════════════════════════════════════════════════════════════

test("BOM issue offers the destination popup: Save to Rack or Direct Production (rack BOMs only)", () => {
  const D = readSrc("src/modules/bom/BOMDrawer.jsx");
  assert.match(D, /const rackTracked = rackCapacityFor\(bomKey, bom\) > 0;/);
  assert.match(D, /\{showDestChoice && \(/, "the destination popup exists");
  assert.match(D, /data-dest="rack"[^\n]*onClick=\{\(\) => doIssue\("rack"/, "Rack button");
  assert.match(D, /data-dest="direct" onClick=\{\(\) => doIssue\("direct"/, "Direct Production button");
  assert.match(D, /Direct Production<\/div>/);
  // a BOM with no fixed rack skips the popup and goes straight to Direct Production
  assert.equal(RS.rackCapacityFor("M-10") > 0, true);
  assert.equal(RS.rackCapacityFor("KM-10"), 0, "an R&D / test BOM never lands on a rack");
});

test("Fill Rack on an empty rack unit reserves that exact slot and opens that rack's own BOM", () => {
  const bomDefs = { "M-10": { items: [{ code: "A", qty: 2 }] } };
  const items = { Parts: [{ code: "A", stock: 5 }] };
  const { h, shell, state } = mtHandlers({ bomDefs, items });
  const r = h.handleFillRack("M-10-1#1", "M-10");
  assert.deepEqual(r, { success: true });
  assert.deepEqual(shell.rackSlotReservationRef.current, { slotId: "M-10-1#1", bomKey: "M-10" });
  assert.equal(state.bomOpen.key, "M-10");
  assert.equal(state.bomOpen.slotId, "M-10-1#1");
  assert.equal(state.bomOpen.mode, "set");
  // only the rack's own BOM: an R unit does not take the M BOM
  assert.equal(h.handleFillRack("R-10-1#1", "M-10").success, false);
  // the crate face says whether the BOM can be filled from current stock
  assert.equal(RS.bomFillCheck("M-10", bomDefs, (c) => items.Parts.find((i) => i.code === c)).ok, true);
});

test("A rack slot holds one machine, of its own model only", () => {
  const m = { id: 1, bomKey: "M-10", stage: "BOM Issued", rackSlot: null };
  const other = { id: 2, bomKey: "M-10", stage: "BOM Issued", rackSlot: "M-10-1#1" };
  assert.equal(RS.canAssignSlot(m, "M-10-1#2", [m, other]).ok, true);
  assert.equal(RS.canAssignSlot(m, "M-10-1#1", [m, other]).ok, false, "slot taken");
  assert.equal(RS.canAssignSlot(m, "M-15-1#1", [m, other]).ok, false, "another model's rack");
  assert.equal(RS.canAssignSlot({ id: 3, bomKey: "KM-10", stage: "BOM Issued" }, "M-10-1#1", []).ok, false, "no fixed rack = Direct Production only");
});

test("Fill Rack is never hidden because of stock (2026-12-07)", { todo: "main still refuses Fill Rack when a part is short: bomFillCheck has no `fillable` flag and handleFillRack gates on chk.ok (fix/fill-rack-shortage not merged)" }, () => {
  const bomDefs = { "M-10": { items: [{ code: "A", qty: 2 }] } };
  const chk = RS.bomFillCheck("M-10", bomDefs, () => ({ code: "A", stock: 0 }));
  assert.equal(chk.fillable, true, "a short BOM is still fillable");
  const { h } = mtHandlers({ bomDefs, items: { Parts: [{ code: "A", stock: 0 }] } });
  assert.equal(h.handleFillRack("M-10-1#1", "M-10").success, true);
});

test("Short parts at BOM issue go to the Stores owed pending list and never block the rack fill (2026-12-07)", { todo: "main blocks a rack fill with short parts ('every component must be issued in full'); short lines do not become Stores owed jobs yet (fix/fill-rack-shortage not merged)" }, () => {
  const D = readSrc("src/modules/bom/BOMDrawer.jsx");
  assert.doesNotMatch(D, /component must be issued in full/, "short parts must not refuse the fill");
  assert.doesNotMatch(D, /A rack is filled only with the complete BOM stock/);
});

test("Direct Production is allowed with short parts; the short parts go to Stores pending (2026-12-07)", { todo: "main disables Direct Production while any part is short (fix/direct-production not merged)" }, () => {
  const D = readSrc("src/modules/bom/BOMDrawer.jsx");
  assert.doesNotMatch(D, /Direct Production needs every component issued in full/);
  assert.doesNotMatch(D, /R&D builds go to Direct Production only, with every component/);
});

test("A part not issued at BOM Outward becomes a job owed by Stores on that machine (no stock moves)", async () => {
  mem.clear();
  const saved = [];
  const audit = [];
  const stockMoves = [];
  const H2 = createOutwardHandlers({
    authCanDo: allow, currentUser: { id: "u-store", role: "Store Manager" }, flashSaveError: () => {}, handleUpdateStock: (...a) => stockMoves.push(a),
    handovers: [], items: {}, logAudit: (e) => audit.push(e), machineLog: [], notSaved: () => {}, outwardLog: [], pendingLog: [],
    rackSlotReservationRef: { current: null }, reconcileItems: () => {}, saveFailed: () => {}, setItems: () => {}, setMachineLog: () => {},
    setOutwardLog: () => {}, setPendingHandoverItems: (fn) => saved.push(...fn([])), setPendingLog: () => {},
  });
  await quiet(async () => {
    H2.raiseNotIssuedJobs({ machineId: 7, bomKey: "M-10", serialNo: "SN-7", notIssued: [{ code: "MOTOR", name: "Motor", qty: 1, remark: "not in store" }] });
    for (let i = 0; i < 20 && saved.length === 0; i++) await new Promise((r) => setTimeout(r, 5));
  });
  assert.equal(saved.length, 1, "one pending job saved");
  const job = saved[0];
  assert.equal(job.kind, "owed");
  assert.equal(job.assignedDepartment, "Stores");
  assert.equal(job.raisedInDepartment, "Stores");
  assert.equal(job.itemCode, "MOTOR");
  assert.equal(String(job.machineId), "7");
  assert.equal(stockMoves.length, 0, "no stock moves for a not-issued part");
  assert.equal(audit[0].type, "pending_item_raised");
});

// ═════════════════════════════════════════════════════════════════════════
// 2. Pending jobs, owed work and Ready
// ═════════════════════════════════════════════════════════════════════════

test("Owed work stays on the raising department's list after the machine is transferred; the department holding the machine may also close it (restored to pre-6-Dec behaviour, owner 7 Dec 11:01)", () => {
  const job = { kind: "owed", assignedDepartment: "Mechanical", status: "open" };
  const nowInElectrical = machine({ stage: "Electrical", currentDepartment: "Electrical" });
  assert.equal(PJ.pendingJobOwnedBy(job, nowInElectrical, ["Mechanical"]), true, "still Mechanical's job");
  // 2026-12-07 — restored to pre-6-Dec behaviour (owner 7 Dec 11:01): the department now holding the machine may close it too (DB pending_can_act) …
  assert.equal(PJ.pendingJobOwnedBy(job, nowInElectrical, ["Electrical"]), true, "the department holding the machine");
  assert.equal(PJ.pendingJobOwnedBy(job, nowInElectrical, ["Trial"]), false, "a third department cannot");
  // Finish & Transfer raises the owed job against the SENDING department …
  const Hs = readSrc("src/modules/machine-tracker/handlers.js");
  const raise = slice(Hs, "for (const job of [...cleanPendingJobs(owedItems), ...checklistJobs])", "followUps.push({ kind: \"job\"");
  // 2026-12-31 (owner 17:23 "एड पेंडिंग में हम कुछ डालते हैं तब स्टोर का भी ऑप्शन अंदर रख दो"): a row may name another
  // department or Stores ("Who must do it"); a row that names none is still owed by the SENDING department, as before.
  assert.match(raise, /owedBy = job\.assignedDepartment \|\| fromDepartment;/);
  assert.match(raise, /assignedDepartment: owedBy,/);
  assert.match(raise, /kind: "owed",/);
  // … and My Work's "Still owed" bucket lists it by assigned department, wherever the machine is
  const P = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(P, /&& myDepartments\.includes\(p\.assignedDepartment\)\);/);
  assert.match(P, /\{ key: "owed",\s+label: "Still owed",/);
});

test("The assigned department, the department holding the machine (BOM Issued = Assembly) or an admin can close a pending job; Stores parts may be received by inward users (restored to pre-6-Dec behaviour, owner 7 Dec 11:01)", () => {
  const job = { kind: "owed", assignedDepartment: "Stores" };
  assert.equal(PJ.canActOnPendingJob({ job, isAdmin: true }), true);
  assert.equal(PJ.canActOnPendingJob({ job, myDepartments: ["Trial"], canFinish: true }), false);
  assert.equal(PJ.canActOnPendingJob({ job, myDepartments: ["Trial"], canInward: true, action: "receive" }), true);
  // restored to pre-6-Dec behaviour (owner 7 Dec 11:01): the department holding the machine; "BOM Issued" = Assembly
  const owedByMech = { kind: "fault", assignedDepartment: "Mechanical" };
  assert.equal(PJ.canActOnPendingJob({ job: owedByMech, machine: machine({ stage: "Electrical", currentDepartment: "Electrical" }), myDepartments: ["Electrical"], canFinish: true }), true);
  assert.equal(PJ.canActOnPendingJob({ job: owedByMech, machine: machine({ stage: "Electrical", currentDepartment: "Electrical" }), myDepartments: ["Trial"], canFinish: true }), false);
  assert.equal(PJ.canActOnPendingJob({ job, machine: machine({ stage: "BOM Issued", currentDepartment: "BOM Issued" }), myDepartments: ["Assembly"], canFinish: true, action: "receive" }), true);
});

// 2026-12-09 12:14 IST — owner's yes in chat: every other stage may be crossed with pending
// jobs open, but Trial → Ready may not (full suite: tests/readyPendingJobs.test.mjs).
test("A machine with an open pending job cannot go from Trial to Ready; pending jobs never block any other stage move (2026-12-09)", async () => {
  const jobs = [{ id: 1, machineId: 7, status: "open", kind: "owed", itemName: "Cover plate", qty: 10, assignedDepartment: "Stores" }];
  const { h } = mtHandlers({ machineLog: [machine({ stage: "Trial", currentDepartment: "Trial" })], pendingHandoverItems: jobs });
  const f = await quiet(() => h.handleFinishTransfer({ machineId: 7, fromDepartment: "Trial", toDepartment: "Ready", trialCertificate: { trialByName: "Nitin", trialBySignature: SIG } }));
  assert.equal(f.success, false);
  assert.match(f.error, /^Cannot move to Ready — 1 pending job still open: Cover plate × 10 \(Stores\)\./);
  const { h: h2 } = mtHandlers({ machineLog: [machine()], pendingHandoverItems: jobs });
  const t = await quiet(() => h2.handleFinishTransfer({ machineId: 7, fromDepartment: "Electrical", toDepartment: "Trial" }));
  assert.equal(t.success, true, String(t.error || ""));
});

test("Part received means fitted: the received part is issued straight to the machine (2026-12-06)", () => {
  assert.deepEqual(PJ.planFitOnReceipt({ stockInwarded: true, itemCode: "MOTOR", category: "Parts", qty: 1, canIssue: true }), { fit: true, why: "" });
  assert.equal(PJ.planFitOnReceipt({ stockInwarded: false, itemCode: "MOTOR", category: "Parts", qty: 1, canIssue: true }).fit, false);
  assert.equal(PJ.fitToastTitle({ serialNo: "SN-7" }), "Part received · fitted to SN-7");
});

// ═════════════════════════════════════════════════════════════════════════
// 3. Ready, Accept and the Trial Certificate
// ═════════════════════════════════════════════════════════════════════════

test("READY is reached only through the Trial Certificate: Change stage to Ready is refused (2026-10-30)", async () => {
  const { h } = mtHandlers({ machineLog: [machine({ stage: "Trial", currentDepartment: "Trial" })] });
  const r = await quiet(() => h.handleUpdateMachineStage(7, "Ready"));
  assert.equal(r.success, false);
  assert.match(r.error, /READY is set only by completing the Trial Certificate/);
});

test("Finish & Transfer to Ready without a Trial Certificate is refused (2026-10-30)", async () => {
  const { h } = mtHandlers({ machineLog: [machine({ stage: "Trial", currentDepartment: "Trial" })] });
  const r = await quiet(() => h.handleFinishTransfer({ machineId: 7, fromDepartment: "Trial", toDepartment: "Ready" }));
  assert.equal(r.success, false);
  assert.match(r.error, /READY needs the Trial Certificate/);
});

test("READY is final: a Ready machine never changes stage again (2026-10-30)", async () => {
  const { h } = mtHandlers({ machineLog: [machine({ stage: "Ready", currentDepartment: "Ready", status: "completed" })] });
  const r = await quiet(() => h.handleUpdateMachineStage(7, "Trial"));
  assert.equal(r.success, false);
  assert.match(r.error, /READY is the final stage/);
});

// Owner's yes 2026-12-15 16:01 IST (Machines → Accept into Ready; Admin / Super Admin by default).
test("Ready accept is admin-only", async () => {
  const user = { id: "u-trial", role: "dept_staff", departments: ["Trial"], username: "rinkesh" };
  const { h } = mtHandlers({
    currentUser: user, authCanDo: canDoFrom("dept_staff"),
    machineLog: [machine({ stage: "Trial", currentDepartment: "Trial" })],
    handovers: [handover({ fromDepartment: "Trial", toDepartment: "Ready" })],
  });
  assert.equal(L.canAcceptHandover(canDoFrom("dept_staff"), "Ready"), false, "client gate");
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG }));
  assert.equal(r.success, false);
  assert.match(r.error, /admin/i);
});

test("A signature is required on every Accept (2026-11-02)", async () => {
  const { h } = mtHandlers({ machineLog: [machine()], handovers: [handover()] });
  for (const signatureSvg of [null, "", "not a drawing"]) {
    const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg }));
    assert.equal(r.success, false);
    assert.equal(r.error, "A digital signature is required to accept a handover.");
  }
});

test("A machine ON HOLD allows only Release: no start production, Change stage, Finish & Transfer, Accept, rack fill / remove / send, pull back, Trial Certificate, Report Issue, During-Work checklist or adding / removing files until the hold is released; viewing stays open (2026-12-09; Report Issue, checklist and files added 2026-12-09 12:09 IST)", async () => {
  const held = machine({ holdActive: true, holdReason: "No power" });
  const { h } = mtHandlers({ machineLog: [held], handovers: [handover()] });
  const a = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG }));
  assert.match(a.error, /ON HOLD — release the hold before accepting/);
  const { h: h2 } = mtHandlers({ machineLog: [held] });
  const f = await quiet(() => h2.handleFinishTransfer({ machineId: 7, fromDepartment: "Electrical", toDepartment: "Trial" }));
  assert.match(f.error, /ON HOLD — release the hold before transferring/);
  // 2026-12-09 (owner) — every other action on a held machine is refused too.
  const B = "Machine is on hold — release it first";
  const rackHeld = machine({ holdActive: true, holdReason: "No power", stage: "BOM Issued", currentDepartment: "BOM Issued" });
  const { h: h3 } = mtHandlers({ machineLog: [rackHeld] });
  assert.match(h3.handleStartProduction([7]).error, /Machine is on hold — release it first/);
  assert.equal((await h3.handleAssignRackSlot(7, "SRM-M-1")).error, B);
  const { h: h4 } = mtHandlers({ machineLog: [held] });
  assert.equal((await quiet(() => h4.handleUpdateMachineStage(7, "Trial"))).error, B);
  const { h: h5 } = mtHandlers({ machineLog: [{ ...held, pendingHandoverId: 11 }], handovers: [handover({ fromDepartment: "Electrical", toDepartment: "Trial" })] });
  assert.equal((await h5.handlePullBackHandover({ handoverId: 11, reason: "wrong" })).error, B);
  // 2026-12-09 12:09 IST (owner: "5 नंबर वाला भी करो, 4 नंबर वाला भी") — Report Issue, the During-Work checklist and
  // adding / removing files are refused too (behaviour: tests/mtHoldBlocksMore.test.mjs).
  const { h: h6 } = mtHandlers({ machineLog: [held], attachments: [{ id: 501, machineId: 7, department: "Electrical", fileName: "a.pdf" }] });
  assert.equal((await h6.handleSubmitDuringWorkChecklist({ machine: held, template: { id: "t1", name: "x", items: [] }, answers: [] })).error, B);
  assert.equal((await h6.handleUploadAttachment({ machineId: 7, department: "Electrical", stage: "Electrical", file: { name: "a.pdf", type: "application/pdf", size: 10 } })).error, B);
  assert.equal((await h6.handleDeleteAttachment(501)).error, B);
  assert.match(readSrc("src/modules/pending-jobs/handlers.js"), /const heldRaise = refuseIfHeld\(machine\); if \(heldRaise\) return heldRaise;/);
});

test("Release ON HOLD needs a written reason of 3+ letters, saved in history and the audit log; every logged-in user may release (2026-12-09)", async () => {
  const held = machine({ holdActive: true, holdReason: "No power", holdAt: new Date().toISOString() });
  let log = [held];
  const staff = { id: "u-staff", role: "Department Staff", name: "Staff", departments: ["Trial"] };
  const { h } = mtHandlers({ currentUser: staff, authCanDo: () => false, machineLog: log, setMachineLog: (fn) => { log = fn(log); } });
  for (const reason of ["", "   ", "ab"]) {
    const r = await h.handleSetMachineHold({ machineId: 7, hold: false, reason });
    assert.equal(r.success, false, JSON.stringify(reason));
    assert.equal(log[0].holdActive, true);
  }
  const ok = await quiet(() => h.handleSetMachineHold({ machineId: 7, hold: false, reason: " power back " }));
  assert.deepEqual(ok, { success: true });
  assert.equal(log[0].holdActive, false);
  assert.match(log[0].history[log[0].history.length - 1].note, /Released from ON HOLD by Staff: power back$/);
});

test("Trial → Ready over the target needs a typed reason (a correction never asks)", () => {
  assert.equal(TC.tcConfirmBlock({ isOverrun: true, editOnly: false, narration: "  " }), TC.TC_REASON_REQUIRED_TEXT);
  assert.equal(TC.tcConfirmBlock({ isOverrun: true, editOnly: false, narration: "motor late" }), "");
  assert.equal(TC.tcConfirmBlock({ isOverrun: true, editOnly: true, narration: "" }), "");
  assert.equal(TC.tcConfirmBlock({ isOverrun: false, editOnly: false, narration: "" }), "");
});

test("The Assembly head starts the build himself; a production head without Finish & Transfer cannot (2026-11-04)", () => {
  assert.equal(L.canStartAssembly(canDoFrom("Production"), ["Assembly"]), true);
  assert.equal(L.canStartAssembly(canDoFrom("Production"), ["Mechanical"]), false);
  assert.equal(L.canStartAssembly(canDoFrom("Admin"), []), true, "admin (updateStage)");
  assert.equal(L.canStartAssembly(() => false, ["Assembly"]), false);
});

test("Only a Super Admin can delete a machine (2026-11-03)", async () => {
  const { h } = mtHandlers({ machineLog: [machine()] });
  const r = await quiet(() => h.handleDeleteMachine({ machineId: 7, reason: "test" }));
  assert.deepEqual(r, { success: false, error: "Only a Super Admin can delete a machine." });
});

test("The sender can take a machine back within 5 minutes, before accept; after that only an admin (2026-11-03)", () => {
  const now = Date.now();
  const sender = { id: "u-mech", role: "dept_staff" };
  const h = handover({ sentAt: new Date(now - 4 * MIN).toISOString() });
  assert.equal(L.SENDER_UNDO_WINDOW_MS, 5 * MIN);
  assert.equal(L.senderUndoState(h, sender, now).allowed, true);
  assert.equal(L.senderUndoState(h, sender, now + 2 * MIN).reason, "expired");
  assert.equal(L.senderUndoState(h, { id: "someone-else" }, now).reason, "other-sender");
  assert.equal(L.senderUndoState({ ...h, status: "accepted" }, sender, now).allowed, false);
  assert.equal(L.canTakeBackHandover(h, { id: "a", role: "Admin" }, now + H), true);
  assert.equal(L.canTakeBackHandover(h, sender, now + H), false);
});

// ═════════════════════════════════════════════════════════════════════════
// 4. Hold, checklists and reasons
// ═════════════════════════════════════════════════════════════════════════

test("Hold reasons are quick buttons plus 'Other' with the worker's own text (2026-11-06)", () => {
  assert.deepEqual([...UX.HOLD_REASON_CHIPS], ["Material not arrived", "Part defective", "No power", "Worker absent", "Waiting for QC", "Other"]);
  assert.equal(UX.composeHoldReason("No power", ""), "No power");
  assert.equal(UX.composeHoldReason("No power", "since 10 am"), "No power — since 10 am");
  assert.equal(UX.composeHoldReason("Other", "  crane broken "), "crane broken");
  assert.equal(UX.holdReasonError("Other", ""), "Write the reason.", "Other needs typed text");
  assert.equal(UX.holdReasonError("", ""), "Pick a reason or write why the machine is being put on hold.");
  const P = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(P, /\{HOLD_REASON_CHIPS\.map\(\(c\) => \(/, "chips are buttons on the hold popup");
});

test("Time ON HOLD does not count toward the department timer (2026-12-06)", () => {
  const noOff = L.normalizeCalendar({ weekly_off_days: [] });
  const t0 = ist("2026-11-02T08:00:00");
  const m = { departmentEnteredAt: new Date(t0).toISOString(), history: [
    { kind: "hold", at: new Date(t0 + 2 * H).toISOString() }, { kind: "hold_released", at: new Date(t0 + 7 * H).toISOString() }] };
  const r = L.machineDeptTimer(m, 8 * 60, t0 + 10 * H, noOff);
  assert.equal(r.actualMinutes, 5 * 60);
  assert.equal(r.isOverrun, false);
});

test("The reason box and mic show only when a checklist point is marked ✗ Not done", () => {
  const C = readSrc("src/modules/machine-tracker/checklists.jsx");
  assert.match(C, /const showWhy = !a\.checked && \(open\.has\(i\) \|\| hasWhy\);/);
  const block = slice(C, "{showWhy && (", "</div>\n            )}");
  assert.match(block, /voice \? voice\(i, a, field\)/, "the mic (voice) is inside the ✗-only block");
  assert.equal((C.match(/voice\(i, a, field\)/g) || []).length, 1, "the mic is rendered nowhere else");
  assert.match(C, /if \(v\) setOpen\(\(prev\) => \{ if \(!prev\.has\(i\)\) return prev; const n = new Set\(prev\); n\.delete\(i\)/, "ticking ✓ closes the box");
});

test("Every unticked checklist point needs a reason and becomes a pending job (2026-10-30)", () => {
  const answers = [{ label: "Bolts", checked: true, remark: "" }, { label: "Oil", checked: false, remark: "", required: true }];
  assert.deepEqual(CK.validateChecklistAnswers(answers).missing, [1]);
  const withWhy = CK.setAnswerRemark(answers, 1, "no oil in store");
  assert.equal(CK.validateChecklistAnswers(withWhy).ok, true);
  const jobs = CK.incompleteChecklistJobs(withWhy, "Before Transfer");
  assert.equal(jobs.length, 1);
  assert.match(jobs[0].description, /Checklist not completed \(Before Transfer\): Oil · Must do/);
  assert.equal(jobs[0].reason, "no oil in store");
});

// ═════════════════════════════════════════════════════════════════════════
// 5. Timers and the working calendar
// ═════════════════════════════════════════════════════════════════════════

test("Timers count only working days: Tuesday (weekly off) is skipped (2026-12-06)", () => {
  const cal = L.normalizeCalendar(null);
  assert.deepEqual(cal.weekly_off_days, [2], "Tuesday is the default weekly off");
  // Mon 12:00 → Wed 12:00 = 48 h on the clock, but Tuesday does not count
  assert.equal(L.workingMinutesBetween(ist("2026-12-07T12:00:00"), ist("2026-12-09T12:00:00"), cal), 24 * 60);
  assert.equal(L.isClosedDay(ist(`${TUE}T10:00:00`), cal), true);
});

test("Timers skip holidays too (2026-12-06)", () => {
  const cal = L.normalizeCalendar({ holidays: [{ date: "2026-12-10", name: "Festival" }] });
  // Wed 00:00 → Fri 00:00 = 48 h, Thursday 10 Dec is a holiday
  assert.equal(L.workingMinutesBetween(ist("2026-12-09T00:00:00"), ist("2026-12-11T00:00:00"), cal), 24 * 60);
  assert.equal(L.dayStatus(ist("2026-12-10T12:00:00"), cal), "holiday");
});

test("An admin can make any off day a working day, and that override wins (2026-12-06)", () => {
  const cal = L.normalizeCalendar({ holidays: ["2026-12-10"], working_days: [TUE, "2026-12-10"] });
  assert.equal(L.dayStatus(ist(`${TUE}T12:00:00`), cal), "working");
  assert.equal(L.dayStatus(ist("2026-12-10T12:00:00"), cal), "working");
  assert.equal(L.workingMinutesBetween(ist(`${TUE}T00:00:00`), ist("2026-12-09T00:00:00"), cal), 24 * 60);
  const heads = WD.setWorkingDay({ departmentHeads: {} }, TUE, true);   // the Settings / bell toggle
  assert.ok(L.readWorkingDays({ departmentHeads: heads }).includes(TUE));
});

test("A working day counts its full 24 hours: there is no factory-hours setting (2026-12-06)", () => {
  const cal = L.normalizeCalendar(null);
  assert.equal(L.workingMinutesBetween(ist("2026-12-07T00:00:00"), ist("2026-12-08T00:00:00"), cal), 24 * 60);
  assert.equal(L.workingMinutesBetween(ist("2026-12-07T22:00:00"), ist("2026-12-07T23:30:00"), cal), 90, "late night counts");
});

test("The working calendar is IST, whatever time zone the phone is set to (2026-12-06)", () => {
  // 23:30 IST on Monday is still Monday (open); 00:30 IST Tuesday is closed — even in New York
  const cal = L.normalizeCalendar(null);
  assert.equal(L.isClosedDay(ist("2026-12-07T23:30:00"), cal), false);
  assert.equal(L.isClosedDay(ist(`${TUE}T00:30:00`), cal), true);
});

test("Times show as 'Xh Ym' under 1 day and 'N days H h' at 1 day or more (2026-12-06)", () => {
  assert.equal(L.formatDuration(45), "45m");
  assert.equal(L.formatDuration(100), "1h 40m");
  assert.equal(L.formatDuration(120), "2h");
  assert.equal(L.formatDuration(1439), "23h 59m");
  assert.equal(L.formatDuration(1440), "1 day");
  assert.equal(L.formatDuration(1440 + 60), "1 day 1 h");
  assert.equal(L.formatDuration(2 * 1440 + 5 * 60 + 40), "2 days 5 h");
});

test("The bell reminds admins 2 days before, 1 day before and on an off day; only Super Admin / Admin change it (2026-12-06)", () => {
  const cal = { weekly_off_days: [2] };
  const fromSun = WD.workDayReminders(ist("2026-12-06T09:00:00"), cal);   // Sunday → Tue is 2 days away
  assert.deepEqual(fromSun.map((r) => [r.date, r.daysAway]), [[TUE, 2]]);
  assert.deepEqual(WD.workDayReminders(ist("2026-12-07T09:00:00"), cal).map((r) => r.daysAway), [1]);
  assert.deepEqual(WD.workDayReminders(ist(`${TUE}T09:00:00`), cal).map((r) => r.daysAway), [0]);
  assert.deepEqual(WD.workDayReminders(ist("2026-12-05T09:00:00"), cal), [], "3 days before: no reminder yet");
  assert.deepEqual([...WD.WORK_DAY_ROLES], ["super_admin", "Admin"]);
  assert.equal(WD.canEditWorkDays({ role: "Production" }, allow), false);
  assert.equal(WD.canEditWorkDays({ role: "Admin" }, allow), true);
});

test("A machine not accepted within 2 hours shows ON HOLD (overdue); a rack machine's clock starts at its release (2026-12-06)", () => {
  const noOff = L.normalizeCalendar({ weekly_off_days: [] });
  const now = ist("2026-12-07T12:00:00");
  assert.equal(L.DEFAULT_ACCEPT_TIMEOUT_MINUTES, 120);
  assert.equal(L.isHoldOverdue(new Date(now - 121 * MIN).toISOString(), 120, now, noOff), true);
  assert.equal(L.isHoldOverdue(new Date(now - 119 * MIN).toISOString(), 120, now, noOff), false);
  const rackHop = { sentAt: new Date(now - 30 * H).toISOString(), releaseRequired: true, releasedAt: new Date(now - MIN).toISOString() };
  assert.equal(L.isHoldOverdue(rackHop, 120, now, noOff), false, "not late the moment it is released");
  assert.equal(L.handoverClockStart({ ...rackHop, releasedAt: null }), null, "no clock while it waits on the rack");
});

test("Near-limit warning at 80% of department time: once, dismissible, never for a machine on hold (2026-11-06)", () => {
  assert.equal(UX.NEAR_LIMIT_SHARE, 0.8);
  const m = { id: 1, departmentEnteredAt: "x" };
  const row = (mm, used) => ({ m: mm, dept: "Mechanical", target: 100, t: { actualMinutes: used, isOverrun: used > 100, overrunMinutes: Math.max(0, used - 100) } });
  assert.equal(UX.nearLimitList([row(m, 79)]).length, 0);
  assert.equal(UX.nearLimitList([row(m, 80)]).length, 1);
  assert.equal(UX.nearLimitList([row(m, 80)], [UX.nearLimitKey(m, "Mechanical")]).length, 0, "dismissed stays dismissed");
  assert.equal(UX.nearLimitList([row({ ...m, holdActive: true }, 95)]).length, 0, "on hold: no warning");
  // the voice popup also skips machines on hold
  const plan = UX.deadlineAlertPlan([{ m: { ...m, holdActive: true }, dept: "Mechanical", level: 100 }], new Set(), new Set());
  assert.equal(plan.alert, null);
});

// ═════════════════════════════════════════════════════════════════════════
// 6. Nothing disappears: archive, Clear Demo Data, Undo
// ═════════════════════════════════════════════════════════════════════════

test("Delete = Archive with Restore: an archived item comes back, nothing is hard-deleted (2026-11-05)", async () => {
  mem.clear();
  SB = false;
  await quiet(() => itemsStore.createItem("Parts", { code: "BOLT", name: "Bolt", unit: "pc", stock: 4, min: 1, category: "Parts" }));
  const del = await quiet(() => itemsStore.deleteItem("Parts", "BOLT"));
  assert.equal(del.success, true);
  assert.equal(del.mode, "archived");
  const archived = await quiet(() => itemsStore.fetchArchivedItems());
  assert.ok(archived.some((x) => x.item.code === "BOLT"), "the row is kept as archived");
  const back = await quiet(() => itemsStore.restoreItem("Parts", "BOLT"));
  assert.equal(back.success, true);
  assert.equal(back.item.stock, 4, "restored with its stock");
  // BOMs and checklists archive the same way; the database forbids DELETE on master data (070)
  assert.equal(AR.isBomArchived(AR.archiveBomDef({ items: [] }, "2026-12-07")), true);
  assert.equal(AR.isBomArchived(AR.restoreBomDef({ retiredAt: "x" })), false);
  assert.equal(AR.isTemplateArchived({ active: false }), true, "a checklist is switched off, not deleted");
  const mig = readSrc("supabase/migrations/070_no_hard_delete.sql");
  assert.match(mig, /CREATE OR REPLACE FUNCTION public\.forbid_hard_delete\(\)/);
  assert.match(mig, /BEFORE DELETE ON public\.%I FOR EACH ROW EXECUTE FUNCTION public\.forbid_hard_delete\(\)/);
});

test("Clear Demo Data: Super Admin / Admin only, typed ARCHIVE, BOMs unticked by default, archives never deletes (2026-12-06)", () => {
  assert.equal(SU.isAdminUser({ role: "super_admin" }), true);
  assert.equal(SU.isAdminUser({ role: "Admin" }), true);
  for (const role of ["Store Manager", "Purchase Manager", "Production", "dept_staff"]) assert.equal(SU.isAdminUser({ role }), false, role);
  const App = readSrc("src/app/App.jsx");
  assert.match(App, /canClearDemoData=\{isAdminUser\(currentUser\)\}/);
  const Inv = readSrc("src/modules/item-master/InventoryPage.jsx");
  assert.match(Inv, /\{canClearDemoData && canDo\("inventory","delete"\) && \(/, "button gate");
  assert.match(Inv, /\{showClearDemo && canClearDemoData && canDo\("inventory","delete"\) && \(/, "modal gate");
  const modal = slice(Inv, "export function ClearDemoDataModal", "const run = async () => {");
  assert.match(modal, /const \[wipeBoms,\s+setWipeBoms\]\s+= useState\(false\);/, "BOMs box starts unticked");
  assert.match(modal, /const armed = confirm\.trim\(\)\.toUpperCase\(\) === "ARCHIVE" && total > 0 && !busy;/);
  const code = Inv.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
  assert.doesNotMatch(code, /ERP_INSTANCE/, "same rule in Trial and Live (no instance gate)");
});

test("An admin can undo a wrong manual Inward / Outward entry from the last 24 hours only (2026-12-05)", () => {
  const now = Date.now();
  const inward = { id: 1, createdAt: new Date(now - 2 * H).toISOString(), code: "A", qty: 5 };
  assert.equal(SU.canUndoEntry("inward", inward, { isAdmin: true, canAdjust: true, now }).ok, true);
  assert.equal(SU.canUndoEntry("inward", inward, { isAdmin: false, canAdjust: true, now }).ok, false);
  assert.equal(SU.canUndoEntry("inward", { ...inward, createdAt: new Date(now - 25 * H).toISOString() }, { isAdmin: true, canAdjust: true, now }).ok, false);
  assert.match(SU.canUndoEntry("inward", { ...inward, fromPO: true }, { isAdmin: true, canAdjust: true, now }).reason, /Reverse Receive/);
  assert.equal(SU.checkInwardUndoStock(3, 5).ok, false, "never below zero");
});

// ═════════════════════════════════════════════════════════════════════════
// 7. Stock, purchase and Item Master
// ═════════════════════════════════════════════════════════════════════════

test("The inward row of a PO receive is the qty that actually arrived (2026-12-05, migration 075)", () => {
  const lines = [{ code: "A", qty: 100 }, { code: "B", qty: 10 }];
  const arrived = [100, 0];                       // B did not come
  const qtyAt = (_li, i) => arrived[i];
  const plan = RM.planPendingFill(lines, qtyAt, [{ id: 1, code: "A", pendingQty: 30, issueId: "I1" }]);
  assert.equal(plan.A.deduct, 30, "30 go to the waiting machine");
  assert.deepEqual(RM.netByCode(lines, qtyAt, plan), { A: 70, B: 0 }, "stock gets the rest");
  const rows = RM.inwardRowsAfterFill(lines, RM.receivedByCode(lines, qtyAt));
  assert.deepEqual(rows.map((r) => [r.li.code, r.qty]), [["A", 100]], "row = 100 arrived, not 70; nothing arrived = no row");
  const Hp = readSrc("src/modules/order-pipeline/handlers.js");
  assert.match(Hp, /const inwardEntries = inwardRowsAfterFill\(po\.lineItems \|\| \[\], arrivedByCode\)/);
});

test("Editing an item never changes its stock (stock moves only through the stock engine)", async () => {
  const writes = [];
  const builder = () => {
    const b = {}; let w = false;
    for (const m of ["select", "eq", "neq", "in", "order", "limit", "range", "is", "not", "update", "insert", "upsert", "delete"]) {
      b[m] = (...args) => { if (["update", "insert", "upsert", "delete"].includes(m)) { w = true; writes.push({ op: m, row: args[0] }); } return b; };
    }
    const settle = () => Promise.resolve(w ? { data: [{ id: 1, code: "BOLT" }], error: null } : { data: null, error: null });
    b.single = settle; b.maybeSingle = settle; b.then = (ok, err) => settle().then(ok, err);
    return b;
  };
  CLIENT = { from: builder, rpc: async () => ({ data: null, error: null }) };
  SB = true;
  try {
    await quiet(() => itemsStore.updateItem("BOLT", "Parts", { id: 1, code: "BOLT", name: "Bolt M8", unit: "pc", min: 2, stock: 999, status: "safe" }, "Parts"));
  } finally { SB = false; CLIENT = null; }
  const updates = writes.filter((w) => w.op === "update");
  assert.ok(updates.length > 0, "an update was sent");
  for (const u of updates) {
    for (const k of ["stock", "status", "reserved_stock", "available_stock"]) assert.equal(k in u.row, false, `edit must not write ${k}`);
  }
  assert.ok(!writes.some((w) => w.op === "delete"));
});

test("Item status: stock ≤ 0 or below 15% of minimum is Critical, at or below minimum is Low, else Safe", async () => {
  const { recomputeStatus } = await import("../src/shared/format.js");
  assert.equal(recomputeStatus(0, 10), "critical");
  assert.equal(recomputeStatus(1, 10), "critical");
  assert.equal(recomputeStatus(1.4, 10), "critical", "just under 15% of minimum");
  assert.equal(recomputeStatus(1.5, 10), "warning", "exactly 15% of minimum is Low, not Critical");
  assert.equal(recomputeStatus(2, 10), "warning");
  assert.equal(recomputeStatus(5, 10), "warning");
  assert.equal(recomputeStatus(10, 10), "warning");
  assert.equal(recomputeStatus(11, 10), "safe");
});

test("Idle stock = stock > 0 and no movement for 90 days; show-only (2026-12-05)", () => {
  assert.equal(IS.IDLE_DAYS, 90);
  assert.equal(IS.idleStatus({ stock: 5 }, "2026-09-01", "2026-12-01").idle, true);
  assert.equal(IS.idleStatus({ stock: 5 }, "2026-11-01", "2026-12-01").idle, false);
  assert.equal(IS.idleStatus({ stock: 0 }, "2026-01-01", "2026-12-01").idle, false, "no stock = not idle");
});

test("Only a Super Admin can Reverse Receive or delete a PO record", () => {
  const Hp = readSrc("src/modules/order-pipeline/handlers.js");
  const rev = slice(Hp, "const handleReverseReceive", "\n  };");
  assert.match(rev, /if \(currentUser\?\.role !== "super_admin"\) return \{ success: false, error: "Only Super Admin can reverse received POs" \};/);
  const del = slice(Hp, "const handleDeletePO", "\n  };");
  assert.match(del, /const isSuperAdmin = currentUser\?\.role === "super_admin";/);
});

// ═════════════════════════════════════════════════════════════════════════
// 8. Logins, roles and screens
// ═════════════════════════════════════════════════════════════════════════

test("Only Super Admin manages logins (Add, Edit, Reset PW, Disable, Delete) (2026-12-06)", () => {
  assert.equal(UE.canManageLogins({ supabase: true, isSuperAdmin: false }), false);
  assert.equal(UE.canManageLogins({ supabase: true, isSuperAdmin: true }), true);
  assert.equal(UE.SUPER_ADMIN_ONLY_NOTE, "Only Super Admin can manage logins");
  const U = readSrc("src/modules/users-roles/UserManagementPage.jsx");
  assert.match(U, /const canManage = canManageLogins\(\{ supabase: isSupabaseEnabled\(\), isSuperAdmin \}\);/);
});

test("The store keeper sees Machine Tracker read-only (browse departments, rack fill / direct-production issue, parts to give); no production actions (2026-12-31)", () => {
  // owner 2026-12-31 10:16 + 10:25 (replaces 2026-11-04 "does not see Machine Tracker")
  // The page is given to the role in Role Management (Live's Store Manager has it, with accept / finish / release
  // off); the built-in default and migration 092's row are unchanged. With no production action the view is read-only.
  const sm = DEFAULT_ROLES["Store Manager"];
  assert.equal(sm.actions.outward.bom, true, "BOM issue / Fill Rack / Direct Production stay");
  assert.equal(sm.actions.machines.updateStage, false);
  assert.ok(!sm.actions.machines.release, "no rack release for the store");
  const MP = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(MP, /const isStoreDesk = staffMode && !isProdHead && !isFloorLogin && !hasDepartments && canDo\("outward", "bom"\);/);
  assert.match(MP, /if \(isStoreDesk\) return <StoreDeskView /);
  assert.equal((MP.match(/isProdHead \|\| isAssemblyFloor \|\| isStoreDesk/g) || []).length, 2, "the store sees the Production Rack View");
  const SD = readSrc("src/modules/machine-tracker/StoreDeskView.jsx");
  for (const word of ["onAcceptHandover", "onFinishTransfer", "onUpdateStage", "onPutOnHold"]) assert.ok(!SD.includes(word), `store desk has no ${word}`);
});

test("The Ready popup and the Data health check are for Super Admin / Admin only (2026-12-05)", () => {
  assert.equal(RP.isReadyPopupRole({ role: "super_admin" }), true);
  assert.equal(RP.isReadyPopupRole({ role: "Admin" }), true);
  for (const role of ["Production", "dept_staff", "Store Manager", "Purchase Manager"]) assert.equal(RP.isReadyPopupRole({ role }), false, role);
});

test("ERP screens are English only: the Hindi guard stays in place and is not widened (2026-12-05)", () => {
  assert.ok(existsSync(new URL("./englishOnlyUi.test.mjs", import.meta.url)));
  const G = readSrc("tests/englishOnlyUi.test.mjs");
  assert.match(G, /const DEVANAGARI = \/\[ऀ-ॿ\]\/;/);
  assert.match(G, /const SPEECH_FILES = new Set\(\["utils\/voiceSearch\.js", "utils\/voiceNote\.js"\]\);/, "allowlist = voice INPUT parsers only");
  assert.match(G, /assert\.deepEqual\(hits, \[\]/);
});

test("The Dashboard always opens on the Line view; 3D only when tapped and never remembered (2026-11-06)", () => {
  const P = readSrc("src/modules/dashboard/ProductionLinePanel.jsx");
  assert.match(P, /const \[view, setView\] = useState\("line"\);/);
  const keys = new Set([...P.matchAll(/localStorage\.(?:get|set)Item\("([^"]+)"/g)].map((m) => m[1]));
  assert.deepEqual([...keys], ["erp_dash_line_open"], "only Hide/Show is remembered, never the 3D view");
});

test("The tap vibration is very light (10 ms) and on unless switched off (2026-11-06)", () => {
  assert.ok(HP.HAPTIC_MS > 0 && HP.HAPTIC_MS <= 15);
  assert.equal(HP.readHapticPref({ getItem: () => null }), true);
  assert.equal(HP.readHapticPref({ getItem: () => "off" }), false);
});

// Owner 2026-12-09 12:22 IST (labels 13:22: "Check By Service Engineer", "Assisted By (Technician)"): "एक मेन साइन होगी … और साइन का ऑप्शन 3 भी दे सकते हो … अगर खाली 3 में से दो ने ही किए तो रिपोर्ट में 2 ही साइन दिखनी चाहिए".
// Rule 18 (overrun reason) is unchanged; this sits beside it.
test("Trial Certificate sign-off: the main signer (Machine Set and Trial By, name + signature) is required to confirm; optional Check By Service Engineer and Assisted By (Technician); reports show only who signed (2026-12-09)", () => {
  const SVG = "<svg/>";
  assert.deepEqual(TC.tcMainSignMissing({ checkByName: "S", checkBySignature: SVG }), ["name", "signature"]);
  assert.deepEqual(TC.tcMainSignMissing({ trialByName: "T", trialBySignature: SVG }), []);
  const main = { trialByName: "T", trialBySignature: SVG };
  assert.equal(TC.tcSigners(main).length, 1);
  assert.equal(TC.tcSigners({ ...main, checkByName: "S", checkBySignature: SVG }).length, 2);
  assert.equal(TC.tcSigners({ ...main, checkByName: "S", checkBySignature: SVG, helper2Name: "H", helper2Signature: SVG }).length, 3);
  assert.equal(TC.tcSigners({ ...main, checkByName: "S", checkBySignature: SVG })[1].title, "Check By Service Engineer", "old checkBy data keeps its label");
  assert.equal(TC.tcSigners({ ...main, helper2Name: "A", helper2Signature: SVG })[1].title, "Assisted By (Technician)");
  assert.equal(TC.tcSigners({ ...main, checkByName: "S" }).length, 1, "a co-signer name without a signature is not a signer");
  const M = readSrc("src/modules/trial-certificate/TrialCertificateModal.jsx");
  assert.match(M, /if \(mainMissing\.length > 0\) \{\s*showStage\("edit"\);\s*setFormError\(TC_MAIN_SIGN_TEXT\);/);
});

// Owner 2026-12-14 14:40 IST, after the 14:39 Live incident (PR #617: an import hidden after a `//` comment →
// "TrialGroupControls is not defined" crashed every Active Builds machine card): "गलती हो ही ना वैसा काम करो,
// गलती तो करनी ही नहीं है, और कभी हो ही ना सके उसके लिए काम कर लो। ओनर एमडी में डाल दो, आपको ये पढ़ के ही काम करना है".
test("No mistake may reach Live. Every change must pass the static safety check (undefined names), unit tests, build, and a smoke e2e that opens every main page and every Machine Tracker card for each role, BEFORE Live promotion. Fast mode may skip waiting for the full e2e only for the Trial merge — never for Live. (2026-12-14)", async () => {
  // 1. the static check exists and catches the incident shape
  const { checkSource } = await import("../scripts/check-undefined.mjs");
  const incident = `import { a } from "./a.js";   // note; import { TrialGroupControls } from "./T.jsx";\nexport const C = () => <div>{a}<TrialGroupControls /></div>;\n`;
  const names = checkSource(incident).map((f) => `${f.rule}:${f.name}`);
  assert.ok(names.includes("undefined-name:TrialGroupControls"), names.join(", "));
  assert.ok(names.some((n) => n.startsWith("import-in-comment:")), names.join(", "));
  // 2. it runs in the required `ci` job, before tests + build, and inside npm test (so Live's npm test runs it too)
  const CI = readSrc(".github/workflows/ci.yml");
  const ciJob = CI.slice(CI.indexOf("\n  ci:\n"), CI.indexOf("\n  health:\n"));
  assert.match(ciJob, /run: node scripts\/check-undefined\.mjs\n/);
  assert.ok(ciJob.indexOf("node scripts/check-undefined.mjs") < ciJob.indexOf("npm test > unit.log"), "static check runs before tests + build");
  assert.match(readSrc("tests/checkUndefined.test.mjs"), /the whole of src\/ has no undefined names/);
  assert.match(ciJob, /npm test > unit\.log/); assert.match(ciJob, /npm run build > build\.log/);
  // 3. the smoke e2e opens every main page and every Machine Tracker card list for each role, and is always picked
  const PS = readSrc("tests/e2e/page-smoke.mjs");
  assert.match(PS, /\["admin", "admin123", "admin"\], \["head", "head123", "production head"\], \["mech", "mech123", "staff \(Mechanical\)"\]/);
  assert.match(PS, /if \(label === "Machine Tracker"\) await mtCardSweep\(p, who, errs\);/);
  assert.match(PS, /\[data-summary-card\]:visible/);
  assert.match(PS, /Active Builds machine cards are on screen/);
  assert.match(PS, /Machine Tracker shows working machine cards/);
  assert.match(PS, /document\.querySelector\("\[data-safe-boundary\]"\)/);
  const PY = readSrc("scripts/e2e-pick.py");
  assert.match(PY, /^ALWAYS = \["page-smoke"\]$/m);
  assert.match(PY, /if app and any\(s not in picked for s in ALWAYS\):\n\s+add\(ALWAYS,/);
  // 4. the rule is written down for every session to read
  assert.match(readSrc("docs/OWNER-RULES.md"), /\| 51 \| No mistake may reach Live\..*never for Live\. Live needs ONE full test run \(ci \+ full `e2e`, never "e2e \(affected\)"\) green on the exact code promoted: either Trial main's own run, or the merged PR head's run when Trial main's tree hash equals that head's tree hash .*\(2026-12-14; one-run rule 2027-01-02 14:02\) \| locked \|/);
  // 5. one full test run on the exact code (owner 2027-01-02 14:02). Behaviour: tests/permanentStandards.test.mjs "rule 51 one-run path".
  const PL = readSrc("scripts/promote-to-live.sh");
  assert.match(PL, /git -C "\$TRIAL_DIR" rev-parse "\$sha\^\{tree\}"/);
  assert.match(PL, /\[\[ "\$mt" =~ \^\[0-9a-f\]\{40\}\$ && "\$mt" == "\$ht" \]\]/, "trees must be real hashes and equal");
  assert.match(PL, /select\(\.name=="e2e" or \.name=="ci"\)/, "only the full e2e gate counts");
  assert.match(PL, /PR_HEAD_E2E_NOT_GREEN/);
  assert.match(PL, /e2e=completed\/success" && echo "\$r" \| grep -q "ci=completed\/success" && break/, "path (a), Trial main's own run, stays");
  assert.match(readSrc("tests/permanentStandards.test.mjs"), /rule 51 one-run path: equal tree but the PR head's e2e is red → refuses/);
});

test("Every LIVE deployment needs the owner's separate, explicit approval for that one release: the promote script refuses unless LIVE_APPROVAL holds the owner's dated words and LIVE_APPROVAL_SHA is the exact Trial main commit approved; the protection is permanent (2026-12-21)", () => {
  // Owner in chat 2026-12-21 19:00 + 19:11 (docs/OWNER-RULES.md rule 52). Behaviour is tested in tests/permanentStandards.test.mjs.
  const S = readSrc("scripts/promote-to-live.sh");
  assert.match(S, /_approval_re='\^20\[0-9\]\{2\}-\[0-9\]\{2\}-\[0-9\]\{2\} \[0-9\]\{2\}:\[0-9\]\{2\} "\[\^"\]\{2,\}"\$'/, "LIVE_APPROVAL must be the owner's dated words");
  assert.match(S, /\*\$'\\n'\*/, "a multi-line LIVE_APPROVAL must be refused");
  assert.match(S, /REFUSED: LIVE_APPROVAL_SHA \(the approved Trial commit\) is missing"; exit 3/);
  assert.match(S, /case "\$sha" in "\$LIVE_APPROVAL_SHA"\*\) ;; \*\) echo "REFUSED: Trial main is now/);
  assert.match(readSrc("docs/OWNER-RULES.md"), /\| 52 \| Every LIVE deployment needs the owner's separate, explicit approval for that one release:.*\(2026-12-21\) \| locked \|/);
  assert.match(readSrc("tests/permanentStandards.test.mjs"), /exits 3 and writes nothing/);
  // 2026-12-24 (owner 10:07, leftovers 5b): ERP LIVE has no scripts/logic-lock.mjs; this line runs wherever the file exists (always in Trial).
  if (existsSync(new URL("../scripts/logic-lock.mjs", import.meta.url))) for (const f of ["scripts/promote-to-live.sh", "tests/permanentStandards.test.mjs"]) assert.match(readSrc("scripts/logic-lock.mjs"), new RegExp(`"${f.replace(/[./]/g, "\\$&")}"`));
});

test("A machine sent by Finish & Transfer belongs to the receiving department until it is accepted: it is counted and listed as the receiver's incoming (waiting to accept), a late accept is the receiver's ON HOLD, never the sender's; a rack-parked hand-over is unchanged, and pull-back returns it to the sender (2026-12-31)", async () => {
  // Owner in chat 2026-12-31 10:13 (docs/OWNER-RULES.md rule 53). Behaviour: tests/ownerDept.test.mjs, tests/e2e/mt-receiver-owns.mjs.
  const OD = await import("../src/utils/ownerDept.js");
  const FL = await import("../src/modules/machine-tracker/mtFlow.js");
  const m = { id: 7, status: "active", stage: "Electrical", currentDepartment: "Electrical", pendingHandoverId: 71 };
  const h = { id: 71, machineId: 7, status: "pending", fromDepartment: "Electrical", toDepartment: "Trial", sentAt: "2026-12-31T00:00:00Z" };
  assert.equal(OD.ownerDeptOf(m, h), "Trial");
  assert.equal(OD.ownerDeptOf(m, { ...h, releaseRequired: true }), "Electrical", "rack-parked: unchanged");
  assert.equal(OD.ownerDeptResolver([{ ...h, status: "cancelled" }])(m), "Electrical", "pull-back: the sender's again");
  const boxes = FL.factoryStages({ active: [m], lateNow: [m], handovers: [h], machineHandover: () => h, deptOf: OD.ownerDeptResolver([h]) });
  assert.equal(boxes.find((b) => b.dept === "Electrical").hold, 0);
  assert.equal(boxes.find((b) => b.dept === "Trial").hold, 1, "rule 33 ON HOLD, under the receiver");
  assert.equal(UX.todayCounts({ handovers: [h], machines: [{ ...m, holdActive: true }], depts: ["Electrical"] }).held, 0);
  assert.equal(UX.todayCounts({ handovers: [h], machines: [{ ...m, holdActive: true }], depts: ["Trial"] }).held, 1);
  const P = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(P, /const ownerOf = \(m\) => ownerDeptOf\(m, machineHandover\(m\), isAwaitingRelease\);/);
  assert.match(P, /deptCounts\(active, ownerOf\)/); assert.match(P, /activeViewList\(active, deptPickOn, ownerOf\)/);
  assert.match(P, /isAwaitingRelease=\{isAwaitingRelease\} deptOf=\{ownerOf\}/); assert.match(P, /machineHandover, isDispatched, deptOf: ownerOf \}/);
  assert.match(P, /if \(sentAwayFromMe\(m\)\) return false;/);
  assert.match(P, /!m\.pendingHandoverId && inMyDept\(m\)\n    && !isSentAhead\(pendingHandoverOf\(m, handovers\), isAwaitingRelease\)\);/);
  assert.ok(OD.OWNER_DEPTS.every((d) => d !== "Ready"), "Trial → Ready stays Trial's until the admin accepts it");
  assert.match(readSrc("docs/OWNER-RULES.md"), /\| 53 \| A machine sent by Finish & Transfer belongs to the receiving department.*\(2026-12-31\) \| locked \|/);
});

test("The receiving department takes its own machine off the rack: any login of the hand-over's department (staff and heads, with Accept machine) taps Take from rack, which opens the same Accept popup; only Confirm Acceptance releases it from the rack and accepts it, Cancel changes nothing; the Production Head / Admin Send off rack stays (2027-01-01)", async () => {
  // Owner in chat 2027-01-01 09:43 + 09:51 (docs/OWNER-RULES.md rule 54). Behaviour: tests/mechTakeFromRack.test.mjs, tests/e2e/mech-take-from-rack.mjs.
  const RT = await import("../src/utils/rackTake.js");
  const h = { id: 9, status: "pending", releaseRequired: true, releasedAt: null, toDepartment: "Mechanical" };
  const can = (acts) => (m, a) => m === "machines" && acts.includes(a);
  assert.equal(RT.mayTakeFromRack({ canDo: can(["accept"]), departments: ["Mechanical"], handover: h }), true, "Mechanical staff");
  assert.equal(RT.mayTakeFromRack({ canDo: can(["accept"]), departments: ["Electrical"], handover: h }), false, "another department");
  assert.equal(RT.mayTakeFromRack({ canDo: can([]), departments: ["Mechanical"], handover: h }), false, "no Accept machine");
  assert.equal(RT.mayTakeFromRack({ canDo: can(["release"]), departments: [], handover: h }), false, "Production Head keeps Send off rack, not the take (it could not accept)");
  assert.equal(RT.mayTakeFromRack({ canDo: can(["configDept", "accept"]), departments: ["Electrical"], handover: h }), false, "configDept outside the department: no take");
  assert.equal(RT.mayTakeFromRack({ canDo: can(["accept"]), departments: ["Mechanical"], handover: { ...h, releasedAt: "x" } }), false, "already released");
  const P = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(P, /if \(handover\.takeFromRack && deptTake\.parked\(handover\)\) return deptTake\.releaseThenAccept\(handover, setAcceptModal\);/);
  assert.match(P, /onOpen=\{\(x\) => openAcceptModal\(\{ \.\.\.x, takeFromRack: true \}\)\}/);
  assert.match(P, /const faceCanSend  = !!faceHo && \(canDo\("machines", "release"\) \|\| isAdminUser\) && !!onReleaseHandover;/, "Send off rack unchanged");
  const M = readSrc("supabase/migrations/119_mt_take_from_rack.sql");
  assert.match(M, /public\.eff_dept\(h\.to_department\) = ANY \(public\.my_departments\(\)\) AND public\.has_permission\('machines', 'accept'\)/);
  assert.doesNotMatch(M, /CREATE POLICY|DROP POLICY|ALTER POLICY/, "no policy widened");
  assert.match(M, /IF NOT COALESCE\(\(/, "fails closed");
  assert.doesNotMatch(M, /has_permission\('machines', '(release|configDept)'\)/, "release / configDept alone never takes");
  assert.match(P, /if \(!acceptModal \|\| \(acceptModal\.busy && !deptTake\.resuming\(\)\)\) return;/, "the sheet stays locked until the accept ends");
  assert.match(readSrc("docs/OWNER-RULES.md"), /\| 54 \| The receiving department takes its own machine off the rack:.*\(2027-01-01\) \| locked \|/);
});
