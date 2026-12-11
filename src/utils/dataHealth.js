// Data health self-check (owner approval, 5 Dec 2026: "the ERP catches its own
// mistakes"). SHOW-ONLY: it reads the data App already holds and lists things
// that look wrong. It never fixes, never blocks, never writes.
//
// Pure: no React, no DOM, no stores — testable in Node (tests/dataHealth.test.mjs).
// Every check here must be cheap and CERTAIN (no false alarms). A check that can
// be wrong for a legitimate reason does not belong here.
//
// Data shapes are the store mappers' (stores/*Store.js fromRow):
//   items       { [category]: [{ code, name, unit, stock, ... }] }
//   pos         [{ id, vendor, status, receivedDate, lineItems: [{ code, name, qty, rate }] }]
//   machineLog  [{ id, bomKey, serialNo, stage, status, currentDepartment, departmentEnteredAt,
//                  pendingHandoverId, holdActive, deptDurations }]
//   handovers   [{ id, machineId, status, fromDepartment, toDepartment }]
//   pendingHandoverItems [{ id, machineId, status, itemCode, itemName, receivedAt, description }]
import { computeElapsedMinutes, normalizeCalendar, readDeptWorkflowSettings } from "./handoverLogic.js";

export const MAX_EXAMPLES = 5;
// A machine is "stuck" when it has been in one department this many times
// longer than that department's target (working time; Tuesdays/holidays pause).
export const STUCK_FACTOR = 3;

// POs whose lines must be complete: approved onwards.
const APPROVED_PO_STATUSES = ["approved", "ordered", "received", "partial"];

const str = (v) => (v == null ? "" : String(v)).trim();
const normCode = (v) => str(v).toUpperCase().replace(/\s+/g, "");
const isMissingNumber = (v) => v == null || v === "" || !Number.isFinite(Number(v));

export function flattenItems(items) {
  if (Array.isArray(items)) return items.filter(Boolean);
  if (!items || typeof items !== "object") return [];
  return Object.entries(items).flatMap(([category, list]) =>
    (Array.isArray(list) ? list : []).filter(Boolean).map((i) => ({ ...i, category: i.category || category })));
}

const isReady = (m) => !!m && (m.stage === "Ready" || m.status === "completed");
const isCancelled = (m) => !!m && m.status === "cancelled";
// Same rule as stores/pendingItemsStore.js pendingItemIsOpen (copied so this file stays store-free).
const jobIsPart = (p) => str(p.itemCode) !== "" || str(p.itemName) !== "";
const jobIsOpen = (p) => !!p && p.status === "open" && !(p.status === "resolved" || (jobIsPart(p) && !!p.receivedAt));

function result(id, severity, title, where, matches) {
  return {
    id, severity, title, where,
    count: matches.length,
    examples: matches.slice(0, MAX_EXAMPLES),
  };
}

// ── Item checks ────────────────────────────────────────────────────────────
export function checkStock(list) {
  return list
    .filter((i) => typeof i.stock !== "number" || !Number.isFinite(i.stock) || i.stock < 0)
    .map((i) => ({ ref: str(i.code), label: `${str(i.name) || str(i.code)}: stock is ${typeof i.stock === "number" && Number.isFinite(i.stock) ? i.stock : `"${String(i.stock)}"`}` }));
}

export function checkItemNameUnit(list) {
  return list
    .filter((i) => str(i.name) === "" || str(i.unit) === "")
    .map((i) => ({ ref: str(i.code), label: `${str(i.code) || "(no code)"}: ${[str(i.name) === "" && "no name", str(i.unit) === "" && "no unit"].filter(Boolean).join(", ")}` }));
}

export function checkDuplicateCodes(list) {
  const groups = new Map();
  for (const i of list) {
    const k = normCode(i.code);
    if (!k) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i);
  }
  return [...groups.values()]
    .filter((g) => g.length > 1)
    .map((g) => ({ ref: str(g[0].code), label: `${g.map((i) => `"${String(i.code)}"`).join(", ")} look like the same code` }));
}

// ── Purchase checks ────────────────────────────────────────────────────────
export function checkReceivedNoDate(pos) {
  return (pos || [])
    .filter((p) => p && p.status === "received" && !str(p.receivedDate))
    .map((p) => ({ ref: str(p.id), label: `${str(p.id)} (${str(p.vendor) || "no vendor"}) is received but has no received date` }));
}

export function checkPoLines(pos) {
  const out = [];
  for (const p of pos || []) {
    if (!p || !APPROVED_PO_STATUSES.includes(p.status)) continue;
    const bad = (Array.isArray(p.lineItems) ? p.lineItems : []).filter(Boolean).filter((li) =>
      isMissingNumber(li.qty) || Number(li.qty) <= 0 || isMissingNumber(li.rate));
    if (!bad.length) continue;
    const what = bad.map((li) => `${str(li.code) || str(li.name) || "line"} (${isMissingNumber(li.qty) || Number(li.qty) <= 0 ? `qty ${str(li.qty) || "missing"}` : "no rate"})`);
    out.push({ ref: str(p.id), label: `${str(p.id)}: ${what.join(", ")}` });
  }
  return out;
}

