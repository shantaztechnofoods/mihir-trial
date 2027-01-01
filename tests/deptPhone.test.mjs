// tests/deptPhone.test.mjs — department phone screens (owner 2026-12-31 11:32): "उसको उसके डिपार्टमेंट का ही दिखेगा कि मेरे में
// कितने ऑन होल्ड है, मैंने कितने ट्रांसफर किए हैं और मेरे कितने पर काम चल रहा है। जिस पे क्लिक करेगा उसका वो देख पाएगा".
// Guards: every tile number is built only from the board's own lists (rule 53 / rule 33 untouched), a tile's filter
// shows exactly its machines, the remarks read in plain words (who · when), and MachinePage only ADDS display lines.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatDuration } from "../src/utils/handoverLogic.js";
import { deptTileSets, filterCss, deptRemarkRows, agoText, cardStateOf, TILE_WORD, TILE_SECTIONS } from "../src/modules/machine-tracker/deptPhone.js";

const NOW = Date.parse("2026-12-31T06:00:00Z");
const ago = (h) => new Date(NOW - h * 3600e3).toISOString();
const machines = [
  { id: 1, holdActive: false }, { id: 2, holdActive: true }, { id: 3 }, { id: 4 }, { id: 5, holdActive: false }, { id: 6, holdActive: true },
];
const byId = (id) => machines.find((m) => m.id === id) || null;
const machineOf = (h) => byId(h.machineId);

test("tiles: On hold / Working / Sent by me / To accept / On rack come from the board's own lists", () => {
  const sets = deptTileSets({
    working: [byId(1), byId(2), byId(5)],
    toAccept: [{ id: 31, machineId: 3, late: false }, { id: 61, machineId: 6, late: false }, { id: 41, machineId: 4, late: true }],
    sentOn: [{ id: 9 }],
    rack: [],
    machineOf,
    isLate: (h) => h.late,
  });
  assert.deepEqual(sets.hold, ["2", "6", "4"], "manual hold in my department + a held / late incoming (rule 33: late accept = ON HOLD)");
  assert.deepEqual(sets.work, ["1", "5"], "working = my machines that are not on hold");
  assert.deepEqual(sets.sent, ["9"], "sent by me = the board's 'Sent on' list (waiting for the receiver, rule 53)");
  assert.deepEqual(sets.accept, ["3", "6", "4"], "to accept = every hand-over waiting for my department");
  assert.deepEqual(sets.rack, []);
});

test("tiles: a machine is never counted twice inside one tile; empty input is safe", () => {
  const sets = deptTileSets({ working: [byId(2), byId(2)], toAccept: [{ machineId: 2 }], machineOf, isLate: () => true });
  assert.deepEqual(sets.hold, ["2"]);
  const none = deptTileSets();
  for (const k of ["hold", "work", "sent", "accept", "rack"]) assert.deepEqual(none[k], []);
});

test("filter CSS: shows only the tile's machines and sections, nothing when no filter", () => {
  assert.equal(filterCss("", ["1"]), "");
  assert.equal(filterCss("nope", ["1"]), "");
  const css = filterCss("hold", ["2", "6"]);
  assert.match(css, /\.mtf-flow\[data-dpx-f="hold"\]/);
  assert.match(css, /:not\(\[data-mt-mid="2"\]\):not\(\[data-mt-mid="6"\]\)/, "cards of other machines are hidden");
  for (const t of TILE_SECTIONS.hold) assert.ok(css.includes(`:not([data-staff-section="${t}"])`), `keeps section ${t}`);
  assert.match(filterCss("sent", []), /\[data-staff-section\]\{display:none!important\}/, "an empty tile shows no card at all");
  assert.ok(filterCss("work", ['1"]}body{x:y']).includes('[data-mt-mid="1\\"]}body{x:y"]'), "a quote inside an id is escaped (stays inside the attribute value)");
});

test("remarks: hold first, then problems / parts / work, newest first, in plain words with who and when", () => {
  const rows = deptRemarkRows({
    hold: { department: "Mechanical", reason: "Waiting for motor", byName: "Ramesh", at: ago(1) },
    jobs: [
      { id: 1, kind: "fault", description: "Belt guard rattles", raisedInDepartment: "Trial", assignedDepartment: "Mechanical", raisedBy: "u_t", raisedAt: ago(3) },
      { id: 2, kind: "owed", itemCode: "GBX", itemName: "Gearbox", qty: 2, raisedInDepartment: "Stores", assignedDepartment: "Stores", raisedAt: ago(2) },
    ],
    remarks: [{ key: "k1", open: true, label: "Bolts tight", remark: "two loose", department: "Assembly", at: ago(5), jobId: null },
              { key: "k2", open: true, label: "dup", jobId: 1 }],
    users: [{ id: "u_t", fullName: "Mahesh" }],
    now: NOW, fmt: formatDuration,
  });
  assert.deepEqual(rows.map((r) => r.kind), ["hold", "part", "problem", "remark"]);
  assert.equal(rows[0].what, "On hold: Waiting for motor");
  assert.equal(rows[0].who, "Ramesh · Mechanical");
  assert.equal(rows[0].when, "1h ago");
  assert.equal(rows[1].what, "Part missing: Gearbox × 2");
  assert.equal(rows[2].what, "Problem: Belt guard rattles");
  assert.equal(rows[2].who, "Mahesh · from Trial · for Mechanical");
  assert.equal(rows[3].what, "Remark: Bolts tight — two loose");
  assert.equal(deptRemarkRows({}).length, 0, "no remarks → the block is not drawn");
});

