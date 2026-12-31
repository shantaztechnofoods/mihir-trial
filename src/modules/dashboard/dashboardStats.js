// src/modules/dashboard/dashboardStats.js — Dashboard counts (2026-12-06, dashboard audit).
// Pure, read-only; unit-tested in tests/dashboardBell.test.mjs.
//   * productionOverview: same rules as productionLine.js — a machine on hold
//     (put on hold by hand, or a hand-over not accepted in time) is ON HOLD,
//     never also "Delayed"; a machine waiting to be accepted or parked on the
//     rack has no department clock, so it is not Delayed either; On Hold counts
//     each machine once.
//   * blockingMaterials: pending qty is added up per item code before it is
//     compared with stock (two jobs needing 6 each of an item with 10 in stock
//     DO block), rounded with roundQty.
import { readDeptWorkflowSettings, isHoldOverdue, isAcceptOverdue, handoverClockStart, machineDeptTimer } from "../../utils/handoverLogic.js";
import { roundQty } from "../../shared/format.js";
import { isReadyMachine } from "../../utils/readyPopup.js";
import { isReadyNow } from "../../utils/readyRule.js";
import { ownerDeptResolver, pendingHandoverOf, isSentAhead } from "../../utils/ownerDept.js";   // 2026-12-31 (owner 10:13, rule 53): the one owner-department rule

// 2026-12-11 (owner 11:47, numbers audit #5) — the two PO tiles counted one number twice:
// "Pending POs" (pending/review/draft, captioned "awaiting approval") and "Pending Approvals"
// (pending, "awaiting review"). Each tile now counts its OWN statuses:
//   Pending Approvals = waiting for someone to approve (pending / review / draft)
//   Pending POs       = approved or ordered, goods not received yet
export const PO_AWAITING_APPROVAL = ["pending", "review", "draft"];
// "partial" (PR #575, owner 11:47): a partly received PO is approved and the rest has not come yet.
export const PO_APPROVED_OPEN = ["approved", "ordered", "partial"];
export function dashboardPOCounts(pos = []) {
  const st = (p) => String(p?.status || "").toLowerCase();
  const list = (Array.isArray(pos) ? pos : []).filter(Boolean);
  return {
    awaitingApproval: list.filter((p) => PO_AWAITING_APPROVAL.includes(st(p))).length,
    approvedNotReceived: list.filter((p) => PO_APPROVED_OPEN.includes(st(p))).length,
  };
}

// 2026-12-11 (owner 11:47, numbers audit #9) — ONE definition of "Ready" and "in progress" for the
// Dashboard tiles and the Production overview line. Ready = isReadyMachine (completed, or at stage
// Ready — the Owner Brief, the Ready popup and the Ready stage tile use the same rule). In progress =
// every other machine, BOM Issued included. The "In Production" tile used to leave BOM Issued out
// while the overview line counted it, and "Machines Ready" left stage-Ready machines out.
export function machineCounts(machineLog = []) {
  const list = (Array.isArray(machineLog) ? machineLog : []).filter(Boolean);
  const finished = list.filter(isReadyMachine).length;
  const ready = list.filter(isReadyNow).length;   // 2026-12-23 (owner 18:22, MT audit fix 6): Ready = finished and not dispatched
  return { ready, inProgress: list.length - finished };
}

