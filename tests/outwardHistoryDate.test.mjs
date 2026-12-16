// 2026-12-15 — fix/outward-history-date (display only). The Outward History "Date"
// column and the Pending Stock group header ("Issued …") printed the stored date raw:
// rows read back from the database showed ISO "2026-12-15", rows added on this device
// showed "15 Dec 2026" — two formats in one list (the Inward Log was fixed for the
// same thing on 2026-12-06). Fails on origin/main 1bd136b (no shared/displayDay.js;
// the cells print {entry.date} / {group.date}).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fmtDate } from "../src/shared/format.js";
import { displayDay } from "../src/shared/displayDay.js";
const outwardDisplayDate = (e) => displayDay(e && e.date);

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("a database row (ISO day) and a screen row show the same date format", () => {
  const screenRow = { date: fmtDate(new Date(2026, 11, 15)) };
  const dbRow = { date: "2026-12-15" };
  assert.equal(outwardDisplayDate(dbRow), screenRow.date);
  assert.equal(outwardDisplayDate(screenRow), screenRow.date, "a display string is left as it is");
  assert.notEqual(outwardDisplayDate(dbRow), "2026-12-15");
});

test("a full timestamp shows its IST calendar day", () => {
  // 20:00 UTC on 14 Dec = 01:30 IST on 15 Dec
  assert.equal(outwardDisplayDate({ date: "2026-12-14T20:00:00Z" }), fmtDate(new Date(2026, 11, 15)));
});

test("missing or odd dates never crash and never print undefined", () => {
  assert.equal(outwardDisplayDate(null), "");
  assert.equal(outwardDisplayDate({}), "");
  assert.equal(outwardDisplayDate({ date: "" }), "");
  assert.equal(outwardDisplayDate({ date: "2026-02-31" }), "2026-02-31");
  assert.equal(outwardDisplayDate({ date: "soon" }), "soon");
});

test("the Outward History Date cell uses displayDay, not the raw entry.date", () => {
  const src = read("src/modules/outward/OutwardPage.jsx");
  assert.match(src, /import \{ displayDay \} from "\.\.\/\.\.\/shared\/displayDay\.js";/);
  assert.match(src, /<td className="px-4 py-2 text-\[10px\] text-slate-500 font-mono">\{displayDay\(entry\.date\)\}<\/td>/);
  assert.doesNotMatch(src, /font-mono">\{entry\.date\}<\/td>/);
});

test("the Pending Stock group header shows the issue day through displayDay", () => {
  const src = read("src/modules/pending-stock/PendingPage.jsx");
  assert.match(src, /import \{ displayDay \} from "\.\.\/\.\.\/shared\/displayDay\.js";/);
  assert.match(src, /Issued \{displayDay\(group\.date\)\} · /);
  assert.doesNotMatch(src, /Issued \{group\.date\}/);
});

// 2026-12-16 — the Outward page never dispatches machines; it issues material (by BOM or by
// hand). Its subtitle said "BOM dispatch & material issue". Fails on origin/main 52840d9.
test("the Outward page subtitle says BOM issue, not dispatch", () => {
  const src = read("src/modules/outward/OutwardPage.jsx");
  assert.match(src, /<Topbar title="Outward" subtitle="BOM issue & material issue" \/>/);
  assert.doesNotMatch(src, /BOM dispatch/);
});
