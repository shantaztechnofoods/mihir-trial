// Item Master dates show the IST calendar day whatever the device time zone.
// Each case runs in a child Node with TZ=America/New_York (UTC-5) so the
// device zone really differs from IST (UTC+5:30).
//   node --test tests/itemDatesIst.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const ROOT = new URL("../", import.meta.url);
function inZone(tz, expr) {
  const code = `
    const d = await import(${JSON.stringify(new URL("src/modules/item-master/itemDates.js", ROOT).href)});
    const l = await import(${JSON.stringify(new URL("src/stores/localDate.js", ROOT).href)});
    process.stdout.write(JSON.stringify(${expr}));`;
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", code], { env: { ...process.env, TZ: tz }, encoding: "utf8" });
  return JSON.parse(out);
}

test("child really runs in America/New_York", () => {
  assert.equal(inZone("America/New_York", "new Date('2026-12-06T12:00:00Z').getTimezoneOffset()"), 300);
});

test("displayItemDate — timestamps show the IST day in New York", () => {
  // 20:00 UTC on 30 Nov = 01:30 IST on 1 Dec (New York still says 30 Nov).
  assert.equal(inZone("America/New_York", "d.displayItemDate('2026-11-30T20:00:00Z')"), "01 Dec 2026");
  assert.equal(inZone("America/New_York", "d.displayItemDate('2026-12-06T03:00:00+00:00')"), "06 Dec 2026");
});

test("displayItemDate — plain days and display strings never shift", () => {
  for (const tz of ["America/New_York", "Asia/Kolkata", "UTC", "Pacific/Kiritimati"]) {
    assert.equal(inZone(tz, "d.displayItemDate('2026-12-06')"), "06 Dec 2026", tz);
    assert.equal(inZone(tz, "d.displayItemDate('06 Dec 2026')"), "06 Dec 2026", tz);
    assert.equal(inZone(tz, "d.displayItemDate('5 Sept 2026')"), "05 Sep 2026", tz);
  }
  assert.equal(inZone("America/New_York", "d.displayItemDate('garbage')"), "garbage");
});

test("monthKeyOf — IST month for timestamps, written month for days (New York)", () => {
  assert.equal(inZone("America/New_York", "d.monthKeyOf('2026-11-30T20:00:00Z')"), "Dec-2026");
  assert.equal(inZone("America/New_York", "d.monthKeyOf('2026-12-01')"), "Dec-2026");
  assert.equal(inZone("America/New_York", "d.monthKeyOf('01 Dec 2026')"), "Dec-2026");
});

test("localDate formatters", () => {
  assert.equal(inZone("America/New_York", "l.isoDayToDisplay('2026-12-06')"), "06 Dec 2026");
  assert.equal(inZone("America/New_York", "l.isoDayToDisplay('2026-13-01')"), null);
  assert.equal(inZone("America/New_York", "l.isoDayMonthKey('2026-01-31')"), "Jan-2026");
  assert.equal(inZone("America/New_York", "l.istDisplayDate(Date.parse('2026-11-30T20:00:00Z'))"), "01 Dec 2026");
});

test("itemDates.js reads no raw getDay/getDate (guard 6) and has no allowlist", () => {
  const s = readFileSync(new URL("src/modules/item-master/itemDates.js", ROOT), "utf8");
  assert.doesNotMatch(s, /\.getDay\(|\.getDate\(|\.getUTCDate\(|\.getUTCDay\(/);
  assert.match(s, /from "\.\.\/\.\.\/stores\/localDate\.js"/);
});
