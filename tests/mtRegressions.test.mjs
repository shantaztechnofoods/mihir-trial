// 2026-12-07 — fix/mt-regressions: the (B)/(C) items of the regression hunt
// (02-transfer, 03-hold-ready, 01-accept, 05-pending, 14-permissions).
// Behaviour tests on the pure helpers + wiring checks on the handlers/screen.
process.env.TZ = "Asia/Kolkata";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  mayAdoptAfterCreateFailure, adoptedAlreadyLinked, isDuplicatePendingError, SENT_ELSEWHERE_MSG,
  followUpRetryGate, retryToastsToClear, followUpRetryDescription, finishVerb,
  holdAllowedByDb, createLostReplyTracker,
} from "../src/modules/machine-tracker/mtSafety.js";
import { canResumeAccept, shouldAutoRepairStuckAccept, moveAcceptedMachineOnce, keyedPendingJobs } from "../src/utils/handoverLogic.js";
import { pickDraft, applyDraft } from "../src/modules/machine-tracker/mtDraft.js";
import { pendingJobActorDepartment, canActOnPendingJob, pendingJobOwnedBy, fitAllowedByDb } from "../src/modules/pending-jobs/pendingJobs.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const H = read("src/modules/machine-tracker/handlers.js");
const P = read("src/modules/machine-tracker/MachinePage.jsx");
const PJ = read("src/modules/pending-jobs/handlers.js");
const slice = (src, a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));
const noSleep = { sleep: async () => {} };

// ── 02 #3 — two phones (same login) press Finish at once ────────────────────
test("02#3 a FIRST-try create refused as 'already in progress' is never adopted", () => {
  assert.equal(isDuplicatePendingError("Handover already in progress for this machine."), true);
  assert.equal(mayAdoptAfterCreateFailure({ retryOfSend: false, error: "Handover already in progress for this machine." }), false);
  // a lost answer (timeout) on the first try, or any retry of the same send, may still adopt its own row
  assert.equal(mayAdoptAfterCreateFailure({ retryOfSend: false, error: "Request timed out" }), true);
  assert.equal(mayAdoptAfterCreateFailure({ retryOfSend: true, error: "Handover already in progress for this machine." }), true);
  assert.equal(adoptedAlreadyLinked({ pendingHandoverId: 42 }, 42), true);
  assert.equal(adoptedAlreadyLinked({ pendingHandoverId: null }, 42), false);
  assert.equal(adoptedAlreadyLinked(null, 42), false);
});
test("02#3 Finish & Transfer: refuses before linking / history / audit / WhatsApp", () => {
  const body = slice(H, "const finishTransferInner", "const saveChecklistOnce");
  assert.match(body, /if \(!mayAdoptAfterCreateFailure\(\{ retryOfSend, error: res\.error \}\)\) return \{ success: false, error: SENT_ELSEWHERE_MSG \};/);
  assert.match(body, /if \(adoptedAlreadyLinked\(linked, res\.handover\.id\)\)/);
  const guard = body.indexOf("adoptedAlreadyLinked(linked");
  for (const later of ["machineAppendHistory(machineId", 'type: "handover_sent"', "sendWhatsApp(settings.waOwnerPhone"]) {
    assert.ok(guard > 0 && guard < body.indexOf(later), `the guard runs before ${later}`);
  }
  assert.ok(SENT_ELSEWHERE_MSG.includes("another phone"));
});

