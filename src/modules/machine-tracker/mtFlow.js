// src/modules/machine-tracker/mtFlow.js — Machine Tracker "world-class P1" (owner 2026-12-24 16:30: build the whole
// Machine Tracker A to Z, improve it a lot, smooth operation and everything). DISPLAY ONLY: no store, no write, no rule.
//   * factoryStages — the "Factory line" strip: one box per stage. Every number is the LENGTH of the list the page
//     already draws when that box is tapped (the same `active` / `completed` / `onRackMachines` lists, the same
//     activeDeptOf grouping as the department buttons), so a box can never say 4 and open 3.
//   * needsActionRows — one row per machine that needs a person now (on hold → late → blocked from Ready →
//     waiting to accept → ready to dispatch), oldest first inside each kind. The rows only point at the EXISTING
//     sheets (Release hold, Accept, Finish, Pending jobs, Dispatch); the page passes the same gates the card uses.
//   * bandOf — the one status band on a card: green moving · amber waiting · red late / ON HOLD (rule 33 wording).
// Tested by tests/mtFlow.test.mjs.
import { activeDeptOf, ACTIVE_DEPTS } from "./activeGroups.js";
import { openJobsBlockingReady } from "./readyRules.js";
import { formatDuration } from "../../utils/handoverLogic.js";

export const FLOW_DEPTS = ACTIVE_DEPTS;   // Assembly · Mechanical · Electrical · Trial
const NEXT = { Assembly: "Mechanical", Mechanical: "Electrical", Electrical: "Trial", Trial: "Ready" };
const sid = (x) => String(x);
const IST = "Asia/Kolkata";

/** "24 Dec 2026" (house date format, IST). Empty for no / bad date. */
export function fmtDay(x) {
  if (!x) return "";
  const d = new Date(x);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: IST });
}
/** "24 Dec 2026, 3:40 pm" */
export function fmtDayTime(x) {
  const day = fmtDay(x);
  if (!day) return "";
  const t = new Date(x).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: IST }).toLowerCase();
  return `${day}, ${t}`;
}
/** Time since x in the house format (formatDuration: "35m" · "5h 10m" · "3 days 2 h"). Empty for no / bad date. */
export function ago(x, now = Date.now()) {
  if (!x) return "";
  const t = new Date(x).getTime();
  if (Number.isNaN(t)) return "";
  return formatDuration(Math.max(0, (now - t) / 60000));
}

/** Hand-overs that are coming INTO a department (sent, released, not yet accepted). */
export function comingInto(handovers, dept, isAwaitingRelease = () => false) {
  return (handovers || []).filter((h) => h && h.status === "pending" && h.toDepartment === dept && !isAwaitingRelease(h)).length;
}

/**
 * The Factory line boxes, in line order: On rack · Assembly · Mechanical · Electrical · Trial · Ready.
 * key = the filter the tap sets ("onRack" | "completed") or `dept:<name>` (filter "active" + that department).
 * n = the length of exactly that list. late / hold / coming are the dots.
 */
