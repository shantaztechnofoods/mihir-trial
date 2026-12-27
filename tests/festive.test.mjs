// Festival decorations (owner 2026-12-10 17:46 / 17:49 IST): which layer and greeting show on which
// local date, the Settings "Off" switch, and the test date override that production ignores.
import test from "node:test";
import assert from "node:assert/strict";
import { activeFestival, pickFestival, festiveMode, overrideAllowed } from "../src/shared/festive/festivals.js";

const at = (s) => new Date(s);

test("1 Dec: Christmas layer with Merry Christmas", () => {
  const f = activeFestival(at("2026-12-01T09:00"));
  assert.equal(f.theme, "xmas"); assert.equal(f.greeting, "Merry Christmas");
});
test("31 Dec 23:00: Uttarayan kites (owner 2026-12-27 20:22), greeting Happy New Year 2027", () => {
  const f = activeFestival(at("2026-12-31T23:00"));
  assert.equal(f.theme, "kite"); assert.equal(f.greeting, "Happy New Year 2027");
});
test("31 Dec 17:00: Uttarayan is coming (New Year starts at 18:00)", () => {
  assert.equal(activeFestival(at("2026-12-31T17:00")).greeting, "Uttarayan is coming");
});
test("25 Dec 23:59: last minute of Christmas; 26 Dec 00:00: Uttarayan kites", () => {
  const x = activeFestival(at("2026-12-25T23:59"));
  assert.equal(x.theme, "xmas"); assert.equal(x.greeting, "Merry Christmas");
  const k = activeFestival(at("2026-12-26T00:00"));
  assert.equal(k.theme, "kite"); assert.equal(k.id, "uttarayan"); assert.equal(k.greeting, "Uttarayan is coming");
  assert.equal(activeFestival(at("2026-12-27T20:30")).theme, "kite");
});
test("1 Jan: Uttarayan layer, greeting Happy New Year 2027", () => {
  const f = activeFestival(at("2027-01-01T10:00"));
  assert.equal(f.theme, "kite"); assert.equal(f.greeting, "Happy New Year 2027");
});
test("14 Jan: Uttarayan highlight with Happy Uttarayan", () => {
  const f = activeFestival(at("2027-01-14T10:00"));
  assert.equal(f.theme, "kite"); assert.equal(f.greeting, "Happy Uttarayan"); assert.equal(f.highlight, true);
});
test("8 Jan: Uttarayan layer without a greeting", () => {
  const f = activeFestival(at("2027-01-08T10:00"));
  assert.equal(f.theme, "kite"); assert.equal(f.greeting, null); assert.equal(f.highlight, false);
});
test("26 Jan: Happy Republic Day", () => {
  assert.equal(activeFestival(at("2027-01-26T10:00")).greeting, "Happy Republic Day");
});
test("31 Jan 23:59 still Uttarayan; 1 Feb and 30 Nov: none", () => {
  assert.equal(activeFestival(at("2027-01-31T23:59")).theme, "kite");
  assert.equal(activeFestival(at("2027-02-01T00:00")), null);
  assert.equal(activeFestival(at("2026-11-30T23:59")), null);
});
test("Off switch hides it on every festival day", () => {
  for (const d of ["2026-12-01T09:00", "2026-12-25T10:00", "2026-12-31T23:00", "2027-01-14T10:00", "2027-01-26T10:00"]) {
    assert.equal(activeFestival(at(d), "off"), null, d);
    assert.equal(pickFestival({ now: at(d), mode: festiveMode({ festiveMode: "off" }) }), null, d);
  }
  assert.equal(festiveMode({ festiveMode: "off" }), "off");
  assert.equal(festiveMode({}), "auto");
  assert.equal(festiveMode(null), "auto");
});
test("date override works only in dev / local-mode builds, never in production", () => {
  const search = "?festive-date=2026-12-24T10:00";
  const feb = at("2027-02-10T10:00");
  assert.equal(pickFestival({ now: feb, search, env: { DEV: true } }).theme, "xmas");
  assert.equal(pickFestival({ now: feb, search, env: { VITE_USE_SUPABASE: "false" } }).theme, "xmas");
  assert.equal(pickFestival({ now: feb, search, env: { PROD: true } }), null);
  assert.equal(pickFestival({ now: feb, search, env: { VITE_USE_SUPABASE: "true" } }), null);
  assert.equal(overrideAllowed({}), false);
});
test("browser test runs (webdriver) get no layer unless they ask with the override", () => {
  const dec = at("2026-12-10T10:00");
  assert.equal(pickFestival({ now: dec, webdriver: true, env: { VITE_USE_SUPABASE: "false" } }), null);
  assert.equal(pickFestival({ now: dec, webdriver: true, env: { VITE_USE_SUPABASE: "false" }, search: "?festive-date=2027-01-14" }).greeting, "Happy Uttarayan");
  assert.equal(pickFestival({ now: dec }).theme, "xmas");
});
