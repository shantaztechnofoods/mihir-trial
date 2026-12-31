// src/modules/pending-jobs/calledJobs.js — who sees a "Call department" (Report Issue).
//
// Owner 2026-12-14 11:57: "कॉल डिपार्टमेंट में भी सबके लॉगिन में और एडमिन के लॉगिन में भी
// अच्छे से वर्किंग, मेरे को कुछ नहीं दिख रहा है, सब चेक कर लो".
//
// A called department (an open pending job assigned to it) is seen by:
//   * Admin and Super Admin — ALWAYS every department, whatever the "My departments"
//     view filter says (an Admin picked as a department head used to see only the
//     calls to his own head department, so calls elsewhere looked like nothing);
//   * every other login — the calls assigned to one of its departments, i.e. its
//     assigned departments plus the departments it heads (Settings → Department heads).
// Display only: the database (RLS on pending_handover_items) stays the real gate.
// Pure — no React, no DOM, no database.
import { pendingItemIsOpen } from "../../stores/pendingItemsStore.js";
import { readDepartmentHeads } from "../../utils/departmentHeads.js";
import { isAdminUser } from "../../utils/stockEntryUndo.js";
import { bellSeesJob, dedupeJobs, jobByLine } from "./jobByLine.js";

export const isCallAdmin = (user) => isAdminUser(user);

// Same id, whatever the type (bigint from Supabase, string from a URL / data attribute, number locally).
export const sameId = (a, b) => a != null && b != null && String(a) === String(b);

// The departments whose calls this login is shown: assigned + headed.
export function callDepartmentsFor(user, settings) {
  if (!user) return [];
  const assigned = Array.isArray(user.departments) ? user.departments.filter(Boolean) : [];
  // Same rule as machine-tracker/mtUx.js headDepartmentsFor (kept here so this pure
  // file loads without the Machine Tracker screen): picked in Settings → Department
  // heads by user id, or a head role (not the Production Head) with departments.
  const uid = user.id != null ? String(user.id) : "";
  const heads = Object.entries(readDepartmentHeads(settings))
    .filter(([, h]) => h && h.userId && uid && String(h.userId) === uid).map(([d]) => d);
  const role = String(user.role || "");
  if (/head/i.test(role) && role !== "Production Head") heads.push(...assigned);
  return [...new Set([...assigned, ...heads])];
}

// A call = an open job that names the department that must act. `onlyCalls` keeps
// the Report Issue / Accept-time faults and drops the owed work (Stores parts,
// checklist points), which have their own lists.
export function calledJobsFor({ items, user, departments = [], onlyCalls = false } = {}) {
  if (!user) return [];
  const open = (Array.isArray(items) ? items : []).filter((p) => pendingItemIsOpen(p)
    && (!onlyCalls || (p.kind !== "owed" && !!p.assignedDepartment)));
  // departments === null: an unscoped view (no department filter at all).
  if (isCallAdmin(user) || departments === null) return open;
  const mine = new Set((departments || []).filter(Boolean));
  return open.filter((p) => mine.has(p.assignedDepartment));
}

// Main app bell rows: one per call, the id is the job id (dismissal is per job).
// 2026-12-31 (owner 17:21 / 17:23): owed items are included; the audience is the assigned department, the person
// who raised it, Stores (a Stores job or "part missing") and Admin / Super Admin (bellSeesJob, jobByLine.js); the
// text says who raised it, from where and when. The same complaint twice shows once (dedupeJobs).
export function calledBellNotifications({ items, user, settings, machines = [], users = [], isStore = false } = {}) {
  if (!user) return [];
  const departments = callDepartmentsFor(user, settings);
  const ctx = { user, departments, isAdmin: isCallAdmin(user), isStore };
  const calls = dedupeJobs((Array.isArray(items) ? items : []).filter((p) => pendingItemIsOpen(p) && bellSeesJob(p, ctx)));
  return calls.map((p) => {
    const m = (Array.isArray(machines) ? machines : []).find((x) => x && sameId(x.id, p.machineId)) || null;
    const machine = `${(m && m.bomKey) || "Machine"}${m && m.serialNo ? ` · S/N ${m.serialNo}` : ""}`;
    const by = jobByLine(p, { users, withMachine: false });
    return {
      id: `dept_called-${p.id}`, type: "dept_called",
      title: `${p.assignedDepartment} called: ${machine}`,
      desc: `${p.description || "Issue"}${by ? ` · ${by}` : ""}`,
    };
  });
}
