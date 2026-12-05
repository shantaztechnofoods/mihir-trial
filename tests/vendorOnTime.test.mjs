process.env.TZ = "Asia/Kolkata";
import test from "node:test";
import assert from "node:assert/strict";
import { vendorOnTime, starsForPct, toIstIsoDate } from "../src/utils/vendorOnTime.js";

const po = (o) => ({ vendor: "Acme", status: "received", ...o });

test("null when no countable PO", () => {
  assert.equal(vendorOnTime("Acme", []), null);
  assert.equal(vendorOnTime("Acme", [po({ eta: "", receivedDate: "2026-11-20" })]), null);
  assert.equal(vendorOnTime("Acme", [po({ eta: "2026-11-20", receivedDate: null })]), null);
  assert.equal(vendorOnTime("Acme", [po({ status: "ordered", eta: "2026-11-20", receivedDate: "2026-11-19" })]), null);
  assert.equal(vendorOnTime("Other", [po({ eta: "2026-11-20", receivedDate: "2026-11-19" })]), null);
  assert.equal(vendorOnTime("Acme", null), null);
});

test("same day and earlier are on time, later is late", () => {
  const r = vendorOnTime("Acme", [
    po({ eta: "2026-11-20", receivedDate: "2026-11-20" }),
    po({ eta: "2026-11-20", receivedDate: "2026-11-18" }),
    po({ eta: "2026-11-20", receivedDate: "2026-11-21" }),
    po({ eta: "", receivedDate: "2026-11-21" }), // not counted
  ]);
  assert.deepEqual(r, { counted: 3, onTime: 2, pct: 67, stars: 2 });
});

test("mixed date formats compared by IST date", () => {
  const r = vendorOnTime("Acme", [
    po({ eta: "20 Nov 2026", receivedDate: "2026-11-20" }),
    // 19:00 UTC on the 19th is 00:30 IST on the 20th — still on time for eta 20th
    po({ eta: "2026-11-20", receivedDate: "2026-11-19T19:00:00Z" }),
    // 19:00 UTC on the 20th is the 21st in IST — late
    po({ eta: "2026-11-20", receivedDate: "2026-11-20T19:00:00Z" }),
  ]);
  assert.deepEqual(r, { counted: 3, onTime: 2, pct: 67, stars: 2 });
  assert.equal(toIstIsoDate("5 Sept 2026"), "2026-09-05");
  assert.equal(toIstIsoDate("garbage"), null);
});

test("star bands", () => {
  assert.equal(starsForPct(100), 5);
  assert.equal(starsForPct(95), 5);
  assert.equal(starsForPct(94.9), 4);
  assert.equal(starsForPct(85), 4);
  assert.equal(starsForPct(84.9), 3);
  assert.equal(starsForPct(70), 3);
  assert.equal(starsForPct(69.9), 2);
  assert.equal(starsForPct(50), 2);
  assert.equal(starsForPct(49.9), 1);
  assert.equal(starsForPct(0), 1);
});

test("8 of 10 on time = 80%, 3 stars", () => {
  const list = [];
  for (let i = 0; i < 10; i++) list.push(po({ eta: "2026-11-20", receivedDate: i < 8 ? "2026-11-19" : "2026-11-22" }));
  assert.deepEqual(vendorOnTime("Acme", list), { counted: 10, onTime: 8, pct: 80, stars: 3 });
});
