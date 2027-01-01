// Pure helpers for the Department Workflow Phase A handover model.
// Zero React / zero DOM — everything here is testable in Node via node:test.
import { istIsoDate, istWeekday, istNextMidnight } from "../stores/localDate.js";

// Ordered stage sequence. Mirrors src/App.jsx MACHINE_STAGES exactly; kept
// here so unit tests don't need to import App.jsx (which pulls React).
export const DEPARTMENT_SEQUENCE = Object.freeze([
  "BOM Issued",
  "Assembly",
  "Mechanical",
  "Electrical",
  "Trial",
  "Ready",
]);

// Default per-department work-duration config. Applied when settings.department_workflow
// is absent (first boot, or admin hasn't opened Settings yet). Values in minutes so all
// arithmetic is boring; the UI renders as "2 days" / "8 hours" based on magnitude.
export const DEFAULT_DEPT_DURATIONS = Object.freeze({
  "Assembly":   { minutes: 2 * 24 * 60 },  // 2 days
  "Mechanical": { minutes: 2 * 24 * 60 },  // 2 days
  "Electrical": { minutes: 1 * 24 * 60 },  // 1 day
  "Trial":      { minutes: 8 * 60 },        // 8 hours
});
// Migration 036 — the hops where the machine waits on the rack instead of
// being pushed straight to the next department.
//
// Shantaz runs a pull system at exactly one point in the line: Assembly takes
// material off the rack, assembles it, and puts the machine BACK on the rack,
// where seven or eight wait at a time. Mechanical starts on one only when the
// production head says so. Every later hop is a direct handover, where the
// acceptance deadline is real and a late accept is worth flagging.
export const RACK_RELEASE_HOPS = Object.freeze([
  Object.freeze({ from: "Assembly", to: "Mechanical" }),
]);

export function isRackReleaseHop(fromDepartment, toDepartment) {
  return RACK_RELEASE_HOPS.some((h) => h.from === fromDepartment && h.to === toDepartment);
}

export const DEFAULT_ACCEPT_TIMEOUT_MINUTES = 120; // 2 hours

// ── Working calendar (2026-10-30) ──────────────────────────────────────────
// The factory is closed every Tuesday and on admin-configured holidays. Time
// on a closed day does not count: department work timers and the acceptance
// timer pause, so every deadline moves out by the closed time. Days are IST
// calendar days (2026-12-06: fixed to Asia/Kolkata, so a phone set to another
// time zone gives the same answer). weekly_off_days uses JS getDay()
// numbering: 0 = Sunday … 2 = Tuesday … 6 = Saturday.
export const DEFAULT_WEEKLY_OFF_DAYS = Object.freeze([2]); // Tuesday
export function localDateKey(ms) {
  return istIsoDate(ms);
}
export function normalizeCalendar(raw) {
  const off = Array.isArray(raw?.weekly_off_days) ? raw.weekly_off_days : DEFAULT_WEEKLY_OFF_DAYS;
  const weekly_off_days = [...new Set(off.map((n) => Math.floor(Number(n))).filter((n) => n >= 0 && n <= 6))].sort();
  const holidays = (Array.isArray(raw?.holidays) ? raw.holidays : [])
    .map((h) => (typeof h === "string" ? { date: h, name: "" } : { date: String(h?.date || ""), name: String(h?.name || "") }))
    .filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h.date))
    .sort((a, b) => a.date.localeCompare(b.date));
  // 2026-12-06 (owner) — "Working day" overrides: an off day (Tuesday or a
  // holiday) the admin marked as worked. It wins over the weekly rule and the
  // holiday list, so the timers count that whole day.
  const working_days = [...new Set((Array.isArray(raw?.working_days) ? raw.working_days : [])
    .map((d) => String(d || "")).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort();
  return { weekly_off_days, holidays, working_days };
}
// Fast lookups per calendar object (timers run for every card every tick).
const CAL_INDEX = new WeakMap();
function calIndex(calendar) {
  let ix = CAL_INDEX.get(calendar);
  if (!ix) {
    ix = {
      off: new Set(calendar?.weekly_off_days || []),
      holidays: new Set((calendar?.holidays || []).map((h) => h.date)),
      working: new Set(calendar?.working_days || []),
    };
    if (calendar && typeof calendar === "object") CAL_INDEX.set(calendar, ix);
  }
  return ix;
}
// Module-level calendar used by every timer below. App sets it from settings
// on load and whenever settings change; tests may pass a calendar directly.
let ACTIVE_CALENDAR = normalizeCalendar(null);
export function setWorkCalendar(raw) { ACTIVE_CALENDAR = normalizeCalendar(raw); return ACTIVE_CALENDAR; }
export function getWorkCalendar() { return ACTIVE_CALENDAR; }
// Why a day is closed: "working" (override → open), "holiday", "weekly", or "" (open).
export function dayStatus(ms, calendar = ACTIVE_CALENDAR) {
  const ix = calIndex(calendar);
  const key = localDateKey(ms);
  if (ix.working.has(key)) return "working";
  if (ix.holidays.has(key)) return "holiday";
  if (ix.off.has(istWeekday(ms))) return "weekly";
  return "";
}
export function isClosedDay(ms, calendar = ACTIVE_CALENDAR) {
  const s = dayStatus(ms, calendar);
  return s === "holiday" || s === "weekly";
}
// Minutes between two instants that fall on open (working) days.
export function workingMinutesBetween(startMs, endMs, calendar = ACTIVE_CALENDAR) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
  let total = 0;
  let cur = startMs;
  let guard = 0;
  while (cur < endMs && guard++ < 4000) {            // ~11 years of days; plenty
    const nextMidnight = istNextMidnight(cur);
    const segEnd = Math.min(endMs, nextMidnight);
    if (!isClosedDay(cur, calendar)) total += segEnd - cur;
    cur = segEnd;
  }
  return Math.floor(total / 60000);
}
// The instant at which `minutes` of working time have passed after start —
// i.e. a deadline extended over every closed day it crosses.
export function addWorkingMinutes(startMs, minutes, calendar = ACTIVE_CALENDAR) {
  let left = Math.max(0, Number(minutes) || 0) * 60000;
  let cur = startMs;
  let guard = 0;
  while (guard++ < 4000) {
    const nextMidnight = istNextMidnight(cur);
    if (isClosedDay(cur, calendar)) { cur = nextMidnight; continue; }
    const room = nextMidnight - cur;
    if (left <= room) return cur + left;
    left -= room; cur = nextMidnight;
  }
  return cur;
}
// Password re-auth at Accept is OFF by default per 2026-10-19 UX pass:
// routine machine acceptance should be a single-click confirmation for
// non-technical operators. Authenticated session + role check + saved
// signature + audit log remain the proof chain. Admins can re-enable
// via the Department Workflow Settings toggle.
export const DEFAULT_REQUIRE_PASSWORD_AT_ACCEPT = false;

