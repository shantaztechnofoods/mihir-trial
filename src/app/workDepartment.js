// src/app/workDepartment.js — owner 2027-01-01 12:15 / 12:18 / 16:30: a Department worker may belong to 2 or more
// departments (e.g. Electrical + Trial). He never works on a merged screen: the left menu lists one entry per
// department, he picks one, and every page then sees him exactly as a worker of that ONE department sees it
// today. Process and logic are unchanged: the app is handed the same user with departments = [picked one].
//
// DISPLAY / VIEW ONLY. The database still scopes him by ALL his departments (my_departments(), RLS); this
// only narrows what the screens show, never widens anything. Single-department users, heads (Production
// with several departments), admins and everyone else get the user object back untouched (same reference).
// The pick is remembered for THIS browser tab's session (sessionStorage), per user. Pure helpers, no React.
import { DEPARTMENT_SEQUENCE } from "../utils/handoverLogic.js";

/**
 * [the user every page is given, the departments he can switch between (line order)].
 * A Department worker with 2+ production departments → the same user with departments = [dept] (the picked one
 * when it is still his, else the first in line order) and his list. Anyone else → [the same object, []].
 */
export function workDeptView(user, wanted) {
  const own = user && user.role === "dept_staff" && Array.isArray(user.departments) ? user.departments : [];
  const list = DEPARTMENT_SEQUENCE.slice(1, -1).filter((d) => own.includes(d));   // Assembly … Trial (not the rack, not Ready)
  return list.length > 1 ? [{ ...user, departments: [list.includes(wanted) ? wanted : list[0]] }, list] : [user, []];
}

/**
 * This tab's remembered department for a user (key per user: another login starts fresh).
 * workDeptMemory(uid) reads (null when none / blocked storage); workDeptMemory(uid, dept) saves.
 */
export function workDeptMemory(uid, dept, s = typeof window !== "undefined" ? window.sessionStorage : null) {
  try {
    const k = `erp_work_dept:${uid}`;
    if (dept) { if (uid != null) s.setItem(k, dept); return dept; }
    return (uid != null && s.getItem(k)) || null;
  } catch { return null; }
}
