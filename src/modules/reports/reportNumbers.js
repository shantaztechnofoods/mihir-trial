// src/modules/reports/reportNumbers.js — History & Reports numbers (pure, no React).
//
// 2026-12-11 (owner 11:47 "हाँ, तो आपको जो भी करने जैसा लग रहा है ना, सब कर दो", numbers audit):
//   * Inward by Month: Nos, Meter and Pcs were added into one "Qty" bar (38 metres counted as
//     pieces). The chart now shows the NUMBER OF INWARD ENTRIES per month, oldest → newest; the
//     quantity per unit is kept beside it (never added across units).
//   * Auto Monthly Report "Completed": it meant "started this month AND completed". It now counts
//     machines COMPLETED this month (by completedDate), wherever they started.
import { parseReportDate } from "./reportCenterLogic.js";
import { parseLocalDay } from "../../stores/localDate.js";

const monthKeyOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const monthLabelOf = (d) => d.toLocaleString("en-IN", { month: "short", year: "2-digit" });

/** [{ month, entries, units: { Nos: 12, Meter: 3 } }] oldest → newest. Entries with no valid date are left out. */
export function inwardEntriesByMonth(inwardLog) {
  const map = new Map();
  (Array.isArray(inwardLog) ? inwardLog : []).forEach((e) => {
    if (!e || !e.date) return;
    // A plain "2026-12-01" is read as that local day (new Date() made it UTC midnight, which is
    // 30 Nov on a device west of UTC, so the entry landed in the wrong month). 2026-12-15 bug hunt.
    const d = parseLocalDay(e.date) || new Date(e.date);
    if (isNaN(d)) return;
    const k = monthKeyOf(d);
    if (!map.has(k)) map.set(k, { month: monthLabelOf(d), entries: 0, units: {} });
    const row = map.get(k);
    row.entries += 1;
    const unit = String(e.unit || "").trim() || "units";
    row.units[unit] = (row.units[unit] || 0) + (Number(e.qty) || 0);
  });
  return [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([, r]) => r);
}

/** "12 Nos · 3 Meter" — quantities per unit, never added together. */
export function unitsLabel(units) {
  return Object.entries(units || {})
    .sort((a, b) => b[1] - a[1])
    .map(([u, q]) => `${Math.round(q * 1000) / 1000} ${u}`)
    .join(" · ");
}

/** Machines completed on or after `sinceMs` (by completedDate), whenever they were started. */
export function machinesCompletedSince(machineLog, sinceMs) {
  return (Array.isArray(machineLog) ? machineLog : []).filter((m) => {
    if (!m || m.status !== "completed") return false;
    const t = parseReportDate(m.completedDate);
    return t != null && t >= sinceMs;
  });
}

/** Label suffix for numbers read from the local audit copy (each device keeps its own, capped). */
export const THIS_DEVICE = "(this device)";

/**
 * 2026-12-15 (bug hunt) — total of `key` over `rows`, as numbers. History "Total Qty" and the
 * Reports "Top consumed items" used `s + (l.qty || 0)`: a quantity saved as text ("5") was glued
 * on ("0510"). Text numbers count as numbers, blank / unreadable values and null rows count 0,
 * and the total is rounded to 3 decimals (0.1 + 0.2 shows 0.3). Number totals are unchanged.
 */
export function sumQty(rows, key) {
  const total = (Array.isArray(rows) ? rows : []).reduce((s, r) => {
    const n = Number(r && r[key]);
    return s + (Number.isFinite(n) ? n : 0);
  }, 0);
  return Math.round(total * 1000) / 1000;
}
