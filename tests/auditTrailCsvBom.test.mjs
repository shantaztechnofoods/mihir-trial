// 2026-12-15 — fix/audit-trail-csv-bom (bug hunt: reports / analytics / audit / AI).
//
//  1. Audit Trail → CSV had no UTF-8 byte-order mark, so Excel read the file as ANSI: "₹",
//     "—", "→" and emoji in action text showed as "â‚¹" / "â€”". History & Reports and the
//     Settings export already start with the mark (2026-12-07). The audit CSV now does too;
//     the header and rows after it are exactly as before.
//  2. The expanded row's "Amount" called r.amount.toLocaleString(): a text amount ("150000",
//     e.g. from an older local copy) showed with no thousands separator. It is read as a number.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadJsx } from "./helpers/renderJsx.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const jsx = loadJsx({ Audit: "src/modules/audit-trail/AuditHistoryPage.jsx" });
const BOM = "﻿";

const rows = [{
  ts: "2026-12-15T06:30:00.000Z", date: "15 Dec 2026", user: "Super Admin", role: "Super Admin", module: "Purchase",
  type: "po_received", action: "PO-7 received — ₹1,500", ref: "PO-7", vendor: "Shree Steel", itemCode: "B8",
  qty: 5, amount: 1500, oldValue: null, newValue: { status: "received" },
}];

test("bug: the Audit Trail CSV starts with the UTF-8 byte-order mark", async () => {
  const { Audit } = await jsx;
  assert.equal(typeof Audit.auditCsvText, "function");
  const csv = Audit.auditCsvText(rows);
  assert.ok(csv.startsWith(BOM), "CSV must start with \\ufeff");
});

test("guard: the CSV header and rows after the mark are unchanged", async () => {
  const { Audit } = await jsx;
  const csv = Audit.auditCsvText(rows);
  const [head, line] = csv.slice(BOM.length).split("\n");
  assert.equal(head, '"timestamp","date","user","role","module","action_type","action","reference","vendor","item_code","qty","amount","old_value","new_value"');
  assert.equal(line, '"2026-12-15T06:30:00.000Z","15 Dec 2026","Super Admin","Super Admin","Purchase","PO Received","PO-7 received — ₹1,500","PO-7","Shree Steel","B8","5","1500","—","{""status"":""received""}"');
  assert.equal(Audit.auditCsvText([]), BOM + head + "\n");
});

test("bug: the page downloads auditCsvText, and the expanded Amount reads the amount as a number", () => {
  const src = read("src/modules/audit-trail/AuditHistoryPage.jsx");
  assert.match(src, /new Blob\(\[auditCsvText\(rows\)\]/);
  assert.doesNotMatch(src, /r\.amount\.toLocaleString/);
  assert.match(src, /Number\(r\.amount\)\.toLocaleString\("en-IN"\)/);
});
