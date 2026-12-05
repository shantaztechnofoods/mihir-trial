// tests/idleStock.test.mjs — Item Master idle stock (show-only, owner 5 Dec 2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { IDLE_DAYS, toDayKey, lastMovementByCode, idleStatus, idleRate, idleSummary } from "../src/utils/idleStock.js";

const TODAY = "2026-12-05";

test("threshold is 90 days", () => assert.equal(IDLE_DAYS, 90));

test("toDayKey reads ISO dates, timestamps, display dates and Date objects", () => {
  assert.equal(toDayKey("2026-09-06"), "2026-09-06");
  assert.equal(toDayKey("2026-09-06T23:10:00+05:30"), "2026-09-06");
  assert.equal(toDayKey("6 Sept 2026"), "2026-09-06");
  assert.equal(toDayKey(new Date(2026, 8, 6)), "2026-09-06");
  assert.equal(toDayKey(""), null);
  assert.equal(toDayKey("not a date"), null);
});

test("idle at exactly 90 days with stock; not at 89 days", () => {
  assert.deepEqual(idleStatus({ stock: 5 }, "2026-09-06", TODAY), { idle: true, days: 90 });
  assert.deepEqual(idleStatus({ stock: 5 }, "2026-09-07", TODAY), { idle: false, days: 89 });
});

test("zero stock is never idle", () => {
  assert.equal(idleStatus({ stock: 0 }, "2025-01-01", TODAY).idle, false);
});

test("never moved: counts from the created date; unknown dates are never idle", () => {
  assert.deepEqual(idleStatus({ stock: 3, createdAt: "2026-06-01T10:00:00Z" }, null, TODAY), { idle: true, days: 187 });
  assert.equal(idleStatus({ stock: 3, createdAt: "2026-11-30" }, undefined, TODAY).idle, false);
  assert.deepEqual(idleStatus({ stock: 3 }, null, TODAY), { idle: false, days: null });
});

test("a movement newer than the created date wins", () => {
  assert.equal(idleStatus({ stock: 3, createdAt: "2025-01-01" }, "2026-12-01", TODAY).idle, false);
});

test("lastMovementByCode takes the latest of inward rows and outward issue lines", () => {
  const inward = [{ code: "A", date: "2026-08-01" }, { code: "A", date: "2026-10-01" }, { code: "B", date: "1 Jul 2026" }];
  const outward = [{ date: "2026-11-15", items: [{ code: "A" }, { code: "C" }] }, { date: "2026-02-01", items: [{ code: "B" }] }, { date: "2026-03-01" }];
  const m = lastMovementByCode(inward, outward);
  assert.equal(m.get("A"), "2026-11-15");
  assert.equal(m.get("B"), "2026-07-01");
  assert.equal(m.get("C"), "2026-11-15");
  assert.equal(m.get("Z"), undefined);
  assert.equal(lastMovementByCode(null, undefined).size, 0);
});

test("value uses last purchase rate, else default rate; null when no rate is known", () => {
  assert.equal(idleRate({ lastPurchaseRate: 12, defaultPurchaseRate: 9 }), 12);
  assert.equal(idleRate({ lastPurchaseRate: 0, defaultPurchaseRate: 9 }), 9);
  assert.equal(idleRate({}), null);
  assert.deepEqual(idleSummary([{ stock: 2, lastPurchaseRate: 10 }, { stock: 4, defaultPurchaseRate: 2.5 }, { stock: 7 }]), { count: 3, value: 30 });
  assert.deepEqual(idleSummary([{ stock: 7 }]), { count: 1, value: null });
  assert.deepEqual(idleSummary([]), { count: 0, value: null });
});
