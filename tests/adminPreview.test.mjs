// tests/adminPreview.test.mjs — "What to do now" for Admin / Production Head (owner 2026-12-31 15:08: "कहाँ पे मुझे कौन सी
// मशीन पे एक्शन लेना है, क्या करना है, थोड़ा मुझे अच्छे से प्रीव्यू मिल जाए"). Guards: every box number is the length of the list
// its tap shows and comes only from the page's own lists (On HOLD, late, On rack, open jobs); rule 33 wording is kept for an
// accept past its window; every row says what / who / since and what to do; MachinePage only ADDS lines and loads the
// preview through its own lazy chunk; the Ready popup is its own chunk so the Machine Tracker chunk stays in budget.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { adminPreviewLists, adminPreviewTotal, holdByName, machineName, sinceLine, sinceText, whenText, ADP_KEYS, ADP_WORD, ADP_EMPTY } from "../src/modules/machine-tracker/adminPreview.js";

const NOW = Date.parse("2026-12-31T10:00:00Z");
const ago = (h) => new Date(NOW - h * 3600e3).toISOString();
const users = [{ id: "u1", fullName: "Ravi Kumar" }, { id: "u2", username: "sita" }];

const m1 = { id: 1, bomKey: "KM-500", serialNo: "S-101", holdActive: true, holdReason: "Material not arrived", holdBy: "u1", holdAt: ago(3), currentDepartment: "Electrical", status: "active" };
const m2 = { id: 2, bomKey: "KM-200", serialNo: "S-202", holdActive: false, currentDepartment: "Electrical", status: "active", pendingHandoverId: 92 };
const m3 = { id: 3, bomKey: "KM-300", serialNo: "S-303", holdActive: false, currentDepartment: "Assembly", stage: "Assembly", status: "active" };
const m4 = { id: 4, bomKey: "KM-400", holdActive: false, currentDepartment: "Mechanical", departmentEnteredAt: ago(50), status: "active" };
const m5 = { id: 5, bomKey: "KM-600", serialNo: "S-505", holdActive: false, currentDepartment: "Trial", status: "active" };
const m9 = { id: 9, bomKey: "KM-900", holdActive: false, currentDepartment: "Mechanical", status: "completed" };
const handovers = {
  2: { id: 92, machineId: 2, status: "pending", fromDepartment: "Electrical", toDepartment: "Trial", sentAt: ago(5), sentBy: "u2" },
  3: { id: 93, machineId: 3, status: "pending", fromDepartment: "Assembly", toDepartment: "Mechanical", sentAt: ago(20), releaseRequired: true },
};
const pendingItems = [
  { id: 11, machineId: 5, status: "open", kind: "fault", description: "Motor noise", raisedBy: "u1", raisedInDepartment: "Trial", assignedDepartment: "Electrical", raisedAt: ago(2) },
  { id: 12, machineId: 5, status: "open", kind: "owed", description: "Fit guard", raisedInDepartment: "Mechanical", raisedAt: ago(1) },
  { id: 13, machineId: 4, status: "open", kind: "owed", itemCode: "BRG-6205", itemName: "Bearing 6205", qty: 4, receivedQty: 1, assignedDepartment: "Stores", raisedAt: ago(30) },
  { id: 14, machineId: 4, status: "open", kind: "owed", itemCode: "BLT-1", itemName: "Belt", qty: 1, assignedDepartment: "Stores", raisedAt: ago(10) },
  { id: 15, machineId: 4, status: "resolved", kind: "fault", description: "done already", raisedAt: ago(40) },
  { id: 16, machineId: 9, status: "open", kind: "fault", description: "on a Ready machine — not listed", raisedAt: ago(1) },
  { id: 17, machineId: 77, status: "open", kind: "fault", description: "machine not on this page (another department)", raisedAt: ago(1) },
  { id: 18, machineId: 4, status: "open", kind: "owed", itemCode: "X", itemName: "Fully received", qty: 2, receivedQty: 2, receivedAt: ago(1), raisedAt: ago(5) },
];
const input = {
  active: [m1, m2, m3, m4, m5],
  onHold: [m1, m2],                // the page's On HOLD list: m1 by hand, m2 = accept past its window (rule 33)
  lateNow: [m2, m4],               // the page's ONE late list (m2's late accept is also ON HOLD → only On hold)
  onRackMachines: [m3],
  pendingItems,
  machineHandover: (m) => handovers[m.id] || null,
  deptOf: (m) => (handovers[m.id] && !handovers[m.id].releaseRequired ? handovers[m.id].toDepartment : m.currentDepartment),   // rule 53 stand-in
  users,
};

