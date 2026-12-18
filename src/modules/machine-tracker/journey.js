// src/modules/machine-tracker/journey.js — "machine journey" (owner 2026-12-18 11:13, item 1).
// Pure: how long a machine spent in each department, read ONLY from recorded data:
//   * hand-overs (handover_events): sentAt = the sending department finished, acceptedAt = the
//     receiving department took it in; actualDurationMinutes = the working time the sender's
//     timer recorded at Finish & Transfer;
//   * machine.departmentEnteredAt = when the department holding it now took it in.
// machine.history dates are day-only text ("18 Dec 2026"), so they never give a duration here.
// Unknown data gives NO segment: nothing is ever guessed. Display only — no store, no rule.
import { computeElapsedMinutes } from "../../utils/handoverLogic.js";
import { STAGE_COLORS } from "../../shared/machineStages.js";

const ms = (v) => { if (v == null || v === "") return null; const t = typeof v === "number" ? v : Date.parse(v); return Number.isFinite(t) ? t : null; };
const idEq = (a, b) => a != null && b != null && String(a) === String(b);
const deptName = (d) => (d === "BOM Issued" ? "Rack" : String(d || ""));
const recorded = (v) => (v == null || v === "" ? null : (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : null));

/**
 * One row per department stay, in order.
 * @returns {Array<{ dept, enteredAt, leftAt, minutes, ongoing, inHandover, outHandover }>}
 *   enteredAt / leftAt: ms or null (unknown); minutes: working minutes or null (unknown).
 *   Ready is the end of the line and never gets a duration.
 */
export function machineJourney({ machine, handovers = [], nowMs = Date.now(), calendar } = {}) {
  if (!machine) return [];
  const elapsed = (a, b) => (calendar ? computeElapsedMinutes(a, b, calendar) : computeElapsedMinutes(a, b));
  const hs = (Array.isArray(handovers) ? handovers : [])
    .filter((h) => h && idEq(h.machineId, machine.id) && h.status !== "cancelled" && ms(h.sentAt) != null)
    .slice().sort((a, b) => ms(a.sentAt) - ms(b.sentAt));
  const rows = [];
  const pushStay = (dept, enteredAt, inHo, fromIdx) => {
    // the stay ends at the next hand-over this department sends after it came in
    const outIdx = hs.findIndex((h, i) => i >= fromIdx && deptName(h.fromDepartment) === dept && (enteredAt == null || ms(h.sentAt) >= enteredAt));
    const out = outIdx >= 0 ? hs[outIdx] : null;
    const leftAt = out ? ms(out.sentAt) : null;
    let minutes = null;
    if (out) minutes = recorded(out.actualDurationMinutes);
    if (out && minutes == null && enteredAt != null && leftAt != null) minutes = elapsed(enteredAt, leftAt);
    rows.push({ dept, enteredAt, leftAt, minutes, ongoing: false, inHandover: inHo, outHandover: out, outIdx });
  };
  // 1. the first department: the sender of the first hand-over, came in at an unknown time
  if (hs.length && deptName(hs[0].fromDepartment)) pushStay(deptName(hs[0].fromDepartment), null, null, 0);
  // 2. every accepted hand-over starts a stay in its receiving department
  hs.forEach((h, i) => {
    if (h.status !== "accepted" || ms(h.acceptedAt) == null) return;
    const dept = deptName(h.toDepartment);
    if (!dept || dept === "Ready") { rows.push({ dept: "Ready", enteredAt: ms(h.acceptedAt), leftAt: null, minutes: null, ongoing: false, inHandover: h, outHandover: null }); return; }
    pushStay(dept, ms(h.acceptedAt), h, i + 1);
  });
  // 3. the department holding it now: departmentEnteredAt is the exact entry time
  const done = machine.status === "completed" || machine.stage === "Ready";
  const here = deptName(machine.currentDepartment || machine.stage);
  const hereAt = ms(machine.departmentEnteredAt);
  if (!done && here && here !== "Rack" && hereAt != null) {
    const last = rows[rows.length - 1];
    // the last stay is the current one when it is in this department and was not handed on
    // (or only sent and still waiting for accept)
    const isCurrent = last && last.dept === here && (!last.outHandover || last.outHandover.status === "pending");
    const cur = isCurrent ? last : { dept: here, enteredAt: hereAt, leftAt: null, minutes: null, ongoing: false, inHandover: null, outHandover: null };
    if (!isCurrent) rows.push(cur);
    cur.enteredAt = hereAt;
    const out = cur.outHandover && cur.outHandover.status === "pending" ? cur.outHandover : null;
    cur.ongoing = !out;
    cur.leftAt = out ? ms(out.sentAt) : null;
    cur.minutes = out ? recorded(out.actualDurationMinutes) : null;
    if (cur.minutes == null) cur.minutes = elapsed(hereAt, cur.leftAt != null ? cur.leftAt : nowMs);
  }
  return rows.map(({ outIdx, ...r }) => r);
}

/** Segments for the card bar: only stays with a known duration, Ready excluded. */
export function journeySegments(rows) {
  return (rows || []).filter((r) => r && r.dept && r.dept !== "Ready" && Number.isFinite(r.minutes) && r.minutes > 0);
}

const IST_FMT = (() => {
  try { return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }); } catch { return null; }
})();
/** Exact date and time in IST, whatever the phone's time zone (owner rule 30). Unknown → "—". */
export function fmtIst(v) {
  const t = ms(v);
  if (t == null) return "—";
  return IST_FMT ? `${IST_FMT.format(new Date(t))} IST` : new Date(t).toISOString();
}

/** The department colour for a bar segment (Rack = the BOM Issued blue). */
export const journeyColor = (dept) => STAGE_COLORS[dept === "Rack" ? "BOM Issued" : dept] || "#64748b";
