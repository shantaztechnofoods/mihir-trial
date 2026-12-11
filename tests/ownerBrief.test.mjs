// Owner Brief card (2026-12-10) — src/utils/ownerBrief.js. Each of the 5 numbers, its comparison
// (yesterday / last week), the rejected-PO exclusion, "—" for missing data, and the localStorage
// helpers (snapshot + collapsed state, never throwing).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  computeOwnerBrief, briefDelta, shiftDayKey, weekStartKey, receivedValue, briefSnapshot,
  mergeBriefSnapshot, readBriefSnapshots, rememberBriefSnapshot, readBriefCollapsed, writeBriefCollapsed,
} from "../src/utils/ownerBrief.js";
import { productionOverview } from "../src/modules/dashboard/dashboardStats.js";
import { isCountedPO, poAmount } from "../src/modules/analytics/poAnalytics.js";

const NOW = Date.parse("2026-12-10T12:00:00+05:30");          // Thursday, IST
const H = (n) => new Date(NOW - n * 3600e3).toISOString();
const DEPS = { productionOverview, isCountedPO, poAmount, now: NOW };
const brief = (x = {}) => computeOwnerBrief({ items: {}, pos: [], machineLog: [], handovers: [], pendingHandoverItems: [], settings: {}, ...DEPS, ...x });
const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };
const ready = (id, at) => ({ id, status: "completed", stage: "Ready", history: [{ stage: "Ready", at }] });

test("day / week keys are plain IST date arithmetic (Monday week start)", () => {
  assert.equal(shiftDayKey("2026-12-01", -1), "2026-11-30");
  assert.equal(weekStartKey("2026-12-10"), "2026-12-07");   // Thursday → Monday
  assert.equal(weekStartKey("2026-12-07"), "2026-12-07");   // Monday itself
  assert.equal(weekStartKey("2026-12-13"), "2026-12-07");   // Sunday belongs to the week before it
});

test("1. Ready today vs yesterday — same readyAtOf rule as the Production line, exact comparison", () => {
  const b = brief({ machineLog: [
    ready(1, "2026-12-10T09:00:00+05:30"), ready(2, "2026-12-10T00:30:00+05:30"),            // today (IST)
    ready(3, "2026-12-09T23:50:00+05:30"), ready(4, "2026-12-09T10:00:00+05:30"), ready(5, "2026-12-09T08:00:00+05:30"), // yesterday
    ready(6, "2026-12-01T10:00:00+05:30"),                                                    // older
    { id: 7, status: "active", stage: "Trial", history: [] },                                 // not Ready
    { id: 8, status: "completed", stage: "Ready", completedDate: "10 Dec 2026", history: [] }, // date-only fallback
  ] });
  assert.equal(b.ready.value, 3);
  assert.equal(b.ready.prev, 3);
  assert.deepEqual(b.ready.delta, { dir: "flat", n: 0 });
  const b2 = brief({ machineLog: [ready(1, "2026-12-10T09:00:00+05:30")] });
  assert.deepEqual([b2.ready.value, b2.ready.prev, b2.ready.delta], [1, 0, { dir: "up", n: 1 }]);
});

test("2. Late now = Dashboard 'Delayed machines' (productionOverview) + the worst department; vs yesterday's snapshot", () => {
  const settings = { department_workflow: { dept_durations: { Assembly: { minutes: 60 }, Mechanical: { minutes: 60 }, Electrical: { minutes: 6000 } } } };
  const m = (id, dept, extra = {}) => ({ id, stage: dept, currentDepartment: dept, status: "active", departmentEnteredAt: H(30), history: [], ...extra });
  const machineLog = [
    m(1, "Mechanical"), m(2, "Mechanical"), m(3, "Assembly"),
    m(4, "Electrical"),                                  // inside its target → not late
    m(5, "Assembly", { holdActive: true, holdAt: H(1) }),  // on hold → never also late (dashboardStats rule)
  ];
  const b = brief({ machineLog, settings, yesterday: { late: 1 } });
  assert.equal(b.late.value, productionOverview({ machineLog, handovers: [], pendingHandoverItems: [], settings, now: NOW }).delayed.length);
  assert.equal(b.late.value, 3);
  assert.equal(b.late.worstDept, "Mechanical");
  assert.equal(b.late.worstCount, 2);
  assert.deepEqual(b.late.delta, { dir: "up", n: 2 });
  // No snapshot from yesterday → the change is unknown, never invented.
  const none = brief({ machineLog, settings });
  assert.equal(none.late.prev, null);
  assert.equal(none.late.delta, null);
  // No machine late → no worst department.
  assert.equal(brief({ machineLog: [m(4, "Electrical")], settings }).late.worstDept, null);
});

