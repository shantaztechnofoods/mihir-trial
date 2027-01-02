// src/modules/reports/combinedReport.js — ONE report for machines joined together (2027-01-02).
// Owner 2027-01-01 09:59: "Combined report for 2–3 joined machines." Machines joined in Trial
// (machine_log.trial_group_id, e.g. TM15 + TR15 or M-20 + R-20) open ONE Company or Customer
// report: one letterhead, a list of the machines in the set, then each machine's own report part
// (BOM photo, serial, department journey, checklists, critical serials, signatures) and the shared
// joined Trial Certificate printed ONCE. A single (not joined) machine keeps its own report.
// Pure helpers (no React, no store) — tests/combinedReport.test.mjs. This file is the small part the
// "Combined report" button needs; what the report itself prints is in combinedReportBuild.js (loads with the report).

import { resolveReportMaster, canOpenReport } from "./reportMaster.js";
import { sameId } from "../../utils/sameId.js";

export const COMBINED_KINDS = ["company", "customer"];

export const idText = (v) => (v == null ? "" : String(v));
export const byId = (a, b) => {
  const x = Number(a.id); const y = Number(b.id);
  if (Number.isFinite(x) && Number.isFinite(y) && x !== y) return x - y;
  return idText(a.id).localeCompare(idText(b.id));
};

/** Every machine of `machine`'s joined set, in one fixed order (by id), so the report is the
 *  same whichever member it is opened from. [] when the machine is not joined or is alone. */
export function joinedReportMembers(machineLog, machine) {
  if (!machine || !machine.trialGroupId) return [];
  const gid = idText(machine.trialGroupId);
  const seen = new Set();
  const list = [machine, ...(machineLog || [])].filter((x) => {
    if (!x || idText(x.trialGroupId) !== gid || x.id == null) return false;
    const k = idText(x.id); if (seen.has(k)) return false; seen.add(k); return true;
  }).sort(byId);
  return list.length >= 2 ? list : [];
}

/** The machines of `machine`'s joined set that the database has (groupRows, read through
 *  trial_group_members when Supabase is on) but this login's machine list does not — RLS hides a partner
 *  that is in another department. [] when nothing is missing or the group was not read (local mode). */
export function missingGroupMembers(machineLog, machine, groupRows) {
  if (!machine || !machine.trialGroupId || !Array.isArray(groupRows)) return [];
  const gid = idText(machine.trialGroupId);
  const have = new Set([machine, ...(machineLog || [])].filter((x) => x && sameId(x.trialGroupId, gid)).map((x) => idText(x.id)));
  const seen = new Set();
  return groupRows.filter((r) => {
    if (!r || r.id == null) return false;
    const g = r.trialGroupId ?? r.trial_group_id;
    if (g != null && idText(g) !== gid) return false;
    const k = idText(r.id); if (have.has(k) || seen.has(k)) return false; seen.add(k); return true;
  }).map((r) => ({ id: r.id, bomKey: r.bomKey || r.bom_key || "", serialNo: r.serialNo || r.serial_no || "", currentDepartment: r.currentDepartment || r.current_department || r.stage || "" })).sort(byId);
}

/** May this user open the combined `kind` report for `machine`? Joined (2+ members, counting the ones RLS
 *  hides from this login when groupRows was read), a machine report kind, and Report Master allows the role. */
export function canOpenCombinedReport({ kind, machine, machineLog, settings, role, groupRows = null }) {
  if (!COMBINED_KINDS.includes(kind)) return false;
  const size = joinedReportMembers(machineLog, machine).length || (machine && machine.trialGroupId ? 1 : 0);
  if (size + missingGroupMembers(machineLog, machine, groupRows).length < 2) return false;
  return canOpenReport(resolveReportMaster((settings && settings.report) || {}), kind, role);
}

/** The printed reference / PDF file name: "MR-M-10-SN1+R-10-SN2" (Company), "CR-…" (Customer). */
export function combinedReportRef(kind, members) {
  const pre = kind === "customer" ? "CR" : "MR";
  return `${pre}-${(members || []).map((m) => `${m.bomKey || "Machine"}-${m.serialNo || m.id}`).join("+")}`;
}
