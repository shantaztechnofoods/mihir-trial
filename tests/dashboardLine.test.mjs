// Dashboard "Production line today" (2026-11-05) — stage mapping + colour rules.
// Pure helper: src/modules/dashboard/productionLine.js. Dates avoid Tuesdays
// (the factory's weekly off, when department timers pause).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LINE_STAGES, lineStageOf, timeLevel, stageTone, humanTarget, lineLegend,
  buildProductionLine, stageStatusLines, lineSummary, DEFAULT_LINE_TARGET_MINUTES,
} from "../src/modules/dashboard/productionLine.js";

const at = (d, h, m = 0) => new Date(2026, 10, d, h, m).getTime(); // Nov 2026, local time
const iso = (ms) => new Date(ms).toISOString();
const NOW = at(6, 12); // Friday 6 Nov 2026, 12:00
const ONE_DAY = { department_workflow: { dept_durations: {
  Assembly: { minutes: 1440 }, Mechanical: { minutes: 1440 }, Electrical: { minutes: 1440 }, Trial: { minutes: 1440 } },
  accept_timeout_minutes: 120 } };
const stage = (r, key) => r.stages.find((s) => s.key === key);

test("dashboard line: six stages in the real line order", () => {
  assert.deepEqual(LINE_STAGES.map((s) => s.key), ["Rack", "Assembly", "Mechanical", "Electrical", "Trial", "Ready"]);
  assert.equal(lineStageOf("BOM Issued"), "Rack");
  assert.equal(lineStageOf("Mechanical"), "Mechanical");
  assert.equal(lineStageOf("Packing"), null);
  // Machine Tracker filters the stages open on (existing filter keys only).
  assert.deepEqual(LINE_STAGES.map((s) => s.filter), ["onRack", "active", "active", "active", "active", "completed"]);
});

test("dashboard line: time level — late over target, near over 75 %, else on time", () => {
  assert.equal(timeLevel(1441, 1440), "late");
  assert.equal(timeLevel(1440, 1440), "near");
  assert.equal(timeLevel(1081, 1440), "near");
  assert.equal(timeLevel(1080, 1440), "ok");
  assert.equal(timeLevel(0, 1440), "ok");
  assert.equal(timeLevel(1500, 0), "late", "no target → default 1 day");
  assert.equal(DEFAULT_LINE_TARGET_MINUTES, 1440);
});

test("dashboard line: stage tone — late/hold beat near beat ok; empty is idle", () => {
  assert.equal(stageTone({ key: "Mechanical", late: 1, near: 2, ok: 3 }), "late");
  assert.equal(stageTone({ key: "Mechanical", hold: 1 }), "late");
  assert.equal(stageTone({ key: "Mechanical", near: 1, ok: 3 }), "near");
  assert.equal(stageTone({ key: "Mechanical", ok: 2 }), "ok");
  assert.equal(stageTone({ key: "Mechanical" }), "idle");
  assert.equal(stageTone({ key: "Ready", count: 2 }), "ok");
});

test("dashboard line: legend uses the real shared target in words", () => {
  assert.equal(humanTarget(1440), "1 day");
  assert.equal(humanTarget(2880), "2 days");
  assert.equal(humanTarget(1080), "18h");   // 2026-12-07 Rule 1: the one formatDuration
  const lg = lineLegend({ Assembly: 1440, Mechanical: 1440, Electrical: 1440, Trial: 1440 });
  assert.deepEqual([lg.onTime, lg.near, lg.late, lg.target], ["under 1 day", "over 18h", "over 1 day", "1 day"]);
  const mixed = lineLegend({ Assembly: 2880, Trial: 480 });
  assert.equal(mixed.same, false);
  assert.equal(mixed.late, "over target");
});