// 2026-12-31 (owner 10:13, rule 53): deptOf = the OWNER department (utils/ownerDept.js). A machine sent and waiting to be
// accepted is counted in the RECEIVING department's box, and its accept-overdue ON HOLD dot is the receiver's, never the sender's.
// With deptOf given, `coming` on a working station is the SUBSET of its n still waiting to be accepted (comingIncl: true),
// so one machine is never counted twice (n AND "+N coming"). Ready keeps "+N coming" (a Trial → Ready machine stays Trial's).
export function factoryStages({ active = [], completed = [], onRackMachines = [], lateNow = [], handovers = [], machineHandover = () => null, isAwaitingRelease = () => false, deptOf = null } = {}) {
  const owner = typeof deptOf === "function";
  const dOf = owner ? (m) => deptOf(m) || activeDeptOf(m) : activeDeptOf;
  const lateIds = new Set((lateNow || []).map((m) => sid(m.id)));
  const rackIds = new Set((onRackMachines || []).map((m) => sid(m.id)));
  const rack = { key: "onRack", filter: "onRack", stage: "Rack", label: "On rack", n: onRackMachines.length, late: 0, hold: onRackMachines.filter((m) => m.holdActive).length, coming: 0,
    note: onRackMachines.length ? "assembled · to release" : "empty" };
  const depts = FLOW_DEPTS.map((d) => {
    const ms = (active || []).filter((m) => dOf(m) === d);
    let late = 0; let hold = 0;
    for (const m of ms) {
      const h = machineHandover(m);
      const accOverdue = !!h && !rackIds.has(sid(m.id)) && lateIds.has(sid(m.id));
      if (m.holdActive || accOverdue) hold += 1;          // rule 33: an accept past its time shows ON HOLD
      else if (lateIds.has(sid(m.id))) late += 1;
    }
    const coming = owner
      ? ms.filter((m) => { const h = machineHandover(m); return !!h && h.status === "pending" && h.toDepartment === d && !isAwaitingRelease(h); }).length
      : comingInto(handovers, d, isAwaitingRelease);
    return { key: `dept:${d}`, filter: "active", dept: d, stage: d, label: d, n: ms.length, late, hold, coming, comingIncl: owner,
      note: ms.length ? (late || hold ? "" : "on time") : "empty" };
  });
  const ready = { key: "completed", filter: "completed", stage: "Ready", label: "Ready", n: completed.length, late: 0, hold: 0, coming: comingInto(handovers, "Ready", isAwaitingRelease),
    note: completed.length ? "to dispatch" : "none yet", ok: true };
  return [rack, ...depts, ready];
}

/** Tone of one box: stop (red) · wait (amber) · ok · "" */
export function stageTone(b) {
  if (!b) return "";
  if (b.late || b.hold) return "stop";
  if (b.coming || (b.key === "onRack" && b.n)) return "wait";
  return b.n ? "go" : "";
}

const KIND_ORDER = { hold: 0, late: 1, block: 2, accept: 3, ready: 4 };
const tsOf = (x) => { const t = x ? new Date(x).getTime() : NaN; return Number.isNaN(t) ? Infinity : t; };

/**
 * One row per machine that needs a person now. Each row: { m, kind, text, act, since, handover, dept }.
 * act: "release" (Release hold sheet) · "accept" (Accept sheet) · "finish" (Finish sheet) · "jobs" (Pending jobs
 * sheet) · "dispatch" (Dispatch sheet). Order: kind, then oldest first; stable for equal times.
 */
