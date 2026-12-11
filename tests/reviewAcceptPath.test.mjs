// 2026-12-06 — combined-review fixes on the Accept path (fix/review-accept-path):
//   #2 a half-saved Accept is moved only once (resume, repair, several devices)
//   #4 one acceptance clock: working minutes everywhere
//   #5 Accept keeps pending rows that differ in serial / notes
//   "Issue now" closes the job; a retried checklist save adopts, never duplicates
process.env.TZ = "America/New_York";   // the calendar must not depend on the device zone
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };

// pending-jobs/handlers imports the WhatsApp module (a .jsx page) only for waAlertTime.
mock.module(new URL("../src/modules/whatsapp/index.js", import.meta.url).href, { namedExports: { waAlertTime: () => "" } });

const L = await import("../src/utils/handoverLogic.js");
const { moveAcceptedMachineOnce, acceptMoveState, acceptTiming, keyedPendingJobs, findSameJob, findSameChecklistResponse,
        idempotentSave, isHoldOverdue, normalizeCalendar, setWorkCalendar } = L;
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const noSleep = { sleep: async () => {} };

// ── #2 — the machine half of Accept is idempotent ───────────────────────────
// A fake machine_log row with the 063 compare-and-set on stage.
function fakeMachineDb() {
  const row = { stage: "Assembly", pendingHandoverId: 42, history: [] };
  let writes = 0;
  return {
    row, writes: () => writes,
    readLock: async () => ({ pendingHandoverId: row.pendingHandoverId, stage: row.stage }),
    write: (by) => async (expectedStage) => {
      if (expectedStage && row.stage !== expectedStage) return { success: false, stale: true, error: "stale" };
      writes++;
      row.history.push({ note: `Accepted into Mechanical (${by})` });
      row.stage = "Mechanical"; row.pendingHandoverId = null;
      return { success: true };
    },
  };
}

test("#2 acceptMoveState: move only while the machine still points at the hand-over", () => {
  assert.equal(acceptMoveState({ pendingHandoverId: 42 }, 42), "move");
  assert.equal(acceptMoveState({ pendingHandoverId: "42" }, 42), "move");
  assert.equal(acceptMoveState({ pendingHandoverId: null }, 42), "done");
  assert.equal(acceptMoveState(null, 42), "unknown");
  // already in the receiving department, or linked to a later hand-over → done
  assert.equal(acceptMoveState({ pendingHandoverId: null, stage: "Mechanical" }, 42, "Mechanical"), "done");
  assert.equal(acceptMoveState({ pendingHandoverId: 77, stage: "Mechanical" }, 42, "Mechanical"), "done");
  // the link was never written but it is still in the sending department → still moved
  assert.equal(acceptMoveState({ pendingHandoverId: null, stage: "Assembly" }, 42, "Mechanical"), "move");
});

test("#2 an Accept whose machine link was never written still moves the machine, once", async () => {
  const db = fakeMachineDb();
  db.row.pendingHandoverId = null;   // half-saved Finish: the link failed
  const [a, b] = await Promise.all(["first", "again"].map((who) =>
    moveAcceptedMachineOnce({ handoverId: 42, toDepartment: "Mechanical", readLock: db.readLock, write: db.write(who), retry: noSleep })));
  assert.equal(db.writes(), 1);
  assert.equal(db.row.stage, "Mechanical");
  assert.equal([a, b].filter((r) => r.success && !r.alreadyMoved).length, 1);
});

test("#2 two repair tablets + 'Accept again' at the same moment: ONE history line, one mover", async () => {
  const db = fakeMachineDb();
  // All three read the lock before any of them writes (the race in the review).
  const lockSeen = await db.readLock();
  let reads = 0;
  const staleRead = async () => (reads++ < 3 ? lockSeen : db.readLock());
  const runs = await Promise.all(["tablet-1", "tablet-2", "accepter"].map((who) =>
    moveAcceptedMachineOnce({ handoverId: 42, toDepartment: "Mechanical", readLock: staleRead, write: db.write(who), retry: noSleep })));
  assert.equal(db.writes(), 1, "the machine is moved exactly once");
  assert.equal(db.row.history.length, 1, "one 'Accepted into' line, not 2-3");
  assert.ok(runs.every((r) => r.success), "nobody is told it failed");
  assert.equal(runs.filter((r) => !r.alreadyMoved).length, 1, "only one caller logs handover_accepted");
});

