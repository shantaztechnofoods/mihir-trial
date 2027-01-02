// tests/prodHeadTidy.test.mjs — 2027-01-02 (owner 13:32): the Production Head's Machine Tracker top area has no duplicate
// "Send to Mechanical" (blue) buttons; he sends from the Production Rack View below (unchanged), and the Ready machine tap
// opens a self-explanatory "Ready to dispatch" sheet. Browser guard: tests/e2e/prodhead-tidy.mjs.
//   "प्रोडक्शन हेड को ऊपर क्यों दिखाई दे रहा है कि मशीन ट्रैकर में ऑल सेंड टू मैकेनिकल वाला, वो रैक से कर ही सकता है ..."
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { PH_TOP_RACK_SEND, phRackCrateTarget, phRackTarget } from "../src/modules/machine-tracker/prodHeadTidy.js";
import { buildMyWorkToday } from "../src/modules/machine-tracker/mwtBuild.js";
import { myWorkToday } from "../src/modules/machine-tracker/myWorkToday.js";
import { readyInfoFacts, joinedPartnersOf, READY_INFO_TITLE, READY_INFO_EXPLAIN } from "../src/modules/machine-tracker/readyInfoFacts.js";

const rd = (f) => fs.readFileSync(new URL(`../src/modules/machine-tracker/${f}`, import.meta.url), "utf8");

test("PH top: the Awaiting release from rack section (its blue Send buttons) is guarded off — kept in the code (ADD and GUARD)", () => {
  assert.equal(PH_TOP_RACK_SEND, false);
  const mp = rd("MachinePage.jsx");
  assert.match(mp, /\{isProdHead && PH_TOP_RACK_SEND && \(/);
  assert.match(mp, /<Section title="Awaiting release from rack"/, "the section code is kept");
  assert.match(mp, /data-staff-release=\{h\.id\}/, "its button code is kept");
});

test("the rack keeps Send to Mechanical for every role that had it (crate + rack panel, same gate)", () => {
  const mp = rd("MachinePage.jsx");
  assert.match(mp, /data-rack-send/);
  assert.match(mp, /→ Transfer to Mechanical/);
  assert.match(mp, /const canReleaseFromRack = canDo\("machines", "release"\) \|\| isAdminUser;/, "the gate is unchanged");
});

test("My work today: the PH's Assembled — send from rack row lands on the rack crate; a row without a target keeps the old card", () => {
  assert.equal(phRackCrateTarget(4), '[data-mt-rack-section] [data-slot][data-mt-mid="4"]');
  assert.equal(phRackTarget({ id: 4, rackSlot: "M-10-1#1" }), '[data-mt-rack-section] [data-slot][data-mt-mid="4"]');
  assert.equal(phRackTarget({ id: 9 }), "[data-mt-rack-section]", "no rack slot → the Rack View itself");
  const base = { staffMode: true, isProdHead: true, hasDepartments: false, isDeptHead: false, myDepartments: [], headDepartments: [], canReleaseFromRack: true,
    onReleaseHandover: () => {}, canDo: () => false, physicalFamilies: [], bomDefs: {}, itemByCode: {}, machineLog: [{ id: 4, rackSlot: "M-10-1#1" }], startedAll: [{ id: 4, rackSlot: "M-10-1#1" }],
    machineHandover: () => ({ id: 22, toDepartment: "Mechanical", status: "pending", releaseRequired: true }), isAwaitingRelease: (h) => !!(h && h.releaseRequired && !h.releasedAt),
    calledJobsFor: () => [], pendingHandoverItems: [], currentUser: { role: "Production Head" } };
  const w = buildMyWorkToday(base);
  const row = w.groups.flatMap((g) => g.rows).find((r) => r.key === "release");
  assert.equal(row.n, 1);
  assert.equal(row.target, '[data-mt-rack-section] [data-slot][data-mt-mid="4"]');
  const old = myWorkToday({ mode: "prodHead", departments: [], toRelease: [{ mid: 7, dept: "Mechanical" }] });
  assert.match(old.groups[0].rows[0].target, /Awaiting release from rack.*data-mt-mid="7"/);
});

test("Ready to dispatch sheet: title, the one-line explanation, BOM, serial, trial certificate, joined partner", () => {
  const tr = { id: 15, bomKey: "TR", bomLabel: "Tray Rack", serialNo: "TR15", status: "completed", stage: "Ready", completedDate: "01 Jan 2027", trialGroupId: "g1",
    trialCertificate: { trialDate: "2027-01-01", trialByName: "Mahesh" } };
  const tc = { id: 16, bomKey: "TC", serialNo: "TC16", status: "completed", trialGroupId: "g1" };
  const f = readyInfoFacts(tr, [tr, tc, { id: 9, bomKey: "X", trialGroupId: "g2" }]);
  assert.equal(f.title, "Ready to dispatch"); assert.equal(READY_INFO_TITLE, f.title);
  assert.equal(f.explain, "This machine passed Trial and is in store, ready to dispatch."); assert.equal(READY_INFO_EXPLAIN, f.explain);
  assert.equal(f.machine, "TR · TR15");
  const by = Object.fromEntries(f.rows.map((r) => [r.key, r.value]));
  assert.equal(by.bom, "TR · Tray Rack");
  assert.equal(by.serial, "TR15");
  assert.equal(by.ready, "01 Jan 2027");
  assert.match(by.trial, /^Passed on 01 Jan 2027 · signed by Mahesh · certificate on file$/);
  assert.equal(by.joined, "TC · TC16");
  assert.equal(f.hasCertificate, true);
  const solo = readyInfoFacts({ id: 1, bomKey: "M", status: "completed" }, []);
  assert.equal(solo.rows.find((r) => r.key === "joined"), undefined, "not joined → no Joined row");
  assert.equal(solo.rows.find((r) => r.key === "trial").value, "Passed (no certificate on file)");
  assert.equal(solo.rows.find((r) => r.key === "serial").value, "—");
  assert.deepEqual(joinedPartnersOf(null, []), []);
});

test("Ready to dispatch sheet: ONE primary Dispatch (same gate as the row's) + View report / View trial certificate; the row's Dispatch is kept", () => {
  const dc = rd("DispatchControls.jsx");
  assert.match(rd("ReadyInfoSheet.jsx"), /const onDispatch = api && canDispatch\(api\.canDo\) && canBeDispatched\(machine\) && openSheet \?/);
  assert.match(dc, /data-ready-info-open=\{m\.id\} onClick=\{\(\) => openSheet\(m, true\)\}/);
  const dl = rd("dispatchLazy.jsx");
  assert.match(dl, /open && open\.info && <SafeBoundary name="ready-info-sheet"/);
  assert.match(dl, /open && !open\.info && <SafeBoundary name="dispatch-sheet"/, "the Dispatch sheet is still hosted (and opened by the info sheet's Dispatch)");
  assert.match(dc, /<ReadyRowButton machine=\{m\} openSheet=\{openSheet\} \/>/, "the row's own Dispatch button stays");
  const sh = rd("ReadyInfoSheet.jsx");
  assert.equal((sh.match(/data-ready-info-dispatch=/g) || []).length, 1);
  assert.match(sh, /data-ready-info-report/);
  assert.match(rd("DispatchSheet.jsx"), /data-dispatch-explain/);
  const mp = rd("MachinePage.jsx");
  assert.match(mp, /onReport=\{canOpenRep\("company"\) \?/, "View report follows the Report Master gate (no permission widened)");
});
