// tests/mtTimelineFlags.test.mjs — owner 2026-12-14 13:37: the Active Builds
// card timeline shows, right on the stuck stage, a red HOLD pill (ON HOLD) or an
// amber "Waiting accept" pill that turns red "Accept · Late" past the accept
// window (src/modules/machine-tracker/timelineFlags.js, display only).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { timelineFlags } from "../src/modules/machine-tracker/timelineFlags.js";
import { holdInfo } from "../src/modules/machine-tracker/machineJobsView.js";

const NOW = Date.parse("2026-12-14T08:00:00Z");   // a Monday (working day)
const m = (x = {}) => ({ id: 7, stage: "Mechanical", currentDepartment: "Mechanical", status: "in_progress", ...x });
const ho = (x = {}) => ({ id: 1, machineId: 7, status: "pending", fromDepartment: "Mechanical", toDepartment: "Electrical", sentAt: new Date(NOW - 10 * 60000).toISOString(), acceptTimeoutMinutes: 60, ...x });

test("ON HOLD → HOLD pill on the holding stage with department and reason in the tooltip", () => {
  const machine = m({ holdActive: true, holdReason: "motor noise" });
  const f = timelineFlags({ machine, hold: holdInfo(machine), nowMs: NOW });
  assert.equal(f.holdStage, "Mechanical");
  assert.equal(f.holdTip, "On hold in Mechanical — motor noise");
  assert.equal(f.acceptStage, "");
});

test("no hold → no HOLD pill; missing reason says so", () => {
  assert.equal(timelineFlags({ machine: m(), nowMs: NOW }).holdStage, "");
  const machine = m({ holdActive: true, holdReason: "" });
  assert.match(timelineFlags({ machine, hold: holdInfo(machine), nowMs: NOW }).holdTip, /no reason recorded/);
});

test("hold in Assembly (not on the timeline) gives a tooltip but no stage", () => {
  const machine = m({ stage: "Assembly", currentDepartment: "Assembly", holdActive: true, holdReason: "x" });
  const f = timelineFlags({ machine, hold: holdInfo(machine), nowMs: NOW });
  assert.equal(f.holdStage, "");
  assert.equal(f.holdTip, "On hold in Assembly — x");
});

test("pending hand-over inside the window → amber Waiting accept on the receiving stage", () => {
  const f = timelineFlags({ machine: m(), handover: ho(), nowMs: NOW });
  assert.equal(f.acceptStage, "Electrical");
  assert.equal(f.acceptLate, false);
  assert.equal(f.acceptLabel, "Waiting accept");
  assert.match(f.acceptTip, /Waiting for Electrical to accept \(sent by Mechanical\)/);
});

test("past the accept timeout → red Accept · Late", () => {
  const f = timelineFlags({ machine: m(), handover: ho({ sentAt: new Date(NOW - 3 * 3600000).toISOString() }), nowMs: NOW });
  assert.equal(f.acceptStage, "Electrical");
  assert.equal(f.acceptLate, true);
  assert.equal(f.acceptLabel, "Accept · Late");
  assert.match(f.acceptTip, /Not accepted in time by Electrical/);
});

test("rack hand-over not yet released, other machine, accepted, or Ready machine → no accept pill", () => {
  assert.equal(timelineFlags({ machine: m(), handover: ho({ releaseRequired: true, releasedAt: null }), nowMs: NOW }).acceptStage, "");
  assert.equal(timelineFlags({ machine: m(), handover: ho({ machineId: 8 }), nowMs: NOW }).acceptStage, "");
  assert.equal(timelineFlags({ machine: m(), handover: ho({ status: "accepted" }), nowMs: NOW }).acceptStage, "");
  assert.equal(timelineFlags({ machine: m({ status: "completed" }), handover: ho(), nowMs: NOW }).acceptStage, "");
});

test("the Active Builds card stepper renders both pills from timelineFlags", () => {
  const src = readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");
  assert.match(src, /timelineFlags\(\{ machine, hold: cardHold, handover: machineHandover\(machine\)/);
  // 2026-12-16: the card stepper moved, unchanged, to CardStepper.jsx; MachinePage hands it the same flags (tl)
  const step = readFileSync(new URL("../src/modules/machine-tracker/CardStepper.jsx", import.meta.url), "utf8");
  assert.match(src, /<CardStepper dispIdx=\{dispIdx\} held=\{!!cardHold\} flags=\{tl\} mid=\{machine\.id\}/);
  assert.match(step, /<StagePills stage=\{stage\} idx=\{idx\} count=\{DISPLAY_STAGES\.length\} flags=\{flags\} mid=\{mid\} \/>/);
  assert.match(step, /<OffTimelineHoldPill flags=\{flags\}/);
  const pills = readFileSync(new URL("../src/modules/machine-tracker/TimelinePills.jsx", import.meta.url), "utf8");
  assert.match(pills, /data-tl-hold=\{mid\}/);
  assert.match(pills, /data-tl-accept=\{mid\}/);
  assert.match(pills, /<PauseIcon \/>HOLD/);
});

// 2026-12-14 17:48 (owner): the accept pill sat in the card's top-right corner (absolute,
// 8 px) where nobody saw it. It must sit in the flow UNDER the department name, readable.
test("accept pill sits under the department name, not absolutely in a corner", () => {
  const src = readFileSync(new URL("../src/modules/machine-tracker/TimelinePills.jsx", import.meta.url), "utf8");
  const acc = src.slice(src.indexOf("data-tl-accept={mid}") - 40, src.indexOf("{flags.acceptLabel}"));
  assert.match(acc, /order: 9/, "accept pill is ordered after the stage label");
  assert.doesNotMatch(acc, /absolute/, "accept pill is not absolutely positioned");
  assert.match(acc, /text-\[10px\]/, "accept pill text is at least 10 px");
});
