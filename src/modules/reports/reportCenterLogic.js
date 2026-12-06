// src/modules/reports/reportCenterLogic.js — Report Center rules (2026-12-06).
// Pure (no React, no store) so tests can import it.
//   * which Report Master kind guards each Report Center tab
//   * what a non-admin may see (only their own department's rows)
//   * date-range filtering on real parsed dates ("5 Dec 2026" and ISO)
//   * "open" pending items exclude parts already fully received
import { parseDisplayDate } from "../../utils/parseDate.js";
import { canOpenReport } from "./reportMaster.js";

// Report Center tab → Report Master kind (settings.report.master.access).
export const RC_TAB_KIND = {
  factory: "company", owner: "company", department: "company", monthly: "company", machine: "company",
  customer: "customer",
  stuck: "hold",
  comments: "pending",
};

export const isReportAdmin = (user) => user?.role === "super_admin" || user?.role === "Admin";

/** May this user open this Report Center tab? Unknown tabs are closed. */
export function canOpenReportTab(master, tabId, user) {
  const kind = RC_TAB_KIND[tabId];
  if (!kind) return false;
  return canOpenReport(master, kind, user?.role || null);
}

/** A date value → epoch ms, or null. Reads "5 Dec 2026", "2026-12-05" (local day) and full ISO. */
export function parseReportDate(v) {
  if (v == null || v === "") return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.getTime();
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).trim();
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (ymd) return new Date(+ymd[1], +ymd[2] - 1, +ymd[3]).getTime();
  const disp = /^\d{1,2}\s+[A-Za-z]/.test(s) ? parseDisplayDate(s) : null;
  if (disp && !Number.isNaN(disp.getTime())) return disp.getTime();
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

/** Is `v` inside From/To (yyyy-mm-dd, local days)? No range → true. A range set and no date → false. */
export function inDateRange(v, from, to) {
  if (!from && !to) return true;
  const t = parseReportDate(v);
  if (t == null) return false;
  if (from && t < parseReportDate(from)) return false;
  if (to && t > parseReportDate(to) + 86400000 - 1) return false;
  return true;
}

/** A machine is in range when it was created in the range or completed in the range. */
export const machineInDateRange = (m, from, to) =>
  inDateRange(m?.createdDate, from, to) || inDateRange(m?.completedDate, from, to);

/** Active machines first, then newest created first (real dates, not text order). */
export function compareMachinesForPicker(a, b) {
  const aa = a.status !== "completed", ba = b.status !== "completed";
  if (aa !== ba) return aa ? -1 : 1;
  return (parseReportDate(b.createdDate) ?? -Infinity) - (parseReportDate(a.createdDate) ?? -Infinity);
}

/** A part job whose whole quantity has arrived. */
export function isPartFullyReceived(p) {
  if (!p) return false;
  if (p.receivedAt) return true;
  if (p.qty == null || p.qty === "") return false;
  const q = Number(p.qty), r = Number(p.receivedQty) || 0;
  return Number.isFinite(q) && q > 0 && r >= q;
}

/** Open pending item that still needs something (fully received parts are not counted). */
export const isOpenPendingItem = (p) => p?.status === "open" && !isPartFullyReceived(p);

/**
 * Departments the viewer may see. null = everything (Super Admin / Admin).
 * Anyone else: only their own departments (users.departments); none → nothing.
 */
export function viewerDepartments(user) {
  if (isReportAdmin(user)) return null;
  return new Set((Array.isArray(user?.departments) ? user.departments : []).filter(Boolean).map(String));
}

const has = (set, d) => !!d && set.has(String(d));
export const handoverVisibleTo = (set, h) => set === null || has(set, h?.fromDepartment) || has(set, h?.toDepartment);
export const pendingVisibleTo = (set, p) => set === null
  || has(set, p?.raisedInDepartment) || has(set, p?.assignedDepartment) || has(set, p?.resolvedInDepartment);
export const ratingVisibleTo = (set, r) => set === null || has(set, r?.department);

/**
 * A machine a non-admin may see: it is in one of their departments now, or one
 * of their departments sent or received it (a visible handover). null = all.
 */
export function machineVisibleTo(set, m, handovers = []) {
  if (set === null) return true;
  if (has(set, m?.currentDepartment) || has(set, m?.stage)) return true;
  const id = String(m?.id);
  return (handovers || []).some((h) => String(h?.machineId) === id && handoverVisibleTo(set, h));
}