test("#2 the FIRST attempt also re-reads: a machine already moved is skipped", async () => {
  const db = fakeMachineDb();
  db.row.pendingHandoverId = null; db.row.stage = "Mechanical";
  const r = await moveAcceptedMachineOnce({ handoverId: 42, toDepartment: "Mechanical", readLock: db.readLock, write: db.write("resume"), retry: noSleep });
  assert.equal(r.success, true);
  assert.equal(r.alreadyMoved, true);
  assert.equal(db.writes(), 0);
});

test("#2 a stale answer that is NOT a finished move stays a failure (retry later)", async () => {
  const r = await moveAcceptedMachineOnce({ handoverId: 42,
    readLock: async () => ({ pendingHandoverId: 42, stage: "Assembly" }),
    write: async () => ({ success: false, stale: true, error: "stale" }), retry: noSleep });
  assert.equal(r.success, false);
});

test("#2 wiring: promote uses the once-only move; Accept and repair log only when they moved it", () => {
  const h = read("src/modules/machine-tracker/handlers.js");
  const promote = h.slice(h.indexOf("const promoteAcceptedMachine = async"), h.indexOf("const handleAcceptHandover = async"));
  assert.match(promote, /moveAcceptedMachineOnce\(\{/);
  assert.match(promote, /expectedStage: expectedStage \|\| machine\.stage \|\| null/);
  assert.doesNotMatch(promote, /if \(attempt > 0\)/, "no unchecked first attempt");
  assert.match(h, /if \(promote\.success && !promote\.alreadyMoved\) \{\n\s*logAudit\(\{/);
  const app = read("src/app/App.jsx");
  const rep = app.slice(app.indexOf("repairStuckAcceptRef.current = ("), app.indexOf("const handleRegisterSignature"));
  assert.match(rep, /G && G\.has\(`accept:\$\{handover\.id\}`\)\) return;/, "skips while this device's Accept is in flight");
  assert.match(rep, /G\.run\(`accept:\$\{handover\.id\}`, runRepair\)/, "shares the Accept in-flight key");
  assert.match(rep, /fetchMachineLockState\(machine\.id\), fetchHandoverById\(handover\.id\)/, "database state decides");
  assert.match(rep, /if \(r\.alreadyMoved\) \{ rtHandovers\(\); return; \}/);
  assert.ok(rep.indexOf("if (r.alreadyMoved)") < rep.indexOf("logAudit({"));
  assert.match(read("src/stores/machinesStore.js"), /\.select\("pending_handover_id,status,stage"\)/);
});

// ── #4 — one acceptance clock ───────────────────────────────────────────────
const ist = (s) => new Date(Date.parse(s + "+05:30")).toISOString();
const cal = normalizeCalendar({ weekly_off_days: [2], holidays: [] });   // Tuesday off

test("#4 Mon 23:30 → Wed 00:30 with Tuesday off = 60 working minutes: on time everywhere", () => {
  const h = { sentAt: ist("2026-12-07T23:30:00"), acceptedAt: ist("2026-12-09T00:30:00"), acceptTimeoutMinutes: 120 };
  const t = acceptTiming(h, Date.now(), cal);
  assert.equal(t.minutes, 60);
  assert.equal(t.late, false);
  assert.equal(t.heldMinutes, 0, "the rating is not cut for a closed day");
  // agrees with the late check the Accept sheet uses
  assert.equal(isHoldOverdue(h.sentAt, 120, Date.parse(h.acceptedAt), cal), t.late);
});

test("#4 late by working minutes: held minutes exclude the closed day", () => {
  const h = { sentAt: ist("2026-12-07T20:00:00"), acceptedAt: ist("2026-12-09T02:00:00"), acceptTimeoutMinutes: 120 };
  const t = acceptTiming(h, Date.now(), cal);
  assert.equal(t.minutes, 360);           // 4 h Monday + 2 h Wednesday
  assert.equal(t.late, true);
  assert.equal(t.heldMinutes, 240);
});

test("#4 rack hop: the clock starts at the release; not released = not running", () => {
  const sentAt = ist("2026-12-07T08:00:00");
  assert.equal(acceptTiming({ sentAt, releaseRequired: true, releasedAt: null, acceptTimeoutMinutes: 10 }, Date.parse(ist("2026-12-07T12:00:00")), cal).minutes, 0);
  const t = acceptTiming({ sentAt, releaseRequired: true, releasedAt: ist("2026-12-07T11:00:00"), acceptedAt: ist("2026-12-07T11:30:00"), acceptTimeoutMinutes: 10 }, Date.now(), cal);
  assert.equal(t.minutes, 30);
});

test("#4 the audit, rating and Report Center use acceptTiming, not the wall clock", () => {
  const h = read("src/modules/machine-tracker/handlers.js");
  // 2026-12-11 (owner, J3) — same working-minutes clock, minus the machine's ON HOLD time.
  assert.match(h, /const acceptClock = acceptTiming\(accRes\.handover, Date\.now\(\), undefined, machine\);/);
  assert.match(h, /const wasOverdue = acceptClock\.late;/);
  assert.match(h, /const heldMinutesForRating = acceptClock\.heldMinutes;/);
  assert.doesNotMatch(h, /Date\.parse\(accRes\.handover\.acceptedAt\) - Date\.parse/);
  const rc = read("src/modules/reports/ReportCenterPage.jsx");
  assert.doesNotMatch(rc, /Date\.parse\(h\.acceptedAt\) - Date\.parse/);
  assert.doesNotMatch(rc, /until - Date\.parse/);
  assert.match(rc, /acceptTiming\(h\)\.late/);
  assert.match(read("src/modules/machine-tracker/MachinePage.jsx"), /formatDuration\(acceptTiming\(h, nowTick, undefined, machineOfHandover\(h\)\)\.minutes\)/);
});

// ── #5 — rows that differ in serial or notes stay separate ──────────────────
const bearing = (extra = {}) => ({ description: "Missing part: Bearing × 1", itemCode: "B1", itemName: "Bearing", qty: 1, reason: "", critical: true, partSerialNo: "", criticalChecks: { mode: "serial", points: [] }, ...extra });

test("#5 two Bearing × 1 rows with different serials are two jobs; exact duplicates collapse", () => {
  const rows = keyedPendingJobs([bearing({ partSerialNo: "S-1" }), bearing({ partSerialNo: "S-2" }), bearing({ partSerialNo: "S-2" })], "fault");
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].key, rows[1].key);
  const notes = keyedPendingJobs([bearing({ reason: "cracked" }), bearing({ reason: "missing" })], "fault");
  assert.equal(notes.length, 2, "different notes are kept");
  // the same row keeps the same key on "Accept again"
  assert.equal(keyedPendingJobs([bearing({ partSerialNo: "S-1" })], "fault")[0].key, rows[0].key);
});

test("#5 resume adoption matches on serial + reason and never adopts one row twice", () => {
  const saved = [{ id: 1, machineId: 7, raisedInHandoverId: 9, description: "Missing part: Bearing × 1", kind: "fault", partSerialNo: "S-1", reason: "" }];
  const spec = { machineId: 7, raisedInHandoverId: 9, description: "Missing part: Bearing × 1", kind: "fault", reason: "" };
  assert.equal(findSameJob(saved, { ...spec, partSerialNo: "S-2" }), null, "S-2 is not S-1");
  assert.equal(findSameJob(saved, { ...spec, partSerialNo: "S-1" })?.id, 1);
  assert.equal(findSameJob(saved, { ...spec, partSerialNo: "S-1", excludeIds: new Set(["1"]) }), null);
  // old callers that pass no serial / reason keep matching on the text
  assert.equal(findSameJob(saved, { machineId: 7, raisedInHandoverId: 9, description: "missing part: bearing × 1" })?.id, 1);
});

test("#5 Accept saves one job per keyed row and the toast counts what was saved", () => {
  const h = read("src/modules/machine-tracker/handlers.js");
  // 2026-12-07 (owner, restore 950a982): identical rows are kept (keepDuplicates) — see tests/mtRegressions.test.mjs.
  assert.match(h, /const faultRows = keyedPendingJobs\(cleanPendingJobs\(pendingItemsToRaise\), "fault", \{ keepDuplicates: true \}\);/);
  assert.match(h, /for \(const \{ key: jobKey, job \} of faultRows\)/);
  assert.doesNotMatch(h, /`fault:\$\{String\(desc\)/);
  assert.doesNotMatch(h, /`owed:\$\{String\(job\.description\)/);
  assert.match(h, /return \{ success: true, raisedJobs \};/);
  const page = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(page, /const raisedCount = Number\.isFinite\(res\.raisedJobs\) \? res\.raisedJobs : pendingItemsToRaise\.length;/);
  assert.match(page, /\$\{raisedCount\} pending item/);
});

// ── "Issue now" closes the job under the assigned-department rule ──────────
test("Issue now: a Mechanical user with Outward → BOM closes a job assigned to Assembly", async () => {
  const { createPendingJobsHandlers } = await import("../src/modules/pending-jobs/handlers.js");
  const job = { id: 5, machineId: 7, assignedDepartment: "Assembly", status: "open", itemCode: "P-1", qty: 2, receivedQty: 0, description: "Missing part: Belt × 2" };
  localStorage.setItem("pending_handover_items", JSON.stringify([]));
  let items = [job];
  const audits = [];
  const H = createPendingJobsHandlers({
    authCanDo: (m, a) => (m === "outward" && a === "bom") || (m === "machines" && a === "finishTransfer"),
    call: async () => ({ success: true }),
    currentUser: { id: "u-mech", role: "Staff", departments: ["Mechanical"] },
    handleUpdateStock: async () => ({ success: true }),
    issuePendingRef: { current: new Set() }, receivePartRef: { current: new Set() },
    items: { Spares: [{ code: "P-1", name: "Belt", unit: "pc", stock: 10 }] },
    logAudit: (a) => audits.push(a), saveFailed: () => {},
    // 2026-12-07 (fix/mt-regressions): the machine sits in a THIRD department — the department holding
    // the machine may close its jobs again (restored), so Mechanical must neither owe nor hold it here.
    machineLog: [{ id: 7, bomKey: "M-7", currentDepartment: "Electrical", stage: "Electrical" }],
    pendingHandoverItems: items, reconcileItems: () => {}, sendWhatsApp: () => {}, setOutwardLog: () => {},
    setPendingHandoverItems: (fn) => { items = typeof fn === "function" ? fn(items) : fn; }, settings: {},
  });
  // "Mark completed" is still refused for this user …
  const mark = await H.handleResolvePendingItem(5, { notes: "x" });
  assert.equal(mark.success, false);
  // … but issuing the part from store closes it.
  const r = await H.handleIssuePendingPart(5);
  assert.equal(r.success, true, r.error);
  assert.equal(r.partial, undefined, "no 'Issued, but the job could not be closed'");
  assert.equal(items.find((x) => x.id === 5).status, "resolved");
  assert.ok(audits.some((a) => a.type === "pending_item_resolved" && a.details.via === "issue_now"));
});

test("Issue now: the bypass is internal — the screen's handleResolvePendingItem cannot pass it", () => {
  const src = read("src/modules/pending-jobs/handlers.js");
  assert.match(src, /const handleResolvePendingItem = \(id, opts\) => closePendingItem\(id, opts \|\| \{\}\);/);
  assert.match(src, /await closePendingItem\(id, \{ notes: `Part issued from store × \$\{qty\}` \}, \{ fromIssue: true \}\)/);
});

// ── A retried checklist save adopts the committed row ──────────────────────
test("checklist retry after a lost answer: one response row, not two", async () => {
  const rows = [];
  let lose = 1;
  const snap = { machineId: 7, handoverId: 9, department: "Mechanical", stage: "before_dispatch", templateId: "t1", submittedBy: "u1", answers: [] };
  const save = idempotentSave({
    find: async () => ({ success: true, found: findSameChecklistResponse(rows, snap) }),
    create: async () => { const row = { id: rows.length + 1, ...snap }; rows.push(row); if (lose-- > 0) throw new Error("timeout"); return { success: true, response: row }; },
  });
  await assert.rejects(save());          // the worker sees a failure …
  const again = await save();            // … and taps Retry
  assert.equal(again.success, true);
  assert.equal(again.adopted, true);
  assert.equal(rows.length, 1, "no duplicate checklist response");
  // a different department's or stage's checklist is not adopted
  assert.equal(findSameChecklistResponse(rows, { ...snap, department: "Electrical" }), null);
  assert.equal(findSameChecklistResponse(rows, { ...snap, stage: "before_receive" }), null);
});

test("checklist saves on Finish and Accept go through the idempotent saver", () => {
  const h = read("src/modules/machine-tracker/handlers.js");
  assert.match(h, /const saveChk = saveChecklistOnce\(snap, !!res\.adopted\);/);
  assert.match(h, /const cr = await saveChecklistOnce\(snap, resumeAccept\)\(\);/);
  assert.match(read("src/stores/checklistsStore.js"), /export async function fetchResponsesForHandover\(handoverId\)/);
});

setWorkCalendar(null);
