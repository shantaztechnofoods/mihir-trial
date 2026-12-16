// 2026-12-15 — fix/history-qty-totals (bug hunt: reports / analytics / audit / AI).
//
//  1. History & Reports → Purchase History "Total Qty" (card + CSV / Excel / PDF) added line
//     quantities with `s + (l.qty || 0)`. A quantity saved as text ("5", "10") was glued on:
//     the card showed "0510" instead of 15.
//  2. Reports → "Top consumed items" added issue quantities the same way, so text quantities
//     became "034" and the chart sorted them as text.
//  3. History activity timestamps printed the words "Invalid Date" for an unreadable time;
//     they now show "—", like an empty one.
// Numbers that are already numbers give the same totals as before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sumQty } from "../src/modules/reports/reportNumbers.js";
import { loadJsx } from "./helpers/renderJsx.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const jsx = loadJsx({ History: "src/modules/reports/HistoryPage.jsx" });

test("bug: sumQty adds text quantities as numbers", () => {
  assert.equal(sumQty([{ qty: "5" }, { qty: "10" }], "qty"), 15);
  assert.equal(sumQty([{ issueQty: "3" }, { issueQty: 4 }], "issueQty"), 7);
});

test("guard: sumQty — numbers unchanged; blank, bad, null rows count 0; no float noise", () => {
  assert.equal(sumQty([{ qty: 2 }, { qty: 3 }], "qty"), 5);
  assert.equal(sumQty([{ qty: "" }, { qty: "abc" }, null, {}, { qty: 1 }], "qty"), 1);
  assert.equal(sumQty([{ qty: 0.1 }, { qty: 0.2 }], "qty"), 0.3);
  assert.equal(sumQty(null, "qty"), 0);
});

test("bug: History & Reports adds Total Qty and consumption with sumQty, not string +", () => {
  const src = read("src/modules/reports/HistoryPage.jsx");
  assert.doesNotMatch(src, /s\s*\+\s*\(l\.qty\s*\|\|\s*0\)/, "Total Qty must not use s+(l.qty||0)");
  assert.doesNotMatch(src, /\.qty \|\| 0\) \+ \(it\.issueQty \|\| 0\)/, "consumption must not use string +");
  assert.ok((src.match(/sumQty\(p\.lineItems, "qty"\)/g) || []).length >= 2, "card and export both use sumQty");
});

test("bug: an unreadable activity time shows — not 'Invalid Date'", async () => {
  const { History } = await jsx;
  assert.equal(History.fmtTs("not a date"), "—");
  assert.equal(History.fmtTs(""), "—");
  assert.match(History.fmtTs("2026-12-15T06:30:00.000Z"), /2026/);
});