test("six boxes, each list built only from the page's own lists; numbers = rows its tap shows", () => {
  const L = adminPreviewLists(input);
  assert.deepEqual(ADP_KEYS, ["hold", "accept", "rack", "problem", "parts", "late"]);
  assert.deepEqual(Object.values(ADP_WORD), ["On hold", "Accept late", "On rack", "Problems", "Parts missing", "Late"]);
  assert.deepEqual(L.hold.map((r) => r.m.id), [1], "manual hold");
  assert.deepEqual(L.accept.map((r) => r.m.id), [2], "accept past its window (the rest of the On HOLD list)");
  assert.equal(L.hold.length + L.accept.length, input.onHold.length, "On hold + Accept late = the page's On HOLD count, nobody twice");
  assert.deepEqual(L.rack.map((r) => r.m.id), [3], "= the On rack station list");
  assert.deepEqual(L.late.map((r) => r.m.id), [4], "= the late list minus ON HOLD (the Factory line summary's 'N late')");
  assert.deepEqual(L.problem.map((r) => r.m.id), [5], "open faults / work owed, one row per machine");
  assert.deepEqual(L.parts.map((r) => r.m.id), [4], "open part lines, one row per machine; fully received parts are done");
  for (const k of ADP_KEYS) assert.ok(ADP_EMPTY[k] && /\.$/.test(ADP_EMPTY[k]), `empty text for ${k}`);
  assert.equal(adminPreviewTotal(L), 5, "header = machines needing action, each counted once (m4 is late AND missing parts)");
});

test("rows say what, who / where, since when and what to do — rule 33 wording for a late accept", () => {
  const L = adminPreviewLists(input);
  const h = L.hold[0];
  assert.equal(h.name, "KM-500 · S-101");
  assert.equal(h.what, "On hold: Material not arrived");
  assert.equal(h.who, "by Ravi Kumar · in Electrical");
  assert.equal(h.since, m1.holdAt);
  assert.equal(h.act, "release");
  assert.match(h.todo, /release the hold/);
  const a = L.accept[0];
  assert.equal(a.what, "ON HOLD · not accepted in time by Trial", "rule 33: ON HOLD wording kept");
  assert.equal(a.dept, "Trial", "rule 53: the receiver's");
  assert.equal(a.who, "sent from Electrical · by sita");
  assert.equal(a.act, "accept"); assert.equal(a.handover.id, 92);
  assert.equal(a.todo, "Ask Trial to accept it now, or accept it yourself.");
  const r = L.rack[0];
  assert.equal(r.what, "Assembled on the rack · waiting to go to Mechanical");
  assert.equal(r.act, "rack");
  assert.match(r.todo, /Send it off the rack to Mechanical/);
  const p = L.problem[0];
  assert.equal(p.what, "Problem: Motor noise (+1 more)", "oldest open job first, the rest counted");
  assert.equal(p.who, "raised by Ravi Kumar · from Trial · for Electrical");
  assert.equal(p.todo, "Electrical must fix it, then mark it Work completed.");
  assert.equal(p.act, "jobs");
  const pa = L.parts[0];
  assert.equal(pa.what, "Part missing: Bearing 6205 × 3 (+1 more)", "remaining qty (4 − 1 received)");
  assert.equal(pa.who, "owed by Stores");
  assert.equal(pa.todo, "Ask Stores to give the parts for this machine.");
  const l = L.late[0];
  assert.equal(l.what, "Late in Mechanical · over its department time");
  assert.equal(l.todo, "Ask Mechanical to finish it and send it to Electrical.");
  assert.equal(l.act, "finish");
});

test("on a rack machine ON HOLD the advice is to release first; oldest first inside a box", () => {
  const held = { ...m3, holdActive: true };
  const L = adminPreviewLists({ ...input, onRackMachines: [held] });
  assert.match(L.rack[0].todo, /^Release the hold first/);
  const a = { ...m1, id: 21, holdAt: ago(1) }; const b = { ...m1, id: 22, holdAt: ago(9) };
  const L2 = adminPreviewLists({ ...input, onHold: [a, b] });
  assert.deepEqual(L2.hold.map((x) => x.m.id), [22, 21]);
});

