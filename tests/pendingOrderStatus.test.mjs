// Pending Stock order-status chip (owner, 5 Dec 2026: show only, never block).
process.env.TZ = "Asia/Kolkata";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const { pendingOrderStatus, pendingOrderLabel, etaToIso } = await import("../src/utils/pendingOrderStatus.js");

const TODAY = "2026-12-05";
const po = (id, status, codes, extra = {}) => ({ id, status, date: "1 Dec 2026", lineItems: codes.map((code) => ({ code, qty: 1 })), ...extra });

test("no PO with the code → not ordered", () => {
  assert.deepEqual(pendingOrderStatus("A1", [po("PO-1", "ordered", ["B2"])], TODAY), { state: "not_ordered" });
  assert.deepEqual(pendingOrderStatus("A1", undefined, TODAY), { state: "not_ordered" });
  assert.deepEqual(pendingOrderStatus("", [po("PO-1", "ordered", [""])], TODAY), { state: "not_ordered" });
});

test("received, rejected and cancelled POs never count", () => {
  const list = ["received", "rejected", "cancelled"].map((s, i) => po(`PO-${i}`, s, ["A1"], { eta: "1 Jan 2027" }));
  assert.deepEqual(pendingOrderStatus("A1", list, TODAY), { state: "not_ordered" });
});

test("open PO with a future eta → ordered with its eta", () => {
  for (const s of ["pending", "review", "approved", "ordered", "overdue"]) {
    assert.deepEqual(pendingOrderStatus("A1", [po("PO-7", s, ["A1"], { eta: "12 Dec 2026" })], TODAY), { state: "ordered", poId: "PO-7", eta: "12 Dec 2026" });
  }
});

test("eta today is not late; eta yesterday is 1 day late", () => {
  assert.equal(pendingOrderStatus("A1", [po("PO-1", "ordered", ["A1"], { eta: "5 Dec 2026" })], TODAY).state, "ordered");
  assert.deepEqual(pendingOrderStatus("A1", [po("PO-1", "ordered", ["A1"], { eta: "4 Dec 2026" })], TODAY), { state: "late", poId: "PO-1", eta: "4 Dec 2026", daysLate: 1 });
  assert.equal(pendingOrderStatus("A1", [po("PO-1", "ordered", ["A1"], { eta: "2026-11-25" })], TODAY).daysLate, 10);
});

test("late counts across a month end, and 'Sept' dates parse", () => {
  assert.equal(pendingOrderStatus("A1", [po("PO-1", "ordered", ["A1"], { eta: "28 Nov 2026" })], TODAY).daysLate, 7);
  assert.equal(etaToIso("5 Sept 2026"), "2026-09-05");
  assert.equal(etaToIso("not a date"), null);
});

test("open PO without eta → ordered with no eta", () => {
  assert.deepEqual(pendingOrderStatus("A1", [po("PO-3", "approved", ["A1"])], TODAY), { state: "ordered", poId: "PO-3", eta: null });
});

test("only a draft → draft; an open PO beats a newer draft", () => {
  assert.deepEqual(pendingOrderStatus("A1", [po("PO-9", "draft", ["A1"])], TODAY), { state: "draft", poId: "PO-9" });
  const list = [po("PO-9", "draft", ["A1"], { date: "4 Dec 2026" }), po("PO-2", "ordered", ["A1"], { eta: "10 Dec 2026" })];
  assert.equal(pendingOrderStatus("A1", list, TODAY).poId, "PO-2");
});

test("newest open PO wins: by date, then list order", () => {
  const list = [po("PO-OLD", "ordered", ["A1"], { date: "1 Nov 2026" }), po("PO-NEW", "approved", ["A1"], { date: "3 Dec 2026" })];
  assert.equal(pendingOrderStatus("A1", list, TODAY).poId, "PO-NEW");
  const same = [po("PO-FRONT", "ordered", ["A1"]), po("PO-BACK", "ordered", ["A1"])];
  assert.equal(pendingOrderStatus("A1", same, TODAY).poId, "PO-FRONT");
});

test("does not change the PO list it reads", () => {
  const list = [po("PO-1", "ordered", ["A1"], { eta: "1 Dec 2026" })];
  const before = JSON.stringify(list);
  pendingOrderStatus("A1", list, TODAY);
  assert.equal(JSON.stringify(list), before);
});

test("chip text, in plain English", () => {
  assert.deepEqual(pendingOrderLabel({ state: "ordered", poId: "PO-123", eta: "12 Dec 2026" }), { tone: "ok", text: "On PO-123 · due 12 Dec" });
  assert.deepEqual(pendingOrderLabel({ state: "ordered", poId: "PO-123", eta: null }), { tone: "ok", text: "On PO-123 · no date" });
  assert.deepEqual(pendingOrderLabel({ state: "late", poId: "PO-123", daysLate: 2 }), { tone: "bad", text: "PO-123 · 2 days late" });
  assert.deepEqual(pendingOrderLabel({ state: "late", poId: "PO-123", daysLate: 1 }), { tone: "bad", text: "PO-123 · 1 day late" });
  assert.deepEqual(pendingOrderLabel({ state: "draft", poId: "PO-123" }), { tone: "warn", text: "In draft PO-123" });
  assert.deepEqual(pendingOrderLabel({ state: "not_ordered" }), { tone: "bad", text: "Not ordered yet" });
});

test("Pending Stock receives pos read-only and shows the chip", () => {
  const app = fs.readFileSync(new URL("../src/app/App.jsx", import.meta.url), "utf8");
  assert.match(app, /<PendingPage[^>]*pos=\{pos\}/s);
  const page = fs.readFileSync(new URL("../src/modules/pending-stock/PendingPage.jsx", import.meta.url), "utf8");
  assert.match(page, /pendingOrderStatus\(entry\.code, pos\)/);
  assert.doesNotMatch(page, /onUpdatePO|setPos/);
});