// ── Machine checks ─────────────────────────────────────────────────────────
export function checkStuckMachines(machineLog, handovers, settings, nowMs = Date.now()) {
  const wf = readDeptWorkflowSettings(settings || {});
  const calendar = normalizeCalendar(wf);
  const pendingFor = new Set((handovers || []).filter((h) => h && h.status === "pending").map((h) => String(h.machineId)));
  const out = [];
  for (const m of machineLog || []) {
    if (!m || isReady(m) || isCancelled(m) || m.holdActive || m.pendingHandoverId || pendingFor.has(String(m.id))) continue;
    const dept = m.currentDepartment || m.stage;
    const own = m.deptDurations && m.deptDurations[dept];
    const target = Number((own && own.minutes) ?? (wf.dept_durations[dept] && wf.dept_durations[dept].minutes));
    if (!Number.isFinite(target) || target <= 0 || !m.departmentEnteredAt) continue;
    const elapsed = computeElapsedMinutes(m.departmentEnteredAt, nowMs, calendar);
    if (elapsed > STUCK_FACTOR * target) {
      const x = Math.floor(elapsed / target);
      out.push({ ref: str(m.id), label: `${str(m.bomKey)} ${str(m.serialNo)}`.trim() + ` in ${dept}: ${x}× its target time` });
    }
  }
  return out;
}

export function checkOrphanHandovers(machineLog, handovers) {
  const ids = new Set((machineLog || []).filter(Boolean).map((m) => String(m.id)));
  return (handovers || [])
    .filter((h) => h && h.status === "pending" && !ids.has(String(h.machineId)))
    .map((h) => ({ ref: str(h.id), label: `Hand-over ${str(h.fromDepartment)} → ${str(h.toDepartment)} (${str(h.serialNo) || "no serial"}) points to a machine that is not in the list` }));
}

export function checkOpenJobsOnReady(machineLog, jobs) {
  const ready = new Map((machineLog || []).filter(isReady).map((m) => [String(m.id), m]));
  return (jobs || [])
    .filter((p) => jobIsOpen(p) && ready.has(String(p.machineId)))
    .map((p) => {
      const m = ready.get(String(p.machineId));
      return { ref: str(m.id), label: `${str(m.bomKey)} ${str(m.serialNo)}`.trim() + ` is Ready but still has an open job: ${str(p.itemName) || str(p.description) || "job"}` };
    });
}

export function checkDuplicateSerials(machineLog) {
  const groups = new Map();
  for (const m of machineLog || []) {
    if (!m || isCancelled(m)) continue;
    const s = normCode(m.serialNo);
    if (!s) continue;
    const k = `${str(m.bomKey)}|${s}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(m);
  }
  return [...groups.values()]
    .filter((g) => g.length > 1)
    .map((g) => ({ ref: str(g[0].id), label: `${str(g[0].bomKey)} serial ${str(g[0].serialNo)} is used by ${g.length} machines` }));
}

// ── Runner ─────────────────────────────────────────────────────────────────
// Returns only the checks that found something, errors first.
export function runHealthChecks({ items = {}, pos = [], machineLog = [], handovers = [], pendingHandoverItems = [], settings = null, nowMs = Date.now() } = {}) {
  const list = flattenItems(items);
  const all = [
    result("stock-invalid", "error", "Items with negative or invalid stock", "inventory", checkStock(list)),
    result("item-code-duplicate", "error", "Item codes that differ only in capitals or spaces", "inventory", checkDuplicateCodes(list)),
    result("item-name-unit-missing", "warn", "Items with no name or no unit", "inventory", checkItemNameUnit(list)),
    result("po-line-invalid", "error", "Approved POs with a line that has qty 0 or no rate", "pipeline", checkPoLines(pos)),
    result("po-received-no-date", "warn", "Received POs with no received date", "pipeline", checkReceivedNoDate(pos)),
    result("serial-duplicate", "error", "Machines that share the same serial number", "machines", checkDuplicateSerials(machineLog)),
    result("handover-orphan", "error", "Waiting hand-overs for a machine that does not exist", "machines", checkOrphanHandovers(machineLog, handovers)),
    result("job-open-on-ready", "warn", "Ready machines that still have an open pending job", "machines", checkOpenJobsOnReady(machineLog, pendingHandoverItems)),
    result("machine-stuck", "warn", `Machines in one department for over ${STUCK_FACTOR}× its target time`, "machines", checkStuckMachines(machineLog, handovers, settings, nowMs)),
  ];
  return all.filter((r) => r.count > 0).sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "error" ? -1 : 1));
}

// "All good ✓" / "1 thing to check" / "3 things to check".
export function healthSummary(problems) {
  const n = (problems || []).length;
  return n === 0 ? "All good ✓" : `${n} ${n === 1 ? "thing" : "things"} to check`;
}
