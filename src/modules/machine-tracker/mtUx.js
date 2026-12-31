// Machine Tracker UX pack (2026-11-06) — pure rules, no React, no DOM, no database.
//
//   nextStepFor        the ONE primary action a machine card shows for its state
//   checklistLeftFor   During-Work checks still to fill in this department
//   HOLD_REASON_CHIPS / composeHoldReason / holdReasonError
//                      quick-pick hold reasons, stored as text in the existing
//                      hold reason field ("Material not arrived — note")
//   nearLimitList / nearLimitKey / readDismissed / writeDismissed / nearLimitText
//                      the calm "time almost up" strip for heads (80 % of target,
//                      once per machine per stage, dismissal per user)
//   headDepartmentsFor / myWorkSummary / sortByUrgency / sentTodayCount
//                      the head's "My work today" view
//
// Every action these name opens the SAME modal and calls the SAME handler as
// the buttons that already exist — nothing here decides permissions; callers
// pass what the user may do (canDo) in.

import { sameId } from "../../utils/sameId.js";   // 2026-12-14 (owner 17:58): one safe id compare — number vs string match, null never matches
import { isSentAhead } from "../../utils/ownerDept.js";   // 2026-12-31 (owner 10:13, rule 53)
import { localIsoDate } from "../../stores/localDate.js";
import { formatDuration } from "../../utils/handoverLogic.js";
import { isReadyNow } from "../../utils/readyRule.js";   // 2026-12-24 (leftovers 2): the ONE Ready rule for the Ready login header

// ── 1. Next step ──────────────────────────────────────────────────────────
// state: { held, canResume, toAccept, canAccept, acceptDept, checklistLeft,
//          nextDept, canFinish }
// returns { kind: "resume"|"accept"|"checklist"|"finish", label } or null.
export function nextStepFor(s = {}) {
  if (s.held) return s.canResume ? { kind: "resume", label: "Release hold" } : null;   // 2026-12-17 10:56 (owner, item 1): one name per action
  if (s.toAccept) return s.canAccept ? { kind: "accept", label: s.acceptDept ? `Accept into ${s.acceptDept}` : "Accept" } : null;
  const left = Math.max(0, Number(s.checklistLeft) || 0);
  if (left > 0 && s.canChecklist !== false) return { kind: "checklist", label: `Fill checklist (${left} left)` };
  if (s.nextDept && s.canFinish) return { kind: "finish", label: `Finish → ${s.nextDept}` };
  return null;
}

// 2026-12-17 14:04 (owner approved batch 3, item 4) — ONE name for the During-Work checklist action on every
// card and for every role: "Fill checklist (N left)", or "Fill checklist" when no count is known / nothing is left.
export function checklistLabel(left) {
  const n = Math.max(0, Math.floor(Number(left) || 0));
  return n > 0 ? `Fill checklist (${n} left)` : "Fill checklist";
}

// During-Work items still open: the template's points, or 0 once a During-Work
// response was saved for this machine in this department since it arrived.
export function checklistLeftFor(template, responses, machine) {
  if (!template || !machine) return 0;
  const n = Array.isArray(template.items) ? template.items.length : 0;
  if (!n) return 0;
  const dept = machine.currentDepartment || machine.stage;
  const since = machine.departmentEnteredAt ? Date.parse(machine.departmentEnteredAt) : 0;
  const done = (responses || []).some((r) => r && sameId(r.machineId, machine.id)
    && r.department === dept && (r.stage || "during_work") === "during_work"
    && (!since || !r.submittedAt || Date.parse(r.submittedAt) >= since));
  return done ? 0 : n;
}

// ── 2. Hold reasons ───────────────────────────────────────────────────────
export const HOLD_REASON_CHIPS = Object.freeze(["Material not arrived", "Part defective", "No power", "Worker absent", "Waiting for QC", "Other"]);
export const HOLD_OTHER = "Other";

