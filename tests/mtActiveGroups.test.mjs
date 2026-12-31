// 2026-12-23 (owner 18:22, MT audit N9 / N8 / N6 / N7 / N3, fixes 13, 12, 10, 3, 1): Active Builds grouped by department
// with department buttons; the card's three rows with a grey Records row (nothing hidden); Assembly on the card stepper;
// "Ready" only for the final stage on the rack; re-tapping a tile keeps its list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { ACTIVE_DEPTS, ALL_DEPTS, activeDeptOf, groupByDept, deptCounts, activeViewList, withDeptHeadings } from "../src/modules/machine-tracker/activeGroups.js";
import { assemblyStepState, CARD_STEP_COUNT } from "../src/modules/machine-tracker/cardSteps.js";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const MP = read("src/modules/machine-tracker/MachinePage.jsx");
const CSS = read("src/mt-rows.css");
// The audit's storage order: rack machine, Assembly, Assembly, LATE Mechanical, held Mechanical, Electrical, Trial …
const m = (id, d) => ({ id, currentDepartment: d, stage: d });
const LIST = [m(13, "Assembly"), m(2, "Assembly"), m(4, "Mechanical"), m(7, "Mechanical"), m(10, "Trial"), m(6, "Electrical"), m(3, "Assembly"), m(12, "Electrical"), m(5, "Mechanical"), m(9, "Trial")];

test("fix 13: grouped in line order, stable inside a department (not a late-first reorder)", () => {
  assert.deepEqual(ACTIVE_DEPTS, ["Assembly", "Mechanical", "Electrical", "Trial"]);
  assert.deepEqual(groupByDept(LIST).map((x) => x.id), [13, 2, 3, 4, 7, 5, 6, 12, 10, 9]);
  assert.deepEqual(deptCounts(LIST), [{ dept: "Assembly", n: 3 }, { dept: "Mechanical", n: 3 }, { dept: "Electrical", n: 2 }, { dept: "Trial", n: 2 }]);
  assert.deepEqual(activeViewList(LIST, ALL_DEPTS).length, LIST.length, "default: every machine");
  assert.deepEqual(activeViewList(LIST, "Electrical").map((x) => x.id), [6, 12]);
  assert.equal(activeViewList(LIST, "Stores").length, LIST.length, "an emptied department falls back to All, never a blank list");
  assert.equal(activeDeptOf({ stage: "Trial" }), "Trial");
  assert.deepEqual(groupByDept([m(1, "Stores"), m(2, "Trial"), m(3, "Packing")]).map((x) => x.id), [2, 3, 1], "other departments after the line, A → Z");
});

test("fix 13: one heading before the first card of each department (joined groups too)", () => {
  const list = groupByDept(LIST.slice(0, 5));
  const els = list.map((x) => React.createElement("div", { key: x.id }));
  const out = withDeptHeadings(els, list, (d) => React.createElement("h3", { key: `dh-${d}` }, d));
  assert.deepEqual(out.map((e) => e.type === "h3" ? `#${e.props.children}` : e.key), ["#Assembly", "13", "2", "#Mechanical", "4", "7", "#Trial", "10"]);
  const grp = React.createElement("section", { key: "g-1", members: [m(9, "Trial"), m(10, "Trial")] });
  const out2 = withDeptHeadings([React.createElement("div", { key: 4 }), grp], [m(4, "Mechanical"), m(9, "Trial"), m(10, "Trial")], (d) => React.createElement("h3", { key: `dh-${d}` }, d));
  assert.deepEqual(out2.map((e) => e.key), ["dh-Mechanical", "4", "dh-Trial", "g-1"]);
  // A joined group that spans two departments sits at its FIRST listed member (Mechanical here, although members[0]
  // is the Trial one): it gets that member's heading, and no department heading is ever drawn twice (React keys).
  const list3 = groupByDept([m(4, "Mechanical"), m(5, "Mechanical"), m(9, "Trial"), m(10, "Trial")]);
  const mixed = React.createElement("section", { key: "g-2", members: [m(9, "Trial"), m(5, "Mechanical")] });
  const els3 = [React.createElement("div", { key: 4 }), mixed, React.createElement("div", { key: 10 })];
  const out3 = withDeptHeadings(els3, list3, (d) => React.createElement("h3", { key: `dh-${d}` }, d));
  assert.deepEqual(out3.map((e) => e.key), ["dh-Mechanical", "4", "g-2", "dh-Trial", "10"]);
  const keys = out3.filter((e) => e.type === "h3").map((e) => e.key);
  assert.equal(new Set(keys).size, keys.length, "no duplicate heading key");
});