// isOpenJob: pendingItemIsOpen from stores/pendingItemsStore.js (passed in so this file stays store-free).
export function productionOverview({ machineLog = [], handovers = [], pendingHandoverItems = [], settings = {}, now = Date.now(), isOpenJob = Boolean } = {}) {
  const wf = readDeptWorkflowSettings(settings || {});
  const machines = (Array.isArray(machineLog) ? machineLog : []).filter(Boolean);
  const hos = (Array.isArray(handovers) ? handovers : []).filter((h) => h && h.status === "pending");
  const live = machines.filter((m) => m.status !== "completed");
  const byStage = {};
  ["BOM Issued", "Assembly", "Mechanical", "Electrical", "Trial", "Ready"].forEach((st) => { byStage[st] = 0; });
  // 2026-12-31 (rule 53): a machine sent ahead and waiting to be accepted is counted in the RECEIVING stage (once).
  live.forEach((m) => { const h = pendingHandoverOf(m, hos); const st = isSentAhead(h) ? h.toDepartment : m.stage; if (st in byStage) byStage[st] += 1; });

  const isOnRack = (h) => !!(h.releaseRequired && !h.releasedAt);
  const pendingHo = hos.filter((h) => !isOnRack(h));
  const onRack = hos.filter(isOnRack).length;
  // Acceptance clock = handoverClockStart (rack-release hops start at release), as in Machine Tracker.
  const overdueHo = pendingHo.filter((h) => isAcceptOverdue(h, machines.find((m) => String(m.id) === String(h.machineId)) || null, now));   // 2026-12-11 (J3): ON HOLD time is not late
  const awaiting = pendingHo.length - overdueHo.length;

  const liveIds = new Set(live.map((m) => String(m.id)));
  const holdIds = new Set();
  live.forEach((m) => { if (m.holdActive) holdIds.add(String(m.id)); });
  overdueHo.forEach((h) => { const id = String(h.machineId); if (liveIds.has(id)) holdIds.add(id); });
  // A hand-over whose machine is not in the log still counts (once) as on hold.
  // 2026-12-07 (hardening) — once per MACHINE: two overdue hand-overs left for the same
  // unknown machine counted it twice, against "On Hold counts each machine once".
  const orphanOverdue = new Set(overdueHo.filter((h) => !liveIds.has(String(h.machineId))).map((h) => String(h.machineId))).size;
  const withHandover = new Set(hos.map((h) => String(h.machineId)));

  const ownerOf = ownerDeptResolver(hos);
  const delayed = live.filter((m) => {
    if (!m.departmentEnteredAt || m.stage === "BOM Issued") return false;
    if (holdIds.has(String(m.id)) || withHandover.has(String(m.id))) return false;
    const dept = ownerOf(m);   // 2026-12-31 (rule 53): owner department (a machine with a hand-over never reaches here: same as before)
    const cfg = (m.deptDurations && m.deptDurations[dept]) || (wf.dept_durations || {})[dept];
    const target = (cfg && cfg.minutes) || 0;
    if (!target) return false;
    // Department timer = machineDeptTimer (time on hold does not count), as in Machine Tracker.
    return machineDeptTimer(m, target, now).isOverrun;
  });
  const openJobs = (Array.isArray(pendingHandoverItems) ? pendingHandoverItems : []).filter((it) => isOpenJob(it));
  return {
    live: live.length, byStage, delayed,
    holdCount: holdIds.size + orphanOverdue,
    onRack, awaiting, openJobs,
    completed: machines.filter((m) => m.status === "completed").length,
  };
}

export function blockingMaterialRows(pendingLog = [], allItems = []) {
  const stockOf = new Map();
  (Array.isArray(allItems) ? allItems : []).forEach((i) => { if (i && i.code != null && !stockOf.has(i.code)) stockOf.set(i.code, Number(i.stock) || 0); });
  const byCode = new Map();
  (Array.isArray(pendingLog) ? pendingLog : []).forEach((p) => {
    if (!p || p.code == null) return;
    const row = byCode.get(p.code);
    if (row) {
      row.pendingQty = roundQty(row.pendingQty + (Number(p.pendingQty) || 0));
      row.entries += 1;
      if (p.bomKey && !row.bomKeys.includes(p.bomKey)) row.bomKeys.push(p.bomKey);
    } else {
      byCode.set(p.code, { code: p.code, name: p.name || p.code, unit: p.unit || "", pendingQty: roundQty(Number(p.pendingQty) || 0),
        entries: 1, bomKeys: p.bomKey ? [p.bomKey] : [], serialNo: p.serialNo || "" });
    }
  });
  const out = [];
  byCode.forEach((row) => {
    const stock = roundQty(stockOf.get(row.code) ?? 0);
    if (stock < row.pendingQty) out.push({ ...row, stock, shortage: roundQty(row.pendingQty - stock) });
  });
  return out;
}
