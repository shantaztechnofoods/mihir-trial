// tests/myWorkToday.test.mjs — "My work today" per role (2026-12-17, owner 16:34). Pure logic of
// src/modules/machine-tracker/myWorkToday.js: counts, department grouping, zero state, jump targets.
// Browser guard: tests/e2e/mt-my-work-today.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { myWorkToday, deptOrder, isOffLine, rowAria } from "../src/modules/machine-tracker/myWorkToday.js";

const keys = (g) => g.rows.map((r) => `${r.key}:${r.n}`).join(",");

test("worker: the four rows, counts from the lists, late counted inside the department row", () => {
  const d = myWorkToday({ mode: "staff", departments: ["Mechanical"],
    toAccept: [{ mid: 3, dept: "Mechanical" }],
    working: [{ mid: 1, dept: "Mechanical", late: true }, { mid: 2, dept: "Mechanical" }, { mid: 5, dept: "Mechanical" }],
    checklists: [{ mid: 1, dept: "Mechanical" }, { mid: 5, dept: "Mechanical" }],
    jobs: [{ id: 2, dept: "Mechanical" }, { id: 3, dept: "Mechanical" }] });
  assert.equal(d.groups.length, 1);
  assert.equal(d.groups[0].dept, null);
  assert.equal(keys(d.groups[0]), "accept:1,working:3,checklists:2,jobs:2");
  const w = d.groups[0].rows.find((r) => r.key === "working");
  assert.equal(w.late, 1);
  assert.equal(w.tone, "bad");
  assert.match(w.target, /In your department.*data-mt-mid="1"/, "late first: the row lands on the late machine");
  assert.match(d.groups[0].rows[0].target, /To accept.*data-mt-mid="3"/);
  assert.equal(d.groups[0].rows.find((r) => r.key === "jobs").target, '[data-staff-job="2"]');
  assert.equal(d.total, 8);
});

test("labels are the owner's words", () => {
  const d = myWorkToday({ mode: "staff", departments: ["Mechanical"], toAccept: [{ mid: 1, dept: "Mechanical" }], working: [{ mid: 2, dept: "Mechanical" }],
    checklists: [{ mid: 2, dept: "Mechanical" }], jobs: [{ id: 9, dept: "Mechanical" }] });
  assert.deepEqual(d.groups[0].rows.map((r) => r.label), ["Waiting for you to accept", "In your department now", "Checklists to fill", "Pending jobs for your department"]);
});

test("zero state: nothing waiting → empty, no rows, no group", () => {
  const d = myWorkToday({ mode: "staff", departments: ["Mechanical"] });
  assert.equal(d.empty, true);
  assert.equal(d.groups.length, 0);
  assert.equal(d.total, 0);
  assert.equal(myWorkToday({ mode: "admin" }).empty, true);
});

test("rows with 0 never show (no empty boxes)", () => {
  const d = myWorkToday({ mode: "staff", departments: ["Mechanical"], working: [{ mid: 1, dept: "Mechanical" }] });
  assert.equal(keys(d.groups[0]), "working:1");
});

test("several departments → one group per department, in line order", () => {
  const d = myWorkToday({ mode: "staff", departments: ["Electrical", "Mechanical"],
    toAccept: [{ mid: 1, dept: "Electrical" }], working: [{ mid: 2, dept: "Mechanical" }, { mid: 3, dept: "Electrical", late: true }] });
  assert.deepEqual(d.groups.map((g) => g.dept), ["Mechanical", "Electrical"]);
  assert.equal(keys(d.groups[0]), "working:1");
  assert.equal(keys(d.groups[1]), "accept:1,working:1");
  assert.match(d.groups[1].rows[1].target, /data-mt-mid="3"/);
});

test("Production head: send from rack + jobs grouped per department, racks to fill on top", () => {
  const d = myWorkToday({ mode: "prodHead", departments: ["Mechanical", "Electrical"],
    toRelease: [{ mid: 7, dept: "Mechanical" }],
    jobs: [{ id: 1, dept: "Mechanical" }, { id: 2, dept: "Electrical" }, { id: 3, dept: "Electrical" }],
    racksToFill: ["M10-1", "M10-2"] });
  assert.deepEqual(d.groups.map((g) => g.dept), [null, "Mechanical", "Electrical"]);
  assert.equal(keys(d.groups[0]), "racks:2");
  assert.equal(d.groups[0].rows[0].target, '[data-rack-fill="M10-1"]');
  assert.equal(keys(d.groups[1]), "release:1,jobs:1");
  assert.match(d.groups[1].rows[0].target, /Awaiting release from rack.*data-mt-mid="7"/);
  assert.equal(keys(d.groups[2]), "jobs:2");
  assert.equal(d.groups[2].rows[0].target, '[data-staff-job="2"]');
});