// Text saved in the existing hold reason field. No chip → the note as typed.
export function composeHoldReason(chip, note) {
  const c = HOLD_REASON_CHIPS.includes(chip) ? chip : "";
  const t = String(note == null ? "" : note).replace(/\s+/g, " ").trim();
  if (!c || c === HOLD_OTHER) return t;
  return t ? `${c} — ${t}` : c;
}

// "" when the reason can be saved, else the short message to show.
export function holdReasonError(chip, note) {
  if (composeHoldReason(chip, note)) return "";
  return chip === HOLD_OTHER ? "Write the reason." : "Pick a reason or write why the machine is being put on hold.";
}

// ── 3. Near-limit warning ─────────────────────────────────────────────────
export const NEAR_LIMIT_SHARE = 0.8;
export const nearLimitKey = (m, dept) => `${m.id}|${dept}|${m.departmentEnteredAt || ""}`;

// rows: [{ m, dept, target, t }] (t = computeOverrun result). Returns the rows
// at >= 80 % of target that this user has not dismissed, least time left first.
export function nearLimitList(rows, dismissed) {
  const seen = dismissed instanceof Set ? dismissed : new Set(dismissed || []);
  return (rows || [])
    .filter((r) => r && r.m && r.t && r.target > 0 && !r.m.holdActive
      && r.t.actualMinutes >= r.target * NEAR_LIMIT_SHARE
      && !seen.has(nearLimitKey(r.m, r.dept)))
    .map((r) => ({ ...r, key: nearLimitKey(r.m, r.dept), leftMinutes: Math.max(0, r.target - r.t.actualMinutes), late: !!r.t.isOverrun }))
    .sort((a, b) => (a.target - a.t.actualMinutes) - (b.target - b.t.actualMinutes));
}

// ── 3b. Near-deadline voice popup (2026-12-06) ───────────────────────────
// rows: [{ m, dept, level (80 | 100), ... }] from the department timer.
// fired: keys already alerted (localStorage). stripKeys: nearLimitKey of the
// rows the near-limit strip is showing right now — the strip is enough for a
// NEAR-limit row (no popup, still marked as alerted), but the step to LATE
// always alarms, even for a machine the strip is showing.
// → { markFired: [keys], alert: null | { rows, first, count, lateCount } }
// Machines ON HOLD are skipped (same as the strip). Every fresh machine is
// in the alert, most urgent (late) first, not only the first one.
export const deadlineAlertKey = (x) => `${x.m.id}|${x.dept}|${x.m.departmentEnteredAt}|${x.level}`;
export function deadlineAlertPlan(rows, fired, stripKeys) {
  const seen = fired instanceof Set ? fired : new Set(fired || []);
  const strip = stripKeys instanceof Set ? stripKeys : new Set(stripKeys || []);
  const fresh = (rows || []).filter((x) => x && x.m && x.level > 0 && !x.m.holdActive && !seen.has(deadlineAlertKey(x)));
  const markFired = fresh.map(deadlineAlertKey);
  const toAlert = fresh.filter((x) => x.level === 100 || !strip.has(nearLimitKey(x.m, x.dept)))
    .sort((a, b) => (b.level === 100) - (a.level === 100));
  if (!toAlert.length) return { markFired, alert: null };
  return { markFired, alert: { rows: toAlert, first: toAlert[0], count: toAlert.length, lateCount: toAlert.filter((x) => x.level === 100).length } };
}
// Screen line of a combined alert: "⏰ 3 machines need attention — 2 late, 1 near the time limit".
export function deadlineAlertText(alert) {
  const n = alert.count, late = alert.lateCount, near = n - late;
  const parts = [];
  if (late) parts.push(`${late} late`);
  if (near) parts.push(`${near} near the time limit`);
  return `${late ? "⏰" : "⏳"} ${n} machines need attention — ${parts.join(", ")}`;
}

export const dismissStorageKey = (userId) => `erp_mt_nearlimit_dismissed:${userId || "anon"}`;
export function readDismissed(storage, userId) {
  try {
    const v = JSON.parse((storage && storage.getItem(dismissStorageKey(userId))) || "[]");
    return new Set(Array.isArray(v) ? v.map(String) : []);
  } catch { return new Set(); }
}
export function writeDismissed(storage, userId, set, keys) {
  const next = new Set(set || []);
  (keys || []).forEach((k) => next.add(String(k)));
  try { storage && storage.setItem(dismissStorageKey(userId), JSON.stringify([...next].slice(-300))); } catch { /* full / blocked */ }
  return next;
}

