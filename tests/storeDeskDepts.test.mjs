// Store desk Work to complete + department dashboard (owner 2027-01-01 09:54: "वर्क कंप्लीट लिस्ट दे दो ना उसको, और
// उसको हर डिपार्टमेंट का उसके डैशबोर्ड को होना चाहिए ... सीरियल्स का ऑप्शन देंगे, ऐड पेंडिंग और जो काम बाकी वो दिखेंगे").
// Pure helpers (storeDeptBoard.js) + source guards: no production action on the store desk, the serial sheet is
// read-only, Add pending only where the database accepts it, the new code stays in its own lazy chunk.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  STORE_BOARD_DEPTS, storeBoardGroups, storeTileCounts, storeMachineState, storeAddPendingState, storeWorkAction, minutesText, isPartJob, openJobsOf,
} from "../src/modules/machine-tracker/storeDeptBoard.js";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const H = (n) => new Date(Date.now() - n * 3600e3).toISOString();
const m = (id, stage, extra = {}) => ({ id, bomKey: "M-10", serialNo: `SN-${id}`, stage, currentDepartment: stage, status: "active", ...extra });
const machines = [
  m(1, "Mechanical"), m(2, "Assembly", { pendingHandoverId: 21 }), m(3, "Electrical", { holdActive: true, holdReason: "Motor not fitting" }),
  m(4, "BOM Issued", { rackSlot: "M-10-1#1" }), m(6, "Trial"), m(7, "Trial", { pendingHandoverId: 22 }),
  { id: 5, stage: "Ready", status: "completed" }, { id: 8, stage: "Ready", status: "dispatched" }, m(9, "Mechanical", { status: "cancelled" }),
];
const handovers = [
  { id: 21, machineId: 2, fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: H(1) },
  { id: 22, machineId: 7, fromDepartment: "Trial", toDepartment: "Ready", status: "pending", sentAt: H(1) },
];
const jobs = [
  { id: 1, machineId: 1, description: "Belt guard rattles", assignedDepartment: "Mechanical", kind: "fault", status: "open", raisedAt: H(4) },
  { id: 2, machineId: 1, description: "Part not issued", itemCode: "BOLT-M8", itemName: "Bolt M8", qty: 2, kind: "owed", assignedDepartment: "Stores", status: "open", raisedAt: H(3) },
  { id: 3, machineId: 1, description: "done", kind: "fault", assignedDepartment: "Mechanical", status: "resolved", raisedAt: H(9) },
];

test("tiles: Rack, the four departments, Ready — in flow order", () => {
  assert.deepEqual([...STORE_BOARD_DEPTS], ["Rack", "Assembly", "Mechanical", "Electrical", "Trial", "Ready"]);
});

test("groups: rack machine on Rack, a sent machine with the receiver (rule 53), Trial → Ready stays Trial, dispatched / cancelled out", () => {
  const g = storeBoardGroups({ machines, handovers });
  const ids = (d) => g[d].map((x) => x.id);
  assert.deepEqual(ids("Rack"), [4]);
  assert.deepEqual(ids("Assembly"), []);
  assert.deepEqual(ids("Mechanical"), [1, 2]);
  assert.deepEqual(ids("Electrical"), [3]);
  assert.deepEqual(ids("Trial"), [6, 7]);
  assert.deepEqual(ids("Ready"), [5]);
});

test("tile counts: working · to accept · on hold · late · parts pending", () => {
  const g = storeBoardGroups({ machines, handovers });
  const mech = storeTileCounts({ list: g.Mechanical, handovers, jobs, isLate: (x) => x.id === 1 });
  assert.deepEqual(mech, { total: 2, working: 1, toAccept: 1, onHold: 0, late: 1, parts: 1 });
  const el = storeTileCounts({ list: g.Electrical, handovers, jobs, isLate: () => true });
  assert.equal(el.onHold, 1);
  assert.equal(el.late, 0, "a held machine is counted on hold, not late (same rule as lateMachines.js)");
  const rack = storeTileCounts({ list: g.Rack, handovers, jobs, isLate: () => true });
  assert.equal(rack.late, 0, "a rack machine is never late");
  const trial = storeTileCounts({ list: g.Trial, handovers, jobs });
  assert.equal(trial.toAccept, 0, "Trial → Ready is not a working department's accept");
});

test("open jobs / part jobs", () => {
  assert.equal(openJobsOf(machines[0], jobs).length, 2);
  assert.equal(isPartJob(jobs[1]), true);
  assert.equal(isPartJob(jobs[0]), false);
});

