// tests/mtFlow.test.mjs — Machine Tracker world-class P1 (owner 2026-12-24 16:30). Pure helpers of the Factory line,
// Needs action and the card band (src/modules/machine-tracker/mtFlow.js). Display only: these tests pin that every
// number comes from the page's OWN lists (no new counting rule) and that rule 33 wording (ON HOLD) is kept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { factoryStages, stageTone, needsActionRows, bandOf, fmtDay, comingInto, ago } from "../src/modules/machine-tracker/mtFlow.js";
import { activeViewList } from "../src/modules/machine-tracker/activeGroups.js";

const H = (n) => new Date(Date.UTC(2026, 11, 24, 12) - n * 3600e3).toISOString();
const m = (id, dept, x = {}) => ({ id, bomKey: "M-10", serialNo: `SN-${id}`, status: "active", stage: dept, currentDepartment: dept, departmentEnteredAt: H(2), ...x });
const active = [m(1, "Mechanical"), m(2, "Mechanical", { holdActive: true, holdReason: "motor", holdAt: H(1) }), m(3, "Electrical", { pendingHandoverId: 31 }),
  m(4, "Trial"), m(5, "Assembly"), m(6, "Assembly", { pendingHandoverId: 32 })];
const handovers = [
  { id: 31, machineId: 3, status: "pending", fromDepartment: "Electrical", toDepartment: "Trial", sentAt: H(5) },
  { id: 32, machineId: 6, status: "pending", fromDepartment: "Assembly", toDepartment: "Mechanical", sentAt: H(50), releaseRequired: true },
];
const machineHandover = (x) => handovers.find((h) => h.status === "pending" && (h.id === x.pendingHandoverId || h.machineId === x.id)) || null;
const isAwaitingRelease = (h) => !!(h && h.releaseRequired && !h.releasedAt);
const completed = [m(9, "Ready", { status: "completed", stage: "Ready", completedDate: H(20) })];
const onRackMachines = [active[5]];
const lateNow = [active[0], active[2]];   // 1 = over its time in Mechanical; 3 = accept overdue (rule 33 → ON HOLD)
const base = { active, completed, onRackMachines, lateNow, handovers, machineHandover, isAwaitingRelease };

test("Factory line: six boxes in line order; each number is the length of the list its tap opens", () => {
  const boxes = factoryStages(base);
  assert.deepEqual(boxes.map((b) => b.key), ["onRack", "dept:Assembly", "dept:Mechanical", "dept:Electrical", "dept:Trial", "completed"]);
  assert.equal(boxes[0].n, onRackMachines.length);
  assert.equal(boxes[5].n, completed.length);
  for (const b of boxes.filter((x) => x.dept)) assert.equal(b.n, activeViewList(active, b.dept).filter((x) => (x.currentDepartment || x.stage) === b.dept).length, b.dept);
});

test("Factory line: late vs ON HOLD dots (rule 33: an accept past its time shows ON HOLD), +N coming leaves out rack waits", () => {
  const by = Object.fromEntries(factoryStages(base).map((b) => [b.key, b]));
  assert.equal(by["dept:Mechanical"].late, 1);
  assert.equal(by["dept:Mechanical"].hold, 1);       // manual hold
  assert.equal(by["dept:Electrical"].hold, 1);       // accept overdue
  assert.equal(by["dept:Electrical"].late, 0);
  assert.equal(by["dept:Trial"].coming, 1);
  assert.equal(by["dept:Mechanical"].coming, 0, "a hand-over still on the rack is not coming yet");
  assert.equal(comingInto(handovers, "Mechanical", isAwaitingRelease), 0);
  assert.equal(stageTone(by["dept:Mechanical"]), "stop");
  assert.equal(stageTone(by["dept:Trial"]), "wait");
  assert.equal(stageTone(by["dept:Assembly"]), "go");
});

test("Needs action: one row per machine, kinds in fixed order, oldest first, each with the right sheet", () => {
  const pendingItems = [{ id: 1, machineId: 4, status: "open", kind: "fault", description: "Belt guard", assignedDepartment: "Mechanical", raisedAt: H(3) }];
  const rows = needsActionRows({ ...base, onHold: [active[1], active[2]], pendingAccept: [], pendingItems, isDispatched: () => false });
  assert.deepEqual(rows.map((r) => [r.m.id, r.kind, r.act]), [[3, "hold", "accept"], [2, "hold", "release"], [1, "late", "finish"], [4, "block", "jobs"], [9, "ready", "dispatch"]]);
  assert.match(rows[0].text, /^ON HOLD · not accepted in time by Trial/);
  assert.equal(new Set(rows.map((r) => r.m.id)).size, rows.length, "a machine is listed once");
  assert.ok(!rows.some((r) => r.m.id === 6), "a machine waiting on the rack is not an accept row");
});

test("Card band: green moving · amber waiting · red late / ON HOLD", () => {
  const now = Date.UTC(2026, 11, 24, 12);
  assert.equal(bandOf({ machine: active[4], now }).tone, "go");
  assert.equal(bandOf({ machine: active[1], now }).word, "ON HOLD");
  assert.equal(bandOf({ machine: active[0], late: true, now }).word, "Late");
  assert.equal(bandOf({ machine: active[2], handover: handovers[0], late: true, now }).word, "ON HOLD");
  assert.equal(bandOf({ machine: active[2], handover: handovers[0], now }).tone, "wait");
  assert.equal(bandOf({ machine: active[5], handover: handovers[1], onRack: true, late: true, now }).tone, "wait", "rack wait is normal, never red");
});

test("Dates read 24 Dec 2026; durations use the house formatDuration", () => {
  assert.equal(fmtDay("2026-12-24T06:00:00Z"), "24 Dec 2026");
  assert.equal(fmtDay("nonsense"), "");
  assert.equal(ago(H(2), Date.UTC(2026, 11, 24, 12)), "2h");
});

test("Rack View untouched: mtFlow.css never styles the rack, and the page only moves it (CSS order)", () => {
  const css = readFileSync(new URL("../src/modules/machine-tracker/mtFlow.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const sel of css.match(/[^{}]+(?=\{)/g) || []) {
    if (/rack/i.test(sel.replace(/\[data-staff-section="On the rack for you"\]/g, ""))) assert.match(sel.trim(), /^\.mtf-flow\.mtf-admin > (\.mt-idle-rack|\[data-mt-rack-section\])(, \.mtf-flow\.mtf-admin > (\.mt-idle-rack|\[data-mt-rack-section\]))*$/, sel);
  }
  assert.ok(!/!important/.test(css), "no !important stacking in the new file");
});
