// src/modules/dashboard/dashCounts.js — Dashboard v2 (owner 2026-12-17): ONE shared count selector.
//
// Every number on the Dashboard (the summary sentence, Owner Brief, the Production line, the production
// tiles, the stage chips, the stock / PO cards and the Active machines list) is read from the object this
// file returns, so two places can never show two different numbers for the same thing. Pure and
// read-only: no React, no DOM, no store — unit-tested in tests/dashCounts.test.mjs.
//
// It builds on the helpers that already define each number (nothing is re-defined here):
//   * the Production line (productionLine.js buildProductionLine) — Rack / department counts, late,
//     on hold, waiting to accept, Ready today, Ready in total, machines in production;
//   * productionOverview (dashboardStats.js) — machines parked on the rack and open pending jobs;
//   * utils/ownerBrief.js stockAlerts / openPOs / readyOnDay / receivedBetween — the Owner Brief's own
//     definitions, so the brief and the cards agree;
//   * dashboardPOCounts / blockingMaterialRows (dashboardStats.js).
//
// Contradictions this fixes (Dashboard v2 preview, 2026-12-17):
//   1. "Machines by current stage · Ready 0" next to "Machines Ready 5": the stage chips left out
//      completed machines. Ready is now one number everywhere (isReadyMachine: completed or at stage Ready).
//   2. The stage chips counted m.stage, the Production line counted where the machine really stands
//      (a hand-over parked on the rack is on the Rack, one waiting to be accepted is at the department
//      it goes to). The chips now show the line's counts.
//   3. "Delayed machines" / Owner Brief "Late now" and the line's "N late" used two late rules
//      (a department with no target: never late vs late after the 1-day default). One list: the line's.
//   4. "On Hold" counted hand-overs of machines that are not on the line; the line did not. One number.
//   5. "Active machines (N)" counted BOM-issued-but-parked machines and machines at stage Ready that were
//      not completed; it is now the machines in production on the line (not Ready, not on the rack).
//   6. "Open PO Value · N open" counted cancelled POs and POs whose amount sits in `subtotal` as ₹0; the
//      Owner Brief did not. One open-PO list (not received, not rejected / cancelled), one ₹ total.
//   7. "Pending PO Approvals (N)" compared the status case-sensitively; the "Pending Approvals" tile did not.
import { buildProductionLine, targetMinutesFor } from "./productionLine.js";
import { productionOverview, dashboardPOCounts, blockingMaterialRows, PO_AWAITING_APPROVAL } from "./dashboardStats.js";
import { stockAlerts, openPOs as briefOpenPOs, readyOnDay, receivedBetween, shiftDayKey } from "../../utils/ownerBrief.js";
import { isReadyMachine } from "../../utils/readyPopup.js";
import { readDeptWorkflowSettings, machineDeptTimer, localDateKey } from "../../utils/handoverLogic.js";
// The Analytics money rules (isCountedPO, poAmount: rejected / cancelled POs are never money) are handed in
// by the Dashboard (from modules/analytics/index.js), so this file stays free of screen code and node-testable.
const NO_PO_FNS = { isCountedPO: (p) => !!p && !["rejected", "cancelled", "canceled"].includes(String(p.status || "").toLowerCase()), poAmount: (p) => Number(p?.amount || p?.subtotal) || 0 };

const arr = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
export const WORK_STAGES = ["Assembly", "Mechanical", "Electrical", "Trial"];
export const CHIP_STAGES = ["Rack", ...WORK_STAGES, "Ready"];

/**
 * dashboardCounts({ items, pos, machineLog, handovers, pendingHandoverItems, pendingLog, followUps, settings, now, isOpenJob, line, isCountedPO, poAmount })
 * `line` (optional) = a buildProductionLine result for the same data and minute; built here when absent.
 * `isCountedPO` / `poAmount` = modules/analytics poAnalytics.js (the Dashboard passes them; the fallback is the same rule).
 */
