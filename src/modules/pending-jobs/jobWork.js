// src/modules/pending-jobs/jobWork.js — 2026-12-31 (owner 17:23). The assignee choices with Stores (Report Issue,
// Add pending) and the per-login Work to complete split. Split from jobByLine.js so the app shell chunk (the bell
// uses jobByLine.js) stays inside its size budget. Pure — no React, no DOM, no database.
import { pendingItemIsOpen } from "../../stores/pendingItemsStore.js";
import { STORES, STORES_LABEL, dedupeJobs } from "./jobByLine.js";

const WORK_DEPTS = ["Assembly", "Mechanical", "Electrical", "Trial"];
const s = (v) => String(v == null ? "" : v).trim();
const sid = (a, b) => a != null && b != null && String(a) === String(b);
const holding = (m) => { const d = s(m && (m.currentDepartment || m.stage)); return d === "BOM Issued" ? "Assembly" : d; };

// Who may be called from Report Issue / Add pending: every production department except the one reporting, then
// Stores. [{ value, label }]
export function assigneeChoices(here = "") {
  const h = s(here) === "BOM Issued" ? "Assembly" : s(here);
  return [...WORK_DEPTS.filter((d) => d !== h).map((d) => ({ value: d, label: d })), { value: STORES, label: STORES_LABEL }];
}

// Work to complete for one login (open jobs only, owed items included, newest first, de-duplicated):
//   forMe    — assigned to one of my departments (Stores for a store login);
//   iRaised  — I put it (whoever must do it);
//   onMine   — on a machine my department holds now (wherever the job is assigned).
export function workToComplete({ items = [], user = null, machines = [], departments = [], isStore = false } = {}) {
  const empty = { forMe: [], iRaised: [], onMine: [] };
  if (!user) return empty;
  const mine = new Set((Array.isArray(departments) ? departments : []).filter(Boolean).map((d) => (d === "BOM Issued" ? "Assembly" : d)));
  if (isStore) mine.add(STORES);
  const ms = Array.isArray(machines) ? machines : [];
  const open = dedupeJobs((Array.isArray(items) ? items : []).filter((p) => pendingItemIsOpen(p))
    .slice().sort((a, b) => String(b.raisedAt || "").localeCompare(String(a.raisedAt || ""))));
  const machineOf = (p) => ms.find((x) => x && sid(x.id, p.machineId)) || null;
  return {
    forMe: open.filter((p) => mine.has(s(p.assignedDepartment))),
    iRaised: open.filter((p) => sid(p.raisedBy, user.id)),
    onMine: open.filter((p) => { const m = machineOf(p); return !!m && mine.has(holding(m)); }),
  };
}

// 2027-01-01 (owner 11:05 IST): "वर्क टू कंप्लीट में भी वो ही हो रहा है विथ टाइम एंड सीरियल। सो 2 टाइम शो करने का मतलब नहीं".
// On the department board every job on a machine my department holds is already on that card (its jobs button): with
// once, Work to complete keeps only the rest (for me elsewhere, I raised elsewhere) and has no On my machines list.
export function onceLists(all, once) {
  if (!once) return all;
  const mine = new Set((all.onMine || []).map((p) => String(p.id)));
  const keep = (l) => (l || []).filter((p) => !mine.has(String(p.id)));
  return { forMe: keep(all.forMe), iRaised: keep(all.iRaised), onMine: [] };
}