test("dashboard line: maps machines + hand-overs to stages, colours and attention", () => {
  const machines = [
    { id: 1, serialNo: "SN-1", bomLabel: "Roti Maker", stage: "BOM Issued", status: "active" },                                   // rack
    { id: 2, serialNo: "SN-2", stage: "Assembly", currentDepartment: "Assembly", status: "active", pendingHandoverId: "h2" },     // parked on rack
    { id: 3, serialNo: "SN-3", stage: "Mechanical", currentDepartment: "Mechanical", status: "active", departmentEnteredAt: iso(at(5, 6)) },  // 30 h → late 6h
    { id: 4, serialNo: "SN-4", stage: "Electrical", currentDepartment: "Electrical", status: "active", departmentEnteredAt: iso(at(5, 17)) }, // 19 h → near, 5h left
    { id: 5, serialNo: "SN-5", stage: "Electrical", currentDepartment: "Electrical", status: "active", departmentEnteredAt: iso(at(6, 8)) },  // 4 h → ok
    { id: 6, serialNo: "SN-6", stage: "Trial", currentDepartment: "Trial", status: "active", departmentEnteredAt: iso(at(6, 9)), holdActive: true, holdReason: "Heater awaited" },
    { id: 7, serialNo: "SN-7", stage: "Electrical", currentDepartment: "Electrical", status: "active", departmentEnteredAt: iso(at(5, 9)), pendingHandoverId: "h7" }, // sent to Trial 30 min ago
    { id: 8, serialNo: "SN-8", stage: "Mechanical", currentDepartment: "Mechanical", status: "active", pendingHandoverId: "h8" },  // sent to Electrical 5 h ago → ON HOLD
    { id: 9, serialNo: "SN-9", stage: "Ready", status: "completed", history: [{ stage: "Ready", at: iso(at(6, 10)) }] },           // ready today
    { id: 10, serialNo: "SN-10", stage: "Ready", status: "completed", history: [{ stage: "Ready", at: iso(at(4, 10)) }] },         // ready earlier
  ];
  const handovers = [
    { id: "h2", machineId: 2, status: "pending", fromDepartment: "Assembly", toDepartment: "Mechanical", releaseRequired: true, releasedAt: null, sentAt: iso(at(3, 9)), acceptTimeoutMinutes: 120 },
    { id: "h7", machineId: 7, status: "pending", fromDepartment: "Electrical", toDepartment: "Trial", sentAt: iso(at(6, 11, 30)), acceptTimeoutMinutes: 120 },
    { id: "h8", machineId: 8, status: "pending", fromDepartment: "Mechanical", toDepartment: "Electrical", sentAt: iso(at(6, 7)), acceptTimeoutMinutes: 120 },
    { id: "old", machineId: 3, status: "accepted", toDepartment: "Mechanical", sentAt: iso(at(5, 5)) },
  ];
  const r = buildProductionLine({ machines, handovers, settings: ONE_DAY, now: NOW });

  assert.deepEqual(r.stages.map((s) => [s.key, s.count]),
    [["Rack", 2], ["Assembly", 0], ["Mechanical", 1], ["Electrical", 3], ["Trial", 2], ["Ready", 2]]);   // 2026-12-23 (owner 18:22, MT audit fix 7): the Ready column's big number = all Ready (2); today (1) is its small line
  assert.equal(stage(r, "Ready").readyToday, 1);
  // 2026-12-09 (owner 12:12 IST): the Rack column lists exactly the machines the Rack count counts.
  assert.equal(r.rackList.length, r.stages.find((s) => s.key === "Rack").count);
  assert.deepEqual(r.rackList.map((e) => [e.id, e.serial, e.name, e.hold]), [[1, "SN-1", "Roti Maker", false], [2, "SN-2", "Machine", false]]);
  assert.equal(r.readyToday, 1);
  assert.equal(r.readyTotal, 2);

  assert.equal(stage(r, "Mechanical").tone, "late");
  assert.equal(stage(r, "Mechanical").worstLateMinutes, 360);
  assert.equal(stage(r, "Electrical").tone, "late", "SN-8 not accepted in time = ON HOLD → red");
  assert.equal(stage(r, "Electrical").near, 1);
  assert.equal(stage(r, "Electrical").incoming, 1);
  assert.equal(stage(r, "Trial").tone, "late", "manual hold");
  assert.equal(stage(r, "Trial").incoming, 1);
  assert.equal(stage(r, "Assembly").tone, "idle");
  assert.equal(stage(r, "Rack").tone, "idle");
  assert.equal(stage(r, "Ready").tone, "ok");

  // Words on every coloured state — never colour alone.
  assert.deepEqual(stageStatusLines(stage(r, "Mechanical")).map((l) => l.text), ["Late by 6h"]);
  assert.deepEqual(stageStatusLines(stage(r, "Trial")).map((l) => l.text), ["On hold – Heater awaited", "1 waiting to accept"]);
  assert.deepEqual(stageStatusLines(stage(r, "Electrical")).map((l) => l.text), ["On hold – Not accepted in time", "Near limit · 5h left", "1 waiting to accept"]);
  assert.deepEqual(stageStatusLines(stage(r, "Assembly")).map((l) => l.text), ["Empty"]);
  assert.deepEqual(stageStatusLines(stage(r, "Ready")).map((l) => l.text), ["1 ready today"]);
  for (const s of r.stages) for (const l of stageStatusLines(s)) {
    if (l.tone !== "idle") assert.ok(l.icon && l.text, `${s.key}: coloured line needs icon + words`);
  }

  // Needs attention: holds first (longest overdue first), then late; only late / on-hold machines.
  assert.deepEqual(r.attention.map((a) => [a.serial, a.kind]), [["SN-8", "hold"], ["SN-6", "hold"], ["SN-3", "late"]]);
  const late = r.attention.find((a) => a.serial === "SN-3");
  assert.equal(late.department, "Mechanical");
  assert.equal(late.minutesInDept, 1800);
  assert.equal(late.overMinutes, 360);
  const held = r.attention.find((a) => a.serial === "SN-8");
  assert.equal(held.waitingAccept, true);
  assert.equal(held.minutesInDept, 300);
  assert.equal(held.reason, "Not accepted in time");
});

