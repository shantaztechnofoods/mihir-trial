// Bug hunt 2026-12-15: a plain "2026-12-05" day (Supabase date column) must never shift a day,
// whatever the device time zone. new Date("2026-12-05") is UTC midnight, so on a device west of
// UTC (New York) History's From=To filter dropped the row and Inward by Month put a
// "2026-12-01" entry under November.
// Each case runs in a child Node with its own TZ, so the device zone really differs from IST.
//   node --test tests/historyPlainDayTz.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const ROOT = new URL("../", import.meta.url);
const ZONES = ["America/New_York", "Asia/Kolkata", "UTC", "Pacific/Kiritimati", "America/Los_Angeles"];

function inZone(tz, expr) {
  const code = `
    const h = await import(${JSON.stringify(new URL("src/modules/reports/historyDate.js", ROOT).href)});
    const r = await import(${JSON.stringify(new URL("src/modules/reports/reportNumbers.js", ROOT).href)});
    process.stdout.write(JSON.stringify(${expr}));`;
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", code], { env: { ...process.env, TZ: tz }, encoding: "utf8" });
  return JSON.parse(out);
}

test("child really runs in America/New_York", () => {
  assert.equal(inZone("America/New_York", "new Date('2026-12-06T12:00:00Z').getTimezoneOffset()"), 300);
});

test("matchDateRange — a plain yyyy-mm-dd day matches its own day in every zone", () => {
  for (const tz of ZONES) {
    assert.equal(inZone(tz, "h.matchDateRange('2026-12-05', '2026-12-05', '2026-12-05')"), true, tz);
    assert.equal(inZone(tz, "h.matchDateRange('2026-12-05', '2026-12-06', '')"), false, tz);
    assert.equal(inZone(tz, "h.matchDateRange('2026-12-05', '', '2026-12-04')"), false, tz);
    // Month / year edges.
    assert.equal(inZone(tz, "h.matchDateRange('2026-01-01', '2026-01-01', '2026-01-01')"), true, tz);
    assert.equal(inZone(tz, "h.matchDateRange('2026-12-31', '2026-12-31', '')"), true, tz);
  }
});

test("matchDateRange — display strings unchanged; posInDateRange / auditInDateRange use the same rule", () => {
  for (const tz of ZONES) {
    assert.equal(inZone(tz, "h.matchDateRange('5 Dec 2026', '2026-12-05', '2026-12-05')"), true, tz);
    assert.equal(inZone(tz, "h.posInDateRange([{ date: '2026-12-05' }, null, { date: '2026-12-04' }], '2026-12-05', '2026-12-05').length"), 1, tz);
    assert.equal(inZone(tz, "h.auditInDateRange([{ date: '2026-12-05' }], '2026-12-05', '2026-12-05').length"), 1, tz);
  }
});

test("matchDateRange — bad input still rejected when a filter is set", () => {
  assert.equal(inZone("America/New_York", "h.matchDateRange('2026-13-45', '2026-12-05', '')"), false);
  assert.equal(inZone("America/New_York", "h.matchDateRange(null, '2026-12-05', '')"), false);
  assert.equal(inZone("America/New_York", "h.matchDateRange(undefined, '', '')"), true);
});

test("inwardEntriesByMonth — a plain 1st-of-month day stays in its own month in every zone", () => {
  for (const tz of ZONES) {
    const rows = inZone(tz, "r.inwardEntriesByMonth([{ date: '2026-12-01', qty: 2, unit: 'Nos' }, { date: '2026-11-30', qty: 0.1, unit: 'Nos' }, { date: '2026-11-30', qty: 0.2, unit: 'Nos' }])");
    assert.deepEqual(rows.map((x) => x.entries), [2, 1], tz);
    assert.equal(rows[1].units.Nos, 2, tz);
    assert.match(rows[1].month, /^Dec/, tz);
    assert.match(rows[0].month, /^Nov/, tz);
  }
});
