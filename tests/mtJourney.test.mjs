// tests/mtJourney.test.mjs — owner 2026-12-18 11:13 (item 1, "machine journey"): the Active Builds card
// shows how long the machine spent in each department, read ONLY from recorded hand-overs and
// departmentEnteredAt (src/modules/machine-tracker/journey.js). Unknown data → no segment, never a guess.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { machineJourney, journeySegments, fmtIst } from "../src/modules/machine-tracker/journey.js";
import { normalizeCalendar } from "../src/utils/handoverLogic.js";

const OPEN = normalizeCalendar({ weekly_off_days: [] });   // every day a working day: plain arithmetic
const D = 1440;
const T0 = Date.parse("2026-12-01T04:30:00Z");               // 10:00 IST
const at = (days) => new Date(T0 + days * D * 60000).toISOString();
const mach = (x = {}) => ({ id: 5, stage: "Electrical", currentDepartment: "Electrical", status: "active", departmentEnteredAt: at(8), ...x });
const ho = (id, from, to, sentDay, acceptDay, x = {}) => ({ id, machineId: 5, fromDepartment: from, toDepartment: to, status: acceptDay == null ? "pending" : "accepted", sentAt: at(sentDay), acceptedAt: acceptDay == null ? null : at(acceptDay), ...x });
const NOW = T0 + 10 * D * 60000;

test("Assembly 3d · Mechanical 5d · Electrical now: durations from hand-overs and departmentEnteredAt", () => {
  const rows = machineJourney({ machine: mach(), handovers: [ho(1, "Assembly", "Mechanical", 3, 3, { actualDurationMinutes: 3 * D }), ho(2, "Mechanical", "Electrical", 8, 8)], nowMs: NOW, calendar: OPEN });
  assert.deepEqual(rows.map((r) => [r.dept, r.minutes, r.ongoing]), [["Assembly", 3 * D, false], ["Mechanical", 5 * D, false], ["Electrical", 2 * D, true]]);
  assert.equal(rows[0].enteredAt, null, "first department's entry time is unknown, never guessed");
  assert.equal(rows[1].enteredAt, T0 + 3 * D * 60000);
  assert.equal(rows[1].leftAt, T0 + 8 * D * 60000);
  assert.equal(rows[2].enteredAt, Date.parse(at(8)));
});

test("the recorded Finish & Transfer time wins over the clock difference", () => {
  const rows = machineJourney({ machine: mach(), handovers: [ho(1, "Assembly", "Mechanical", 1, 1, { actualDurationMinutes: 600 }), ho(2, "Mechanical", "Electrical", 8, 8, { actualDurationMinutes: 4 * D })], nowMs: NOW, calendar: OPEN });
  assert.equal(rows[1].minutes, 4 * D);
});

test("unknown data gives no segment: first department without a recorded time is dropped from the bar", () => {
  const rows = machineJourney({ machine: mach(), handovers: [ho(1, "Assembly", "Mechanical", 3, 3), ho(2, "Mechanical", "Electrical", 8, 8)], nowMs: NOW, calendar: OPEN });
  assert.equal(rows[0].minutes, null);
  assert.deepEqual(journeySegments(rows).map((r) => r.dept), ["Mechanical", "Electrical"]);
});

test("a machine with no hand-over and no departmentEnteredAt has no journey", () => {
  assert.deepEqual(journeySegments(machineJourney({ machine: mach({ departmentEnteredAt: null }), handovers: [], nowMs: NOW, calendar: OPEN })), []);
  assert.deepEqual(machineJourney({ machine: null }), []);
});

test("a fresh machine shows only its current department, timed from departmentEnteredAt", () => {
  const rows = machineJourney({ machine: mach({ stage: "Assembly", currentDepartment: "Assembly", departmentEnteredAt: at(9) }), handovers: [], nowMs: NOW, calendar: OPEN });
  assert.deepEqual(rows.map((r) => [r.dept, r.minutes, r.ongoing]), [["Assembly", D, true]]);
});