// 2026-12-06 — where the "Working day" overrides live. Super Admin AND Admin
// must be able to flip them, and without a new migration the only org-settings
// keys Admin may write are the two save_org_setting() accepts (migration 072):
// report.master and departmentHeads. They ride inside departmentHeads under a
// key that is never a department name (readDepartmentHeads ignores it):
//   settings.departmentHeads.workCalendar = { working_days: ["2026-12-09", …] }
export const WORK_CALENDAR_HEADS_KEY = "workCalendar";
export function readWorkingDays(settings) {
  const wc = settings && settings.departmentHeads && settings.departmentHeads[WORK_CALENDAR_HEADS_KEY];
  return normalizeCalendar({ working_days: wc && wc.working_days }).working_days;
}

// Settings shape for the JSONB key. Merged against defaults on read so new
// departments added in the future don't break historical rows.
export function readDeptWorkflowSettings(settings) {
  const raw = (settings && settings.department_workflow) || {};
  const durations = { ...DEFAULT_DEPT_DURATIONS, ...(raw.dept_durations || {}) };
  const timeout   = Number.isFinite(raw.accept_timeout_minutes) && raw.accept_timeout_minutes >= 0
    ? raw.accept_timeout_minutes
    : DEFAULT_ACCEPT_TIMEOUT_MINUTES;
  const requirePwd = typeof raw.require_password_at_accept === "boolean"
    ? raw.require_password_at_accept
    : DEFAULT_REQUIRE_PASSWORD_AT_ACCEPT;
  const cal = normalizeCalendar({ ...raw, working_days: readWorkingDays(settings) });
  return {
    dept_durations: durations,
    accept_timeout_minutes: timeout,
    require_password_at_accept: requirePwd,
    weekly_off_days: cal.weekly_off_days,
    holidays: cal.holidays,
    working_days: cal.working_days,
  };
}

export function writeDeptWorkflowSettings(prev, next) {
  // Minimal normalization: integers only, clamp negatives to 0.
  const dept_durations = {};
  for (const [dept, cfg] of Object.entries(next.dept_durations || {})) {
    const m = Math.max(0, Math.floor(Number(cfg.minutes) || 0));
    dept_durations[dept] = { minutes: m };
  }
  const accept_timeout_minutes = Math.max(0, Math.floor(Number(next.accept_timeout_minutes) || 0));
  const require_password_at_accept = next.require_password_at_accept === true;
  // Keep the working calendar (2026-10-30); fall back to what was saved.
  const prevWf = (prev && prev.department_workflow) || {};
  const cal = normalizeCalendar({
    weekly_off_days: next.weekly_off_days ?? prevWf.weekly_off_days,
    holidays: next.holidays ?? prevWf.holidays,
  });
  return {
    ...(prev || {}),
    department_workflow: {
      dept_durations,
      accept_timeout_minutes,
      require_password_at_accept,
      weekly_off_days: cal.weekly_off_days,
      holidays: cal.holidays,
    },
  };
}

// nextDepartment("Mechanical") → "Electrical"
// nextDepartment("Trial")      → "Ready"
// nextDepartment("Ready")      → null   (terminal state; no further transfer)
// nextDepartment("BOM Issued") → null   (BOM Issued transitions via Start
//                                        Production, not Finish & Transfer —
//                                        same decision as design doc §12.6)
export function nextDepartment(current) {
  if (current === "BOM Issued" || current === "Ready") return null;
  const i = DEPARTMENT_SEQUENCE.indexOf(current);
  if (i < 0) return null;
  return DEPARTMENT_SEQUENCE[i + 1] || null;
}

// Elapsed-time in current department, in minutes. Treats missing enteredAt
// as 0 so partially-backfilled rows don't crash the UI.
// 2026-10-30 — working minutes only: Tuesdays and holidays pause the timer.
export function computeElapsedMinutes(enteredAtIso, nowMs = Date.now(), calendar = ACTIVE_CALENDAR) {
  if (!enteredAtIso) return 0;
  const t = typeof enteredAtIso === "number" ? enteredAtIso : Date.parse(enteredAtIso);
  if (!Number.isFinite(t)) return 0;
  if (nowMs - t <= 0) return 0;
  return workingMinutesBetween(t, nowMs, calendar);
}