test("fix 13 wiring: department buttons over Active Builds, default All, every card reachable", () => {
  // 2026-12-26: the department button starts from the session view memory, whose default is still "all" (mtViewMemory.js)
  assert.match(MP, /const \[deptPick,    setDeptPick\]    = useState\(mtView0\.deptPick\);/);
  assert.match(read("src/utils/mtViewMemory.js"), /MT_VIEW_DEFAULTS = Object\.freeze\(\{[^}]*deptPick: "all"/);
  assert.match(MP, /const deptGroupOn = !staffMode && mtTab === "production" && filter === "active" && !searchText;/);
  assert.match(MP, /const filtered  = filter === "active" \? \(deptGroupOn \? activeViewList\(active, deptPickOn, ownerOf\) : active\)/);
  assert.match(MP, /data-dept-filter>/);
  assert.match(MP, /data-dept-chip=\{c\.dept\} aria-pressed=\{deptPickOn === c\.dept\}/);
  assert.match(MP, /\{\[\{ dept: ALL_DEPTS, n: active\.length \}, \.\.\.deptChips\]/);
  assert.match(MP, /withDeptHeadings\(all, tabList\.slice\(0, cardRows\.shown\)/);
  assert.match(CSS, /\.mt-dept-chip \{\s*min-height: 44px;[^}]*font-size: 14px;/);
  assert.doesNotMatch(MP, /\.sort\(\(a, b\) => [^)]*late/i, "no late-first auto-reorder (owner rejected)");
});

test("fix 12: card rows — ONE main action, work buttons, grey Records row; nothing hidden or behind a menu", () => {
  // 2026-12-24 (owner 10:07, leftover F): a Ready card names the same grey row "Documents"; every other card keeps "Records".
  assert.match(MP, /<span className="mt-records-label" data-records-label aria-hidden="true">\{isComplete \? "Documents" : "Records"\}<\/span>/);
  assert.doesNotMatch(MP, /data-ck-second/, "Fill checklist keeps the owner's one green style (batch 3, 2026-12-17 14:04)");
  assert.match(CSS, /\.mt-act-sep\[data-sep="1"\],\s*html body \.mt-premium \.mt-list-card \.mt-card-actions > \.mt-act-sep\[data-sep="2"\] \{ flex: 0 0 100%; height: 0; \}/);
  assert.match(CSS, /\[data-act="main"\][\s\S]{0,200}min-height: 44px; font-size: 14px/);
  assert.doesNotMatch(CSS, /display:\s*none|visibility:\s*hidden|opacity:\s*0[;\s]/, "nothing on the card is hidden");
  assert.doesNotMatch(MP, />⋯ More<|aria-label="More actions/, "no More menu (owner rejected)");
  for (const keep of ["data-card-history={machine.id}", "data-card-delete={machine.id}", "data-card-customer-report={machine.id}", "data-card-report={machine.id}", "data-card-hold={machine.id}"]) assert.ok(MP.includes(keep), `card keeps ${keep}`);
  for (const px of CSS.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) assert.ok(Number(px[1]) >= 12, `text ≥ 12 px (${px[0]})`);
});

test("fix 10: the card stepper starts at Assembly — the same 5 steps as the header and staff cards", () => {
  assert.equal(CARD_STEP_COUNT, 5);
  assert.deepEqual(assemblyStepState(-1, "Assembly"), { done: false, current: true });
  assert.deepEqual(assemblyStepState(-1, "BOM Issued"), { done: false, current: false });
  assert.deepEqual(assemblyStepState(0, "Mechanical"), { done: true, current: false });
  const st = read("src/modules/machine-tracker/CardStepper.jsx");
  assert.match(st, /data-card-step="Assembly"/);
  assert.match(st, /: idx \+ 2\}/);
});

test("fix 1: tapping the tile you are on keeps its list; item 3 dropped (owner 18:59): the Rack View is untouched", () => {
  // 2026-12-25 15:04 (owner "decision aap lo" on "every count in ONE place"): the summary boxes are the Factory line band's summary line.
  assert.match(MP, /if \(c\.on\) \{ jumpToList\(\); return; \}/);
  // Owner 2026-12-23 18:59 "बस ट्रैक व्यू को नहीं छेड़ने का": the Production Rack View keeps its wording exactly.
  assert.match(MP, /<div className="text-\[9px\] text-slate-600 uppercase tracking-wide">Ready<\/div>/);
  assert.match(MP, /Assembled · Ready on \{machine\.rackSlot/);
  assert.match(MP, /`BOM Ready · \$\{notIssued\.length\} Pending`/);
  assert.doesNotMatch(read("src/mt-rows.css"), /\brack|\.rack-|\[data-rack/i, "no rack rule in the new CSS");
});
