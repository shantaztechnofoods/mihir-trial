// src/modules/machine-tracker/myWorkToday.js — "My work today" rows for each role (2026-12-17, owner 16:34:
// "every role its own work page"). PURE + DISPLAY ONLY: no store call, no write, no permission, no stage
// rule. MachinePage hands in the lists it already shows (same filters, same department scope, same canDo
// gates); this file only counts them, groups them per department and names the card each row jumps to.
// Rendered by ./MyWorkToday.jsx. Tested by tests/myWorkToday.test.mjs and tests/e2e/mt-my-work-today.mjs.
import { DEPARTMENT_SEQUENCE } from "../../utils/handoverLogic.js";

const arr = (x) => (Array.isArray(x) ? x : []);
const esc = (v) => String(v ?? "").replace(/["\\]/g, "\\$&");
const cardIn = (section, mid) => `[data-staff-section='${section}'] [data-mt-mid="${esc(mid)}"]`;
// 2026-12-23 (MT audit C3): the head's own section (HeadWatchSection.jsx) — the cards his Late / accept / hold rows land on.
export const HEAD_SECTION = "Departments you head";

// Department order: the line order first, then anything else (Stores, …) A → Z.
export function deptOrder(depts) {
  const seq = DEPARTMENT_SEQUENCE.filter((d) => d !== "BOM Issued");
  return [...new Set(arr(depts).filter(Boolean))].sort((a, b) => {
    const ia = seq.indexOf(a), ib = seq.indexOf(b);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return String(a).localeCompare(String(b));
  });
}

// True when none of the user's departments is on the production line (Stores, Purchase, …): their
// Machine Tracker work is the parts they owe machines.
export const isOffLine = (depts) => arr(depts).length > 0 && !arr(depts).some((d) => DEPARTMENT_SEQUENCE.includes(d) && d !== "BOM Issued");

// Staff rows for ONE department (or all, dept = null). Lists:
//   toAccept   [{ mid, dept }]            "To accept" section cards
//   onRack     [{ mid, dept }]            "On the rack for you" cards
//   working    [{ mid, dept, late }]      "In your department" cards
//   checklists [{ mid, dept }]            working cards whose next step is Fill checklist
//   jobs       [{ id, dept, part }]       "Pending jobs for your department" rows
//   toRelease  [{ mid, dept }]            Production Head: "Awaiting release from rack" cards
function staffRows(L, dept, { offLine = false } = {}) {
  const pick = (list) => arr(list).filter((x) => dept == null || x.dept === dept);
  const rows = [];
  const toRelease = pick(L.toRelease);
  if (toRelease.length) rows.push({ key: "release", label: "Assembled — send from rack", n: toRelease.length, tone: "wait", target: cardIn("Awaiting release from rack", toRelease[0].mid) });
  const onRack = pick(L.onRack);
  if (onRack.length) rows.push({ key: "rack", label: "On the rack for you", n: onRack.length, tone: "wait", target: cardIn("On the rack for you", onRack[0].mid) });
  const toAccept = pick(L.toAccept);
  // 2026-12-23 (owner 11:26, MT audit C2): the accept-overdue ones are named on this chip ("+N accept overdue"), never in "late"
  const acceptOverdue = toAccept.filter((x) => x.overdue).length;
  if (toAccept.length) rows.push({ key: "accept", label: "Waiting for you to accept", n: toAccept.length, tone: acceptOverdue ? "bad" : "wait", target: cardIn("To accept", toAccept[0].mid), ...(acceptOverdue ? { overdue: acceptOverdue } : {}) });
  const working = pick(L.working);
  if (working.length) {
    const late = working.filter((w) => w.late);
    rows.push({ key: "working", label: "In your department now", n: working.length, late: late.length, tone: late.length ? "bad" : "ok",
                target: cardIn("In your department", (late[0] || working[0]).mid) });
  }
  const checks = pick(L.checklists);
  if (checks.length) rows.push({ key: "checklists", label: "Checklists to fill", n: checks.length, tone: "wait", target: cardIn("In your department", checks[0].mid) });
  // 2026-12-23 (owner 11:26, MT audit C3): a head (Settings → Department heads) without a department of his own —
  // Late / Waiting to accept / On hold for each department he heads; each lands on its card in HEAD_SECTION.
  const hLate = pick(L.headLate);
  if (hLate.length) rows.push({ key: "headLate", label: "Late", n: hLate.length, tone: "bad", target: cardIn(HEAD_SECTION, hLate[0].mid) });
  const hAcc = pick(L.headAccept);
  const hOver = hAcc.filter((x) => x.overdue);
  if (hAcc.length) rows.push({ key: "headAccept", label: "Waiting to accept", n: hAcc.length, tone: hOver.length ? "bad" : "wait", target: cardIn(HEAD_SECTION, (hOver[0] || hAcc[0]).mid), ...(hOver.length ? { overdue: hOver.length } : {}) });
  const hHeld = pick(L.headHeld);
  if (hHeld.length) rows.push({ key: "headHeld", label: "On hold", n: hHeld.length, tone: "bad", target: cardIn(HEAD_SECTION, hHeld[0].mid) });
  const jobs = pick(L.jobs);
  const parts = offLine ? jobs.filter((j) => j.part) : [];
  const other = offLine ? jobs.filter((j) => !j.part) : jobs;
  if (parts.length) rows.push({ key: "parts", label: "Parts owed to machines", n: parts.length, tone: "bad", target: `[data-staff-job="${esc(parts[0].id)}"]` });
  if (other.length) rows.push({ key: "jobs", label: "Pending jobs for your department", n: other.length, tone: "bad", target: `[data-staff-job="${esc(other[0].id)}"]` });
  return rows;
}

// Admin / Super Admin rows. Each row names the list view it opens (tab + filter) and the card to land on.
function adminRows(L) {
  const rows = [];
  const n = (x) => arr(x).length;
  // The sub-text never says "Pull back": this button only jumps to the list (the card's ↩ Pull back does the work).
  if (n(L.awaitingAccept)) rows.push({ key: "awaiting", label: "Awaiting accept", sub: L.canPullBack ? "can be pulled back" : "", n: n(L.awaitingAccept), tone: "wait", view: { tab: "transfer", filter: "pendingAccept" }, target: ".mt-list-card" });
  if (n(L.held)) rows.push({ key: "held", label: "On hold", n: n(L.held), tone: "bad", view: { tab: "production", filter: "held" }, target: ".mt-list-card" });
  // An admin looking at "my departments" counts late machines there only: the label says so (the Today line counts all).
  if (n(L.late)) rows.push({ key: "late", label: L.scopeMine ? "Late in my departments" : "Late", n: n(L.late), tone: "bad", view: { tab: "production", filter: "late" }, target: ".mt-list-card" });
  if (n(L.jobs)) rows.push({ key: "jobs", label: "Pending jobs", n: n(L.jobs), tone: "bad", view: { tab: "pending" }, target: "[data-jobs-board] [data-job-row]" });
  if (n(L.racksToFill)) rows.push({ key: "racks", label: "Racks to fill", n: n(L.racksToFill), tone: "ok", view: { tab: "production" }, target: `[data-rack-fill="${esc(L.racksToFill[0])}"]` });
  return rows;
}

// The whole panel: { groups: [{ dept, rows }], total, empty }.
//   mode "admin"    → one group, admin rows
//   mode "staff"    → one group per department when the user's work spans several departments
//   mode "prodHead" → racks to fill first (no department), then per department
export function myWorkToday(input = {}) {
  const mode = input.mode || "staff";
  let groups = [];
  if (mode === "admin") {
    groups = [{ dept: null, rows: adminRows(input) }];
  } else {
    const depts = deptOrder([...arr(input.departments),
      ...["toRelease", "onRack", "toAccept", "working", "checklists", "jobs", "headLate", "headAccept", "headHeld"].flatMap((k) => arr(input[k]).map((x) => x.dept))]);
    const offLine = isOffLine(input.departments);
    const used = depts.filter((d) => staffRows(input, d, { offLine }).length);
    if (used.length > 1) groups = used.map((d) => ({ dept: d, rows: staffRows(input, d, { offLine }) }));
    else groups = [{ dept: used.length === 1 && mode === "prodHead" ? used[0] : null, rows: staffRows(input, null, { offLine }) }];
    if (arr(input.racksToFill).length) {
      groups.unshift({ dept: null, rows: [{ key: "racks", label: "Racks to fill", n: input.racksToFill.length, tone: "ok", target: `[data-rack-fill="${esc(input.racksToFill[0])}"]` }] });
    }
  }
  groups = groups.filter((g) => g.rows.length);
  const total = groups.reduce((s, g) => s + g.rows.reduce((t, r) => t + r.n, 0), 0);
  return { groups, total, empty: groups.length === 0 };
}

// "Waiting for you to accept: 1" / "In your department now: 3, 1 late" — the row's spoken name.
export function rowAria(row, dept = null) {
  const late = `${row.late ? `, ${row.late} late` : ""}${row.overdue ? `, ${row.overdue} accept overdue` : ""}`;   // 2026-12-23 (MT audit C2)
  const sub = row.sub ? ` — ${row.sub}` : "";
  return `${dept ? `${dept}: ` : ""}${row.label}: ${row.n}${late}${sub} — go to ${row.n === 1 ? "it" : "the first one"}`;
}
