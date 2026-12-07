// src/utils/workDays.js — "Working day" overrides + the admin bell reminder (2026-12-06).
//
// Owner decision (6 Dec): Machine Tracker timers count only WORKING days (the
// full 24 h of each). Tuesday is the weekly off and admin holidays are off too,
// but sometimes the factory works on one of them. An admin flips that date to
// "Working day" — instantly, from Settings or from the bell — and the timers
// count it. Stored as settings.departmentHeads.workCalendar.working_days (see
// WORK_CALENDAR_HEADS_KEY in handoverLogic for why it lives there).
//
// Pure: no React, no DOM, no database. Dates are IST calendar days.
import { dayStatus, normalizeCalendar, WORK_CALENDAR_HEADS_KEY, readWorkingDays } from "./handoverLogic.js";
import { istIsoDate, IST_OFFSET_MS } from "../stores/localDate.js";

const DAY_MS = 24 * 60 * 60 * 1000;
export const REMIND_DAYS_BEFORE = 2;      // bell: 2 days before, 1 day before, on the day
export const ASK_AFTER_DAYS = 7;          // "Was it a working day?" looks back one week
export const UPCOMING_OFF_DAYS_WINDOW = 60;
export const WORK_DAY_ROLES = Object.freeze(["super_admin", "Admin"]);

// Noon IST of a "YYYY-MM-DD" — a safe instant inside that day.
export const istNoon = (date) => Date.parse(`${date}T12:00:00+05:30`);
const addDays = (date, n) => istIsoDate(istNoon(date) + n * DAY_MS);

// "Tue 9 Dec" (IST).
export function dayLabel(date) {
  const d = new Date(istNoon(date) + IST_OFFSET_MS);
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()];
  const mo = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()];
  return `${wd} ${d.getUTCDate()} ${mo}`;
}

// Super Admin and Admin, with the Department Workflow config permission.
export function canEditWorkDays(user, canDoFn) {
  return !!user && WORK_DAY_ROLES.includes(user.role) && typeof canDoFn === "function" && !!canDoFn("machines", "configDept");
}

// Off days (weekly off or holiday) from today on, for the Settings list. Each
// row says whether the admin has already marked it a working day.
export function upcomingOffDays(nowMs, calendar, days = UPCOMING_OFF_DAYS_WINDOW) {
  const cal = normalizeCalendar(calendar);
  const plain = { ...cal, working_days: [] };
  const holidayName = new Map(cal.holidays.map((h) => [h.date, h.name]));
  const today = istIsoDate(nowMs);
  const out = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    const why = dayStatus(istNoon(date), plain);
    if (!why) continue;
    out.push({ date, label: dayLabel(date), reason: why, name: holidayName.get(date) || "", working: cal.working_days.includes(date), daysAway: i });
  }
  return out;
}

// New departmentHeads value with `date` switched on/off as a working day.
// Every other key (the department heads themselves) is kept untouched.
export function setWorkingDay(settings, date, on) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) throw new Error("Pick a valid date.");
  const heads = { ...((settings && settings.departmentHeads) || {}) };
  const cur = new Set(readWorkingDays(settings));
  if (on) cur.add(date); else cur.delete(date);
  // Keep a short history only: drop overrides older than a year.
  const cutoff = addDays(date, -366);
  const working_days = [...cur].filter((d) => d >= cutoff || d === date).sort();
  heads[WORK_CALENDAR_HEADS_KEY] = { ...(heads[WORK_CALENDAR_HEADS_KEY] || {}), working_days };
  return heads;
}

// Heads save from Settings → Department heads rebuilds the map from the known
// departments only; carry the working-day list across so it is never lost.
export function keepWorkCalendar(heads, settings) {
  const wc = settings && settings.departmentHeads && settings.departmentHeads[WORK_CALENDAR_HEADS_KEY];
  return wc ? { ...(heads || {}), [WORK_CALENDAR_HEADS_KEY]: wc } : { ...(heads || {}) };
}

