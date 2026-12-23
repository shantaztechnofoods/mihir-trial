// src/modules/machine-tracker/activeGroups.js — Active Builds grouped by department (owner 2026-12-23 18:22,
// MT audit N9 / fix 13). DISPLAY ONLY: no store, no write, no stage rule.
//   * The Active Builds list is shown under department headings in line order
//     (Assembly · Mechanical · Electrical · Trial; any other department after them, A → Z).
//   * Inside a department the cards keep the order they already had (a STABLE grouping — this is not the
//     late-first / hold-first auto-reorder the owner rejected).
//   * Department buttons ("All", "Assembly 3", …) filter the list; the default is All.
// Tested by tests/mtActiveGroups.test.mjs.
export const ACTIVE_DEPTS = ["Assembly", "Mechanical", "Electrical", "Trial"];
export const ALL_DEPTS = "all";

/** The department a machine card sits under: where the machine physically is now. */
export const activeDeptOf = (m) => String((m && (m.currentDepartment || m.stage)) || "Other");

const rank = (d) => { const i = ACTIVE_DEPTS.indexOf(d); return i >= 0 ? i : ACTIVE_DEPTS.length; };

/** Stable grouping by department in line order (the original order is kept inside each department). */
export function groupByDept(list) {
  const arr = Array.isArray(list) ? list.filter(Boolean) : [];
  return arr.map((m, i) => ({ m, i, d: activeDeptOf(m) }))
    .sort((a, b) => (rank(a.d) - rank(b.d)) || (rank(a.d) === ACTIVE_DEPTS.length ? a.d.localeCompare(b.d) : 0) || (a.i - b.i))
    .map((x) => x.m);
}

/** [{ dept, n }] for the department buttons, line order, only departments that hold a machine. */
export function deptCounts(list) {
  const counts = new Map();
  for (const m of groupByDept(list)) { const d = activeDeptOf(m); counts.set(d, (counts.get(d) || 0) + 1); }
  return [...counts.entries()].map(([dept, n]) => ({ dept, n }));
}

/** The list the page draws: grouped, then cut to one department when a department button is on. */
export function activeViewList(list, dept = ALL_DEPTS) {
  const g = groupByDept(list);
  if (!dept || dept === ALL_DEPTS) return g;
  const one = g.filter((m) => activeDeptOf(m) === dept);
  return one.length ? one : g;   // a department that emptied out falls back to All, never a blank list
}

/**
 * Insert a department heading before the first card of each department. `els` are the card elements in list
 * order (single cards keyed by machine id, joined groups carrying props.members); `list` is the drawn machine list.
 * makeHead(dept, n) returns the heading element. Pure over its inputs.
 */
export function withDeptHeadings(els, list, makeHead) {
  const arr = (Array.isArray(list) ? list : []).filter(Boolean);
  const byId = new Map(arr.map((m) => [String(m.id), activeDeptOf(m)]));
  const pos = new Map(arr.map((m, i) => [String(m.id), i]));
  const counts = new Map(deptCounts(list).map((c) => [c.dept, c.n]));
  const out = [];
  const printed = new Set();   // a department heading is drawn once only (no repeated React key)
  let last = null;
  for (const el of Array.isArray(els) ? els : []) {
    if (!el) continue;
    const members = el.props && Array.isArray(el.props.members) ? el.props.members : null;
    // A joined card sits where its FIRST member in the list sits, so it takes that member's department.
    const lead = members ? members.filter((m) => m && pos.has(String(m.id))).sort((a, b) => pos.get(String(a.id)) - pos.get(String(b.id)))[0] || members[0] : null;
    const d = lead ? activeDeptOf(lead) : byId.get(String(el.key)) || last;
    if (d && d !== last && !printed.has(d)) { out.push(makeHead(d, counts.get(d) || 0)); printed.add(d); }
    if (d) last = d;
    out.push(el);
  }
  return out;
}