export function needsActionRows({ active = [], completed = [], lateNow = [], onHold = [], pendingAccept = [], onRackMachines = [], pendingItems = [], machineHandover = () => null, isDispatched = () => false, deptOf: ownerOf = activeDeptOf } = {}) {
  const seen = new Set(); const rows = [];
  const rackIds = new Set((onRackMachines || []).map((m) => sid(m.id)));
  const add = (m, row) => { const k = sid(m.id); if (seen.has(k)) return; seen.add(k); rows.push({ m, ...row, i: rows.length }); };
  const deptOf = (m) => ownerOf(m) || activeDeptOf(m);   // 2026-12-31 (rule 53): a sent machine's manual hold reads "ON HOLD in <receiver>"
  for (const m of onHold || []) {
    if (m.holdActive) { add(m, { kind: "hold", text: `ON HOLD in ${deptOf(m)}${m.holdReason ? ` · ${m.holdReason}` : ""}`, act: "release", since: m.holdAt, dept: deptOf(m) }); continue; }
    const h = machineHandover(m);
    if (h) add(m, { kind: "hold", text: `ON HOLD · not accepted in time by ${h.toDepartment}`, act: "accept", since: h.sentAt, handover: h, dept: h.toDepartment });
  }
  for (const m of lateNow || []) {
    if (rackIds.has(sid(m.id))) continue;
    const h = machineHandover(m);
    if (h) add(m, { kind: "hold", text: `ON HOLD · not accepted in time by ${h.toDepartment}`, act: "accept", since: h.sentAt, handover: h, dept: h.toDepartment });
    else add(m, { kind: "late", text: `Late in ${deptOf(m)} · over its time`, act: "finish", since: m.departmentEnteredAt, dept: deptOf(m), next: NEXT[deptOf(m)] || "" });
  }
  for (const m of active || []) {
    if (deptOf(m) !== "Trial" || machineHandover(m)) continue;
    const js = openJobsBlockingReady(pendingItems, m.id);
    if (!js.length) continue;
    const j = js[0];
    const what = String(j.itemName || j.description || "a pending job").trim();
    add(m, { kind: "block", text: `Cannot go to Ready · ${js.length} open job${js.length === 1 ? "" : "s"}${j.assignedDepartment ? ` (${j.assignedDepartment}: ${what})` : ` (${what})`}`, act: "jobs", since: j.raisedAt || j.createdAt, dept: "Trial" });
  }
  for (const m of pendingAccept || []) {
    const h = machineHandover(m);
    if (h) add(m, { kind: "accept", text: `Waiting for ${h.toDepartment} to accept · from ${h.fromDepartment || activeDeptOf(m)}`, act: "accept", since: h.sentAt, handover: h, dept: h.toDepartment });
  }
  for (const m of completed || []) {
    if (isDispatched(m)) continue;
    add(m, { kind: "ready", text: `Ready${m.completedDate ? ` since ${fmtDay(m.completedDate)}` : ""} · send to the customer`, act: "dispatch", since: m.completedDate, dept: "Ready" });
  }
  return rows.sort((a, b) => (KIND_ORDER[a.kind] - KIND_ORDER[b.kind]) || (tsOf(a.since) - tsOf(b.since)) || (a.i - b.i));
}

/** The card's one status band. tone: go (moving) · wait (waiting) · stop (late / ON HOLD) · done. */
export function bandOf({ machine: m, handover: h = null, late = false, onRack = false, dispatched = false, now = Date.now() } = {}) {
  if (!m) return { tone: "go", word: "Moving", text: "" };
  const dept = activeDeptOf(m);
  // 2026-12-25 (owner 10:37 fix pass): a dispatched machine never says "waiting to dispatch"
  if (m.status === "completed" && dispatched) return { tone: "go", word: "Dispatched", text: "sent to the customer" };
  if (m.status === "completed") return { tone: "go", word: "Ready", text: m.completedDate ? `since ${fmtDay(m.completedDate)} · waiting to dispatch` : "waiting to dispatch" };
  if (m.holdActive) return { tone: "stop", word: "ON HOLD", text: `${m.holdReason || "reason not given"}${m.holdAt ? ` · since ${fmtDay(m.holdAt)}` : ""}` };
  if (h && onRack) return { tone: "wait", word: "Waiting", text: `assembled, on the rack · release to ${h.toDepartment}` };
  // 2026-12-25: a rack machine with no hand-over matches the amber "On rack" station (never green "Moving")
  if (onRack || dept === "Rack") return { tone: "wait", word: "On rack", text: "waiting release" };
  if (h && late) return { tone: "stop", word: "ON HOLD", text: `not accepted in time by ${h.toDepartment}${h.sentAt ? ` · sent ${ago(h.sentAt, now)} ago` : ""}` };
  if (late) return { tone: "stop", word: "Late", text: `over the ${dept} time${m.departmentEnteredAt ? ` · in ${dept} ${ago(m.departmentEnteredAt, now)}` : ""}` };
  if (h) return { tone: "wait", word: "Waiting", text: `for ${h.toDepartment} to accept${h.sentAt ? ` · sent ${ago(h.sentAt, now)} ago` : ""}` };
  return { tone: "go", word: "Moving", text: `in ${dept}${m.departmentEnteredAt ? ` · ${ago(m.departmentEnteredAt, now)} so far` : ""}` };
}