// Overrun = max(0, elapsed - expected). isOverrun true means the Finish &
// Transfer modal MUST require a non-empty narration before commit.
export function computeOverrun(enteredAtIso, expectedMinutes, nowMs = Date.now(), calendar = ACTIVE_CALENDAR) {
  const actualMinutes = computeElapsedMinutes(enteredAtIso, nowMs, calendar);
  const expected = Math.max(0, Math.floor(Number(expectedMinutes) || 0));
  const overrunMinutes = Math.max(0, actualMinutes - expected);
  // Target deadline, extended over every closed day it crosses.
  const t = enteredAtIso ? (typeof enteredAtIso === "number" ? enteredAtIso : Date.parse(enteredAtIso)) : NaN;
  const deadlineMs = Number.isFinite(t) ? addWorkingMinutes(t, expected, calendar) : null;
  return { actualMinutes, expectedMinutes: expected, overrunMinutes, isOverrun: overrunMinutes > 0, deadlineMs };
}

// HOLD detection: a handover is "overdue" when it has been pending for longer
// than the (snapshot) accept-timeout. Phase A never writes status='held' —
// this returns a boolean the UI consumes on every render.
// 2026-10-30 — the acceptance timer also pauses on Tuesdays and holidays.
// 2026-12-06 — the first argument may also be the hand-over itself; then the
// clock starts at handoverClockStart(h) (release time on a rack hop).
export function isHoldOverdue(sentAtIso, acceptTimeoutMinutes, nowMs = Date.now(), calendar = ACTIVE_CALENDAR) {
  if (sentAtIso && typeof sentAtIso === "object") sentAtIso = handoverClockStart(sentAtIso);
  if (!sentAtIso) return false;
  const t = typeof sentAtIso === "number" ? sentAtIso : Date.parse(sentAtIso);
  if (!Number.isFinite(t)) return false;
  const timeout = Math.max(0, Math.floor(Number(acceptTimeoutMinutes) || 0));
  return workingMinutesBetween(t, nowMs, calendar) > timeout;
}

// How much the handover has exceeded the accept-timeout (minutes). Zero when
// not overdue. Used in reports to show "held for 1h 14m".
export function heldMinutes(sentAtIso, acceptTimeoutMinutes, nowMs = Date.now(), calendar = ACTIVE_CALENDAR) {
  if (sentAtIso && typeof sentAtIso === "object") sentAtIso = handoverClockStart(sentAtIso);
  if (!isHoldOverdue(sentAtIso, acceptTimeoutMinutes, nowMs, calendar)) return 0;
  const t = typeof sentAtIso === "number" ? sentAtIso : Date.parse(sentAtIso);
  const diffMinutes = workingMinutesBetween(t, nowMs, calendar);
  const timeout = Math.max(0, Math.floor(Number(acceptTimeoutMinutes) || 0));
  return Math.max(0, diffMinutes - timeout);
}

// 2026-12-11 (owner, J3: "होल्ड के समय ही घड़ी रुकी, बेवजह लेट नहीं दिखाया") —
// THE ACCEPT CLOCK STOPS WHILE THE MACHINE IS ON HOLD. A machine put ON HOLD
// (migration 055) while its hand-over waits to be accepted cannot be accepted
// (owner rule 17), so that time must not make the accept "late" and must not
// force a late-acceptance reason. Same hold periods as the department timer
// (holdIntervals / holdPausedMinutes). Without a machine the result is exactly
// isHoldOverdue / heldMinutes. Releasing the hold still needs its own reason
// (owner rule 49) — unchanged.
export function acceptClockMinutes(h, machine = null, nowMs = Date.now(), calendar = ACTIVE_CALENDAR) {
  const start = handoverClockStart(h);
  if (!start) return 0;
  const t = typeof start === "number" ? start : Date.parse(start);
  if (!Number.isFinite(t) || !Number.isFinite(nowMs)) return 0;
  const raw = workingMinutesBetween(t, nowMs, calendar);
  const paused = machine ? holdPausedMinutes(machine, t, nowMs, calendar) : 0;
  return Math.max(0, raw - paused);
}
export function isAcceptOverdue(h, machine = null, nowMs = Date.now(), calendar = ACTIVE_CALENDAR) {
  if (!handoverClockStart(h)) return false;
  const timeout = Math.max(0, Math.floor(Number(h && h.acceptTimeoutMinutes) || 0));
  return acceptClockMinutes(h, machine, nowMs, calendar) > timeout;
}
// One machine list + clock for a screen: (h) → machine / late? / minutes past the window.
export function acceptClockFor(machines, nowMs = Date.now(), calendar = ACTIVE_CALENDAR) {
  const list = Array.isArray(machines) ? machines : [];
  const machineOfHandover = (h) => (h ? list.find((x) => x && String(x.id) === String(h.machineId)) || null : null);
  return {
    machineOfHandover,
    acceptLateNow: (h) => isAcceptOverdue(h, machineOfHandover(h), nowMs, calendar),
    acceptHeldNow: (h) => acceptOverdueMinutes(h, machineOfHandover(h), nowMs, calendar),
  };
}
export function acceptOverdueMinutes(h, machine = null, nowMs = Date.now(), calendar = ACTIVE_CALENDAR) {
  if (!isAcceptOverdue(h, machine, nowMs, calendar)) return 0;
  const timeout = Math.max(0, Math.floor(Number(h && h.acceptTimeoutMinutes) || 0));
  return Math.max(0, acceptClockMinutes(h, machine, nowMs, calendar) - timeout);
}

// 2026-12-06 — ACCEPTANCE CLOCK START. Migration 036: on a rack-release hop
// (Assembly → rack → Mechanical) the acceptance clock does not run while the
// machine waits on the rack (released_at null); it starts at the release.
// Every other hand-over starts at sent_at. Returns null while the clock is
// not running, so isHoldOverdue / heldMinutes / computeElapsedMinutes give
// "not late" / 0 for it.
export function handoverClockStart(h) {
  if (!h) return null;
  if (h.releaseRequired && !h.releasedAt) return null;
  return h.releasedAt || h.sentAt || null;
}