test("holder name from the saved user, else the history line; dates in IST house format", () => {
  assert.equal(holdByName({ holdBy: "u2" }, users), "sita");
  assert.equal(holdByName({ holdBy: "zz", history: [{ kind: "hold", note: "Put ON HOLD by Mohan: no power" }] }, users), "Mohan");
  assert.equal(holdByName({}, users), "");
  assert.equal(machineName({ id: 7 }), "Machine 7");
  assert.equal(whenText("2026-12-31T10:10:00Z"), "31 Dec 2026, 3:40 pm");
  assert.equal(sinceText(ago(2.5), NOW), "2h 30m");
  assert.equal(sinceLine("2026-12-31T07:30:00Z", NOW), "since 31 Dec 2026, 1:00 pm · 2h 30m");
  assert.equal(sinceLine(null, NOW), "");
  const empty = adminPreviewLists({});
  for (const k of ADP_KEYS) assert.deepEqual(empty[k], []);
  assert.equal(adminPreviewTotal(empty), 0);
});

test("MachinePage only ADDS the preview, through its own lazy chunk, for Admin / Production Head, with Needs action's own openers", () => {
  const page = readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");
  assert.match(page, /^import \{ AdminPreview \} from "\.\/mtFlowLazy\.jsx";/m, "own import line");
  assert.ok(!/from "\.\/AdminPreview\.jsx"|from "\.\/adminPreview\.js"/.test(page), "never imported statically");
  assert.equal((page.match(/<AdminPreview /g) || []).length, 1);
  assert.match(page, /\{\(!staffMode \|\| isProdHead\) && <DeferredBoard stamp=\{boardStamp\} render=\{\(\) => \(<AdminPreview users=\{allUsers\} rowsInput=\{\{ active, completed, lateNow, onHold, pendingAccept, onRackMachines, pendingItems: pendingHandoverItems, machineHandover, isDispatched, deptOf: ownerOf \}\} noData=\{!dataReady\} acts=\{\{/);
  // the same openers / gates as Needs action (one copy each, same text)
  for (const s of ["release: (m) => setHoldModal({ machine: m, release: true, reason: \"\", busy: false, error: \"\" }),", "canRelease: (m) => canReleaseMachine(m),", "jobs: (m) => setJobsSheet(m.id),", "accept: (h) => openAcceptModal(h),"]) {
    assert.equal(page.split(s).length - 1, 2, `${s} — Needs action + What to do now`);
  }
  const lazy = readFileSync(new URL("../src/modules/machine-tracker/mtFlowLazy.jsx", import.meta.url), "utf8");
  assert.match(lazy, /import\("\.\/AdminPreview\.jsx"\)/);
  assert.match(lazy, /className="adp adp-wait"/, "same-size placeholder while it loads");
  const css = readFileSync(new URL("../src/mt-flow.css", import.meta.url), "utf8");
  assert.match(css, /\.adp\.adp-wait \{ height: 158px;/);
  assert.match(css, /\.adp\.adp-wait \{ height: 244px; \}/);
  const own = readFileSync(new URL("../src/modules/machine-tracker/adminPreview.css", import.meta.url), "utf8");
  assert.match(own, /\.adp-tile \{[^}]*height: 84px;/);
  assert.match(own, /\.adp-tile \{ height: 76px;/);
  assert.ok(!/font-size: (?:[0-9]|1[01])px/.test(own), "no text under 12 px");
});

test("the Ready popup loads as its own chunk (the Machine Tracker page chunk stays inside its size budget)", () => {
  const lp = readFileSync(new URL("../src/app/lazyPages.js", import.meta.url), "utf8");
  assert.match(lp, /^const loadReadyPopup = \(\) => import\("\.\.\/modules\/machine-tracker\/ReadyMachinesPopup\.jsx"\);$/m);
  assert.match(lp, /export const ReadyMachinesPopup = lazyWithOfflineRetry\(\(\) => importWithReload\(loadReadyPopup\)\.then\(\(m\) => m\.ReadyMachinesPopup\), \{ quiet: true \}\);/);
});

test("display only: the preview files hold no store write, no permission rule and no Hindi", () => {
  for (const f of ["adminPreview.js", "AdminPreview.jsx", "adminPreview.css"]) {
    const s = readFileSync(new URL(`../src/modules/machine-tracker/${f}`, import.meta.url), "utf8");
    const code = s.split("\n").filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l)).join("\n");
    assert.ok(!/canDo\(|supabase|upsert|insert\(|logAudit|localStorage\.setItem/.test(code), `${f}: display only`);
    assert.ok(!/[\u0900-\u097F]/.test(code), `${f}: English-only screen text`);
  }
});