// ── 02 #4 — "tap to retry" checks the hand-over and clears after Undo ───────
test("02#4 Retry is refused for a cancelled hand-over, kept when it cannot be read", () => {
  assert.equal(followUpRetryGate({ id: 5, status: "cancelled" }), "cancelled");
  assert.equal(followUpRetryGate({ id: 5, status: "pending" }), "run");
  assert.equal(followUpRetryGate({ id: 5, status: "accepted" }), "run");
  assert.equal(followUpRetryGate(null), "unknown");
  const body = slice(H, "const saved = await runPendingSaves(followUps);", "return { success: true, handover: res.handover };");
  assert.match(body, /followUpRetryGate\(await fetchHandoverById\(res\.handover\.id\)\)/);
  assert.ok(body.indexOf("followUpRetryGate(") < body.indexOf("runPendingSaves(tasks)"), "checked before any save");
  assert.match(body, /if \(gate === "cancelled"\) return \{ success: false, cancelled: true/);
});
test("02#4 the retry toast closes itself when its hand-over is taken back", () => {
  const open = { 5: "mt-retry-5", 6: "mt-retry-6" };
  assert.deepEqual(retryToastsToClear(open, [{ id: 5, status: "cancelled" }, { id: 6, status: "pending" }]), ["5"]);
  assert.deepEqual(retryToastsToClear(open, []), []);
  assert.match(P, /for \(const id of retryToastsToClear\(retryToastsRef\.current, handovers\)\) \{\s*sonnerToast\.dismiss\(retryToastsRef\.current\[id\]\);/);
  assert.match(P, /if \(again && again\.cancelled\) \{/);
});

// ── 02 #1 — one message, not two ────────────────────────────────────────────
test("02#1 a failed follow-up save shows only the retry toast (no second red toast)", () => {
  const body = slice(H, "const followUps = [];", "const saved = await runPendingSaves(followUps);");
  assert.doesNotMatch(body, /flashSaveError\(/, "no per-item red toast for Finish follow-ups");
  assert.equal(followUpRetryDescription([{ label: "Paint", error: "your role cannot save pending jobs (it needs the Machines → Accept permission) — ask your admin" }, { label: "Bolt" }]),
    "Paint · Bolt — your role cannot save pending jobs (it needs the Machines → Accept permission) — ask your admin");
  assert.equal(followUpRetryDescription([{ label: "Paint", error: "unknown error" }]), "Paint");
  assert.match(P, /description: followUpRetryDescription\(res\.failedSaves\),/);
});

// ── 02 B#2 — rack return is not "sent to Mechanical" ────────────────────────
test("02 B2 a partly-failed rack return says 'back on R-x', not 'sent to Mechanical'", () => {
  assert.equal(finishVerb({ bomKey: "M1", toDepartment: "Mechanical", backToRack: true, rackLabel: "R-3" }), "M1 · Assembled — back on R-3");
  assert.equal(finishVerb({ bomKey: "M1", toDepartment: "Mechanical" }), "M1 sent to Mechanical");
  assert.doesNotMatch(P, /offerFollowUpRetry\(res, `\$\{machine\.bomKey\} sent to \$\{toDepartment\}`\)/);
  assert.match(P, /offerFollowUpRetry\(res, finishVerb\(\{ bomKey: machine\.bomKey, toDepartment, backToRack,/);
});

// ── 03 #1 — Hold / Resume follows the database rule ─────────────────────────
test("03#1 a receiving-department worker gets no Resume on a machine still in the sender's department", () => {
  const can = (allowed = []) => (mod, act) => mod === "machines" && allowed.includes(act);
  const m = { currentDepartment: "Mechanical", stage: "Mechanical", holdActive: true };
  assert.equal(holdAllowedByDb({ canDo: can(["finishTransfer"]), departments: ["Electrical"], machine: m }), false, "receiver: DB refuses");
  assert.equal(holdAllowedByDb({ canDo: can(["finishTransfer"]), departments: ["Mechanical"], machine: m }), true, "sender's department");
  assert.equal(holdAllowedByDb({ isAdmin: true, departments: ["Electrical"], machine: m }), true);
  assert.equal(holdAllowedByDb({ canDo: can(["updateStage"]), departments: ["Electrical"], machine: m }), true, "dept_unscoped");
  assert.equal(holdAllowedByDb({ canDo: can(["release"]), departments: ["Electrical"], machine: m }), true, "dept_unscoped");
  assert.equal(holdAllowedByDb({ canDo: can(["finishTransfer"]), departments: ["Assembly"], machine: { currentDepartment: "BOM Issued" } }), true, "BOM Issued counts as Assembly");
  assert.equal(holdAllowedByDb({ canDo: can(["finishTransfer"]), departments: [], machine: m }), true, "no department list: unchanged");
  assert.equal(holdAllowedByDb({ canDo: can(["finishTransfer"]), departments: ["Mechanical"], machine: null }), false);
  assert.doesNotMatch(P, /assignedDepartments\.includes\(h\.toDepartment\)/, "the receiving-department clause is gone from the screen");
  assert.doesNotMatch(H, /waitingTo && myDepts\.includes\(waitingTo\)/, "…and from the handler");
});

// ── 03 #2 / 01 #5 / 01 #6 — a half-saved Accept can be finished by anyone allowed ──
const halfAccepted = (to = "Ready") => ({ id: 9, status: "accepted", acceptedBy: "u-admin-1", toDepartment: to, fromDepartment: "Trial", machineId: 3 });
const stuckMachine = { id: 3, pendingHandoverId: 9 };
test("03#2 another admin can press Accept again on a half-saved Accept into Ready", () => {
  assert.equal(canResumeAccept(halfAccepted(), stuckMachine, { id: "u-admin-2", role: "Admin", departments: [] }), true);
  assert.equal(canResumeAccept(halfAccepted(), stuckMachine, { id: "u-admin-1", role: "Admin" }), true, "the accepter");
  assert.equal(canResumeAccept(halfAccepted("Electrical"), stuckMachine, { id: "u5", role: "dept_staff", departments: ["Electrical"] }), true, "receiving department");
  assert.equal(canResumeAccept(halfAccepted("Electrical"), stuckMachine, { id: "u6", role: "dept_staff", departments: ["Assembly"] }), false, "another department");
  assert.equal(canResumeAccept(halfAccepted(), { id: 3, pendingHandoverId: null }, { id: "u-admin-2", role: "Admin" }), false, "machine already moved");
  assert.equal(canResumeAccept({ ...halfAccepted(), status: "pending" }, stuckMachine, { id: "u-admin-2", role: "Admin" }), false);
  // both call sites pass the user object (not only the id)
  assert.match(H, /canResumeAccept\(handover, machineLog\.find\(\(m\) => sameId\(m\.id, handover\.machineId\)\), currentUser, authCanDo\)/);
  assert.match(P, /!canResumeAccept\(live, liveMachine, currentUser, canDo\)/);
});
test("01#6 the automatic repair runs on an admin's screen without departments (Ready is nobody's department)", () => {
  assert.equal(shouldAutoRepairStuckAccept({ id: "u-admin-2", role: "Admin", departments: [] }, halfAccepted()), true);
  assert.equal(shouldAutoRepairStuckAccept({ id: "u-sa", role: "super_admin" }, halfAccepted()), true);
  assert.equal(shouldAutoRepairStuckAccept({ id: "u5", role: "dept_staff", departments: ["Electrical"] }, halfAccepted("Electrical")), true);
  assert.equal(shouldAutoRepairStuckAccept({ id: "u6", role: "dept_staff", departments: ["Assembly"] }, halfAccepted("Electrical")), false);
});

// ── 01 #1 — the acceptance audit survives a lost reply ──────────────────────
function fakeMachineDb({ loseFirstReply = false } = {}) {
  const row = { stage: "Trial", pendingHandoverId: 9 };
  let writes = 0;
  return {
    row, writes: () => writes,
    readLock: async () => ({ pendingHandoverId: row.pendingHandoverId, stage: row.stage }),
    write: async (expectedStage) => {
      if (expectedStage && row.stage !== expectedStage) return { success: false, stale: true };
      writes++; row.stage = "Ready"; row.pendingHandoverId = null;
      if (loseFirstReply && writes === 1) throw new Error("Request timed out");   // committed, answer lost
      return { success: true };
    },
  };
}
test("01#1 this device's committed-but-lost move is still reported as its own (audit written)", async () => {
  const db = fakeMachineDb({ loseFirstReply: true });
  const T = createLostReplyTracker();
  const raw = await moveAcceptedMachineOnce({ handoverId: 9, toDepartment: "Ready", readLock: db.readLock, write: T.wrap(9, db.write), retry: noSleep });
  assert.equal(raw.alreadyMoved, true, "without the fix the handler skipped the audit");
  const r = T.settle(9, raw);
  assert.equal(r.success, true);
  assert.equal(r.alreadyMoved, false, "→ handleAcceptHandover writes handover_accepted / machine_completed");
  assert.equal(db.writes(), 1, "moved once");
});
test("01#1 a machine another device moved stays 'already moved' (no second audit)", async () => {
  const db = fakeMachineDb();
  db.row.stage = "Ready"; db.row.pendingHandoverId = null;
  const T = createLostReplyTracker();
  const r = T.settle(9, await moveAcceptedMachineOnce({ handoverId: 9, toDepartment: "Ready", readLock: db.readLock, write: T.wrap(9, db.write), retry: noSleep }));
  assert.equal(r.alreadyMoved, true);
});
test("01#1 a failed move keeps the mark, so 'Accept again' that finds it moved still audits", async () => {
  const T = createLostReplyTracker();
  const fail = await moveAcceptedMachineOnce({ handoverId: 9, readLock: async () => ({ pendingHandoverId: 9, stage: "Trial" }),
    write: T.wrap(9, async () => { throw new Error("timeout"); }), retry: { attempts: 2, ...noSleep } });
  assert.equal(T.settle(9, fail).success, false);
  const again = T.settle(9, { success: true, alreadyMoved: true });
  assert.equal(again.alreadyMoved, false);
  assert.match(H, /const r = acceptMoveReplies\.settle\(handoverId, await moveAcceptedMachineOnce\(\{/);
  assert.match(H, /write: acceptMoveReplies\.wrap\(handoverId, /);
});

// ── 01 #14 (coordinator "#6") — no previous person's signature in a draft ───
test("01 signature: a draft's signature is restored only for the same signed-in user", () => {
  const fresh = { sigSvg: null, acceptMain: "", acceptTeamMembers: [], checklistAnswers: [], pendingItemsToRaise: [], newPendingText: "", holdReason: "" };
  const d = pickDraft("accept", { ...fresh, sigSvg: "<svg>ravi</svg>", holdReason: "No crane" }, 7, "u-ravi");
  assert.equal(d.by, "u-ravi");
  const other = applyDraft("accept", fresh, d, "u-sonu");
  assert.equal(other.state.sigSvg, null, "Sonu never gets Ravi's signature");
  // fix/session-user-race-0101 (owner 2027-01-01 10:15): drafts are per user now — nothing of
  // Ravi's entry comes back for Sonu (was: everything but the signature).
  assert.equal(other.state.holdReason, "", "another user's draft is not restored at all");
  assert.equal(other.restored, false);
  assert.equal(applyDraft("accept", fresh, { ...d, by: "" }, "u-sonu").state.holdReason, "No crane", "an old draft without an owner: as before");
  assert.equal(applyDraft("accept", fresh, d, "u-ravi").state.sigSvg, "<svg>ravi</svg>");
  assert.equal(applyDraft("accept", fresh, { ...d, by: "" }, "u-ravi").state.sigSvg, null, "an old draft without an owner: no signature");
  assert.match(P, /pickDraft\("accept", acceptModal, acceptModal\.handover\.id, currentUser\?\.id\)/);
  assert.match(P, /applyDraft\("accept", freshAccept, acceptDraft, currentUser\?\.id\)/);
});

// ── 05 #2 — an admin's close / receipt is not filed under "Admin" ───────────
test("05#2 an admin without a department records the machine's current department", () => {
  const job = { assignedDepartment: "Electrical" };
  assert.equal(pendingJobActorDepartment({ currentUser: { role: "Admin", departments: [] }, job, machine: { currentDepartment: "Trial" } }), "Trial");
  assert.equal(pendingJobActorDepartment({ currentUser: { role: "super_admin" }, job, machine: { stage: "Mechanical" } }), "Mechanical");
  assert.notEqual(pendingJobActorDepartment({ currentUser: { role: "Admin" }, job, machine: null }), "Admin");
  // receipt by a user without departments: the job's department first, as in 950a982
  assert.match(PJ, /const receivedInDepartment = \(myDepts\(\)\.length \? pendingJobActorDepartment\(\{ currentUser, job: p, machine \}\) : ""\) \|\| p\.assignedDepartment \|\|/);
});

// ── 05 #3 / #4 — During-Work Checks save only (no jobs, so no repeat jobs) ──
test("05#3/#4 During-Work Checks save the checklist and raise no pending job", () => {
  const dw = slice(P, "const submitDuringWork = async", "const startChkTemplate");
  assert.match(dw, /onSubmitDuringWorkChecklist\?\.\(\{ machine, template, answers \}\)/);
  assert.doesNotMatch(dw, /onRaisePendingItem|incompleteChecklistJobs/);
  assert.match(dw, /raisesJob: false/);
});

// ── 01 #2 / 05 #1 — Accept-time jobs "raised in" the sender again ───────────
test("05#1 Accept-time fault jobs are raised in the SENDING department (as before)", () => {
  const acc = slice(H, "const saveAcceptExtras = async", "// Migration 028 — snapshot the Before-Receive");
  assert.match(acc, /raisedInDepartment: handover\.fromDepartment,/);
  assert.doesNotMatch(acc, /raisedInDepartment: handover\.toDepartment/);
  assert.match(acc, /assignedDepartment: handover\.fromDepartment,/);
});

// ── 05 #5 — identical rows are saved as typed ───────────────────────────────
test("05#5 two identical rows typed at Accept are two jobs again, each with its own key", () => {
  const b = { description: "Missing part: Bearing × 1", itemCode: "B1", qty: 1 };
  const rows = keyedPendingJobs([b, { ...b }, { ...b, partSerialNo: "S-2" }], "fault", { keepDuplicates: true });
  assert.equal(rows.length, 3);
  assert.equal(new Set(rows.map((r) => r.key)).size, 3, "distinct keys → a resume saves each once");
  assert.equal(keyedPendingJobs([b, { ...b }], "fault").length, 1, "default unchanged for other callers");
  assert.equal(rows[0].key, keyedPendingJobs([b], "fault")[0].key, "the first copy keeps its old key");
});

// ── 14 #1 #2 #5 #6 — who may press Part received / Work completed / Close job ──
test("14#1 the department holding the machine may complete / receive (as before)", () => {
  const job = { assignedDepartment: "Mechanical" };   // an Accept-time job owed by the sender
  const mach = { currentDepartment: "Electrical" };
  for (const action of ["complete", "receive"]) {
    assert.equal(canActOnPendingJob({ job, machine: mach, myDepartments: ["Electrical"], canFinish: true, action }), true, action);
  }
  assert.equal(canActOnPendingJob({ job, machine: mach, myDepartments: ["Trial"], canFinish: true }), false);
});
test("14#2 Assembly may mark Part received on a Stores job of its machine", () => {
  const stores = { assignedDepartment: "Stores", itemCode: "P1" };
  assert.equal(canActOnPendingJob({ job: stores, machine: { currentDepartment: "Assembly" }, myDepartments: ["Assembly"], canFinish: true, action: "receive" }), true);
});
test("14#5 'BOM Issued' (on the rack) counts as Assembly", () => {
  assert.equal(pendingJobOwnedBy({ assignedDepartment: "" }, { currentDepartment: "BOM Issued" }, ["Assembly"]), true);
  assert.equal(canActOnPendingJob({ job: { assignedDepartment: "Stores" }, machine: { stage: "BOM Issued" }, myDepartments: ["Assembly"], canFinish: true, action: "receive" }), true);
});
test("14#6 Part received is hidden when the database would refuse it (non-admin, no departments)", () => {
  const job = { assignedDepartment: "Electrical", itemCode: "P1" };
  assert.equal(canActOnPendingJob({ job, machine: null, myDepartments: [], canFinish: true, action: "receive", dbScoped: true }), false);
  assert.equal(canActOnPendingJob({ job, machine: null, myDepartments: [], canFinish: true, action: "receive", dbScoped: false }), true, "local mode unchanged");
  assert.equal(canActOnPendingJob({ job: { assignedDepartment: "Stores" }, myDepartments: [], canInward: true, action: "receive", dbScoped: true }), true, "Stores + inward still");
  assert.equal(canActOnPendingJob({ job, machine: null, myDepartments: [], canFinish: true, unscoped: true, action: "receive", dbScoped: true }), true, "dept_unscoped (updateStage / configDept / release) may still receive (058)");
  // fit_pending_part (078) rule: the job's department (or the machine's when unassigned), admin, or Stores + inward
  assert.equal(fitAllowedByDb({ job, myDepartments: ["Electrical"], canFinish: true }), true);
  assert.equal(fitAllowedByDb({ job, machine: { currentDepartment: "Trial" }, myDepartments: ["Trial"], canFinish: true }), false, "holding dept: receipt only, no fit call");
  assert.equal(fitAllowedByDb({ job: { assignedDepartment: "" }, machine: { currentDepartment: "BOM Issued" }, myDepartments: ["Assembly"], canFinish: true }), true);
  assert.equal(fitAllowedByDb({ job, isAdmin: true }), true);
  assert.match(P, /action: "receive", dbScoped: isSupabaseEnabled\(\) \}\);/);
  assert.match(PJ, /&& \(!supa \|\| fitAllowedByDb\(\{ job: p, machine,/);
});

// ── watcher review (7 Dec): permission function for the auto-repair; Work completed where the DB refuses ──
test("watcher: App.jsx auto-repair passes the permission function (updateStage / release users are unscoped)", () => {
  const can = (allowed) => (mod, act) => mod === "machines" && allowed.includes(act);
  const h = halfAccepted("Electrical");
  assert.equal(shouldAutoRepairStuckAccept({ id: "u-head", role: "Production Head", departments: ["Assembly"] }, h, can(["release"])), true);
  assert.equal(shouldAutoRepairStuckAccept({ id: "u-head", role: "Production Head", departments: ["Assembly"] }, h, can([])), false);
  assert.match(read("src/app/App.jsx"), /if \(!shouldAutoRepairStuckAccept\(currentUser, handover, authCanDo\)\) return;/);
});
test("watcher: Work completed / Close job hidden where the database refuses it (no departments, not unscoped)", () => {
  const job = { assignedDepartment: "Electrical" };
  assert.equal(canActOnPendingJob({ job, myDepartments: [], canFinish: true, action: "complete", dbScoped: true }), false);
  assert.equal(canActOnPendingJob({ job, myDepartments: [], canFinish: true, action: "complete", dbScoped: true, unscoped: true }), true, "dept_unscoped");
  assert.equal(canActOnPendingJob({ job, myDepartments: [], canFinish: true, action: "complete", dbScoped: false }), true, "local mode unchanged");
  assert.match(P, /action: "complete", dbScoped: isSupabaseEnabled\(\), unscoped: dbUnscopedBy\(canDo\) \}\);/);
  assert.match(PJ, /action: "complete", dbScoped: isSupabaseEnabled\(\), unscoped: dbUnscopedBy\(authCanDo\) \}\)\) \{/);
});
