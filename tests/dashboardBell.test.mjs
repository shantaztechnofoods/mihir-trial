// Dashboard / bell / search audit (2026-12-06). Pure helpers:
// src/app/layout/notifAccess.js and src/modules/dashboard/dashboardStats.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  visibleNotifications, activeNotifications, loadDismissed, saveDismissed, dismissedKey,
  notifPage, searchTypeAllowed, DISMISSED_MAX,
} from "../src/app/layout/notifAccess.js";
import { productionOverview, blockingMaterialRows } from "../src/modules/dashboard/dashboardStats.js";

const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };
const NOTIFS = [
  { id: "critical-A", type: "critical" }, { id: "approval-PO1", type: "approval" },
  { id: "machine_ready-1", type: "machine_ready" }, { id: "pending_alert-all", type: "pending_alert" },
];

test("bell shows only notifications for pages the role can open; badge counts the same", () => {
  const prodHead = (id) => id === "machines" || id === "pending";
  assert.deepEqual(visibleNotifications(NOTIFS, prodHead).map((n) => n.id), ["machine_ready-1", "pending_alert-all"]);
  assert.equal(activeNotifications(NOTIFS, prodHead, new Set(["machine_ready-1"])).length, 1);
  assert.equal(visibleNotifications(NOTIFS, null).length, 4);
  assert.equal(notifPage("followup"), "pipeline");
  assert.equal(notifPage("unknown"), "dashboard");
});

test("dismissed ids persist per user and survive storage errors", () => {
  const st = memStore();
  saveDismissed("u1", new Set(["a", "b"]), st);
  assert.deepEqual([...loadDismissed("u1", st)], ["a", "b"]);
  assert.equal(loadDismissed("u2", st).size, 0);
  assert.equal(loadDismissed(null, st).size, 0);
  st.m.set(dismissedKey("u3"), "{not json");
  assert.equal(loadDismissed("u3", st).size, 0);
  const boom = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); } };
  assert.equal(loadDismissed("u1", boom).size, 0);
  assert.doesNotThrow(() => saveDismissed("u1", new Set(["x"]), boom));
  saveDismissed("u4", new Set(Array.from({ length: DISMISSED_MAX + 20 }, (_, i) => `n${i}`)), st);
  assert.equal(loadDismissed("u4", st).size, DISMISSED_MAX);
});

test("search result types follow canOpenPage", () => {
  const can = (id) => id === "machines";
  assert.equal(searchTypeAllowed("machine", can), true);
  for (const t of ["item", "po", "vendor"]) assert.equal(searchTypeAllowed(t, can), false);
  assert.equal(searchTypeAllowed("po", null), true);
});

const at = (d, h) => new Date(2026, 10, d, h, 0).getTime(); // Nov 2026
const NOW = at(6, 12); // Friday
const SETTINGS = { department_workflow: { dept_durations: { Assembly: { minutes: 60 }, Mechanical: { minutes: 60 } } } };

test("Delayed excludes machines on hold or waiting to accept; On Hold counts each machine once", () => {
  const entered = new Date(at(5, 10)).toISOString(); // a day ago → past a 60-min target
  const machineLog = [
    { id: 1, status: "active", stage: "Assembly", currentDepartment: "Assembly", departmentEnteredAt: entered },                       // delayed
    { id: 2, status: "active", stage: "Assembly", currentDepartment: "Assembly", departmentEnteredAt: entered, holdActive: true },     // hold only
    { id: 3, status: "active", stage: "Mechanical", currentDepartment: "Mechanical", departmentEnteredAt: entered, holdActive: true }, // manual hold + overdue hand-over
    { id: 4, status: "active", stage: "Assembly", currentDepartment: "Assembly", departmentEnteredAt: entered },                       // waiting to accept (not overdue)
    { id: 5, status: "completed", stage: "Ready" },
  ];
  const handovers = [
    { id: "h3", machineId: 3, status: "pending", toDepartment: "Electrical", sentAt: new Date(at(5, 10)).toISOString(), acceptTimeoutMinutes: 30 },
    { id: "h4", machineId: 4, status: "pending", toDepartment: "Mechanical", sentAt: new Date(NOW - 60000).toISOString(), acceptTimeoutMinutes: 600 },
  ];
  const p = productionOverview({ machineLog, handovers, settings: SETTINGS, now: NOW });
  assert.deepEqual(p.delayed.map((m) => m.id), [1]);
  assert.equal(p.holdCount, 2);
  assert.equal(p.awaiting, 1);
  assert.equal(p.live, 4);
  assert.equal(p.completed, 1);
});

test("Materials Blocking adds up pending qty per item code and rounds", () => {
  const items = [{ code: "A", stock: 10 }, { code: "B", stock: 0.3 }, { code: "C", stock: 50 }];
  const pending = [
    { code: "A", name: "Bolt", unit: "pcs", pendingQty: 6, bomKey: "M1" },
    { code: "A", name: "Bolt", unit: "pcs", pendingQty: 6, bomKey: "M2" },
    { code: "B", name: "Oil", unit: "L", pendingQty: 0.1 },
    { code: "B", name: "Oil", unit: "L", pendingQty: 0.2 },
    { code: "C", pendingQty: 5 },
  ];
  const rows = blockingMaterialRows(pending, items);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].code, "A");
  assert.equal(rows[0].pendingQty, 12);
  assert.equal(rows[0].shortage, 2);
  assert.deepEqual(rows[0].bomKeys, ["M1", "M2"]);
});

