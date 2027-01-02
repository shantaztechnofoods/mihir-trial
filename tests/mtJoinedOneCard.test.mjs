// 2027-01-01 (owner 13:13 IST): "जब हम जॉइन करते हैं मशीन ... उसका एक ही कार्ड बना दो ... रेडी में भी वैसे ही कर दो, ... अलग ज्वाइन
// नहीं किया तो उसको अलग रखना". Joined machines show as ONE card in Trial and Ready; single machines stay separate.
// Pins: joinedAcceptList (the "To accept" list merges a joined set handed to the SAME department, display only),
// joinedCardRows on a Ready list, and the wiring (MachinePage To accept + JoinedGroupCard compact step bars).
// Run: node --test tests/mtJoinedOneCard.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { joinedAcceptList, joinedCardRows } from "../src/modules/machine-tracker/machineJoinView.js";

const m = (id, o = {}) => ({ id, bomKey: `K${id}`, serialNo: `S${id}`, stage: "Electrical", currentDepartment: "Electrical", status: "active", ...o });
const h = (id, mid, to = "Trial") => ({ id, machineId: mid, toDepartment: to, fromDepartment: "Electrical" });

test("To accept: a joined set handed to the same department becomes ONE card row; others stay separate", () => {
  const log = [m(1, { trialGroupId: "g" }), m(2, { trialGroupId: "g" }), m(3), m(4, { trialGroupId: "g2" })];
  const of = (x) => log.find((y) => y.id === x.machineId) || null;
  const hs = [h("a", 1), h("b", 3), h("c", 2), h("d", 4)];
  const list = joinedAcceptList(hs, of);
  assert.equal(list.length, 4, "one entry per hand-over, same order");
  assert.deepEqual(list.map((x) => x.id), [1, 3, 2, 4]);
  const rows = joinedCardRows(list);
  assert.equal(rows.length, 3, "g merges; 3 and lone g2 member stay");
  assert.deepEqual(rows[0].members.map((x) => x.id), [1, 2]);
  assert.equal(rows[1].machine.id, 3);
  assert.equal(rows[2].machine.id, 4);
});

test("To accept: members of one group going to DIFFERENT departments are not merged", () => {
  const log = [m(1, { trialGroupId: "g" }), m(2, { trialGroupId: "g" })];
  const of = (x) => log.find((y) => y.id === x.machineId) || null;
  const rows = joinedCardRows(joinedAcceptList([h("a", 1, "Trial"), h("b", 2, "Ready")], of));
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => r.machine));
});

test("joinedAcceptList is display only: never changes the machines, missing machine gives null", () => {
  const a = m(1, { trialGroupId: "g" }), b = m(2, { trialGroupId: "g" });
  const snap = JSON.stringify([a, b]);
  const list = joinedAcceptList([h("a", 1), h("x", 99), h("b", 2)], (x) => [a, b].find((y) => y.id === x.machineId));
  assert.equal(JSON.stringify([a, b]), snap);
  assert.equal(list[1], null);
  assert.equal(list[0].trialGroupId, list[2].trialGroupId);
  assert.deepEqual(joinedAcceptList(null, null), []);
});

test("Ready list: a joined set that went to Ready together is ONE card row; a single Ready machine stays its own", () => {
  const r = (id, o = {}) => m(id, { stage: "Ready", currentDepartment: "Ready", status: "completed", ...o });
  const rows = joinedCardRows([r(5, { trialGroupId: "g5" }), r(7), r(6, { trialGroupId: "g5" })]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].members.map((x) => x.id), [5, 6]);
  assert.equal(rows[1].machine.id, 7);
});

test("wiring: To accept uses the merged card, members keep their own Accept; same-department cards rest repeated step bars only", () => {
  const page = readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");
  assert.match(page, /\.reduce\(joinedCardReducer\(joinedAcceptList\(toAccept, machineOf\)\), \[\]\)\.map\(joinedCardElement\(\{ bomDefs, photo3d: true \}\)\)/);   // 2027-01-02 (owner 10:57): + the photo row with the 3D photo button
  assert.match(page, /data-staff-accept=\{h\.id\}/, "each member keeps its own Accept button");
  const card = readFileSync(new URL("../src/modules/machine-tracker/JoinedGroupCard.jsx", import.meta.url), "utf8");
  assert.match(card, /data-mt-group-same=\{sameDept \? "" : undefined\}/);
  assert.match(card, /\.mt-card-stages:not\(:has\(button\)\):not\(:has\(\.mt-tl-pills\)\):not\(:has\(\[data-stage-held\]\)\)\{display:none!important\}/,
    "only a step bar with nothing to press and no own hold / stuck pill rests");
});