test("sent and waiting for accept: the stay ends at the send, not now", () => {
  const rows = machineJourney({ machine: mach({ stage: "Mechanical", currentDepartment: "Mechanical", departmentEnteredAt: at(3) }), handovers: [ho(1, "Assembly", "Mechanical", 3, 3, { actualDurationMinutes: 3 * D }), ho(2, "Mechanical", "Electrical", 7, null)], nowMs: NOW, calendar: OPEN });
  assert.deepEqual(rows.map((r) => [r.dept, r.minutes, r.ongoing]), [["Assembly", 3 * D, false], ["Mechanical", 4 * D, false]]);
});

test("cancelled (pulled back) hand-overs and other machines' hand-overs are ignored", () => {
  const rows = machineJourney({ machine: mach({ stage: "Mechanical", currentDepartment: "Mechanical", departmentEnteredAt: at(3) }),
    handovers: [ho(1, "Assembly", "Mechanical", 3, 3, { actualDurationMinutes: 3 * D }), ho(2, "Mechanical", "Electrical", 5, null, { status: "cancelled" }), { ...ho(3, "Mechanical", "Electrical", 6, 6), machineId: 99 }], nowMs: NOW, calendar: OPEN });
  assert.deepEqual(rows.map((r) => [r.dept, r.minutes, r.ongoing]), [["Assembly", 3 * D, false], ["Mechanical", 7 * D, true]]);
});

test("a machine sent back to a department gets a second stay there", () => {
  const rows = machineJourney({ machine: mach({ stage: "Mechanical", currentDepartment: "Mechanical", departmentEnteredAt: at(6) }),
    handovers: [ho(1, "Mechanical", "Electrical", 2, 2, { actualDurationMinutes: 2 * D }), ho(2, "Electrical", "Mechanical", 6, 6, { actualDurationMinutes: 4 * D })], nowMs: NOW, calendar: OPEN });
  assert.deepEqual(rows.map((r) => [r.dept, r.minutes]), [["Mechanical", 2 * D], ["Electrical", 4 * D], ["Mechanical", 4 * D]]);
});

test("Ready is the end: it has no duration and is not a bar segment; a Ready machine adds no live stay", () => {
  const rows = machineJourney({ machine: mach({ stage: "Ready", currentDepartment: "Ready", status: "completed" }),
    handovers: [ho(1, "Trial", "Ready", 4, 4, { actualDurationMinutes: D })], nowMs: NOW, calendar: OPEN });
  assert.deepEqual(rows.map((r) => [r.dept, r.minutes]), [["Trial", D], ["Ready", null]]);
  assert.deepEqual(journeySegments(rows).map((r) => r.dept), ["Trial"]);
});

test("rack (BOM Issued) is named Rack", () => {
  const rows = machineJourney({ machine: mach({ stage: "Assembly", currentDepartment: "Assembly", departmentEnteredAt: at(2) }),
    handovers: [ho(1, "BOM Issued", "Assembly", 2, 2, { actualDurationMinutes: 120 })], nowMs: NOW, calendar: OPEN });
  assert.equal(rows[0].dept, "Rack");
});

test("working days only: a Tuesday inside a stay is not counted (owner rule 26)", () => {
  const mon = Date.parse("2026-12-14T04:30:00Z");            // Monday 10:00 IST
  const rows = machineJourney({ machine: mach({ stage: "Mechanical", currentDepartment: "Mechanical", departmentEnteredAt: new Date(mon).toISOString() }), handovers: [], nowMs: mon + 3 * D * 60000, calendar: normalizeCalendar(null) });
  assert.equal(rows[0].minutes, 2 * D);
});

test("exact IST dates; the bar text uses the one shared formatDuration (owner rule 31)", () => {
  const bar = readFileSync(new URL("../src/modules/machine-tracker/JourneyBar.jsx", import.meta.url), "utf8");
  assert.match(bar, /<b style=\{S\.b\}>\{formatDuration\(s\.minutes\)\}<\/b>/);
  assert.equal(fmtIst("2026-12-01T04:30:00Z"), "1 Dec 2026, 10:00 am IST");
  assert.equal(fmtIst(null), "—");
  assert.equal(fmtIst("not a date"), "—");
});

test("display only: journey.js never writes (no store, no setState, no fetch)", () => {
  const src = readFileSync(new URL("../src/modules/machine-tracker/journey.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /stores\/|setMachineLog|fetch\(|supabase/);
});
