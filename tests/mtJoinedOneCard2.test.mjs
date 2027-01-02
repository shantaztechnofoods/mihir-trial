// 2027-01-02 (owner 10:57 IST): "एक मर्ज होके एक मशीन बन गई है तो ठीक है, तो उसके फोटो होंगे, उसके बाजू बाजू में ऐसे रख देना।
// देखिए उसकी डिटेल एक ही कार्ड से मिल जानी चाहिए". A joined set is ONE card in Trial and Ready: the members' photos side by
// side at the top, every member's details and buttons inside the same card. Builds on tests/mtJoinedOneCard.test.mjs (#765).
// Run: node --test tests/mtJoinedOneCard2.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { joinedPhotoCols, joinedCardRows } from "../src/modules/machine-tracker/machineJoinView.js";
import { TRIAL_GROUP_MAX } from "../src/modules/machine-tracker/trialGroupRules.js";

const read = (f) => readFileSync(new URL(`../src/modules/machine-tracker/${f}`, import.meta.url), "utf8");

test("joinedPhotoCols: every member's photo in ONE row (2 → 2, 3 → 3), clamped to 1..TRIAL_GROUP_MAX", () => {
  assert.equal(joinedPhotoCols(2), 2);
  assert.equal(joinedPhotoCols(3), 3);
  assert.equal(joinedPhotoCols(TRIAL_GROUP_MAX + 4), TRIAL_GROUP_MAX);
  assert.equal(joinedPhotoCols(0), 1);
  assert.equal(joinedPhotoCols(undefined), 1);
  assert.equal(joinedPhotoCols("2"), 2);
});

test("Ready login list: a joined set is ONE card row, a single Ready machine stays its own", () => {
  const r = (id, o = {}) => ({ id, bomKey: `K${id}`, stage: "Ready", currentDepartment: "Ready", status: "completed", ...o });
  const rows = joinedCardRows([r(1, { trialGroupId: "g" }), r(2), r(3, { trialGroupId: "g" })]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].members.map((x) => x.id), [1, 3]);
  assert.equal(rows[1].machine.id, 2);
});

test("JoinedGroupCard: photos side by side at the top, each with model / name / S/N; member photo rests; members side by side on a wide card", () => {
  const card = read("JoinedGroupCard.jsx");
  assert.match(card, /data-mt-group-photo-row/);
  assert.match(card, /gridTemplateColumns: `repeat\(\$\{joinedPhotoCols\(members\.length\)\}, minmax\(0, 1fr\)\)`/);
  assert.match(card, /data-mt-group-photo=\{m\.id\}/);
  assert.match(card, /data-mt-group-serial=\{m\.id\}/, "the serial text (model · name · S/N) stays under each photo");
  assert.match(card, /S\/N \{m\.serialNo \|\| `#\$\{m\.id\}`\}/);
  assert.match(card, /photo3d\s*\?\s*<Machine3DButton machine=\{m\} photoUrl=\{url\}>/, "staff screen: the top photo is the 3D photo button");
  assert.match(card, /\.mjg-member \.wu-card-top > \.m3d-photo-btn,/);
  assert.match(card, /\.mjg-member \.mt-card-id > \[data-bom-photo\],/);
  assert.match(card, /@container \(min-width:660px\)/);
  // nothing a user can press is hidden: the rested photo rules only name the photo itself (never a .mtx-actions / button row)
  const rest = card.match(/\/\* the member's own photo rests[\s\S]*?\{display:none!important\}/)[0];
  const sels = rest.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(sels, /mtx-|data-staff-|Dispatch|\bbutton\b/);
  // the existing pieces of #765 stay
  assert.match(card, /data-mt-group-title/);
  assert.match(card, /data-mt-group-finish=\{groupId\}/);
  assert.match(card, /data-mt-group-member=\{m\.id\}/);
});

test("wiring: To accept, In your department and the Ready login list all use ONE joined card with the photo row", () => {
  const page = read("MachinePage.jsx");
  assert.match(page, /\.reduce\(joinedCardReducer\(joinedAcceptList\(toAccept, machineOf\)\), \[\]\)\.map\(joinedCardElement\(\{ bomDefs, photo3d: true \}\)\)/);
  assert.match(page, /\.reduce\(joinedCardReducer\(myWorking\), \[\]\)\.map\(joinedCardElement\(\{ bomDefs, canFinish, onFinishReady: openFinishModal, photo3d: true, ringOf: deptTimerOf \}\)\)/);
  assert.match(page, /\.reduce\(joinedCardReducer\(inReady\), \[\]\)\.map\(joinedCardElement\(\{ bomDefs, photo3d: true \}\)\)/);
  assert.match(page, /<DispatchButton machine=\{m\} api=\{dispatchApi\} \/>/, "each Ready member keeps its own Dispatch");
  // admin board: no 3D button on Active Builds cards (owner rule, mt-pending-sheet) — the board call passes no photo3d
  assert.match(page, /\.reduce\(joinedCardReducer\(tabList\.slice\(0, cardRows\.shown\)\), \[\]\)\.map\(joinedCardElement\(\{ bomDefs, canFinish: canFinishTransfer\(canDo\) && !!onFinishTransfer, onFinishReady: openFinishModal \}\)\)/);
});