test("Production head with one department: titled with it", () => {
  const d = myWorkToday({ mode: "prodHead", departments: [], toRelease: [{ mid: 7, dept: "Mechanical" }] });
  assert.equal(d.groups[0].dept, "Mechanical");
});

test("admin: five rows, each opens its list view and lands on the first card", () => {
  const d = myWorkToday({ mode: "admin", awaitingAccept: [{}, {}], held: [{}], late: [{}, {}, {}], jobs: [{}, {}], racksToFill: ["S1"], canPullBack: true });
  const rows = d.groups[0].rows;
  assert.deepEqual(rows.map((r) => `${r.label}:${r.n}`), ["Awaiting accept:2", "On hold:1", "Late:3", "Pending jobs:2", "Racks to fill:1"]);
  assert.equal(rows[0].sub, "can be pulled back");
  assert.doesNotMatch(rowAria(rows[0]), /Pull back/, "a jump button never carries the words Pull back (go-live-workflows picks that button)");
  assert.equal(myWorkToday({ mode: "admin", late: [{}], scopeMine: true }).groups[0].rows[0].label, "Late in my departments");
  assert.deepEqual(rows[0].view, { tab: "transfer", filter: "pendingAccept" });
  assert.deepEqual(rows[1].view, { tab: "production", filter: "held" });
  assert.deepEqual(rows[2].view, { tab: "production", filter: "late" });
  assert.deepEqual(rows[3].view, { tab: "pending" });
  assert.equal(rows[4].target, '[data-rack-fill="S1"]');
  assert.equal(myWorkToday({ mode: "admin", awaitingAccept: [{}] }).groups[0].rows[0].sub, "", "no Pull back words when the user cannot pull back");
});

test("store / off-line department: parts owed to machines, then other jobs", () => {
  assert.equal(isOffLine(["Stores"]), true);
  assert.equal(isOffLine(["Mechanical"]), false);
  assert.equal(isOffLine([]), false);
  const d = myWorkToday({ mode: "staff", departments: ["Stores"], jobs: [{ id: 1, dept: "Stores", part: true }, { id: 2, dept: "Stores", part: true }, { id: 3, dept: "Stores" }] });
  assert.equal(keys(d.groups[0]), "parts:2,jobs:1");
  assert.equal(d.groups[0].rows[0].label, "Parts owed to machines");
  // a line department never sees the parts row (its parts are in Pending jobs)
  const w = myWorkToday({ mode: "staff", departments: ["Mechanical"], jobs: [{ id: 1, dept: "Mechanical", part: true }] });
  assert.equal(keys(w.groups[0]), "jobs:1");
});

test("deptOrder: line order first, others A→Z, no BOM Issued", () => {
  assert.deepEqual(deptOrder(["Stores", "Trial", "Assembly", null, "Assembly", "Purchase"]), ["Assembly", "Trial", "Purchase", "Stores"]);
});

test("rowAria speaks count, late and department", () => {
  assert.equal(rowAria({ label: "In your department now", n: 3, late: 1 }, "Mechanical"), "Mechanical: In your department now: 3, 1 late — go to the first one");
  assert.equal(rowAria({ label: "Waiting for you to accept", n: 1 }), "Waiting for you to accept: 1 — go to it");
});