export function dashboardCounts({ items = {}, pos = [], machineLog = [], handovers = [], pendingHandoverItems = [], pendingLog = [], followUps = [],
  settings = {}, now = Date.now(), isOpenJob = Boolean, line = null, isCountedPO = NO_PO_FNS.isCountedPO, poAmount = NO_PO_FNS.poAmount } = {}) {
  const machines = arr(machineLog);
  const L = line || buildProductionLine({ machines, handovers, settings, now });
  const st = {}; for (const s of L.stages) st[s.key] = s;
  const ov = productionOverview({ machineLog: machines, handovers, pendingHandoverItems, settings, now, isOpenJob });

  // ── Machines ──
  const readyTotal = L.readyTotal;
  const inProgress = machines.length - (L.finishedTotal != null ? L.finishedTotal : readyTotal);   // = Rack + in production ("In Production" tile); a dispatched machine is neither (2026-12-23, owner 18:22)
  const dispatchedTotal = L.dispatchedTotal || 0;
  const byStage = { Rack: st.Rack.count };
  for (const k of WORK_STAGES) byStage[k] = st[k].count;
  byStage.Ready = readyTotal;
  // A Trial → Ready hand-over not yet accepted stands at Ready's door (the line's Ready column says
  // "N waiting to accept"); its own chip keeps the chips adding up to the In Production number.
  const toReady = st.Ready.incoming || 0;
  const lateRows = L.attention.filter((a) => a.kind === "late");
  const late = lateRows.map((a) => a.machine);
  const holdCount = L.stages.reduce((n, s) => n + (s.hold || 0), 0);
  const incomingAll = L.stages.reduce((n, s) => n + (s.incoming || 0), 0);
  const incomingHeld = L.attention.filter((a) => a.kind === "hold" && a.waitingAccept).length;
  const awaiting = incomingAll - incomingHeld;
  // Worst department = most late machines there (tie: the larger total overrun), as lateNow() in utils/ownerBrief.js.
  const byDept = new Map();
  for (const a of lateRows) { const r = byDept.get(a.department) || { dept: a.department, count: 0, overrun: 0 }; r.count += 1; r.overrun += a.overMinutes || 0; byDept.set(a.department, r); }
  const worst = [...byDept.values()].sort((a, b) => b.count - a.count || b.overrun - a.overrun || String(a.dept).localeCompare(String(b.dept)))[0] || null;
  const rackIds = new Set((L.rackList || []).map((r) => String(r.id)));
  const activeMachines = machines.filter((m) => !isReadyMachine(m) && !rackIds.has(String(m.id)));
  const readyTodayList = (L.readyList || []).slice();

  // ── Stock ──
  const allItems = [];
  for (const [cat, list] of Object.entries(items && typeof items === "object" ? items : {})) for (const i of arr(list)) allItems.push({ ...i, category: cat });
  const sa = stockAlerts(items);
  const criticalItems = allItems.filter((i) => i.status === "critical");
  const safeN = allItems.filter((i) => i.status === "safe").length;
  const blocking = blockingMaterialRows(pendingLog, allItems);

  // ── POs ──
  const poList = arr(pos);
  const poC = dashboardPOCounts(poList);
  const stOf = (p) => String(p?.status || "").toLowerCase();
  const awaitingApprovalList = poList.filter((p) => PO_AWAITING_APPROVAL.includes(stOf(p)));
  const openList = poList.filter((p) => isCountedPO(p) && stOf(p) !== "received");
  const open = briefOpenPOs(poList, { isCountedPO, poAmount });

  return {
    // machines
    total: machines.length, readyTotal, dispatchedTotal, readyToday: L.readyToday, readyTodayList, inProgress, inProduction: L.inProduction,
    rack: st.Rack.count, onRackParked: ov.onRack, byStage, toReady,
    late, lateCount: late.length, worstDept: worst ? worst.dept : null, worstCount: worst ? worst.count : 0,
    holdCount, awaiting, openJobs: ov.openJobs, activeMachines,
    // stock
    totalSKUs: allItems.length, criticalItems, critical: sa.critical, warning: sa.low, safe: safeN, stockAlerts: sa.count,
    pendingMaterials: arr(pendingLog).length, blocking,
    // POs
    awaitingApproval: poC.awaitingApproval, awaitingApprovalList, approvedNotReceived: poC.approvedNotReceived,
    openPOs: openList, openPOCount: open.count, openPOValue: open.amount, openPOUnpriced: open.unpriced,
    followUps: arr(followUps).length,
    line: L,
  };
}

