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
// 2026-12-31 (owner 10:13, rule 53): every helper below takes an optional deptOf (m) => department; the page passes
// the OWNER department (utils/ownerDept.js: a machine sent and waiting to be accepted sits under the RECEIVING
// department). Without it the old activeDeptOf grouping is used.
export function groupByDept(list, deptOf = activeDeptOf) {
  const arr = Array.isArray(list) ? list.filter(Boolean) : [];
  return arr.map((m, i) => ({ m, i, d: deptOf(m) || activeDeptOf(m) }))
    .sort((a, b) => (rank(a.d) - rank(b.d)) || (rank(a.d) === ACTIVE_DEPTS.length ? a.d.localeCompare(b.d) : 0) || (a.i - b.i))
    .map((x) => x.m);
}

/** [{ dept, n }] for the department buttons, line order, only departments that hold a machine. */
export function deptCounts(list, deptOf = activeDeptOf) {
  const counts = new Map();
  for (const m of groupByDept(list, deptOf)) { const d = deptOf(m) || activeDeptOf(m); counts.set(d, (counts.get(d) || 0) + 1); }
  return [...counts.entries()].map(([dept, n]) => ({ dept, n }));
}

/** The list the page draws: grouped, then cut to one department when a department button is on. */
export function activeViewList(list, dept = ALL_DEPTS, deptOf = activeDeptOf) {
  const g = groupByDept(list, deptOf);
  if (!dept || dept === ALL_DEPTS) return g;
  const one = g.filter((m) => (deptOf(m) || activeDeptOf(m)) === dept);
  return one.length ? one : g;   // a department that emptied out falls back to All, never a blank list
}

/**
 * Insert a department heading before the first card of each department. `els` are the card elements in list
 * order (single cards keyed by machine id, joined groups carrying props.members); `list` is the drawn machine list.
 * makeHead(dept, n) returns the heading element. Pure over its inputs.
 */
export function withDeptHeadings(els, list, makeHead, deptOf = activeDeptOf) {
  const dOf = (m) => deptOf(m) || activeDeptOf(m);
  const arr = (Array.isArray(list) ? list : []).filter(Boolean);
  const byId = new Map(arr.map((m) => [String(m.id), dOf(m)]));
  const pos = new Map(arr.map((m, i) => [String(m.id), i]));
  const counts = new Map(deptCounts(list, deptOf).map((c) => [c.dept, c.n]));
  const out = [];
  const printed = new Set();   // a department heading is drawn once only (no repeated React key)
  let last = null;
  for (const el of Array.isArray(els) ? els : []) {
    if (!el) continue;
    const members = el.props && Array.isArray(el.props.members) ? el.props.members : null;
    // A joined card sits where its FIRST member in the list sits, so it takes that member's department.
    const lead = members ? members.filter((m) => m && pos.has(String(m.id))).sort((a, b) => pos.get(String(a.id)) - pos.get(String(b.id)))[0] || members[0] : null;
    const d = lead ? dOf(lead) : byId.get(String(el.key)) || last;
    if (d && d !== last && !printed.has(d)) { out.push(makeHead(d, counts.get(d) || 0)); printed.add(d); }
    if (d) last = d;
    out.push(el);
  }
  return out;
}

/**
 * 2026-12-24 (owner 10:07, leftover E / MT audit N4): what is INSIDE the Active Builds number, so the tiles add up:
 * "12 = 9 working · 2 to accept · 1 on hold · 0 waiting release". Each machine is counted once, in this order:
 * on hold (manual or accept overdue) → waiting release (assembled on the rack) → to accept → working (the rest).
 * The predicates are the SAME lists the On HOLD / Waiting release / Pending Acceptance tiles count. Display only.
 */
export function activeBreakdown(active, { held = () => false, release = () => false, accept = () => false } = {}) {
  const list = Array.isArray(active) ? active.filter(Boolean) : [];
  const n = { working: 0, accept: 0, hold: 0, release: 0 };
  for (const m of list) {
    if (held(m)) n.hold += 1;
    else if (release(m)) n.release += 1;
    else if (accept(m)) n.accept += 1;
    else n.working += 1;
  }
  return { total: list.length, ...n,
    text: `${list.length} = ${n.working} working · ${n.accept} to accept · ${n.hold} on hold · ${n.release} waiting release` };
}
