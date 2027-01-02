// src/modules/machine-tracker/mwtBuild.js — feeds "My work today" (2026-12-17, owner 16:34) from the lists
// MachinePage already computes. DISPLAY + NAVIGATION ONLY: no store call, no write. Each list is the SAME
// one the page shows with the SAME department scope and canDo gates (named per line below), so a count is
// never of something the user cannot see on this page. Kept out of MachinePage.jsx (chaukidar 16 size cap).
// calledJobsFor comes in from the page (pending-jobs/index.js, the module's one door), so this stays testable in node.
import { sameId } from "../../utils/sameId.js";
import { canAcceptIntoReady } from "../../utils/handoverLogic.js";
import { bomFillCheck } from "../../utils/rackSlots.js";
import { pendingItemIsPart } from "../../stores/pendingItemsStore.js";
import { myWorkToday } from "./myWorkToday.js";
import { jumpTo } from "./mtJump.js";
import { lateMachines, lateIdSet } from "./lateMachines.js";
import { PH_TOP_RACK_SEND, phRackTarget } from "./prodHeadTidy.js";   // 2027-01-02 (owner 13:32)

// The admin's On hold / Late lists (also the list filters "held" / "late"): the card's ON HOLD badge, and the
// Today line's late rule (accept overdue, or over the department target) for machines not on hold.
export const heldList = (started) => (started || []).filter((m) => m.status !== "completed" && m.holdActive);
// 2026-12-18 (owner 11:04): the ONE late list — lateList is lateMachines() (same rule: not finished, not ON HOLD, isLate).
export const lateList = (started, isLate) => lateMachines({ machines: started, isLate });
// 2026-12-21 (owner 17:53, sweep fix 1): the page passes its ONE late list (lateNow: same machines, same department
// scope as the "late" chip), so the chip, the "late" list filter and this row can never disagree.

// The rack face's ENABLED "Fill Rack" buttons: empty slot, BOM fillable, outward BOM permission, handler
// present, and the rack is on this user's page (admin Production tab; Production Head / Assembly floor).
export function racksToFillOf(c) {
  const rackShown = c.staffMode ? (c.isProdHead || c.isAssemblyFloor) : true;
  if (!rackShown || !c.canDo("outward", "bom") || !c.onFillRack) return [];
  return (c.physicalFamilies || []).flatMap((f) => [0, 1].flatMap((i) => f.columns[0].map((rack) => ({ rack, sl: rack.slots[i] }))))
    .filter(({ sl }) => sl && sl.status === "empty")
    .filter(({ rack }) => { const k = bomFillCheck(rack.bom.primary, c.bomDefs, (code) => c.itemByCode[code]); return !!k && k.fillable; })
    .map(({ sl }) => sl.id);
}

