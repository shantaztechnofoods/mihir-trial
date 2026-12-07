// Stock regressions found in the 7 Dec regression hunt (reports 09 + 10):
//  10 #1 PO-receive inward rows sort newest first (they get a createdAt).
//  10 #2 old (pre-#414) undo events do not strike out a later re-entry.
//  09 C1 a renamed vendor shows its NEW name in the Item Master Vendor column / search / export.
//  09 B1 Inward never pre-fills a lower preference over a higher one (saved order / item.vendor never decide).
//        2026-12-07: with no 1st preference it now takes the 2nd, then the 3rd (was: blank) — tests/vendorPreference.test.mjs.
//  09 C2 the item popup does not show one movement twice.
process.env.TZ = "Asia/Kolkata";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const U = await import("../src/utils/stockEntryUndo.js");
const L = await import("../src/modules/inward/inwardLog.js");
const { inwardPrefillVendor } = await import("../src/modules/inward/inwardVendor.js");
const { itemVendorName } = await import("../src/modules/item-master/itemVendor.js");
const { mergeItemHistory } = await import("../src/modules/item-master/itemHistory.js");
const { localIsoDate } = await import("../src/stores/localDate.js");
const src = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ── 10 #1 ────────────────────────────────────────────────────────────────
test("10#1: a just-received PO inward row (DB id, no createdAt) sorts above older DB rows", () => {
  const now = Date.parse("2026-12-07T06:00:00Z");
  const older = { id: 900, createdAt: "2026-12-07T04:00:00Z", date: "2026-12-07", code: "A", qty: 1 };
  const oldest = { id: 800, createdAt: "2026-12-06T04:00:00Z", date: "2026-12-06", code: "B", qty: 1 };
  // order-pipeline adds this row with the receive_po DB id and a display date, no createdAt.
  const po = { id: 901, date: "7 Dec 2026", code: "C", qty: 5, fromPO: "PO-1" };
  const sorted = L.sortInwardNewestFirst([older, oldest, po], now);
  assert.deepEqual(sorted.map((e) => e.id), [901, 900, 800]);
  assert.equal(sorted[0].createdAt, new Date(now).toISOString());
  // Same object on a later render keeps the same time (stable order).
  const again = L.sortInwardNewestFirst([po, older], now + 60_000);
  assert.equal(again[0].createdAt, new Date(now).toISOString());
  // Export follows the same order.
  assert.equal(L.inwardExportRows(sorted, new Map())[0].PO, "PO-1");
});

test("10#1: rows that are not today's PO rows are not given a fake time", () => {
  const now = Date.parse("2026-12-07T06:00:00Z");
  const oldPo = { id: 5, date: "2026-12-01", code: "C", qty: 5, fromPO: "PO-0" };
  const manual = { id: 6, date: "2026-12-07", code: "D", qty: 1 };
  assert.equal(L.withInwardCreatedAt(oldPo, now), oldPo);
  assert.equal(L.withInwardCreatedAt(manual, now), manual);
  assert.equal(localIsoDate(new Date(now)), "2026-12-07");
});

// ── 10 #2 ────────────────────────────────────────────────────────────────
test("10#2: legacy undo event does not strike out the correct re-entry made after the undo", () => {
  const t0 = Date.parse("2026-12-05T08:00:00Z");           // wrong entry (temp id)
  const undoAt = t0 + 30_000;                              // undone 30 s later
  const legacy = { type: U.UNDO_AUDIT_TYPE, ref: `inward:${t0}`, user_name: "Mihir", ts: new Date(undoAt).toISOString(),
    details: { kind: "inward", entryId: t0, code: "C1", qty: 10, delta: -10, undoneBy: "Mihir", reason: "wrong" } };
  const map = U.undoneMapFromAudit([legacy]);
  const wrongReloaded = { id: 7001, createdAt: new Date(t0 + 800).toISOString(), date: "2026-12-05", code: "C1", qty: 10 };
  const reEntry = { id: 7002, createdAt: new Date(t0 + 60_000).toISOString(), date: "2026-12-05", code: "C1", qty: 10 };
  assert.equal(U.isEntryUndone("inward", wrongReloaded, map), true);   // the undone one still shows undone
  assert.equal(U.isEntryUndone("inward", reEntry, map), false);        // the correct re-entry does not
  assert.equal(U.undoneInfo("inward", reEntry, map), null);
});