test("UI wiring: bell, search and dashboard use the role-aware rules", () => {
  const app = readFileSync(new URL("../src/app/App.jsx", import.meta.url), "utf8");
  assert.match(app, /notifications=\{visibleNotifs\}/);
  assert.match(app, /notifCount=\{activeNotifs\.length\}/);
  assert.match(app, /onNavigate=\{\(page\) => \{ openPageIfAllowed\(page\); setShowNotifs\(false\)/);
  assert.match(app, /onNavigate=\{\(page\) => \{ openPageIfAllowed\(page\); setMobileNavOpen\(false\)/);
  // 2026-12-07 (owner yes 17:29, restore PR): search lists every type again (no
  // canOpen filter) — a tap still goes through openPageIfAllowed (above).
  assert.doesNotMatch(app, /canOpen=\{canOpenPage\} currency=/);
  const panel = readFileSync(new URL("../src/app/layout/NotificationPanel.jsx", import.meta.url), "utf8");
  const search = readFileSync(new URL("../src/app/layout/GlobalSearch.jsx", import.meta.url), "utf8");
  for (const src of [panel, search]) { assert.match(src, /useDialogFocus\(dlgRef\)/); assert.match(src, /aria-modal="true"/); }
  const dash = readFileSync(new URL("../src/modules/dashboard/DashboardPage.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(dash, />WhatsApp Alert</);
  assert.doesNotMatch(dash, />Send Report</);
  assert.doesNotMatch(dash, /onClick=\{\(\) => onNavigate/);
  assert.doesNotMatch(dash, /₹\{/);
  // 2026-12-07 restore PR: PO tiles + Pending PO Approvals card for every Dashboard role again.
  assert.doesNotMatch(dash, /\{showPOs && \(/);
});

// 2026-12-06 (after #402) — the Dashboard Delayed / On Hold counts use the
// Machine Tracker timers: machineDeptTimer (hold time does not count) and
// handoverClockStart (rack-release hops start at release).
import { machineDeptTimer, readDeptWorkflowSettings, isHoldOverdue, handoverClockStart } from "../src/utils/handoverLogic.js";
// The MT late rule (MachinePage deptTimerOf: level 100 = over target).
const mtLate = (m, settings, now) => {
  const wf = readDeptWorkflowSettings(settings);
  const dept = m.currentDepartment || m.stage;
  const cfg = (m.deptDurations && m.deptDurations[dept]) || wf.dept_durations[dept];
  const target = (cfg && cfg.minutes) || 0;
  const t = m.departmentEnteredAt ? machineDeptTimer(m, target, now) : null;
  return !!(t && target && t.isOverrun);
};

test("Dashboard Delayed count equals the Machine Tracker late rule (hold time paused)", () => {
  const S = { department_workflow: { dept_durations: { Assembly: { minutes: 120 }, Mechanical: { minutes: 120 } } } };
  const iso = (ms) => new Date(ms).toISOString();
  const machineLog = [
    // in dept since 09:00, now 12:00 → 180 min > 120: late on MT and Dashboard.
    { id: "a", status: "active", stage: "Assembly", currentDepartment: "Assembly", departmentEnteredAt: iso(at(6, 9)) },
    // same, but held 09:30–11:30 → 60 working min < 120: NOT late (old computeOverrun said late).
    { id: "b", status: "active", stage: "Assembly", currentDepartment: "Assembly", departmentEnteredAt: iso(at(6, 9)),
      history: [{ kind: "hold", at: iso(at(6, 9) + 30 * 60000) }, { kind: "hold_released", at: iso(at(6, 11) + 30 * 60000) }] },
    // per-machine target snapshot of 240 min → not late.
    { id: "c", status: "active", stage: "Mechanical", currentDepartment: "Mechanical", departmentEnteredAt: iso(at(6, 9)), deptDurations: { Mechanical: { minutes: 240 } } },
    { id: "d", status: "active", stage: "Mechanical", currentDepartment: "Mechanical", departmentEnteredAt: iso(at(6, 8)) },
  ];
  const p = productionOverview({ machineLog, handovers: [], settings: S, now: NOW });
  const expected = machineLog.filter((m) => mtLate(m, S, NOW)).map((m) => m.id);
  assert.deepEqual(p.delayed.map((m) => m.id), expected);
  assert.deepEqual(expected, ["a", "d"]);
});

test("On Hold uses handoverClockStart: a rack-release hop's clock starts at release", () => {
  const iso = (ms) => new Date(ms).toISOString();
  const machineLog = [{ id: "r", status: "active", stage: "Assembly", currentDepartment: "Assembly", departmentEnteredAt: iso(at(6, 11)) }];
  // Sent long ago, released 10 min ago, 30-min accept timeout → not overdue.
  const h = { id: "hr", machineId: "r", status: "pending", toDepartment: "Mechanical", releaseRequired: true,
    sentAt: iso(at(5, 9)), releasedAt: iso(NOW - 10 * 60000), acceptTimeoutMinutes: 30 };
  assert.equal(isHoldOverdue(handoverClockStart(h), h.acceptTimeoutMinutes, NOW), false);
  const p = productionOverview({ machineLog, handovers: [h], settings: SETTINGS, now: NOW });
  assert.equal(p.holdCount, 0);
  assert.equal(p.awaiting, 1);
  // Not yet released → on the rack, no clock.
  const p2 = productionOverview({ machineLog, handovers: [{ ...h, releasedAt: null }], settings: SETTINGS, now: NOW });
  assert.equal(p2.onRack, 1);
  assert.equal(p2.holdCount, 0);
});