// Review #1 (2026-12-06) — the working-day list is owned by
// App.handleSetWorkingDay (bell, Settings toggle, another device). A Settings
// form that was dirty when such a change arrived still holds the OLD list, so
// every whole-form save takes the list from the LIVE settings, never the form.
// Returns a new settings object (the form's own heads edits are kept).
export function withLiveWorkCalendar(next, live) {
  if (!next || typeof next !== "object") return next;
  const liveWc = live && live.departmentHeads && live.departmentHeads[WORK_CALENDAR_HEADS_KEY];
  if (!liveWc) return next;
  return { ...next, departmentHeads: keepWorkCalendar(next.departmentHeads, live) };
}

// IST dates on which the line did something (a hand-over sent, accepted or
// released). Used to ask "Was it a working day?" after an off day.
export function activityDates(handovers) {
  const out = new Set();
  for (const h of Array.isArray(handovers) ? handovers : []) {
    for (const t of [h && h.sentAt, h && h.acceptedAt, h && h.releasedAt]) {
      const ms = t ? Date.parse(t) : NaN;
      if (Number.isFinite(ms)) out.add(istIsoDate(ms));
    }
  }
  return out;
}

// Bell rows for admins:
//  • "upcoming" — an off day today, tomorrow or the day after (still off).
//  • "past"     — an off day in the last week that is still off although the
//                 line worked on it.
export function workDayReminders(nowMs, calendar, worked = new Set()) {
  const cal = normalizeCalendar(calendar);
  const holidayName = new Map(cal.holidays.map((h) => [h.date, h.name]));
  const today = istIsoDate(nowMs);
  const rows = [];
  for (let i = 0; i <= REMIND_DAYS_BEFORE; i++) {
    const date = addDays(today, i);
    const why = dayStatus(istNoon(date), cal);
    if (why === "holiday" || why === "weekly") rows.push({ kind: "upcoming", date, label: dayLabel(date), daysAway: i, reason: why, name: holidayName.get(date) || "" });
  }
  for (let i = 1; i <= ASK_AFTER_DAYS; i++) {
    const date = addDays(today, -i);
    const why = dayStatus(istNoon(date), cal);
    if ((why === "holiday" || why === "weekly") && worked.has(date)) rows.push({ kind: "past", date, label: dayLabel(date), daysAway: -i, reason: why, name: holidayName.get(date) || "" });
  }
  return rows;
}

// "holiday" only for a real (admin-added) holiday; the weekly Tuesday is a
// "weekly off day" (regression-hunt 06 B4).
export const offDayWord = (r) => (r && r.reason === "weekly" && !r.name ? "weekly off day" : "holiday");

export function reminderText(r) {
  if (r.kind === "past") {
    return { title: `Was ${r.label} a working day?`, desc: "Machines were worked on that day. Mark it so timers are correct." };
  }
  const when = r.daysAway === 0 ? "Today" : r.daysAway === 1 ? "Tomorrow" : "In 2 days";
  return { title: `${r.label} is a ${offDayWord(r)} — tap to make it a working day`, desc: `${when}${r.name ? ` · ${r.name}` : r.reason === "weekly" ? " · weekly off" : ""}. Timers skip this day unless it is a working day.` };
}

export const reminderId = (r) => `workday-${r.kind}-${r.date}`;

// Per-user "dismissed" dates (a viewer convenience, so localStorage is right).
const dismissKey = (userId) => `erp_workday_dismissed_${userId || "anon"}`;
export function readWorkDayDismissed(userId, storage = globalThis.localStorage) {
  try { const v = JSON.parse((storage && storage.getItem(dismissKey(userId))) || "[]"); return new Set(Array.isArray(v) ? v.map(String) : []); } catch { return new Set(); }
}
export function writeWorkDayDismissed(userId, ids, storage = globalThis.localStorage) {
  const list = [...new Set([...(ids || [])].map(String))].slice(-200);
  try { storage && storage.setItem(dismissKey(userId), JSON.stringify(list)); } catch { /* blocked / full */ }
  return new Set(list);
}