test("selectors are quoted safely", () => {
  const d = myWorkToday({ mode: "staff", departments: ["Mechanical"], working: [{ mid: 'a"b', dept: "Mechanical" }] });
  assert.match(d.groups[0].rows[0].target, /data-mt-mid="a\\"b"/);
});

test("MachinePage wiring: panel at the top, embedded for heads, held/late list views, display only", () => {
  const src = fs.readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");
  const top = src.indexOf("<MyWorkToday data={mwtData}");
  assert.ok(top > 0 && top < src.indexOf("<NearLimitStrip rows={nearRows}"), "standalone panel is the first block of the page body");
  assert.match(src, /mwtData && isDeptHead && <MyWorkToday embedded/);
  assert.match(src, /filter === "held" \? heldList\(started\)/);
  assert.match(src, /filter === "late" \? lateNow\b/);   // 2026-12-21 sweep fix 1: the list is the chip's own list (tests/sweep1221.test.mjs)
  const mod = fs.readFileSync(new URL("../src/modules/machine-tracker/myWorkToday.js", import.meta.url), "utf8");
  assert.doesNotMatch(mod, /stores\/|supabase|localStorage|fetch\(/, "no store call, no DB");
});

test("buildMyWorkToday: same scope and gates as the page (worker, Production Head, admin, no department)", async () => {
  const { buildMyWorkToday, racksToFillOf } = await import("../src/modules/machine-tracker/mwtBuild.js");
  const can = (perm) => (mod, act) => perm.includes(`${mod}.${act}`);
  const ho = (id, machineId, to, extra = {}) => ({ id, machineId, toDepartment: to, fromDepartment: "Assembly", status: "pending", ...extra });
  const machines = [{ id: 1, currentDepartment: "Mechanical" }, { id: 2, currentDepartment: "Mechanical", holdActive: true }, { id: 3 }, { id: 4 }, { id: 5 }];
  const base = { staffMode: true, isProdHead: false, isAssemblyFloor: false, hasDepartments: true, isDeptHead: false, isAdminUser: false, canDo: can([]),
    onFillRack: () => {}, onReleaseHandover: () => {}, canReleaseFromRack: false, physicalFamilies: [], bomDefs: {}, itemByCode: {},
    calledJobsFor: ({ items, departments }) => items.filter((p) => departments.includes(p.assignedDepartment)),
    machineLog: machines, myDepartments: ["Mechanical"], headDepartments: [], currentUser: { id: "u", role: "Production" },
    askableHandovers: [ho(31, 3, "Mechanical"), ho(33, 5, "Electrical")], handovers: [ho(32, 4, "Mechanical", { releaseRequired: true })],
    isAwaitingRelease: (h) => !!(h && h.releaseRequired && !h.releasedAt), machineHandover: () => null, startedAll: machines,
    myWorking: [machines[0], machines[1]], deptTimerOf: (m) => ({ t: m.id === 1 ? { isOverrun: true } : null }),
    stepForWorking: (m) => (m.id === 1 ? { kind: "checklist" } : { kind: "resume" }),
    pendingHandoverItems: [{ id: 7, machineId: 1, assignedDepartment: "Mechanical", status: "open" }, { id: 8, machineId: 3, assignedDepartment: "Electrical", status: "open" }] };
  const w = buildMyWorkToday(base);
  assert.equal(keys(w.groups[0]), "rack:1,accept:1,working:2,checklists:1,jobs:1", "only Mechanical: Electrical's hand-over and job are not counted");
  assert.equal(w.groups[0].rows.find((r) => r.key === "working").late, 1);
  assert.equal(buildMyWorkToday({ ...base, hasDepartments: false, myDepartments: [] }), null, "no department → no panel (the page already says so)");
  const ph = buildMyWorkToday({ ...base, isProdHead: true, myDepartments: [], hasDepartments: false, startedAll: [machines[3]], machineHandover: () => base.handovers[0] });
  assert.equal(ph.empty, true, "a Production Head without the release permission and no head departments: nothing to count");
  const ph2 = buildMyWorkToday({ ...base, isProdHead: true, myDepartments: [], canReleaseFromRack: true, startedAll: [machines[3]], machineHandover: () => base.handovers[0] });
  assert.equal(keys(ph2.groups[0]), "release:1");
  assert.equal(racksToFillOf({ ...base, isProdHead: true }).length, 0, "no BOM permission → no Racks to fill");
  const ad = buildMyWorkToday({ ...base, staffMode: false, isAdminUser: true, onPullBackHandover: () => {}, pendingAccept: [1], openJobsScoped: [1],
    started: [{ id: 1, holdActive: true }, { id: 2, holdActive: true }, { id: 3, status: "completed", holdActive: true }, { id: 4 }], todayLate: () => false });
  assert.deepEqual(ad.groups[0].rows.map((r) => `${r.key}:${r.n}`), ["awaiting:1", "held:2", "jobs:1"]);
});