// 2026-12-06 — TIME ON HOLD DOES NOT COUNT. A machine put ON HOLD (Machine
// Tracker → ON HOLD, migration 055) pauses its department timer: the paused
// working minutes are taken off the elapsed time, and while it is on hold
// right now the timer stays frozen at holdAt. Hold periods come from the
// machine history (entries stamped with `at` and kind "hold" / "hold_released"
// since 2026-12-06; older entries are recognised by their note text but carry
// no time, so they are skipped) plus the live holdAt of a current hold.
const toMs = (v) => (v == null || v === "" ? NaN : typeof v === "number" ? v : Date.parse(v));
function holdEventKind(e) {
  if (!e || typeof e !== "object") return "";
  if (e.kind === "hold" || e.kind === "hold_released") return e.kind;
  const n = String(e.note || "");
  if (/^Put ON HOLD\b/.test(n)) return "hold";
  if (/^Released from ON HOLD\b/.test(n)) return "hold_released";
  return "";
}
// → [[startMs, endMs], ...] sorted and merged, clipped to [fromMs, nowMs].
export function holdIntervals(machine, fromMs, nowMs = Date.now()) {
  if (!machine || !Number.isFinite(fromMs) || !Number.isFinite(nowMs) || nowMs <= fromMs) return [];
  const events = (Array.isArray(machine.history) ? machine.history : [])
    .map((e) => ({ kind: holdEventKind(e), t: toMs(e && e.at), from: toMs(e && e.holdFrom) }))
    .filter((e) => e.kind && Number.isFinite(e.t))
    .sort((a, b) => a.t - b.t);
  const raw = [];
  let open = null;
  for (const e of events) {
    if (e.kind === "hold") { if (open == null) open = e.t; }
    else if (open != null) { raw.push([open, e.t]); open = null; }
    // A release whose hold line has no time (holds set before 2026-12-06)
    // carries the hold start itself (holdFrom = the machine's holdAt).
    else if (Number.isFinite(e.from) && e.from < e.t) raw.push([e.from, e.t]);
  }
  if (machine.holdActive) {
    const ha = toMs(machine.holdAt);
    const start = open != null ? (Number.isFinite(ha) ? Math.min(open, ha) : open) : ha;
    if (Number.isFinite(start)) raw.push([start, nowMs]);
  }
  // A dangling "hold" with no release while the machine is no longer on hold
  // has no known end: it is ignored rather than guessed.
  const clipped = raw
    .map(([a, b]) => [Math.max(a, fromMs), Math.min(b, nowMs)])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  const merged = [];
  for (const iv of clipped) {
    const last = merged[merged.length - 1];
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
    else merged.push([...iv]);
  }
  return merged;
}
// Working minutes (closed days already excluded) the machine spent on hold
// between fromMs and nowMs.
export function holdPausedMinutes(machine, fromMs, nowMs = Date.now(), calendar = ACTIVE_CALENDAR) {
  return holdIntervals(machine, fromMs, nowMs)
    .reduce((sum, [a, b]) => sum + workingMinutesBetween(a, b, calendar), 0);
}
// The department timer of a machine: computeOverrun on departmentEnteredAt
// minus the time on hold. Same result shape as computeOverrun, plus
// pausedMinutes. The deadline moves out by the paused time.
export function machineDeptTimer(machine, expectedMinutes, nowMs = Date.now(), calendar = ACTIVE_CALENDAR) {
  const enteredAt = machine && machine.departmentEnteredAt;
  const base = computeOverrun(enteredAt, expectedMinutes, nowMs, calendar);
  const t = toMs(enteredAt);
  if (!Number.isFinite(t)) return { ...base, pausedMinutes: 0 };
  const pausedMinutes = Math.min(base.actualMinutes, holdPausedMinutes(machine, t, nowMs, calendar));
  if (!pausedMinutes) return { ...base, pausedMinutes: 0 };
  const actualMinutes = Math.max(0, base.actualMinutes - pausedMinutes);
  const overrunMinutes = Math.max(0, actualMinutes - base.expectedMinutes);
  return {
    actualMinutes, expectedMinutes: base.expectedMinutes, overrunMinutes, isOverrun: overrunMinutes > 0,
    deadlineMs: addWorkingMinutes(t, base.expectedMinutes + pausedMinutes, calendar),
    pausedMinutes,
  };
}

// 2026-12-16 (owner 00:00): a joined (group) trial records EACH machine's own Trial time — the same
// formula the single-machine send uses (TrialCertificateModal: per-machine deptDurations override,
// else the workflow setting; machineDeptTimer from that machine's departmentEnteredAt, hold paused).
// → { expectedDurationMinutes, actualDurationMinutes, overrunMinutes } for machine m.
export function trialTimeOf(m, workflow, nowMs = Date.now()) {
  const fromDepartment = (m && (m.currentDepartment || m.stage)) || "Trial";
  const expectedCfg = (m && m.deptDurations && m.deptDurations[fromDepartment])
    || (workflow && workflow.dept_durations && workflow.dept_durations[fromDepartment]);
  const expectedDurationMinutes = (expectedCfg && expectedCfg.minutes) || 0;
  const { actualMinutes, overrunMinutes } = machineDeptTimer(m, expectedDurationMinutes, nowMs);
  return { expectedDurationMinutes, actualDurationMinutes: actualMinutes, overrunMinutes };
}

