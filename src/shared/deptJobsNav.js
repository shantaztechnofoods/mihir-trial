// src/shared/deptJobsNav.js — "Pending jobs" in the left menu for a department worker / head on a phone
// (owner 2027-01-01 ~11:00–12:00, repeated 2027-01-02 14:42: "ज़्यादा स्क्रॉल नहीं करना पड़े ... यूजर्स के लिए क्रिटिकल नहीं करना है").
// DISPLAY + NAVIGATION ONLY: a tiny shared state between the Machine Tracker board (which knows the department's
// open job count and draws the same "Pending jobs for your department" list as a drawer) and the left menu
// (Sidebar, which shows the entry with its count badge). No data, no permission, no handler lives here.
//   count   — open jobs of the login's departments, or null when the board has not published one (the menu
//             entry is not drawn then: admins, Production Heads, laptops never get it)
//   userId  — the login the count belongs to (a different login never sees a stale entry)
//   open    — the drawer is open
// Tested by tests/deptPhoneSimple.test.mjs.
import { sameId } from "../utils/sameId.js";
let state = Object.freeze({ count: null, userId: null, open: false });
const subs = new Set();
const emit = () => { for (const fn of [...subs]) { try { fn(state); } catch { /* a listener must never break another */ } } };
const set = (patch) => {
  const next = { ...state, ...patch };
  if (Object.is(next.count, state.count) && Object.is(next.userId, state.userId) && Object.is(next.open, state.open)) return;
  state = Object.freeze(next); emit();
};

export const getDeptJobsNav = () => state;
export function subscribeDeptJobsNav(fn) { subs.add(fn); return () => { subs.delete(fn); }; }
/** The board publishes its count (phone + department login). null clears the entry. */
export function setDeptJobsCount(count, userId = null) {
  const n = Number(count);
  if (count == null || !Number.isFinite(n)) { set({ count: null, userId: null, open: false }); return; }
  set({ count: Math.max(0, Math.trunc(n)), userId: userId == null ? null : String(userId) });
}
export const openDeptJobs = () => set({ open: true });
export const closeDeptJobs = () => set({ open: false });
/** The entry shows only for the login that published the count. */
export const deptJobsEntryFor = (s, userId) => !!s && s.count != null && (s.userId == null || userId == null || sameId(userId, s.userId));
/** Badge text: "" (no badge) at 0, "99+" above 99. */
export const deptJobsBadge = (n) => { const v = Math.max(0, Math.trunc(Number(n) || 0)); return v === 0 ? "" : v > 99 ? "99+" : String(v); };
