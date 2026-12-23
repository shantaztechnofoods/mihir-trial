// src/modules/machine-tracker/headWatch.js — 2026-12-23 (owner 11:26, MT audit C3): a department head picked in
// Settings → Department heads who logs in as Production Head (no department of his own) gets the same Late,
// Waiting to accept and On hold rows a department login gets, grouped per department he heads, plus a card
// for each of those machines so every row lands on a card. DISPLAY + NAVIGATION ONLY: pure, no store call,
// no write, no permission. The page passes its own rules (todayLate, machineHandover, isAwaitingRelease), so a
// machine counted here is late / overdue / held by exactly the rule its card uses.
//
// Which department a machine belongs to: the department that must act now — the receiving department while
// a hand-over waits to be accepted, otherwise the machine's current department (the lateMachines.js rule).
// A machine parked on the rack (hand-over waiting for release) is in "Assembled — send from rack" instead.

export function headWatch({ machines = [], depts = [], isLate = () => false, handoverOf = () => null, isParked = () => false } = {}) {
  const mine = new Set(Array.isArray(depts) ? depts : []);
  const out = { late: [], toAccept: [], held: [], total: 0 };
  if (!mine.size) return out;
  for (const m of Array.isArray(machines) ? machines : []) {
    if (!m || m.status === "completed" || m.stage === "BOM Issued") continue;
    const h = handoverOf(m);
    if (h && isParked(h)) continue;
    const dept = h ? h.toDepartment : (m.currentDepartment || m.stage);
    if (!mine.has(dept)) continue;
    out.total += 1;
    if (m.holdActive) { out.held.push({ m, dept, mid: m.id }); continue; }
    if (h) { out.toAccept.push({ m, dept, mid: m.id, overdue: !!isLate(m) }); continue; }
    if (isLate(m)) out.late.push({ m, dept, mid: m.id });
  }
  return out;
}

// The head's panel summary: { total, late, acceptOverdue, toAccept } (same words as a department login's).
export const headWatchSummary = (w) => ({
  total: w.total,
  late: w.late.length,
  acceptOverdue: w.toAccept.filter((x) => x.overdue).length,
  toAccept: w.toAccept.length,
});