test("dashboard line: machine's own target snapshot wins; Tuesday does not count", () => {
  // Entered Monday 12:00; now Wednesday 12:00 → 24 working hours (Tuesday closed).
  const mon = new Date(2026, 10, 9, 12).getTime(), wed = new Date(2026, 10, 11, 12).getTime();
  const m = { id: 1, stage: "Assembly", currentDepartment: "Assembly", status: "active", departmentEnteredAt: iso(mon) };
  assert.equal(stage(buildProductionLine({ machines: [m], settings: ONE_DAY, now: wed }), "Assembly").tone, "near");
  const own = { ...m, deptDurations: { Assembly: { minutes: 600 } } };
  assert.equal(stage(buildProductionLine({ machines: [own], settings: ONE_DAY, now: wed }), "Assembly").tone, "late");
});

test("dashboard line: empty / missing data never throws", () => {
  const r = buildProductionLine({});
  assert.equal(r.stages.length, 6);
  assert.ok(r.stages.every((s) => s.count === 0 && s.tone === "idle"));
  assert.deepEqual(r.attention, []);
  assert.equal(buildProductionLine({ machines: [null, { id: 1, stage: "Nowhere", status: "active" }] }).inProduction, 1);
});

// Department heads (2026-11-05) — display label from settings.departmentHeads.
import { readDepartmentHeads, headNameFor, setDepartmentHead, HEAD_DEPARTMENTS } from "../src/utils/departmentHeads.js";

test("dashboard line: department heads show on their stage, hidden when not set", () => {
  const settings = { ...ONE_DAY, departmentHeads: {
    Assembly: { userId: "u_sonu", name: "Sonu bhai" },
    Trial: { userId: null, name: "  Ramesh   ji " },          // typed name (no login), tidied
    Electrical: { userId: "u_x", name: "   " },             // blank → not set
    Packing: { userId: null, name: "Nobody" },              // unknown department → ignored
  } };
  const r = buildProductionLine({ machines: [], handovers: [], settings, now: NOW });
  assert.equal(stage(r, "Assembly").head, "Sonu bhai");
  assert.equal(stage(r, "Trial").head, "Ramesh ji");
  assert.equal(stage(r, "Electrical").head, "");
  assert.equal(stage(r, "Mechanical").head, "");
  assert.equal(stage(r, "Rack").head, "");
  assert.equal(stage(r, "Ready").head, "");
  // No settings / no heads → every stage hidden.
  const none = buildProductionLine({ machines: [], handovers: [], settings: null, now: NOW });
  assert.ok(none.stages.every((s) => s.head === ""));
  assert.deepEqual(Object.keys(readDepartmentHeads(settings)), ["Assembly", "Trial"]);
  assert.equal(headNameFor(settings, "Assembly"), "Sonu bhai");
});

