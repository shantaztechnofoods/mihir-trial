// fix/po-view-amounts (2026-12-15) — Order Pipeline display bugs. Each test failed on main:
//   1. View PO popup: Subtotal summed `li.amount || 0` (a line without a stored amount counted ₹0, a text
//      amount "50" joined the sum as text) and the Amount cell showed "—" for such a line, while the PO
//      wizard and the detail modal already count qty × rate (poLineAmount).
//   2. Received column / View PO "Stock updated on" showed the raw database date "2026-12-12" (received_date
//      is a date column), and the Follow Up card's "Last Follow-up" did the same (last_follow_up).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadJsx } from "./helpers/renderJsx.mjs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("poSubtotal counts qty × rate for a line without amount and never joins text", async () => {
  const { poSubtotal } = await import("../src/modules/order-pipeline/poMath.js");
  assert.equal(poSubtotal([{ qty: 2, rate: 100 }, { qty: 1, rate: 1, amount: "50" }, null]), 250);
  assert.equal(poSubtotal(undefined), 0);
});

test("View PO popup uses poSubtotal / poLineAmount, not li.amount", () => {
  const src = read("src/modules/order-pipeline/OrderPipelinePage.jsx");
  assert.match(src, /const subtotal = poSubtotal\(viewPO\.lineItems\);/);
  assert.doesNotMatch(src, /\{rupees\(li\.amount\)\}/, "Amount cell must not show li.amount raw");
  assert.doesNotMatch(src, /reduce\(\(s, li\) => s \+ \(li\.amount \|\| 0\), 0\)/);
});

test("Received column and Last Follow-up show '12 Dec 2026', not the raw '2026-12-12'", async () => {
  const { render, O } = await loadJsx({ O: "src/modules/order-pipeline/OrderPipelinePage.jsx" });
  const pos = [
    { id: "PO-3", status: "received", vendor: "V", lineItems: [], date: "10 Dec 2026", receivedDate: "2026-12-12" },
    { id: "PO-4", status: "ordered", vendor: "V", lineItems: [], date: "10 Dec 2026" },
  ];
  const followUps = [{ id: 1, poId: "PO-4", vendor: "V", itemNames: [], eta: "2026-12-20", nextFollowUp: "2026-12-18", lastFollowUp: "2026-12-11", frequency: 1 }];
  const h = render(O.OrderPipelinePage, { items: {}, pos, vendorList: [{ id: 1, name: "V" }], followUps,
    onUpdatePO: () => {}, onCreatePO: () => {}, onReceivePO: () => {}, onConfirmOrder: () => {}, onFollowUpDone: () => {}, onDeletePO: () => {} });
  assert.doesNotMatch(h, /2026-12-12/, "received date shown raw");
  assert.match(h, /12 Dec 2026/);
  assert.doesNotMatch(h, /2026-12-11/, "last follow-up shown raw");
  assert.match(h, /11 Dec 2026/);
});