test("3. Critical / Low = item status critical + warning (Critical Stock tile); vs yesterday's snapshot", () => {
  const items = {
    A: [{ code: "1", status: "critical" }, { code: "2", status: "warning" }, { code: "3", status: "safe" }, null],
    B: [{ code: "4", status: "critical" }],
  };
  const b = brief({ items, yesterday: { stock: 5 } });
  assert.deepEqual([b.stock.value, b.stock.critical, b.stock.low], [3, 2, 1]);
  assert.deepEqual(b.stock.delta, { dir: "down", n: 2 });
});

test("4. POs waiting for approval or receipt + ₹ total — rejected / cancelled / received POs are left out", () => {
  const pos = [
    { id: "P1", status: "pending", amount: 1000 }, { id: "P2", status: "review", amount: 200 },
    { id: "P3", status: "approved", amount: 300 }, { id: "P4", status: "ordered", amount: 400 },
    { id: "P5", status: "rejected", amount: 99999 }, { id: "P6", status: "cancelled", amount: 5000 },
    { id: "P7", status: "received", amount: 700, receivedDate: "2026-12-08" },
  ];
  const b = brief({ pos, yesterday: { pos: 4 } });
  assert.equal(b.pos.value, 4);
  assert.equal(b.pos.amount, 1900);
  assert.deepEqual(b.pos.delta, { dir: "flat", n: 0 });
});

test("5. ₹ received this week (Mon → today) vs the same days last week (Mon → same weekday), IST, rejected never counted", () => {
  const pos = [
    { id: "R1", status: "received", amount: 1000, receivedDate: "2026-12-07" },               // this week (Monday)
    { id: "R2", status: "received", amount: 500, receivedDate: "10 Dec 2026" },               // this week, display date
    { id: "R3", status: "received", amount: 400, receivedDate: "2026-12-06T20:00:00+05:30" }, // last Sunday: after Thursday → not compared
    { id: "R4", status: "received", amount: 300, receivedDate: "2026-11-30" },                // last week (Monday)
    { id: "R5", status: "received", amount: 9999, receivedDate: "2026-11-29" },               // two weeks ago
    { id: "R6", status: "rejected", amount: 7777, receivedDate: "2026-12-08" },               // rejected: not money
    { id: "R7", status: "ordered", amount: 888, receivedDate: "2026-12-08" },                 // not received
    { id: "R8", status: "received", amount: 123 },                                            // no date: not placed in a week
  ];
  const b = brief({ pos });
  assert.equal(b.received.value, 1500);
  assert.equal(b.received.prev, 300);
  assert.deepEqual(b.received.delta, { dir: "up", n: 1200 });
  assert.equal(b.received.lastWeekEnd, "2026-12-03");
  assert.equal(b.received.weekStart, "2026-12-07");
});

test("5b. a short receipt counts only what arrived (receivedQty share of the PO amount)", () => {
  const po = { status: "received", amount: 1180, lineItems: [{ qty: 10, rate: 50, receivedQty: 5 }, { qty: 10, rate: 50 }] };
  assert.equal(receivedValue(po, poAmount), 885);                      // 750 of 1000 ordered → 75 % of ₹1,180
  assert.equal(receivedValue({ status: "received", amount: 500, lineItems: [{ qty: 2, rate: 250 }] }, poAmount), 500);
  const b = brief({ pos: [{ ...po, receivedDate: "2026-12-09" }] });
  assert.equal(b.received.value, 885);
});

test("missing data shows '—' (null), never a made-up 0", () => {
  const b = computeOwnerBrief({ items: null, pos: undefined, machineLog: null, now: NOW });
  for (const k of ["ready", "late", "stock", "pos", "received"]) assert.equal(b[k].value, null, k);
  for (const k of ["ready", "late", "stock", "pos", "received"]) assert.equal(b[k].delta, null, k);
  // Helpers not handed in → their lines are unknown too.
  const noDeps = computeOwnerBrief({ items: {}, pos: [{ status: "pending", amount: 5 }], machineLog: [], now: NOW });
  assert.equal(noDeps.late.value, null);
  assert.equal(noDeps.pos.value, null);
  assert.equal(noDeps.received.value, null);
  assert.equal(noDeps.ready.value, 0);   // machine list loaded and empty = a real 0
  assert.equal(briefDelta(3, null), null);
  assert.equal(briefDelta("x", 1), null);
});

