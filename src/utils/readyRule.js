// src/utils/readyRule.js — ONE Ready rule for every screen (owner 2026-12-23 18:22, MT audit N1 / fix 6).
// "Ready" = the machine is finished (Trial Certificate accepted: status completed or stage Ready) and it is
// NOT yet dispatched. Dashboard (KPI, stage chip, line column), the bell, Reports and Machine Tracker all
// count Ready with isReadyNow, so a tap on any Ready number opens a list of the same size.
// Pure: no React, no store. Tested by tests/readyRule.test.mjs.
import { isReadyMachine } from "./readyPopup.js";

/** A machine counts as dispatched when it carries an active dispatch record (gate pass, not undone). */
export const isMachineDispatched = (m) => !!(m && m.dispatch && typeof m.dispatch === "object" && m.dispatch.gatePassNo && !m.dispatch.undoneAt);

/** Finished (Trial Certificate accepted), dispatched or not. */
export const isMachineFinished = (m) => isReadyMachine(m);

/** THE Ready rule: finished and not yet dispatched. */
export const isReadyNow = (m) => isReadyMachine(m) && !isMachineDispatched(m);

/** Ready-now machines of a list (any falsy entry is skipped). */
export const readyNowOf = (list) => (Array.isArray(list) ? list.filter((m) => m && isReadyNow(m)) : []);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/**
 * One date format for Ready everywhere: "20 Dec 2026". Accepts an ISO day ("2026-12-20"), an ISO time, a
 * "20 Dec 2026" string, a Date or a ms number. A value it cannot read comes back unchanged (never blank).
 */
export function formatReadyDate(v) {
  if (v == null || v === "") return "";
  if (typeof v === "string") {
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
    if (iso) { const mo = Number(iso[2]); if (mo >= 1 && mo <= 12) return `${Number(iso[3])} ${MONTHS[mo - 1]} ${iso[1]}`; return v; }
    if (/^\d{1,2} [A-Z][a-z]{2} \d{4}$/.test(v.trim())) return v.trim();
  }
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  // the working calendar is IST (owner rule 30), whatever the phone's time zone
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return `${parts.day} ${parts.month} ${parts.year}`;
}
