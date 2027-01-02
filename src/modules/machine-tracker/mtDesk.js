// src/modules/machine-tracker/mtDesk.js — the "Operate any department" desk (owner 2027-01-01 18:37–18:41):
//   18:37 "production head me rack view sab me he vesa hi hona chahie or jo bhi jaga missing he kuch info ya kuch bhi vo correct karo"
//   18:39 "प्रोडक्शन हेड के पास सारी अथॉरिटी रहनी चाहिए मशीन ट्रैकर की ... अच्छे से ऑर्गेनाइज हो वो उसको इंटरफेस के समझ ही आ जाना चाहिए"
//   18:39 every pending job shows who called it and who completed it · 18:41 "dispatch hue machine kaha show honge"
// Pure list builders (no React, no store, no write, no rule): every list is built ONLY from the lists Machine Tracker
// already draws (the same `active`, `completed`, `onRackMachines`, pending jobs and hand-overs), so the desk never counts
// differently from the page. Who may press a button stays with the page's own gates (acts.canAccept / canFinish / …).
// Tested by tests/mtDesk.test.mjs.
import { pendingItemIsOpen, pendingItemIsPart } from "../../stores/pendingItemsStore.js";
import { jobWhoLines, jobWhoSearchText } from "./jobWho.js";
import { dispatchedMachines, dispatchSearchHit } from "./dispatch.js";

export const DESK_DEPTS = Object.freeze(["Rack", "Assembly", "Mechanical", "Electrical", "Trial", "Ready"]);
export const DESK_NEXT = Object.freeze({ Assembly: "Mechanical", Mechanical: "Electrical", Electrical: "Trial", Trial: "Ready" });
export const JOB_FILTERS = Object.freeze([["open", "Open"], ["done", "Completed"], ["all", "All"]]);

const sid = (x) => (x == null ? "" : String(x));
const s = (v) => String(v == null ? "" : v).trim();
const deptFallback = (m) => s(m && (m.currentDepartment || (m.stage === "BOM Issued" ? "Assembly" : m.stage)));

/** "M-10 · SN-104" — the way the page names a machine. */
export const deskMachineName = (m) => (m ? `${m.bomKey || m.label || `Machine ${m.id}`}${m.serialNo ? ` · ${m.serialNo}` : ""}` : "");

/**
 * One row per machine in department `dept`:
 *   { m, state: "accept" | "hold" | "work" | "rack" | "ready", handover, from, jobs }
 * Rack = the machines parked on the rack (onRackMachines); Ready = completed, not dispatched; any other department =
 * the active machines whose OWNER department (deptOf, rule 53) is that department.
 */
export function deskRows({ dept, active = [], completed = [], onRackMachines = [], pendingItems = [], machineHandover = () => null, deptOf = null, isDispatched = () => false } = {}) {
  const dOf = (m) => (typeof deptOf === "function" && deptOf(m)) || deptFallback(m);
  const openJobs = new Map();
  for (const p of pendingItems || []) if (pendingItemIsOpen(p)) openJobs.set(sid(p.machineId), (openJobs.get(sid(p.machineId)) || 0) + 1);
  const jobsOf = (m) => openJobs.get(sid(m && m.id)) || 0;
  if (dept === "Rack") return (onRackMachines || []).filter(Boolean).map((m) => ({ m, state: "rack", handover: machineHandover(m) || null, jobs: jobsOf(m) }));
  if (dept === "Ready") return (completed || []).filter((m) => m && !isDispatched(m)).map((m) => ({ m, state: "ready", handover: null, jobs: jobsOf(m) }));
  const rackIds = new Set((onRackMachines || []).map((m) => sid(m && m.id)));
  return (active || []).filter((m) => m && m.status !== "completed" && !rackIds.has(sid(m.id)) && dOf(m) === dept).map((m) => {
    const h = machineHandover(m);
    const incoming = !!(h && h.status === "pending" && s(h.toDepartment) === dept);
    return { m, handover: incoming ? h : null, from: incoming ? s(h.fromDepartment) : "", jobs: jobsOf(m),
      state: m.holdActive ? "hold" : incoming ? "accept" : "work" };
  });
}

/** Count per department (the chip numbers). */
export function deskCounts(input = {}) {
  return Object.fromEntries(DESK_DEPTS.map((d) => [d, deskRows({ ...input, dept: d }).length]));
}

/**
 * The jobs list: every pending job (open, completed or all), optionally one department (assigned or raised in it),
 * optionally a search text. Each row: { p, m, name, who: { raised, done, open }, part }. Open first (oldest first),
 * then completed (newest first).
 */
export function deskJobs({ pendingItems = [], machines = [], users = [], filter = "open", dept = "", q = "" } = {}) {
  const byId = new Map((machines || []).filter(Boolean).map((m) => [sid(m.id), m]));
  const needle = s(q).toLowerCase();
  const at = (x) => { const t = x ? new Date(x).getTime() : NaN; return Number.isFinite(t) ? t : 0; };
  const rows = [];
  for (const p of pendingItems || []) {
    if (!p) continue;
    const open = pendingItemIsOpen(p);
    if (filter === "open" && !open) continue;
    if (filter === "done" && open) continue;
    if (dept && s(p.assignedDepartment) !== dept && s(p.raisedInDepartment) !== dept) continue;
    const m = byId.get(sid(p.machineId)) || null;
    const name = deskMachineName(m) || `Machine ${sid(p.machineId)}`;
    if (needle && !(`${jobWhoSearchText(p, users)} ${name.toLowerCase()}`).includes(needle)) continue;
    rows.push({ p, m, name, open, part: pendingItemIsPart(p), who: jobWhoLines(p, users) });
  }
  return rows.sort((a, b) => (a.open === b.open
    ? (a.open ? at(a.p.raisedAt) - at(b.p.raisedAt) : at(b.p.resolvedAt || b.p.receivedAt) - at(a.p.resolvedAt || a.p.receivedAt))
    : (a.open ? -1 : 1)));
}

/** Dispatched machines matching the search (customer, serial, vehicle, gate pass) — newest first. */
export function deskDispatched(machines = [], q = "") {
  return dispatchedMachines(machines).filter((m) => dispatchSearchHit(m, q));
}