test("snapshot: yesterday's now-numbers are kept per login, newest 3 days; storage errors never throw", () => {
  const s = memStore();
  const b = brief({ items: { A: [{ status: "critical" }] }, pos: [{ status: "pending", amount: 10 }] });
  assert.deepEqual(briefSnapshot(b), { late: 0, stock: 1, pos: 1, posAmount: 10 });
  assert.equal(rememberBriefSnapshot("u1", "2026-12-09", { late: 2 }, s), true);
  assert.equal(rememberBriefSnapshot("u1", "2026-12-10", { late: 4 }, s), true);
  assert.deepEqual(readBriefSnapshots("u1", s), { "2026-12-09": { late: 2 }, "2026-12-10": { late: 4 } });
  assert.deepEqual(readBriefSnapshots("u2", s), {});
  const merged = mergeBriefSnapshot({ "2026-12-05": {}, "2026-12-06": {}, "2026-12-07": {}, junk: {} }, "2026-12-08", {});
  assert.deepEqual(Object.keys(merged), ["2026-12-06", "2026-12-07", "2026-12-08"]);
  const broken = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.deepEqual(readBriefSnapshots("u1", broken), {});
  assert.equal(rememberBriefSnapshot("u1", "2026-12-10", {}, broken), false);
  s.setItem("erp_owner_brief_snap_u3", "{not json"); assert.deepEqual(readBriefSnapshots("u3", s), {});
});

test("collapsed state is remembered per login, with try/catch", () => {
  const s = memStore();
  assert.equal(readBriefCollapsed("u1", s), false);
  writeBriefCollapsed("u1", true, s);
  assert.equal(readBriefCollapsed("u1", s), true);
  assert.equal(readBriefCollapsed("u2", s), false);
  const broken = { getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); } };
  assert.equal(readBriefCollapsed("u1", broken), false);
  assert.equal(writeBriefCollapsed("u1", true, broken), false);
});

test("the card is wired for Super Admin / Admin only (same gate as the Ready popup and Data health)", () => {
  const app = readFileSync(new URL("../src/app/App.jsx", import.meta.url), "utf8");
  assert.match(app, /ownerBriefUid=\{readyAdmin \? \(readyUid \|\| "anon"\) : null\}/);
  assert.match(app, /const readyAdmin = isReadyPopupRole\(currentUser\)/);
  const dash = readFileSync(new URL("../src/modules/dashboard/DashboardPage.jsx", import.meta.url), "utf8");
  assert.match(dash, /\{ownerBriefUid && \(/);
});

// 2026-12-11 (owner 11:47, numbers audit #4) — a part week was compared with a whole week.
test("5c. 'vs last week' compares the same span: Monday → today's weekday, never a full week", () => {
  const MON = Date.parse("2026-12-07T10:00:00+05:30");          // a Monday, IST
  const pos = [
    { id: "A", status: "received", amount: 100, receivedDate: "2026-12-07" },   // today (Monday)
    { id: "B", status: "received", amount: 100, receivedDate: "2026-11-30" },   // last Monday → compared
    { id: "C", status: "received", amount: 900, receivedDate: "2026-12-01" },   // last Tuesday → after the span
    { id: "D", status: "received", amount: 900, receivedDate: "2026-12-06" },   // last Sunday → after the span
  ];
  const b = computeOwnerBrief({ ...DEPS, now: MON, pos });
  assert.equal(b.received.value, 100);
  assert.equal(b.received.prev, 100);                            // was 1900 (Mon → Sun) → always "down"
  assert.deepEqual(b.received.delta, { dir: "flat", n: 0 });
  assert.equal(b.received.lastWeekEnd, "2026-11-30");
  const sun = computeOwnerBrief({ ...DEPS, now: Date.parse("2026-12-13T10:00:00+05:30"), pos });
  assert.equal(sun.received.lastWeekEnd, "2026-12-06");           // Sunday → the whole of last week
  assert.equal(sun.received.prev, 1900);
});

test("5d. the Owner Brief says which days of last week it compares", () => {
  const src = readFileSync(new URL("../src/modules/dashboard/OwnerBrief.jsx", import.meta.url), "utf8");
  // 2026-12-11 (WP4, numbers audit 10 #14): a "· n this week without price" note may follow the label.
  assert.match(src, /`Last week \$\{money\(brief\.received\.prev\)\}\$\{sameDaysLabel\(brief\.received\.lastWeekEnd\)\}(\$\{withoutPriceNote\([^`]*\)\})?`/);
});