test("department heads: real department list, set and clear one head", () => {
  assert.deepEqual([...HEAD_DEPARTMENTS], ["Assembly", "Mechanical", "Electrical", "Trial"]);
  let h = setDepartmentHead({}, "Mechanical", { userId: 7, name: "Raju" });
  assert.deepEqual(h, { Mechanical: { userId: "7", name: "Raju" } });
  h = setDepartmentHead(h, "Assembly", { userId: null, name: "Sonu bhai" });
  assert.deepEqual(h.Assembly, { userId: null, name: "Sonu bhai" });
  h = setDepartmentHead(h, "Mechanical", null);
  assert.deepEqual(Object.keys(h), ["Assembly"]);
  assert.equal(readDepartmentHeads({ departmentHeads: "junk" }).Assembly, undefined);
  assert.equal(readDepartmentHeads({ departmentHeads: { Assembly: "Old string" } }).Assembly.name, "Old string");
});

test("dashboard line: folded header summary — late · on hold · near, else all on time", () => {
  const st = (near = 0) => [{ key: "Assembly", near }, { key: "Trial", near: 0 }];
  const a = (kind) => ({ kind });
  assert.equal(lineSummary({ attention: [a("hold"), a("late"), a("late")], stages: st(), inProduction: 5 }), "2 late · 1 on hold");
  assert.equal(lineSummary({ attention: [a("late")], stages: st(1), inProduction: 3 }), "1 late · 1 near limit");
  assert.equal(lineSummary({ attention: [], stages: st(), inProduction: 2 }), "All on time");
  assert.equal(lineSummary({ attention: [], stages: st(), inProduction: 0 }), "No machines in production");
  assert.equal(lineSummary(null), "No machines in production");
  // Built from real data: one late (Mechanical, 2 days) + one on hold.
  const r = buildProductionLine({ settings: ONE_DAY, now: NOW, machines: [
    { id: 1, stage: "Mechanical", currentDepartment: "Mechanical", status: "active", departmentEnteredAt: iso(at(2, 12)) },
    { id: 2, stage: "Trial", currentDepartment: "Trial", status: "active", departmentEnteredAt: iso(at(6, 11)), holdActive: true, holdReason: "x" },
  ] });
  assert.equal(lineSummary(r), "1 late · 1 on hold");
});

// ── 3D view (2026-11-06): one entry per machine in a work department, same words ──
test("dashboard line: onLine lists machines in work departments with the Line words", async () => {
  const r = buildProductionLine({ now: NOW, settings: ONE_DAY, machines: [
    { id: 1, serialNo: "SN-1", bomKey: "M-10", bomLabel: "Kneader", stage: "BOM Issued", status: "active" },
    { id: 2, serialNo: "SN-2", bomKey: "M-10", bomLabel: "Kneader", stage: "Assembly", currentDepartment: "Assembly", status: "active", departmentEnteredAt: iso(at(6, 10)) },
    { id: 3, serialNo: "SN-3", bomKey: "R-10", bomLabel: "Roaster", stage: "Mechanical", currentDepartment: "Mechanical", status: "active", departmentEnteredAt: iso(at(2, 12)) },
    { id: 4, serialNo: "SN-4", bomKey: "R-10", bomLabel: "Roaster", stage: "Trial", currentDepartment: "Trial", status: "active", departmentEnteredAt: iso(at(6, 11)), holdActive: true, holdReason: "Motor" },
    { id: 5, serialNo: "SN-5", bomKey: "M-10", stage: "Ready", status: "completed" },
  ] });
  const by = Object.fromEntries(r.onLine.map((e) => [e.id, e]));
  assert.deepEqual(r.onLine.map((e) => e.id).sort(), [2, 3, 4], "rack + ready machines are not on the belt");
  assert.equal(by[2].stage, "Assembly"); assert.equal(by[2].kind, "ok"); assert.match(by[2].text, /^On time · 2h/);
  assert.equal(by[3].kind, "late"); assert.match(by[3].text, /^Late /);
  assert.equal(by[4].kind, "hold"); assert.equal(by[4].text, "On hold – Motor");
  assert.equal(by[2].serial, "SN-2"); assert.equal(by[2].name, "Kneader"); assert.equal(by[2].bomKey, "M-10");
});