// "5h left" / "40m left" / "late by 1h 10m" — for the strip.
// 2026-12-07 (owner, Rule 1) — the same words as the Machine Tracker card:
// the one shared formatDuration, never a phone-only "2d 5h".
export function shortLeft(minutes, late) {
  const d = formatDuration(minutes);
  return late ? `late by ${d}` : `${d} left`;
}
export function nearLimitText(row) {
  const m = row.m;
  const name = `${m.bomKey || "Machine"}${m.serialNo ? ` (${m.serialNo})` : ""}`;
  return `${name} · ${row.late ? `${shortLeft(row.t.overrunMinutes, true)} in ${row.dept}` : `${shortLeft(row.leftMinutes)} in ${row.dept}`}`;
}

// ── 4. Head's "My work today" ─────────────────────────────────────────────
// A department head is someone picked for a department in Settings → Department
// heads (by user id), or whose role is a head role and who has departments.
// The Production Head has no department (rack release) and is not one here.
export function headDepartmentsFor(user, departmentHeads, assigned = []) {
  if (!user) return [];
  const out = [];
  const uid = user.id != null ? String(user.id) : "";
  for (const [dept, h] of Object.entries(departmentHeads || {})) {
    if (h && h.userId && uid && String(h.userId) === uid) out.push(dept);
  }
  const role = String(user.role || "");
  if (/head/i.test(role) && role !== "Production Head") (assigned || []).forEach((d) => { if (d) out.push(d); });
  return [...new Set(out)];
}

// Urgency: late first, then waiting to be accepted, then near the limit, then
// on hold (needs Resume), then the rest; ties → larger share of target used.
export function urgencyOf(row) {
  const share = row.target > 0 && row.t ? row.t.actualMinutes / row.target : 0;
  const rank = row.late ? 0 : row.toAccept ? 1 : share >= NEAR_LIMIT_SHARE ? 2 : row.held ? 3 : 4;
  return { rank, share };
}
export function sortByUrgency(rows) {
  return (rows || []).map((r) => ({ r, u: urgencyOf(r) }))
    .sort((a, b) => a.u.rank - b.u.rank || b.u.share - a.u.share)
    .map((x) => x.r);
}
// 2026-12-24 (owner 10:07, leftover D / MT audit N5): a hand-over into Ready that only an admin may accept (owner rule
// 15, "Accept into Ready") is not "to accept" for a login without that right — it shows grey "Waiting for admin to accept".
export const isAdminOnlyAccept = (h, canAcceptReady) => !!h && h.toDepartment === "Ready" && !canAcceptReady;
export function myWorkSummary(rows) {
  const list = rows || [];
  // 2026-12-06 — a machine ON HOLD is not counted as late (its timer is paused).
  // 2026-12-24 (leftover D): a row only an admin may accept (adminOnly) is not counted in "to accept".
  return { total: list.length, late: list.filter((r) => r.late && !r.held).length, toAccept: list.filter((r) => r.toAccept && !r.adminOnly).length };
}
export function summaryText(s) {
  const parts = [`${s.total} machine${s.total === 1 ? "" : "s"}`];
  if (s.late) parts.push(`${s.late} late`);
  if (s.toAccept) parts.push(`${s.toAccept} to accept`);
  if (s.coming) parts.push(`${s.coming} coming`);   // 2026-12-24 (owner 10:07, leftovers 2 / audit N5): Ready login — sent to Ready, an admin accepts
  return parts.join(" · ");
}
// 2026-12-24 (owner 10:07, leftovers 2 / MT audit N5 second part): a Ready department login's header said
// "Ready · 1 machine" (the one Trial → Ready hand-over) while its "Ready machines" list showed 2. The header now
// counts the machines standing in Ready with the ONE Ready rule (utils/readyRule.js isReadyNow: finished, not
// dispatched), plus its own non-admin-only rows; a hand-over only an admin may accept is written "N coming".
// Display only: no store, no write, no gate.
export const machinesInReady = (machineLog) => (machineLog || []).filter((m) => m && m.status === "completed" && isReadyNow(m) && (m.currentDepartment || m.stage) === "Ready");
export function readyLoginSummary(summary, rows, readyN) {
  const list = rows || [];
  const coming = list.filter((r) => r && r.adminOnly).length;
  return { ...(summary || {}), total: (Number(readyN) || 0) + list.filter((r) => r && !r.adminOnly).length, coming };
}
// Hand-overs my departments sent on today (not pulled back).
export function sentTodayCount(handovers, depts, now = new Date()) {
  const today = localIsoDate(now);
  const mine = new Set(depts || []);
  return (handovers || []).filter((h) => h && h.sentAt && mine.has(h.fromDepartment) && h.status !== "cancelled"
    && localIsoDate(new Date(h.sentAt)) === today).length;
}