test("ago text and card state words", () => {
  assert.equal(agoText(null, NOW, formatDuration), "");
  assert.equal(agoText(ago(1), NOW), "", "no formatter → no hand-made duration text");
  assert.equal(agoText(ago(0), NOW, formatDuration), "just now");
  assert.equal(agoText(ago(0.5), NOW, formatDuration), "30m ago");
  assert.equal(agoText(ago(48), NOW, formatDuration), "2 days ago");
  assert.equal(cardStateOf({ kind: "work" }).word, "Working");
  assert.equal(cardStateOf({ kind: "work", overrun: true }).word, "Working · late");
  assert.equal(cardStateOf({ kind: "work", held: true }).word, "On hold");
  assert.equal(cardStateOf({ kind: "accept" }).word, "To accept");
  assert.equal(cardStateOf({ kind: "accept", lateAccept: true }).key, "hold", "rule 33 wording family: a late accept reads as on hold");
  assert.equal(cardStateOf({ kind: "rack" }).word, "On rack");
  assert.deepEqual(Object.values(TILE_WORD), ["On hold", "Working", "Sent by me", "To accept", "Rack"]);   // Rack: owner 2027-01-01 11:35
});

test("MachinePage wires the pieces through the lazy chunk only (Machine Tracker chunk stays in budget)", () => {
  const page = readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");
  assert.match(page, /^import \{ DeptTilesLazy, DeptCardHeadLazy, DeptRemarksLazy \} from "\.\/deptPhoneLazy\.jsx";/m, "own import line");
  assert.ok(!/from "\.\/DeptPhone\.jsx"|from "\.\/deptPhone\.js"/.test(page), "never imported statically");
  assert.match(page, /<DeptTilesLazy working=\{myWorking\} toAccept=\{toAccept\.filter\(\(h\) => !adminOnlyAccept\(h\)\)\} sentOn=\{sentOn\.filter\(\(m\) => !isAwaitingRelease\(machineHandover\(m\)\)\)\} rack=\{rackForMe\}/, "a machine put back on its rack is not Sent by me (owner 12:08)");
  assert.equal((page.match(/<DeptRemarksLazy /g) || []).length, 2, "To accept + working cards");
  assert.equal((page.match(/<DeptCardHeadLazy /g) || []).length, 2, "To accept + working cards (the rack is crates since 2027-01-01 11:35)");
  const lazy = readFileSync(new URL("../src/modules/machine-tracker/deptPhoneLazy.jsx", import.meta.url), "utf8");
  assert.match(lazy, /import\("\.\/DeptPhone\.jsx"\)/);
  const css = readFileSync(new URL("../src/modules/machine-tracker/deptPhone.css", import.meta.url), "utf8");
  assert.match(css, /^\.dpx-tiles, \.dpx-state, \.dpx-rem \{ display: none; \}/m, "a laptop never shows them");
  assert.match(css, /@media \(max-width: 767px\)/);
});

test("owner 2027-01-01 11:35: Rack is the 4th tile for the receiving department; its tap shows the whole rack view", () => {
  const css = filterCss("rack", []);
  assert.match(css, /> :not\(:has\(\.wu-staff\)\):not\(\.wu-staff\):not\(\[data-mt-rack-section\]\)\{display:none!important\}/, "the Production Rack View stays (owner 12:13)");
  assert.doesNotMatch(css, /data-mt-mid/, "every crate stays, empty ones too");
  assert.match(filterCss("hold", ["7"]), /\.dtk-crate:not\(\[data-mt-mid="7"\]\)/);
  const T = readFileSync(new URL("../src/modules/machine-tracker/DeptPhone.jsx", import.meta.url), "utf8");
  assert.match(T, /if \(rackTile\) \{ main\.splice\(0, main\.length, "hold", "work", "sent", "rack"\);/);
  const page = readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");
  assert.match(page, /rackTile=\{rackReceiver\} \/>/);
  assert.match(page, /<div data-mt-rack-section data-staff-section=\{rackOnlyView \? "On the rack for you" : undefined\}>/);
  assert.match(page, /\(staffMode \? \(isProdHead \|\| isAssemblyFloor \|\| isStoreDesk \|\| rackOnlyView\) : mtTab === "production"\)/);
  const css2 = readFileSync(new URL("../src/modules/machine-tracker/deptPhone.css", import.meta.url), "utf8");
  assert.match(css2, /\.mtf-flow:not\(\[data-dpx-f="rack"\]\):not\(\[data-dpx-f="hold"\]\) \[data-staff-section="On the rack for you"\] \{ display: none; \}/);
});