// The Owner Brief's "Late now" reads productionOverview().delayed (utils/ownerBrief.js lateNow). The
// Dashboard hands it this wrapper so the brief counts exactly the same late machines as everything else.
export function lateOverviewFrom(counts) {
  const delayed = counts ? counts.late : [];
  return (args) => ({ ...productionOverview(args), delayed });
}

// Department timer of one late machine, with the line's target (machine snapshot → Settings → 1 day).
export function lateTimer(m, settings, now = Date.now()) {
  const dept = m.currentDepartment || m.stage;
  return machineDeptTimer(m, targetMinutesFor(m, dept, readDeptWorkflowSettings(settings || {})), now);
}

// ── 7-day history (only where the history really exists in the loaded data) ──
// Machines made Ready per IST day, oldest → today (readyOnDay, the Owner Brief's own rule).
export function readySeries(machineLog, now = Date.now(), days = 7) {
  const today = localDateKey(now), list = arr(machineLog), out = [];
  for (let i = days - 1; i >= 0; i--) out.push(readyOnDay(list, shiftDayKey(today, -i)));
  return out;
}
// ₹ received per IST day, oldest → today (receivedBetween, the Owner Brief's own rule).
export function receivedSeries(pos, now = Date.now(), days = 7, { isCountedPO = NO_PO_FNS.isCountedPO, poAmount = NO_PO_FNS.poAmount } = {}) {
  const today = localDateKey(now), list = arr(pos), out = [];
  for (let i = days - 1; i >= 0; i--) { const k = shiftDayKey(today, -i); out.push(receivedBetween(list, k, k, { isCountedPO, poAmount })); }
  return out;
}
// A series worth drawing: 7 real numbers, not all zero (a flat zero line says nothing).
export const hasHistory = (s) => Array.isArray(s) && s.length >= 2 && s.every((v) => Number.isFinite(v)) && s.some((v) => v > 0);

// SVG path for a sparkline in a W × H box (pure; the last point is today).
export function sparkPath(series, W = 100, H = 28, pad = 2) {
  const s = Array.isArray(series) ? series.map((v) => Number(v) || 0) : [];
  if (s.length < 2) return { line: "", area: "", last: null };
  const max = Math.max(...s), min = Math.min(0, ...s), span = max - min || 1;
  const pts = s.map((v, i) => [ (i / (s.length - 1)) * W, H - pad - ((v - min) / span) * (H - pad * 2) ]);
  const f = (n) => Math.round(n * 10) / 10;
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${f(x)} ${f(y)}`).join(" ");
  return { line, area: `${line} L${W} ${H} L0 ${H} Z`, last: { x: f(pts[pts.length - 1][0]), y: f(pts[pts.length - 1][1]) } };
}

// ── The one-line summary under the greeting ── parts: [{ text, tone?, n? }]; tone "ok" | "late" | "hold" | "brand".
const plural = (n, one, many) => (n === 1 ? one : many);
export function summaryParts(c, { showPOs = true } = {}) {
  if (!c) return [];
  const out = [];
  const push = (text, tone) => out.push(tone ? { text, tone } : { text });
  push(`${c.readyToday} ${plural(c.readyToday, "machine", "machines")}`, c.readyToday > 0 ? "ok" : undefined);
  push(" made Ready today. ");
  if (c.lateCount === 0 && c.holdCount === 0) {
    push(c.inProduction > 0 ? "Nothing is late or on hold. " : "No machines in production. ");
  } else {
    if (c.lateCount > 0) {
      push(`${c.lateCount} ${plural(c.lateCount, "is", "are")} late`, "late");
      if (c.worstDept && c.lateCount > 1) push(`, most in ${c.worstDept}`);
    }
    if (c.lateCount > 0 && c.holdCount > 0) push(", and ");
    if (c.holdCount > 0) push(`${c.holdCount} ${plural(c.holdCount, "is", "are")} on hold`, "hold");
    push(". ");
  }
  if (c.stockAlerts > 0) push(`${c.stockAlerts} ${plural(c.stockAlerts, "item is", "items are")}`, "hold"), push(" low on stock");
  else push("Stock is fine");
  if (showPOs && c.awaitingApproval > 0) { push(", and "); push(`${c.awaitingApproval} ${plural(c.awaitingApproval, "PO waits", "POs wait")}`, "brand"); push(" for approval."); }
  else push(".");
  return out;
}
export const summaryText = (c, o) => summaryParts(c, o).map((p) => p.text).join("").trim();
