// tests/deptPhoneSimple.test.mjs — department phone: less scroll, full information, easy (owner 2027-01-01 ~11:00–12:00,
// repeated 2027-01-02 14:42: "ज़्यादा स्क्रॉल नहीं करना पड़े ... इन्फॉर्मेशन भी आ जानी चाहिए ... यूजर्स के लिए क्रिटिकल नहीं करना है").
// Guards: the left-menu "Pending jobs" entry shows only for the login that published its count; the drawer / More row
// are display only (no handler, no store, no permission); the CSS is phone-only and scoped to the department board;
// every secondary action the More row folds is still in MachinePage; MachinePage only ADDS lines.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getDeptJobsNav, setDeptJobsCount, openDeptJobs, closeDeptJobs, subscribeDeptJobsNav, deptJobsEntryFor, deptJobsBadge } from "../src/shared/deptJobsNav.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("menu entry: drawn only after the board publishes a count, and only for that login", () => {
  setDeptJobsCount(null);
  assert.equal(deptJobsEntryFor(getDeptJobsNav(), "u1"), false, "no count → no entry (admin, Production Head, laptop)");
  setDeptJobsCount(3, "u1");
  assert.equal(deptJobsEntryFor(getDeptJobsNav(), "u1"), true);
  assert.equal(deptJobsEntryFor(getDeptJobsNav(), "u2"), false, "another login never sees a stale entry");
  setDeptJobsCount(0, "u1");
  assert.equal(deptJobsEntryFor(getDeptJobsNav(), "u1"), true, "0 jobs: the entry stays (the list says none open)");
  setDeptJobsCount("x", "u1");
  assert.equal(getDeptJobsNav().count, null, "a bad count clears the entry");
});

test("badge text: none at 0, the number, 99+", () => {
  assert.equal(deptJobsBadge(0), ""); assert.equal(deptJobsBadge(2), "2"); assert.equal(deptJobsBadge(120), "99+"); assert.equal(deptJobsBadge(-4), "");
});

test("open / close notify the drawer; unsubscribe stops it", () => {
  const seen = []; const off = subscribeDeptJobsNav((s) => seen.push(s.open));
  openDeptJobs(); openDeptJobs(); closeDeptJobs(); off(); openDeptJobs();
  assert.deepEqual(seen, [true, false], "a repeated open is one event; after unsubscribe nothing arrives");
  closeDeptJobs(); setDeptJobsCount(null);
  assert.equal(getDeptJobsNav().open, false);
});

test("display only: the store, the menu entry and the phone pieces hold no handler, store write or permission", () => {
  const src = read("src/shared/deptJobsNav.js") + read("src/app/layout/DeptJobsEntry.jsx");
  assert.doesNotMatch(src, /localStorage|supabase|canDo\(|logAudit|from "\.\.\/\.\.\/stores/);
  const dp = read("src/modules/machine-tracker/DeptPhoneMore.jsx");
  const more = dp.slice(dp.indexOf("function CardMore"), dp.indexOf("export function DeptJobsDrawer"));
  assert.doesNotMatch(more, /onClick=\{\(\) => (?!setOpen)/, "More only toggles its own open state");
});

test("CSS: phone only, department board only; every folded action stays in MachinePage", () => {
  const css = read("src/modules/machine-tracker/deptPhoneMore.css");
  const part = css.slice(css.indexOf("2027-01-02"));
  // every rule that hides or moves the Pending jobs list / compacts a card sits inside the 767px media block
  const media = part.slice(part.indexOf("@media (max-width: 767px) {"));
  for (const sel of ["[data-dpx-jobs=\"open\"]", "[data-dpx-compact]", ".wu-section-hint", "[data-mt-rack-section] [data-rack-head-note]"]) assert.ok(media.includes(sel), sel);
  assert.ok(/\.wu-staff\[data-now-step\] \[data-staff-section\]\[data-dpx-jobs=""\]/.test(part), "the list hides only on the department board");
  assert.doesNotMatch(part.slice(0, part.indexOf("@media")), /display:\s*none\s*!important/, "nothing is hidden outside the phone block");
  const page = read("src/modules/machine-tracker/MachinePage.jsx");
  for (const s of ["data-staff-issue", "data-staff-hold", "data-staff-jobs", "Report Issue", "Put on hold", "Mark jobs done", "Pending jobs for your department", "Your head sends it from the rack"]) assert.ok(page.includes(s), `still in MachinePage: ${s}`);
  assert.match(page, /<DeptJobsDrawerLazy count=\{myJobs\.length\} userId=\{currentUser\?\.id\} \/>/);
  assert.match(page, /!isProdHead && hasDepartments && <DeptJobsDrawerLazy/, "never drawn for a Production Head / admin");
});

test("menu entry sits under Machine Tracker and closes the phone drawer", () => {
  const sb = read("src/app/layout/Sidebar.jsx");
  assert.match(sb, /sameId\(item\.id, "machines"\) && <React\.Suspense fallback=\{null\}><DeptJobsEntry collapsed=\{collapsed\} onGo=\{\(\) => \{ go\("machines"\); onMobileClose\(\); \}\} \/><\/React\.Suspense>/);
});