test("dashboard 3D: white background cut-out keeps white parts inside the machine", async () => {
  const { cutWhiteBackground } = await import("../src/modules/dashboard/photoCutout.js");
  // 5×5: white border ring, dark ring, white centre (inside the machine → must stay).
  const w = 5, h = 5, px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4, edge = x === 0 || y === 0 || x === w - 1 || y === h - 1, centre = x === 2 && y === 2;
    const v = edge || centre ? 250 : 40; px[o] = px[o + 1] = px[o + 2] = v; px[o + 3] = 255;
  }
  const n = cutWhiteBackground(px, w, h);
  assert.equal(n, 16, "the 16 border pixels are cleared");
  assert.equal(px[(2 * w + 2) * 4 + 3], 255, "white centre inside the machine stays opaque");
  assert.equal(px[(1 * w + 1) * 4 + 3], 255, "dark machine pixels stay opaque");
});

// ── 3D view review (2026-11-06): edge cases fixed in the review PR ──
test("dashboard 3D: tag time bar data + ready-today list come from the same rules", () => {
  const r = buildProductionLine({ now: NOW, settings: ONE_DAY, machines: [
    { id: 2, serialNo: "SN-2", bomKey: "M-10", stage: "Assembly", currentDepartment: "Assembly", status: "active", departmentEnteredAt: iso(at(6, 10)) },
    { id: 3, serialNo: "SN-3", bomKey: "R-10", stage: "Mechanical", currentDepartment: "Mechanical", status: "active", departmentEnteredAt: iso(at(2, 12)) },
    { id: 4, serialNo: "SN-4", bomKey: "R-10", stage: "Trial", currentDepartment: "Trial", status: "active", holdActive: true, holdReason: "Motor" },
    { id: 5, serialNo: "SN-5", bomKey: "M-15", stage: "Ready", status: "completed", history: [{ stage: "Ready", at: iso(at(6, 9)) }] },
    { id: 6, serialNo: "SN-6", bomKey: "M-15", stage: "Ready", status: "completed", history: [{ stage: "Ready", at: iso(at(2, 9)) }] },
  ] });
  const by = Object.fromEntries(r.onLine.map((e) => [e.id, e]));
  assert.equal(by[2].minutesInDept, 120); assert.equal(by[2].targetMinutes, 1440);
  assert.ok(by[3].minutesInDept > 1440, "late machine carries its time in dept");
  assert.equal(by[4].minutesInDept, null, "no entry time → no invented time");
  assert.deepEqual(r.readyList.map((m) => m.id), [5], "only machines ready TODAY stand on the Ready pad");
  assert.equal(r.readyList.length, r.readyToday);
});

test("dashboard 3D: tag words + bar share", async () => {
  const { tagStatus } = await import("../src/modules/dashboard/productionLine.js");
  assert.deepEqual(tagStatus({ kind: "ok", text: "On time · 2h in dept", minutesInDept: 120, targetMinutes: 1440 }), { words: "2h of 1 day", share: 120 / 1440 });
  assert.equal(tagStatus({ kind: "late", text: "Late by 3h", minutesInDept: 1620, targetMinutes: 1440 }).share, 1);
  assert.equal(tagStatus({ kind: "late", text: "Late by 3h", minutesInDept: 1620, targetMinutes: 1440 }).words, "Late by 3h");
  assert.deepEqual(tagStatus({ kind: "hold", text: "On hold – Motor", minutesInDept: null, targetMinutes: null }), { words: "On hold – Motor", share: null });
  assert.equal(tagStatus({ kind: "ok", text: "On time", minutesInDept: null, targetMinutes: 1440 }).words, "On time");
});