test("machine state: where, what is happening, how long, hold reason, late", () => {
  const timerOf = () => ({ t: { actualMinutes: 130, isOverrun: true, overrunMinutes: 65 } });
  const a = storeMachineState({ m: machines[0], tile: "Mechanical", handovers, isLate: () => true, timerOf });
  assert.equal(a.where, "In Mechanical");
  assert.equal(a.doing, "Mechanical · 2h 10m");
  assert.equal(a.late, "Late by 1h 5m");
  const b = storeMachineState({ m: machines[1], tile: "Mechanical", handovers });
  assert.equal(b.where, "Sent from Assembly to Mechanical");
  assert.equal(b.doing, "Waiting for Mechanical to accept · sent 1h ago", "the sender's timer stopped at send (rule 53)");
  const c = storeMachineState({ m: machines[2], tile: "Electrical", handovers, isLate: () => true, timerOf });
  assert.equal(c.held, true);
  assert.equal(c.hold, "Motor not fitting");
  assert.equal(c.late, "", "held: not late");
  const r = storeMachineState({ m: machines[3], tile: "Rack", handovers, timerOf });
  assert.equal(r.where, "On the rack · slot M-10-1#1");
  assert.equal(r.doing, "BOM issued — waiting to start");
  assert.equal(storeMachineState({ m: machines[6], tile: "Ready" }).where, "Ready");
  assert.equal(minutesText(25), "25m");
  assert.equal(minutesText(60), "1h");
  assert.equal(minutesText(26 * 60), "1 day 2 h");
});

test("Add pending only where the database accepts it (unscoped store login), never on a held machine", () => {
  assert.deepEqual(storeAddPendingState({ machine: machines[0], allowed: false, hasHandler: true }), { ok: false, reason: "Add pending is off for this login — ask an admin." });
  assert.deepEqual(storeAddPendingState({ machine: machines[0], allowed: true, hasHandler: false }).ok, false);
  assert.deepEqual(storeAddPendingState({ machine: machines[0], allowed: true, hasHandler: true }), { ok: true, reason: "" });
  assert.match(storeAddPendingState({ machine: machines[2], allowed: true, hasHandler: true }).reason, /^On hold/);
  assert.equal(storeAddPendingState({ machine: machines[6], allowed: true, hasHandler: true }).ok, false, "not on a Ready machine");
});

test("Work to complete actions: Issue now (in stock) · Waiting for stock · Give / Close (no code) — behind the existing permissions", () => {
  const readyIds = new Set(["2"]); const waitIds = new Set(["5"]);
  assert.equal(storeWorkAction(jobs[1], { readyIds, waitIds, canIssue: true }), "issue");
  assert.equal(storeWorkAction(jobs[1], { readyIds, waitIds, canIssue: false }), "");
  assert.equal(storeWorkAction({ id: 5 }, { readyIds, waitIds }), "wait");
  const free = { id: 9, assignedDepartment: "Stores", itemName: "Sheet 2mm", status: "open" };
  assert.equal(storeWorkAction(free, { canGive: true }), "give");
  assert.equal(storeWorkAction(free, { canGive: false }), "");
  assert.equal(storeWorkAction({ ...free, critical: true }, { canGive: true }), "", "a critical job needs its serial check — not closed here");
  assert.equal(storeWorkAction(jobs[0], { canGive: true, canIssue: true }), "");
});

test("source guards: no production action, read-only serials, own lazy chunk, Add pending from Stores", () => {
  const more = read("src/modules/machine-tracker/StoreDeskMore.jsx");
  assert.ok(!/onAccept|onFinish|setHoldModal|onUpdateStage|Put on hold|Finish &|Accept into/.test(more), "no accept / finish / hold / stage on the store desk");
  assert.match(more, /<SerialsButton machine=\{m\} data=\{serialData\} \/>/, "serial sheet gets no correct / add / change handler = read-only");
  assert.ok(!/from "\.\/MachinePage\.jsx"|from "\.\/RackCriticalSerials\.jsx"|from "\.\/index\.js"/.test(more), "never imports the Machine Tracker page chunk");
  const lazy = read("src/modules/machine-tracker/storeDeskLazy.jsx");
  assert.match(lazy, /import\("\.\/StoreDeskMore\.jsx"\)/);
  const page = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(page, /SerialsButton=\{MachineSerialsButton\} serialData=/);
  assert.match(page, /canAddPending=\{dbUnscopedBy\(canDo\)\}/);
  assert.match(page, /setRaiseModal\(\{ machine: m, from: "Stores" \}\)/);
  const raise = read("src/modules/machine-tracker/RaiseIssueModal.jsx");
  assert.match(raise, /const from = raiseModal\.from \|\| here;/);
  assert.match(raise, /raisedInDepartment: from,/);
  assert.match(raise, /<AssigneeOptions here=\{from\} \/>/);
  const view = read("src/modules/machine-tracker/StoreDeskView.jsx");
  assert.match(view, /<StoreToGive /, "To give stays on top");
  assert.match(view, /\{More && <More /);
});
