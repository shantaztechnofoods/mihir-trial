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

test("Rack View untouched: mt-flow.css never styles or moves the rack (2026-12-25 10:37: no CSS order at all)", () => {
  const css = readFileSync(new URL("../src/mt-flow.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const sel of css.match(/[^{}]+(?=\{)/g) || []) {
    assert.ok(!/rack/i.test(sel.replace(/\[data-staff-section="On the rack for you"\]/g, "").replace(/\[data-now-step="rack"\]/g, "")), sel);
  }
  assert.ok(!/(^|[;{\s])order:\s*(?!-1\b)\d/.test(css.replace(/@media \(max-width: 767px\)[\s\S]*$/, "")), "no section re-ordering on laptop (owner 2026-12-25 10:37)");
  assert.ok(!/!important/.test(css), "no !important stacking in the new file");
});

// 2026-12-25 10:37 (owner: "BOM मुझे ऊपर से ही बनाना है, रैक मुझे इसके नीचे ही देखना है, वैसे ही करना है") — never again: the page
// order is the ORIGINAL one in the source (Issue a BOM → Production Rack View → Factory line + Needs action → machine list).
test("Page structure: Issue a BOM above the Production Rack View; the Factory line block sits directly above the list", () => {
  const MP = readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");
  const at = ['id="mt-bom-section"', "<div data-mt-rack-section>", "data-mtf-deck>", "<FactoryLine ", "<NeedsAction ", "data-view-header>"].map((k) => MP.indexOf(k));
  assert.ok(at.every((x) => x > 0) && at.every((x, i) => i === 0 || x > at[i - 1]), JSON.stringify(at));
});

test("Card band: a dispatched machine never says waiting to dispatch; a rack machine is amber On rack", () => {
  const done = { id: 50, status: "completed", stage: "Ready", currentDepartment: "Ready", completedDate: "2026-12-20T06:00:00Z" };
  assert.equal(bandOf({ machine: done, dispatched: true }).word, "Dispatched");
  assert.ok(!/waiting to dispatch/.test(bandOf({ machine: done, dispatched: true }).text));
  assert.match(bandOf({ machine: done }).text, /waiting to dispatch/);
  const r = bandOf({ machine: { id: 51, status: "active", stage: "Assembly", currentDepartment: "Assembly" }, onRack: true });
  assert.equal(r.tone, "wait"); assert.equal(r.word, "On rack");
  assert.equal(bandOf({ machine: { id: 52, status: "active", stage: "Rack", currentDepartment: "Rack" } }).tone, "wait");
});

test("Needs action: release reason matches holdRule (anyone may release); no empty 'Accept into ' label; no dead conveyor code", () => {
  const src = readFileSync(new URL("../src/modules/machine-tracker/MtFlow.jsx", import.meta.url), "utf8");
  assert.ok(!/Only the department head or an admin can release/.test(src));
  assert.ok(!/Accept into \$\{/.test(src));
  assert.ok(!/BTN_TONE/.test(src));
  assert.match(src, /mtl-rail-flow/, "the moving light on the track is live, not dead code");
});

// 2026-12-25 14:48 (owner: "the factory line looks bad" + "don't change the logic"; 14:49 "make it easier to use"):
// the old circle caption showed ONLY "1 on hold" for a station that also had a late machine. The v2 track shows every
// non-zero problem, keeps the SAME counts / tap, and stays simple (no per-station load bars, no extra legend).
test("Factory line v2: one solid track, every non-zero problem chip, same counts and tap, flow paused off screen", () => {
  const src = readFileSync(new URL("../src/modules/machine-tracker/MtFlow.jsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../src/modules/machine-tracker/mtLine2.css", import.meta.url), "utf8");
  assert.match(src, /import "\.\/mtLine2\.css"/);
  assert.match(src, /if \(b\.hold\) chips\.push\(\["hold"/, "on hold chip");
  assert.match(src, /if \(b\.late\) chips\.push\(\["late"/, "late chip — shown next to on hold, not instead of it");
  assert.match(src, /mtl-chip is-coming/, "+N coming beside the count");
  assert.match(src, /data-mtf-stage=\{b\.key\} data-mtf-n=\{b\.n\} data-dept-chip=\{chip && b\.dept \? b\.dept : undefined\} aria-pressed=\{on\}/, "same data hooks + aria-pressed");
  assert.match(src, /factoryStages\(\{ active, completed, onRackMachines, lateNow, handovers, machineHandover, isAwaitingRelease, deptOf \}\)/, "counts from the same rule (2026-12-31 rule 53: + the owner department)");
  assert.match(src, /IntersectionObserver/, "the flow pauses off screen");
  assert.match(src, /moving && visible && inView/);
  assert.ok(!/mtl-st-load/.test(src + css), "no per-station load bars (simpler variant shipped)");
  assert.ok(!/!important/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")), "no !important stacking");
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*mtl-rail-flow \{ animation: none/, "still under reduced motion");
  const sizes = [...css.matchAll(/font-size:\s*(\d+)px/g)].map((x) => Number(x[1]));
  assert.ok(sizes.length && sizes.every((n) => n >= 12), `text >= 12 px: ${sizes}`);
  const anims = [...css.matchAll(/@keyframes[^{]+\{([\s\S]*?)\}\s*\}/g)].map((x) => x[1]);
  assert.ok(anims.every((a) => !/(width|height|left|top|margin)\s*:/.test(a)), "keyframes use transform / opacity only");
});
