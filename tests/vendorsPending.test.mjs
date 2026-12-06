// Vendors + Pending Stock bug fixes (fix/vendors-pending): PO↔vendor by id,
// import de-dup / archived match, pending stock shared in display order,
// per-line confirmation keys, whole units for serial items, awaited saves.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { poBelongsToVendor, posForVendor, poCountsByVendorId } from "../src/modules/vendors/vendorMatch.js";
import { parseRows, ARCHIVED_MATCH_MESSAGE } from "../src/modules/vendors/vendorImport.js";
import { allocateStock, pendingLineKey, wholeUnitsForSerial } from "../src/modules/pending-stock/pendingAllocation.js";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("a renamed vendor keeps its POs (vendorId first, name fallback)", () => {
  const v = { id: "V1", name: "New Name Ltd" };
  const pos = [
    { id: "PO-1", vendorId: "V1", vendor: "Old Name Ltd" },
    { id: "PO-2", vendor: "New  name ltd" },           // legacy row, no vendorId
    { id: "PO-3", vendorId: "V2", vendor: "New Name Ltd" }, // another vendor's PO with same name
  ];
  assert.deepEqual(posForVendor(pos, v).map((p) => p.id), ["PO-1", "PO-2"]);
  assert.equal(poBelongsToVendor(pos[2], v), false);
  const counts = poCountsByVendorId(pos, [v, { id: "V2", name: "Other" }]);
  assert.deepEqual(counts, { V1: 2, V2: 1 });
});

test("import collapses duplicate names in one sheet and normalises spaces", () => {
  const rows = parseRows([
    { Name: "  Acme   Steel ", "Mobile No.": "" },
    { Name: "acme steel", "Mobile No.": "98765", "E-Mail": "a@b.c" },
    { Name: "Beta" },
  ], [{ id: "V9", name: "Beta" }]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, "Acme Steel");
  assert.equal(rows[0].phone, "98765");
  assert.equal(rows[0].email, "a@b.c");
  assert.equal(rows[0]._status, "ready");
  assert.equal(rows[1]._status, "update");
  assert.equal(rows[1]._existingId, "V9");
});

test("import row matching an archived vendor is flagged, not updated", () => {
  const rows = parseRows([{ Name: "Old  Co" }], [{ id: "V3", name: "Old Co", archived: true }]);
  assert.equal(rows[0]._status, "archived");
  assert.equal(rows[0]._message, ARCHIVED_MATCH_MESSAGE);
  assert.match(ARCHIVED_MATCH_MESSAGE, /restore it first/);
  // an active vendor with the same name wins over the archived one
  const r2 = parseRows([{ Name: "Old Co" }], [{ id: "V3", name: "Old Co", archived: true }, { id: "V4", name: "Old Co" }]);
  assert.equal(r2[0]._status, "update");
  assert.equal(r2[0]._existingId, "V4");
  assert.match(read("src/modules/vendors/handlers.js"), /existing\.archived/);
});

test("pending stock is shared across lines in display order", () => {
  const out = allocateStock([
    { code: "A", pendingQty: 3, liveStock: 4 },
    { code: "A", pendingQty: 3, liveStock: 4 },
    { code: "A", pendingQty: 2, liveStock: 4 },
    { code: "B", pendingQty: 0.1 + 0.2, liveStock: 0.3 },
  ]);
  assert.deepEqual(out.map((e) => [e.canIssue, e.avail]), [[3, "full"], [1, "partial"], [0, "none"], [0.3, "full"]]);
});

test("confirmation key is per pending line, not per item code", () => {
  assert.notEqual(pendingLineKey({ issueId: 1, code: "X" }), pendingLineKey({ issueId: 2, code: "X" }));
  assert.equal(pendingLineKey({ id: 77, issueId: 1, code: "X" }), "id:77");
  const page = read("src/modules/pending-stock/PendingPage.jsx");
  assert.doesNotMatch(page, /criticalInputs \|\| \{\}\)\[(e|entry)\.code\]/);
});

test("serial-entry item with fractional qty is floored with a message", () => {
  const r = wholeUnitsForSerial({ name: "Motor", isCritical: true, outwardInputType: "serial", canIssue: 2.5, unit: "pcs" });
  assert.equal(r.entry.canIssue, 2);
  assert.match(r.note, /whole unit/);
  const z = wholeUnitsForSerial({ name: "Motor", isCritical: true, outwardInputType: "serial", canIssue: 0.5 });
  assert.equal(z.entry.canIssue, 0);
  assert.ok(z.note);
  const c = wholeUnitsForSerial({ isCritical: true, outwardInputType: "checkbox", canIssue: 2.5 });
  assert.equal(c.entry.canIssue, 2.5);
  assert.equal(c.note, "");
});

test("saves and issues are awaited before success messages", () => {
  const vp = read("src/modules/vendors/VendorsPage.jsx");
  assert.match(vp, /await \(editingVendor \? onEditVendor\(data\) : onAddVendor\(data\)\)/);
  assert.match(vp, /if \(!res\?\.success\) return;/);
  assert.match(vp, /mailto:/);
  assert.match(vp, /vendorList\.find\(\(x\) => x\.id === profileVendor\.id\)/);
  const vh = read("src/modules/vendors/handlers.js");
  assert.match(vh, /return \{ success: true, vendor: res\.vendor \}/);
  const pp = read("src/modules/pending-stock/PendingPage.jsx");
  assert.match(pp, /await run\(\(\) => onFulfillPending/);
  assert.match(pp, /await run\(\(\) => onFulfillGroup/);
  const ph = read("src/modules/pending-stock/handlers.js");
  assert.match(ph, /return \{ success: true, issuedQty: issuedQtyApplied/);
  assert.match(ph, /issuedLines: itemsToFulfill\.length/);
});