// 2026-12-16: the OTHER machines of a joined trial that are still waiting in Trial (they will be sent
// with this certificate) and are over THEIR OWN target. The DB refuses an over-target hand-over without
// a reason (021 handover_narration_when_over), so the certificate asks for one when any is over.
// → { isOverrun, overrunMinutes (largest), labels: ["M-10 · S/N …"] }
export function trialGroupOverrun(members, machine, workflow, nowMs = Date.now()) {
  const myId = machine && machine.id;
  const over = (Array.isArray(members) ? members : [])
    .filter((x) => x && String(x.id) !== String(myId) && !x.pendingHandoverId && x.status !== "completed"
      && (x.currentDepartment || x.stage) === "Trial")
    .map((x) => ({ x, t: trialTimeOf(x, workflow, nowMs) }))
    .filter(({ t }) => t.overrunMinutes > 0);
  return {
    isOverrun: over.length > 0,
    overrunMinutes: over.reduce((a, { t }) => Math.max(a, t.overrunMinutes), 0),
    labels: over.map(({ x }) => `${x.bomKey || "Machine"}${x.serialNo ? ` · S/N ${x.serialNo}` : ""}`),
  };
}

// 2026-11-03 (owner-approved) — SENDER UNDO. The worker who did Finish &
// Transfer may take the machine back himself for 5 minutes (wall clock), but
// only while the next department has NOT accepted it. Admins keep their own
// Pull back (no time limit). The database (053/058 handover_events_accept,
// cancel branch: sent_by = auth.uid(), finishTransfer, from-department) is the
// authority; this is the client gate and the countdown source.
export const SENDER_UNDO_WINDOW_MS = 5 * 60 * 1000;

// → { allowed, remainingMs, reason }   reason ∈ "", "no-user", "not-pending",
//   "accepted", "other-sender", "no-time", "expired"
export function senderUndoState(h, user, nowMs = Date.now()) {
  const no = (reason) => ({ allowed: false, remainingMs: 0, reason });
  if (!user || !user.id) return no("no-user");
  if (!h || h.status !== "pending") return no(h && h.status === "accepted" ? "accepted" : "not-pending");
  if (h.acceptedAt || h.acceptedBy) return no("accepted");
  if (!h.sentBy || String(h.sentBy) !== String(user.id)) return no("other-sender");
  const t = typeof h.sentAt === "number" ? h.sentAt : Date.parse(h.sentAt || "");
  if (!Number.isFinite(t)) return no("no-time");
  const remainingMs = SENDER_UNDO_WINDOW_MS - (nowMs - t);
  if (remainingMs <= 0) return no("expired");
  return { allowed: true, remainingMs: Math.min(SENDER_UNDO_WINDOW_MS, remainingMs), reason: "" };
}

// Admin (super_admin / Admin) may always pull a pending hand-over back; anyone
// else only as the sender inside the undo window.
export function canTakeBackHandover(h, user, nowMs = Date.now()) {
  const isAdmin = !!user && (user.role === "super_admin" || user.role === "Admin");
  if (isAdmin) return !!h && h.status === "pending";
  return senderUndoState(h, user, nowMs).allowed;
}