test("dashboard 3D: 25+ machines in one department → most urgent shown, rest '+N more'; 0 and 1 machines fine", async () => {
  const { visibleOnLine } = await import("../src/modules/dashboard/productionLine.js");
  const many = Array.from({ length: 26 }, (_, i) => ({ id: i, stage: "Assembly", kind: i === 20 ? "hold" : i === 21 ? "late" : "ok" }));
  const v = visibleOnLine([...many, { id: 99, stage: "Trial", kind: "ok" }], 6);
  assert.equal(v.shown.filter((x) => x.stage === "Assembly").length, 6);
  assert.equal(v.more.Assembly, 20);
  assert.deepEqual(v.shown.slice(0, 2).map((x) => x.id), [20, 21], "on hold and late are never hidden behind +N more");
  assert.equal(v.more.Trial, undefined);
  assert.deepEqual(visibleOnLine([], 6), { shown: [], more: {} });
  assert.equal(visibleOnLine([{ id: 1, stage: "Trial", kind: "ok" }], 3).shown.length, 1);
});

test("dashboard 3D (v6): one row of big machines up to 5, two neat rows from 6; width grows with the count", async () => {
  const { zoneGrid } = await import("../src/modules/dashboard/line3d.js");
  assert.equal(zoneGrid([]).cells.length, 0);
  assert.equal(zoneGrid(["a"]).rows, 1);
  const five = zoneGrid(["a", "b", "c", "d", "e"]);
  assert.equal(five.rows, 1); assert.equal(five.scale, 1);
  assert.deepEqual(five.cells.map((c) => c.row), [0, 0, 0, 0, 0]);
  const g = zoneGrid(["a", "b", "c", "d", "e", "f"]);
  assert.equal(g.rows, 2); assert.equal(g.cols, 3); assert.ok(g.scale < 1);
  assert.deepEqual(g.cells.map((c) => c.row), [0, 0, 0, 1, 1, 1]);
  // the back row sits half a slot to the right of the front row (every machine visible)
  assert.ok(Math.abs(g.cells[3].x - g.cells[0].x - g.pitch / 2) < 1e-9);
  const w = (n) => zoneGrid(Array.from({ length: n }, (_, i) => String(i))).width;
  assert.ok(w(1) > 0 && w(1) < w(2) && w(2) < w(3) && w(3) < w(4) && w(4) < w(5));
  assert.ok(w(6) < w(7) && w(7) <= w(8) && w(8) < w(9)); // 7 and 8 both need 4 columns
  // cells never overlap: centres at least one card apart in a row
  for (const grid of [five, g]) for (const row of [0, 1]) {
    const xs = grid.cells.filter((c) => c.row === row).map((c) => c.x).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] >= 1.9 * grid.scale - 1e-9);
  }
  // a narrow photo takes a narrow slot, all inside the bay
  const nar = zoneGrid(["a", "b"], 1.9, [1.0, 1.9]);
  assert.ok(nar.width < zoneGrid(["a", "b"]).width);
  for (const c of nar.cells) assert.ok(Math.abs(c.x) < nar.width / 2);
});

test("dashboard 3D (v6): photo trim finds the machine's box (margin cut away)", async () => {
  const { alphaBounds } = await import("../src/modules/dashboard/photoCutout.js");
  const w = 20, h = 10, px = new Uint8ClampedArray(w * h * 4);
  for (let y = 3; y <= 6; y++) for (let x = 5; x <= 14; x++) px[(y * w + x) * 4 + 3] = 255;
  assert.deepEqual(alphaBounds(px, w, h, 2), { x: 3, y: 1, w: 14, h: 8 });
  assert.equal(alphaBounds(new Uint8ClampedArray(w * h * 4), w, h), null);
});
