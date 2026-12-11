// src/modules/reports/reportCenterLogic.js — Report Center rules (2026-12-06).
// Pure (no React, no store) so tests can import it.
//   * which Report Center tabs a role may open (the 950a982 rule, restored 2026-12-07)
//   * what a department login may see (only their own department's rows)
//   * date-range filtering on real parsed dates ("5 Dec 2026" and ISO)
//   * one "open pending" rule and one acceptance clock for every Report Center table
import { parseDisplayDate } from "../../utils/parseDate.js";
import { acceptTiming } from "../../utils/handoverLogic.js";
import { buildDepartmentScoreboard } from "../../utils/ratingLogic.js";

// 2026-12-07 — Report Center tabs are NOT gated by Report Master. Report Master
// (settings.report.master.access) only decides who may print the Company /
// Customer / On hold / Pending jobs PDFs (Machine Tracker buttons); the owner
// never asked for it to hide Report Center tabs. Everyone who can open Reports
// sees every tab, as before 950a982; Machine journey stays admin-only.
export const RC_TABS = ["factory", "owner", "department", "stuck", "comments", "machine", "monthly", "customer"];

export const isReportAdmin = (user) => user?.role === "super_admin" || user?.role === "Admin";

/** May this user open this Report Center tab? Unknown tabs are closed. */
export function canOpenReportTab(tabId, user) {
  if (!RC_TABS.includes(tabId)) return false;
  const role = user?.role || null;
  if (!role || role === "no_access") return false;
  if (tabId === "machine") return isReportAdmin(user);
  return true;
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

/**
 * File name for a Report Center download. SheetJS picks the file type from the
 * extension, so a CSV name must end in ".csv" — the export names carry no
 * extension, and the old `.replace(/\.xlsx$/, ".csv")` left them bare, which
 * saved an Excel (zip) file with no extension instead of a CSV.
 */
export function reportExportFileName(name, type = "xlsx") {
  const base = String(name || "shantaz-report").replace(/\.(xlsx|csv)$/i, "");
  return `${base}.${type === "csv" ? "csv" : "xlsx"}`;
}

/** Open pending item — the old rule (status "open"), the same in every Report Center table. */
export const isOpenPendingItem = (p) => p?.status === "open";

/**
 * "Now" numbers of the Owner summary (2026-12-11, owner 11:47, numbers audit #10): active machines and
 * open pending items TODAY. The caller passes lists that are NOT cut by the From / To date filter.
 */
export function reportNowCounts(machines = [], pending = []) {
  return {
    active: (machines || []).filter((m) => m && m.status !== "completed").length,
    openPending: (pending || []).filter(isOpenPendingItem).length,
  };
}

/** A received handover accepted after its window — the same working-minute clock as Held handovers. */
export const acceptedLate = (h, nowMs = Date.now()) => !!h?.acceptedAt && acceptTiming(h, nowMs).late;

/**
 * Department scoreboard for the Report Center: buildDepartmentScoreboard's
 * rows, with held minutes / held count / avg held taken from acceptTiming
 * (working minutes from the release), so they agree with Held handovers.
 */
export function reportScoreboard(handovers = [], ratings = [], nowMs = Date.now()) {
  const held = new Map();
  for (const h of handovers || []) {
    if (!h || !h.fromDepartment || !h.toDepartment) continue;
    const t = acceptTiming(h, nowMs);
    if (t.heldMinutes > 0) {
      const cur = held.get(h.toDepartment) || { minutes: 0, count: 0 };
      cur.minutes += t.heldMinutes; cur.count += 1;
      held.set(h.toDepartment, cur);
    }
  }
  return buildDepartmentScoreboard(handovers, ratings).map((r) => {
    const x = held.get(r.department) || { minutes: 0, count: 0 };
    return { ...r, heldMinutes: x.minutes, heldCount: x.count, avgHeld: x.count ? Math.round(x.minutes / x.count) : 0 };
  });
}

/**
 * Departments the viewer may see. null = everything: Super Admin, Admin,
 * Production Head (sees every department by role) and any user with no
 * department (Purchase Manager, Store Manager …) — as before 950a982.
 * A department login: only their own departments (users.departments).
 */
export function viewerDepartments(user) {
  if (isReportAdmin(user) || user?.role === "Production Head") return null;
  const depts = (Array.isArray(user?.departments) ? user.departments : []).filter(Boolean);
  if (depts.length === 0) return null;
  return new Set(depts.map(String));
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