// ── 09 C1 ────────────────────────────────────────────────────────────────
test("09C1: renamed vendor shows its current name, not the name stored in the link", () => {
  const vendors = [{ id: "v1", name: "Bharat Steel Pvt Ltd" }];
  const item = { code: "X1", vendor: "Bharat Steel", vendorLinks: [{ vendorId: "v1", vendorName: "Bharat Steel", role: "Preferred" }] };
  assert.equal(itemVendorName(item, vendors), "Bharat Steel Pvt Ltd");
  // Vendor gone from the list → stored name; legacy item without links → typed name.
  assert.equal(itemVendorName(item, []), "Bharat Steel");
  assert.equal(itemVendorName({ vendor: "Legacy Ltd" }, vendors), "Legacy Ltd");
  assert.equal(itemVendorName({ vendorLinks: [{ vendorId: "v1", role: "Preferred" }] }, vendors), "Bharat Steel Pvt Ltd");
  assert.match(src("src/modules/item-master/InventoryPage.jsx"), /vendor: itemVendorName\(item, vendorList\)/);
});

// ── 09 B1 ────────────────────────────────────────────────────────────────
test("09B1: Inward pre-fills by preference (1st, then 2nd, then 3rd), never by saved order or item.vendor", () => {
  const vendors = [{ id: 1, name: "Acme" }, { id: 2, name: "Bharat" }, { id: 3, name: "Cosmo" }];
  // fromRow fills item.vendor from the FIRST saved link even when it is only Backup.
  const backupFirst = { code: "A", vendor: "Cosmo", vendorLinks: [{ vendorId: 3, vendorName: "Cosmo", role: "Backup" }, { vendorId: 1, vendorName: "Acme", role: "Approved" }] };
  assert.equal(inwardPrefillVendor(backupFirst, vendors), "Acme");
  const preferred = { code: "B", vendor: "Bharat", vendorLinks: [{ vendorId: 1, role: "Approved" }, { vendorId: 2, role: "Preferred" }] };
  assert.equal(inwardPrefillVendor(preferred, vendors), "Bharat");
  assert.equal(inwardPrefillVendor({ vendor: "Legacy Ltd" }, vendors), "Legacy Ltd");   // legacy item, no links
  assert.equal(inwardPrefillVendor(null, vendors), "");
  assert.match(src("src/modules/inward/InwardPage.jsx"), /inwardPrefillVendor\(it, vendorList\)/);
});

// ── 09 C2 ────────────────────────────────────────────────────────────────
test("09C2: session row and DB row of one movement merge even when stock-after differs", () => {
  // Another user moved stock in between: the server stock_after is 12, the client saw 8.
  const db = [{ id: 9, ts: "2026-12-06T09:15:00Z", date: "06 Dec 2026", event: "Usage", change: -2, qty: 12 }];
  const session = [{ date: "06 Dec 2026", event: "Usage", change: -2, qty: 8 }];
  assert.equal(mergeItemHistory(session, db, "B1").length, 1);
});

test("09C2: session row and DB row merge across the midnight day boundary (non-IST device)", () => {
  // Device-local day 5 Dec, IST day 6 Dec for the same movement.
  const db = [{ id: 9, ts: "2026-12-05T19:00:00Z", date: "06 Dec 2026", event: "Usage", change: -2, qty: 8 }];
  const session = [{ date: "05 Dec 2026", event: "Usage", change: -2, qty: 8 }];
  assert.equal(mergeItemHistory(session, db, "B1").length, 1);
  // A same-change movement days apart is still a different movement.
  assert.equal(mergeItemHistory([{ date: "01 Dec 2026", change: -2, qty: 8 }], db, "B1").length, 2);
});

test("09C2: a same-change movement made in the open popup after the fetch is not hidden", () => {
  const db = [{ id: 9, ts: "2026-12-07T03:00:00Z", date: "07 Dec 2026", event: "Manual", change: 5, qty: 15 }];
  const later = { date: "07 Dec 2026", event: "Manual", change: 5, qty: 20 };
  assert.equal(mergeItemHistory([later], db, "B1", { freshCount: 1 }).length, 2);
  // Without freshCount (row older than the fetch) it is the same movement.
  assert.equal(mergeItemHistory([later], db, "B1").length, 1);
});