// "4:32" for the countdown on the Undo button.
export function formatUndoCountdown(ms) {
  const s = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// THE one minutes → text formatter of the ERP. Under a day: "45m", "1h",
// "1h 40m". 2026-12-06 (owner) — a day or more reads as days AND hours of
// working time: "1 day", "2 days 5 h" (minutes dropped).
// 2026-12-07 (owner, Rule 1) — the same machine's time reads the SAME on every
// screen: Machine Tracker card, phone strip, time ring, Dashboard, Production
// Line, Report Center, scoreboard, A-to-Z / printed reports and the bell all
// call this, always with WORKING minutes (computeElapsedMinutes / machineDeptTimer).
// Late reads "Late by <formatDuration>". tests/oneTimeFormat.test.mjs fails
// when any other file formats a duration by hand.
export function formatDuration(minutes) {
  const m = Math.max(0, Math.floor(Number(minutes) || 0));
  if (m < 60) return `${m}m`;
  if (m < 1440) { const h = Math.floor(m / 60), r = m % 60; return r ? `${h}h ${r}m` : `${h}h`; }
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  return `${d} day${d === 1 ? "" : "s"}${h ? ` ${h} h` : ""}`;
}

// Everyone who worked on a handover, in display order.
//
// Two fields hold this, and only one of them is complete. `worked_by` is a
// Postgres uuid[], so it can only ever contain ERP logins; Finish & Transfer
// filters the "emp:" factory workers out of it and writes the full list — logins
// and factory workers together — to `worked_by_snapshot`. Read the column and a
// machine built by a department head and two fitters reports one worker.
//
// The snapshot wins whenever it exists. The column is the fallback for handovers
// recorded before snapshots were introduced, where it is the only record there is.
export function workerIdsOf(handover) {
  if (!handover) return [];
  const snap = handover.workedBySnapshot;
  if (Array.isArray(snap) && snap.length > 0) {
    return snap.map((w) => (w && w.id ? w.id : w)).filter(Boolean);
  }
  return Array.isArray(handover.workedBy) ? handover.workedBy.filter(Boolean) : [];
}

// Does this user have the receiving-department role for the given to_department?
// Phase A policy: anyone with canDo("machines","updateStage") can accept — the
// existing permission is auto-mapped (design doc §5.5 / §12.2). A future phase
// can tighten this to a per-dept canDo if roles become dept-tagged.
// 2026-12-15 16:01 (owner): accepting a machine INTO Ready also needs Machines →
// "Accept into Ready" (acceptReady). Default ON only for Super Admin / Admin; the
// owner can give it to any role in Role Management. Every other department's
// Accept is unchanged. The database enforces the same rule (migration 110).
export const READY_ACCEPT_ACTION = "acceptReady";
export const READY_ACCEPT_DENIED_TEXT = "Only an admin can accept a machine into Ready (Machines → Accept into Ready). Ask your admin.";
export function canAcceptIntoReady(canDoFn) {
  return typeof canDoFn === "function" && !!canDoFn("machines", READY_ACCEPT_ACTION);
}
export function canAcceptHandover(canDoFn /* (module, action) => bool */, _toDepartment) {
  if (typeof canDoFn !== "function") return false;
  if (_toDepartment === "Ready" && !canAcceptIntoReady(canDoFn)) return false;
  return !!canDoFn("machines", "accept");
}

// Finish & Transfer gate. Same mapping: canDo("machines","finishTransfer").
export function canFinishTransfer(canDoFn /* (module, action) => bool */) {
  if (typeof canDoFn !== "function") return false;
  return !!canDoFn("machines", "finishTransfer");
}

// Start Assembly ("Assemble" on a rack machine). 2026-11-04, owner decision:
// the Assembly head starts the build himself. Allowed for updateStage (admin)
// OR a floor login of the Assembly department (finishTransfer + "Assembly" in
// users.departments). Deliberately NOT updateStage for the floor: that would
// unscope them in the database and allow stage skipping. Other departments
// and roles without finishTransfer stay off. The DB already permits this
// move: a BOM Issued machine counts as Assembly (eff_dept, migration 058).
export function canStartAssembly(canDoFn /* (module, action) => bool */, departments) {
  if (typeof canDoFn !== "function") return false;
  if (canDoFn("machines", "updateStage")) return true;
  return !!canDoFn("machines", "finishTransfer")
    && Array.isArray(departments) && departments.includes("Assembly");
}

// Admin check for Settings → Department Workflow section.
export function canConfigureDept(canDoFn) {
  if (typeof canDoFn !== "function") return false;
  return !!canDoFn("machines", "configDept");
}

// 2026-11-05 — two-step saves (Finish & Transfer, Accept). The second write is
// retried a few times before the caller compensates. `save` returns the store
// shape { success, error }; a thrown error counts as a failed attempt.
// `sleep` is injectable so tests run instantly.
export const SAVE_RETRY_DELAYS_MS = Object.freeze([400, 1200]);
export async function saveWithRetry(save, { attempts = 3, delaysMs = SAVE_RETRY_DELAYS_MS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const n = Math.max(1, Math.floor(Number(attempts) || 1));
  let last = { success: false, error: "not attempted" };
  for (let i = 0; i < n; i++) {
    try {
      last = (await save(i)) || { success: false, error: "no result" };
    } catch (e) {
      last = { success: false, error: (e && e.message) || String(e) };
    }
    if (last.success) return { ...last, attempts: i + 1 };
    // A stale answer (someone else changed the machine) will not get better
    // by retrying — stop and let the caller handle it.
    if (last.stale) break;
    if (i < n - 1) await sleep(delaysMs[Math.min(i, delaysMs.length - 1)] || 0);
  }
  return { ...last, success: false, attempts: n };
}

// A pending hand-over already open for this machine, by machine id — not only
// via the machine's pending_handover_id link (which is the half that can fail).
export function pendingHandoverForMachine(handovers, machineId) {
  return (handovers || []).find((h) => h && h.status === "pending" && String(h.machineId) === String(machineId)) || null;
}

// Machines left half-accepted: the hand-over row is accepted (that write is
// final — the database refuses to modify it again) but the machine still points
// at it, so it never moved. Only hand-overs accepted at least `minAgeMs` ago
// count, so a realtime update that has not arrived yet is not mistaken for one.
export function findStuckAccepts(machines, handovers, nowMs = Date.now(), minAgeMs = 60000) {
  const byId = new Map((handovers || []).filter(Boolean).map((h) => [String(h.id), h]));
  const out = [];
  for (const m of machines || []) {
    if (!m || m.pendingHandoverId == null) continue;
    const h = byId.get(String(m.pendingHandoverId));
    if (!h || h.status !== "accepted") continue;
    if (String(h.machineId) !== String(m.id)) continue;
    const at = Date.parse(h.acceptedAt || "");
    if (!Number.isFinite(at) || nowMs - at < minAgeMs) continue;
    out.push({ machine: m, handover: h });
  }
  return out;
}

// ── 2026-12-06 (weak-wifi safety) ─────────────────────────────────────────
// A half-saved Accept: the hand-over row is accepted (final) but the machine
// still points at it (the move failed). Accept may be pressed again to finish
// it — the sheet must not close as "Already accepted".
// 2026-12-07 (fix/mt-regressions) — as before #403, ANY user allowed to accept
// into that department may finish it (not only the user who accepted it):
// admins / Super Admins, users with Machines → updateStage / configDept /
// release (the database's dept_unscoped), users with no department list, and
// users of the receiving department. Called with only a user id (old callers)
// it still allows only the accepter.
export function acceptScopeOk(user, toDepartment, canDoFn) {
  if (!user || typeof user !== "object" || !user.id) return false;
  if (user.role === "super_admin" || user.role === "Admin") return true;
  if (typeof canDoFn === "function" && ["updateStage", "configDept", "release"].some((a) => canDoFn("machines", a))) return true;
  const depts = Array.isArray(user.departments) ? user.departments.filter(Boolean) : [];
  if (!depts.length) return true;
  return !!toDepartment && depts.includes(toDepartment);
}
export function canResumeAccept(handover, machine, user, canDoFn) {
  if (!handover || !machine || !user) return false;
  const userId = typeof user === "object" ? user.id : user;
  if (!userId) return false;
  if (handover.status !== "accepted" || String(machine.pendingHandoverId || "") !== String(handover.id)) return false;
  if (String(handover.acceptedBy || "") === String(userId)) return true;
  return typeof user === "object" && acceptScopeOk(user, handover.toDepartment, canDoFn);
}

// The automatic repair of a half-saved Accept (App.jsx). 2026-12-07 — runs
// again on every device allowed to accept into that department (admins and
// users without a department list included, as before #403), so a half-saved
// Accept into Ready — a department nobody can be given — is repaired on any
// admin's screen. The move is a compare-and-set (moveAcceptedMachineOnce), so
// only one device moves and logs it.
export function shouldAutoRepairStuckAccept(user, handover, canDoFn) {
  if (!user || !user.id || !handover) return false;
  if (handover.acceptedBy && String(handover.acceptedBy) === String(user.id)) return true;
  return acceptScopeOk(user, handover.toDepartment, canDoFn);
}

// Runs follow-up saves (pending jobs, checklist) one by one and returns the
// ones that failed, each still holding its `run` so the same task can be
// retried later. Never throws.
// 2027-01-01 (owner 16:08, fast buttons) — a task list marked `together = true` (a FIRST send: nothing adopted,
// each row has its own key and none reads another) is saved at the same time, not one after another; the answers
// are read in the same order, so `failed` keeps the task order.
export async function runPendingSaves(tasks) {
  const together = Array.isArray(tasks) && tasks.together === true ? tasks.map((t) => t && typeof t.run === "function" && Promise.resolve().then(t.run).catch((e) => ({ success: false, error: (e && e.message) || String(e) }))) : null;
  const failed = [];
  for (const [i, t] of (Array.isArray(tasks) ? tasks : []).entries()) {
    if (!t || typeof t.run !== "function") continue;
    let r;
    try { r = await (together ? together[i] : t.run()); } catch (e) { r = { success: false, error: (e && e.message) || String(e) }; }
    if (!r || !r.success) failed.push({ ...t, error: (r && r.error) || "unknown error" });
  }
  return { ok: failed.length === 0, failed };
}

// "Sent, but 2 jobs not saved — tap to retry" (kind "checklist" or "job").
export function partialSaveText(failed, verb = "Sent") {
  const list = Array.isArray(failed) ? failed : [];
  const jobs = list.filter((t) => t && t.kind !== "checklist").length;
  const chk = list.some((t) => t && t.kind === "checklist");
  const parts = [];
  if (chk) parts.push("the checklist");
  if (jobs) parts.push(`${jobs} job${jobs === 1 ? "" : "s"}`);
  if (!parts.length) return "";
  return `${verb}, but ${parts.join(" and ")} not saved — tap to retry`;
}

// ── 2026-12-06 (weak-wifi safety, idempotent writes) ──────────────────────
// A pending hand-over that is the same send as the one being retried: same
// machine and hop, sent by this user. On weak wifi a create can commit on the
// server after the client gave up (timeout); the retry adopts that row and
// links it instead of inserting a second hand-over.
export function isAdoptableHandover(h, { machineId, fromDepartment, toDepartment, userId } = {}) {
  return !!(h && userId && h.status === "pending"
    && String(h.machineId) === String(machineId)
    && h.fromDepartment === fromDepartment && h.toDepartment === toDepartment
    && String(h.sentBy || "") === String(userId));
}

// One stable key per Finish & Transfer send (kept on the open popup, reused
// by every retry of that send).
export function newSendKey(now = Date.now(), rnd = Math.random) {
  return `send-${now.toString(36)}-${Math.floor(rnd() * 1e9).toString(36)}`;
}

// A job already saved for this hand-over (same text, kind and owner) — so a
// retried save adopts it instead of inserting it twice.
const normText = (t) => String(t || "").trim().replace(/\s+/g, " ").toLowerCase();
// 2026-12-06 (review #5) — when the caller gives a part serial or a reason
// (notes), they must match too, so two "Bearing × 1" rows with different
// serials are two jobs, not one. `excludeIds` keeps one saved row from being
// adopted by two different rows of the same save.
export function findSameJob(items, { machineId, raisedInHandoverId, description, kind, assignedDepartment, partSerialNo, reason, excludeIds } = {}) {
  const skip = excludeIds instanceof Set ? excludeIds : new Set(Array.isArray(excludeIds) ? excludeIds.map(String) : []);
  return (Array.isArray(items) ? items : []).find((x) => x
    && !skip.has(String(x.id))
    && String(x.machineId) === String(machineId)
    && String(x.raisedInHandoverId) === String(raisedInHandoverId)
    && normText(x.description) === normText(description)
    && (!kind || !x.kind || x.kind === kind)
    && (!assignedDepartment || !x.assignedDepartment || x.assignedDepartment === assignedDepartment)
    && (partSerialNo === undefined || normText(x.partSerialNo) === normText(partSerialNo))
    && (reason === undefined || normText(x.reason) === normText(reason))) || null;
}

// 2026-12-06 — a checklist response already saved for this hand-over by the
// same person for the same department, stage and template (a retried save
// adopts it instead of inserting a second row). Stage is compared only when
// both sides have it (pre-028 rows carry none).
export function findSameChecklistResponse(responses, { machineId, handoverId, department, stage, templateId, submittedBy } = {}) {
  if (handoverId == null) return null;
  return (Array.isArray(responses) ? responses : []).find((x) => x
    && String(x.handoverId) === String(handoverId)
    && String(x.machineId) === String(machineId)
    && (x.department || "") === (department || "")
    && String(x.templateId ?? "") === String(templateId ?? "")
    && String(x.submittedBy ?? "") === String(submittedBy ?? "")
    && (!x.stage || !stage || x.stage === stage)) || null;
}

// 2026-12-06 (review #5) — the rows of one Accept / Finish pending list, each
// with its own stable key. Only EXACT duplicates (every field the same) collapse
// into one; rows that differ in serial, reason/notes, quantity or part stay
// separate. The key is built from the row's content, so the same row keeps the
// same key when the user presses Accept again.
const jobSignature = (j) => JSON.stringify([
  normText(j && j.description), normText(j && j.itemCode), normText(j && j.itemName),
  j && j.qty != null && j.qty !== "" ? Number(j.qty) : null, normText(j && j.reason),
  !!(j && j.critical), normText(j && j.partSerialNo),
  j && j.criticalChecks ? j.criticalChecks : null,
]);
// 2026-12-07 (fix/mt-regressions) — `keepDuplicates`: two identical rows
// typed at Accept are two jobs again (as before #477); the second copy gets
// its own key ("…#2") so a resume still saves each exactly once.
export function keyedPendingJobs(jobs, prefix = "job", { keepDuplicates = false } = {}) {
  const seen = new Map();
  const out = [];
  for (const j of Array.isArray(jobs) ? jobs : []) {
    if (!j) continue;
    const sig = jobSignature(j);
    const n = (seen.get(sig) || 0) + 1;
    seen.set(sig, n);
    if (n > 1 && !keepDuplicates) continue;
    out.push({ key: n > 1 ? `${prefix}:${sig}#${n}` : `${prefix}:${sig}`, job: j });
  }
  return out;
}

// 2026-12-06 (review #2) — before the machine half of an Accept moves a
// machine, read the database: "move" while the machine still points at this
// accepted hand-over; "done" when it was already moved (it is in the receiving
// department, or already linked to a later hand-over) by another device, a
// repair or an earlier attempt; "unknown" when the read failed. A machine
// whose link to the hand-over was never written (pointer empty, still in the
// sending department) is still moved — the stage compare-and-set guards it.
export function acceptMoveState(lock, handoverId, toDepartment = null) {
  if (!lock) return "unknown";
  const ptr = lock.pendingHandoverId == null ? "" : String(lock.pendingHandoverId);
  if (ptr === String(handoverId)) return "move";
  if (ptr !== "") return "done";
  if (!toDepartment || lock.stage === toDepartment) return "done";
  return "move";
}

// The machine half of an Accept, made idempotent (review #2). Every attempt
// — the first one too — re-reads the machine; it is skipped when the machine
// no longer points at the hand-over, and the write is a compare-and-set on the
// stage just read (063 p_expected_stage), so two devices that read at the same
// moment cannot both move it: the second gets "stale", re-reads and sees
// "done". `readLock()` → { pendingHandoverId, stage } | null;
// `write(expectedStage)` → the appendMachineHistory result.
// Returns { success, alreadyMoved? } (alreadyMoved: someone else did it — the
// caller must not log a second acceptance).
export async function moveAcceptedMachineOnce({ handoverId, toDepartment = null, readLock, write, retry = {} }) {
  return saveWithRetry(async () => {
    const lock = await readLock();
    if (acceptMoveState(lock, handoverId, toDepartment) === "done") return { success: true, alreadyMoved: true };
    const r = await write(lock && lock.stage ? lock.stage : null);
    if (r && r.stale) {
      const again = await readLock();
      if (acceptMoveState(again, handoverId, toDepartment) === "done") return { success: true, alreadyMoved: true };
    }
    return r;
  }, retry);
}

// 2026-12-06 (review #4) — ONE acceptance clock. Working minutes (closed days
// do not count) from the clock start (the release on a rack hop, else sent_at)
// to the acceptance, or to `nowMs` while it is still pending. The late check,
// the audit "(OVERDUE)", the department rating and Report Center all use it.
export function acceptTiming(h, nowMs = Date.now(), calendar = ACTIVE_CALENDAR, machine = null) {
  const timeoutMinutes = Math.max(0, Math.floor(Number(h && h.acceptTimeoutMinutes) || 0));
  const start = h ? (handoverClockStart(h) || (h.releaseRequired && !h.releasedAt ? null : h.sentAt) || null) : null;
  const startMs = start == null ? NaN : (typeof start === "number" ? start : Date.parse(start));
  const endRaw = h && h.acceptedAt ? Date.parse(h.acceptedAt) : nowMs;
  if (!Number.isFinite(startMs) || !Number.isFinite(endRaw)) return { minutes: 0, timeoutMinutes, late: false, heldMinutes: 0 };
  // 2026-12-11 (owner, J3) — with the machine given, its ON HOLD time is not counted.
  const paused = machine ? holdPausedMinutes(machine, startMs, endRaw, calendar) : 0;
  const minutes = Math.max(0, workingMinutesBetween(startMs, endRaw, calendar) - paused);
  const late = minutes > timeoutMinutes;
  return { minutes, timeoutMinutes, late, heldMinutes: late ? minutes - timeoutMinutes : 0 };
}

// A save that is safe to retry: the first call inserts; every later call
// first looks for the row the earlier call may have committed (answer lost)
// and adopts it. If that look-up itself fails it refuses (never inserts
// blindly). `find` → { success, found }, `create` → { success, ... }.
export function idempotentSave({ find, create, checkFirst = false }) {
  let tries = 0;
  return async () => {
    if (tries++ > 0 || checkFirst) {
      let f;
      try { f = await find(); } catch (e) { f = { success: false, error: (e && e.message) || String(e) }; }
      if (!f || !f.success) return { success: false, error: (f && f.error) || "could not check what was already saved" };
      if (f.found) return { success: true, adopted: true, found: f.found };
    }
    return create();
  };
}