export function buildMyWorkToday(c) {
  const racksToFill = racksToFillOf(c);
  if (!c.staffMode) {   // admin tracker: the Transfer & Accept / list filters / Pending Jobs tab lists
    return myWorkToday({ mode: "admin", awaitingAccept: c.pendingAccept, held: heldList(c.started), late: Array.isArray(c.lateNow) ? c.lateNow : lateList(c.started, c.todayLate), jobs: c.openJobsScoped,
                         racksToFill, canPullBack: c.isAdminUser && !!c.onPullBackHandover, scopeMine: !!c.scopeMine });
  }
  if (!c.isProdHead && !c.hasDepartments && !c.isDeptHead) return null;   // "No department assigned yet" already says it
  const mOf = (h) => (c.machineLog || []).find((x) => sameId(x.id, h.machineId)) || null;
  const mid = (h) => { const m = mOf(h); return m ? m.id : h.machineId; };
  // "Pending jobs for your department" (shown unless a Production Head heads no department)
  const jobs = (!c.isProdHead || c.isDeptHead)
    ? c.calledJobsFor({ items: c.pendingHandoverItems, user: c.currentUser, departments: [...c.myDepartments, ...c.headDepartments] })
        .map((p) => ({ id: p.id, dept: p.assignedDepartment, part: pendingItemIsPart(p) }))
    : [];
  if (c.isProdHead) {   // "Awaiting release from rack" (+ its Send button needs the release permission)
    const toRelease = (c.startedAll || []).filter((m) => { const h = c.machineHandover(m); return !!(h && c.isAwaitingRelease(h)); })
      .map((m) => ({ mid: m.id, dept: c.machineHandover(m).toDepartment, target: PH_TOP_RACK_SEND ? null : phRackTarget(m) }));   // 2027-01-02 (owner 13:32): lands on the rack crate
    return myWorkToday({ mode: "prodHead", departments: c.headDepartments, toRelease: c.canReleaseFromRack && c.onReleaseHandover ? toRelease : [], jobs, racksToFill });
  }
  const mine = (h) => c.myDepartments.includes(h.toDepartment);
  const adminOnly = (h) => h.toDepartment === "Ready" && !canAcceptIntoReady(c.canDo);   // owner rule 15: Accept into Ready is admin-only
  return myWorkToday({ mode: "staff", departments: c.myDepartments, racksToFill, jobs,
    // 2026-12-23 (owner 18:22, MT audit fix 5): a hand-over this login may not accept (Accept into Ready is admin-only,
    // owner rule 15) is not "Waiting for you to accept": it shows as the grey "Waiting for admin to accept" row.
    toAccept: (c.askableHandovers || []).filter(mine).filter((h) => !adminOnly(h)).map((h) => ({ mid: mid(h), dept: h.toDepartment })),
    adminAccept: (c.askableHandovers || []).filter(mine).filter(adminOnly).map((h) => ({ mid: mid(h), dept: h.toDepartment })),                                   // "To accept"
    onRack: (c.handovers || []).filter((h) => h.status === "pending" && c.isAwaitingRelease(h) && mine(h)).map((h) => ({ mid: mid(h), dept: h.toDepartment })),   // "On the rack for you"
    working: (() => { const lateIds = lateIdSet(lateMachines({ machines: c.myWorking, isLate: (m) => { const t = c.deptTimerOf(m).t; return !!(t && t.isOverrun); } }));   // 2026-12-18 (owner 11:04): the one late list (ON HOLD is not late); no hand-over here, so = todayLate
      return (c.myWorking || []).map((m) => ({ mid: m.id, dept: m.currentDepartment || m.stage, late: lateIds.has(String(m.id)) })); })(),   // "In your department"
    checklists: (c.myWorking || []).filter((m) => { const s = c.stepForWorking(m); return !m.holdActive && s && s.kind === "checklist"; })
      .map((m) => ({ mid: m.id, dept: m.currentDepartment || m.stage })),
  });
}

// A row tap: an admin row first opens its list (same tab / filter state as the tiles and Today chips), then
// the page scrolls the exact card under the header. The list renders a beat later: try a few frames.
export const goMyWorkRow = ({ setSearchQ, setMtTab, setFilter }) => (row) => {
  if (row.view) { setSearchQ(""); setMtTab(row.view.tab); if (row.view.filter) setFilter(row.view.filter); }
  const tryJump = (left) => setTimeout(() => { if (!jumpTo(row.target)) { if (left > 0) tryJump(left - 1); } else settleCheck(); }, left === 5 ? 60 : 200);
  // The page can still shift once the new list has drawn (the rack leaves with the Production tab, cards
  // draw in slices): if the card is not under the header when the scroll has finished, go to it again.
  const settleCheck = () => setTimeout(() => {
    try {
      const el = [...document.querySelectorAll(row.target)].find((e) => e.getBoundingClientRect().height > 0);
      const head = [...document.querySelectorAll(".page-header")].map((h) => h.getBoundingClientRect()).find((r) => r.height > 0);
      const top = el ? el.getBoundingClientRect().top : null;
      if (top != null && (top < (head ? head.bottom : 0) - 2 || top > window.innerHeight - 60)) jumpTo(row.target);
    } catch { /* scrolling is a nicety only */ }
  }, 700);
  tryJump(5);
};
