// src/modules/reports/combinedReport.js — ONE report for machines joined together (2027-01-02).
// Owner 2027-01-01 09:59: "Combined report for 2–3 joined machines." Machines joined in Trial
// (machine_log.trial_group_id, e.g. TM15 + TR15 or M-20 + R-20) open ONE Company or Customer
// report: one letterhead, a list of the machines in the set, then each machine's own report part
// (BOM photo, serial, department journey, checklists, critical serials, signatures) and the shared
// joined Trial Certificate printed ONCE. A single (not joined) machine keeps its own report.
// Pure helpers (no React, no store) — tests/combinedReport.test.mjs. This file is the small part the
// "Combined report" button needs; what the report itself prints is in combinedReportBuild.js (loads with the report).

import { resolveReportMaster, canOpenReport } from "./reportMaster.js";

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

/** May this user open the combined `kind` report for `machine`? Joined (2+ visible members),
 *  a machine report kind, and the Report Master lets the role open that report. */
export function canOpenCombinedReport({ kind, machine, machineLog, settings, role }) {
  if (!COMBINED_KINDS.includes(kind)) return false;
  if (joinedReportMembers(machineLog, machine).length < 2) return false;
  return canOpenReport(resolveReportMaster((settings && settings.report) || {}), kind, role);
}

/** The printed reference / PDF file name: "MR-M-10-SN1+R-10-SN2" (Company), "CR-…" (Customer). */
export function combinedReportRef(kind, members) {
  const pre = kind === "customer" ? "CR" : "MR";
  return `${pre}-${(members || []).map((m) => `${m.bomKey || "Machine"}-${m.serialNo || m.id}`).join("+")}`;
}