// ── 5. "Today" line (worker-ease, 2026-11-06) ─────────────────────────────
// "Today · 3 accepted · 2 sent forward · 1 late · 1 on hold" at the top of
// Machine Tracker, from data the page already has. depts = the user's
// departments (department users) or null for everything (admins).
//   accepted      hand-overs accepted today INTO the scope
//   sent forward  hand-overs sent today FROM the scope (not pulled back)
//   late          machines in the scope that are late right now (isLate),
//                 not counting ones on hold
//   on hold       machines in the scope with a manual ON HOLD
// A machine is in the scope by its OWNER department (owner 2026-12-31 10:13, rule 53, utils/ownerDept.js):
// the department of the pending hand-over it was sent to (waiting to accept), otherwise its current
// department. Before, a sent machine was also counted in the SENDER's late / on hold. A hand-over parked
// on the rack (isParked) has not reached the receiver: the current department, as before.
export function todayCounts({ handovers, machines, depts = null, now = new Date(), isLate = () => false, isParked = () => false } = {}) {
  const today = localIsoDate(now);
  const all = !Array.isArray(depts);
  const mine = new Set(all ? [] : depts);
  const inScope = (d) => all || mine.has(d);
  const isToday = (iso) => !!iso && localIsoDate(new Date(iso)) === today;
  const hs = (handovers || []).filter(Boolean);
  const accepted = hs.filter((h) => h.status === "accepted" && isToday(h.acceptedAt) && inScope(h.toDepartment)).length;
  const sent = hs.filter((h) => h.status !== "cancelled" && isToday(h.sentAt) && inScope(h.fromDepartment)).length;
  const pendingTo = new Map();
  hs.forEach((h) => { if (h.machineId != null && isSentAhead(h, isParked)) pendingTo.set(String(h.machineId), h.toDepartment); });   // rule 53: working departments only (Trial → Ready stays Trial's)
  let late = 0, held = 0;
  for (const m of machines || []) {
    if (!m || m.status === "completed" || m.stage === "BOM Issued") continue;
    const to = pendingTo.get(String(m.id));
    if (!inScope(to || m.currentDepartment || m.stage)) continue;
    if (m.holdActive) held += 1;
    else if (isLate(m)) late += 1;
  }
  return { accepted, sent, late, held };
}

// The parts in order. omit: keys already shown elsewhere in the same block
// (the "My work today" summary shows late; its footer shows sent forward).
export function todayParts(c, omit = []) {
  const skip = new Set(omit || []);
  return [
    { key: "accepted", n: c.accepted || 0, word: "accepted", tone: "ok" },
    { key: "sent", n: c.sent || 0, word: "sent forward", tone: "ok" },
    { key: "late", n: c.late || 0, word: "late", tone: "bad" },
    { key: "held", n: c.held || 0, word: "on hold", tone: "wait" },
  ].filter((p) => !skip.has(p.key));
}
export function todayText(c, omit) {
  return ["Today", ...todayParts(c, omit).map((p) => `${p.n} ${p.word}`)].join(" · ");
}
