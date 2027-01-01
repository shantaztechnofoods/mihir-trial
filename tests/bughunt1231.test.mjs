// Bug-hunt batch 31 Dec (owner 2026-12-31 15:08: "15-20 एजेंट लगा दो काम पे, वो गलती ढूंढ के ठीक करे").
// Each block fails on origin/main 5278d66c and passes with the fix. The BOM save roll-back (D) is in
// tests/bomSaveRollback.test.mjs (needs module mocks).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { lateMachines } from "../src/modules/machine-tracker/lateMachines.js";
import { todayCounts } from "../src/modules/machine-tracker/mtUx.js";
import { pendingHandoverOf, isParkedOnRack } from "../src/utils/ownerDept.js";
import { buildProductionLine } from "../src/modules/dashboard/productionLine.js";
import { partsArrivedForIssue, partsArrivedExcept } from "../src/modules/pending-stock/partsArrivedIssue.js";
import { storeToGiveList, toGiveEmptyText } from "../src/modules/pending-stock/storeToGive.js";
import { wholeDefaultQty, qtyStepFor, wholeQtyProblem } from "../src/shared/qtyRules.js";
import { stockCorrectionPreview } from "../src/modules/item-master/stockCorrection.js";
import { receiveRowProblems } from "../src/modules/order-pipeline/receiveQtyCheck.js";
import { buildReceiveRows } from "../src/utils/poReceive.js";
import { bomLineWholeProblems } from "../src/modules/bom/bomLineQty.js";
import { storeDeskDept, storeDeskWaitLabel } from "../src/modules/machine-tracker/storeDeskRows.js";
import { initialOpenPage, readOpenPage, writeOpenPage, rememberedFor, rememberedForOtherUser, OPEN_PAGE_KEY } from "../src/app/openPageMemory.js";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ── A. late counting uses the rule-53 owner (Trial → Ready stays Trial's) ──
const H = (n) => new Date(Date.UTC(2026, 11, 31, 6) - n * 3600e3).toISOString();
const NOW = Date.UTC(2026, 11, 31, 6);
const mach = (id, dept, x = {}) => ({ id, bomKey: "M-10", serialNo: `SN-${id}`, status: "active", stage: dept, currentDepartment: dept, departmentEnteredAt: H(30), ...x });
const toReady = { id: 72, machineId: 9, status: "pending", fromDepartment: "Trial", toDepartment: "Ready", sentAt: H(5), acceptTimeoutMinutes: 120 };
const toTrial = { id: 71, machineId: 7, status: "pending", fromDepartment: "Electrical", toDepartment: "Trial", sentAt: H(5), acceptTimeoutMinutes: 120 };
const parked = { id: 32, machineId: 6, status: "pending", fromDepartment: "Assembly", toDepartment: "Mechanical", sentAt: H(5), releaseRequired: true };

test("A: a late Trial → Ready hand-over is Trial's late machine, never Ready's", () => {
  const t9 = mach(9, "Trial", { pendingHandoverId: 72 });
  const hos = [toReady];
  const handoverOf = (m) => pendingHandoverOf(m, hos);
  assert.equal(lateMachines({ machines: [t9], depts: ["Trial"], isLate: () => true, handoverOf, isParked: isParkedOnRack }).length, 1, "Trial login sees it");
  assert.equal(lateMachines({ machines: [t9], depts: ["Ready"], isLate: () => true, handoverOf, isParked: isParkedOnRack }).length, 0, "Ready does not");
});

test("A: receiver-owned and rack-parked hand-overs keep their owner (unchanged)", () => {
  const m7 = mach(7, "Electrical", { pendingHandoverId: 71 });
  const m6 = mach(6, "Assembly", { pendingHandoverId: 32 });
  const hos = [toTrial, parked];
  const handoverOf = (m) => pendingHandoverOf(m, hos);
  const late = (depts) => lateMachines({ machines: [m7, m6], depts, isLate: () => true, handoverOf, isParked: isParkedOnRack }).map((m) => m.id);
  assert.deepEqual(late(["Trial"]), [7]);
  assert.deepEqual(late(["Electrical"]), []);
  assert.deepEqual(late(["Assembly"]), [6]);
  assert.deepEqual(late(["Mechanical"]), []);
});

test("A: Machine Tracker late list and the Today line (todayCounts) agree for every department", () => {
  const machines = [mach(9, "Trial", { pendingHandoverId: 72 }), mach(7, "Electrical", { pendingHandoverId: 71 }), mach(6, "Assembly", { pendingHandoverId: 32 }), mach(5, "Mechanical")];
  const handovers = [toReady, toTrial, parked];
  const handoverOf = (m) => pendingHandoverOf(m, handovers);
  for (const d of ["Assembly", "Mechanical", "Electrical", "Trial", "Ready"]) {
    const a = lateMachines({ machines, depts: [d], isLate: () => true, handoverOf, isParked: isParkedOnRack }).length;
    const b = todayCounts({ handovers, machines, depts: [d], now: new Date(NOW), isLate: () => true, isParked: isParkedOnRack }).late;
    assert.equal(a, b, d);
  }
});

test("A: Dashboard counts a late Trial → Ready accept as Trial's hold, Ready keeps its '+1 coming'", () => {
  const line = buildProductionLine({ machines: [mach(9, "Trial", { pendingHandoverId: 72 })], handovers: [toReady], settings: {}, now: NOW });
  const st = (k) => line.stages.find((s) => s.key === k);
  assert.equal(st("Trial").hold, 1);
  assert.equal(st("Ready").hold, 0);
  assert.equal(st("Ready").incoming, 1);
  assert.equal(line.attention[0].department, "Trial");
  // a hand-over to a working department stays the receiver's (rule 53, unchanged)
  const l2 = buildProductionLine({ machines: [mach(7, "Electrical", { pendingHandoverId: 71 })], handovers: [toTrial], settings: {}, now: NOW });
  assert.equal(l2.stages.find((s) => s.key === "Trial").hold, 1);
  assert.equal(l2.attention[0].department, "Trial");
});

// ── B. a Stores-owed part shows once on Pending Stock ──
const owed = (id, machineId, itemCode, qty, raisedAt) => ({ id, machineId, itemCode, itemName: itemCode, qty, raisedAt, status: "open", kind: "owed", assignedDepartment: "Stores", source: "not_issued", receivedQty: 0 });
const machinesB = [{ id: 1, serialNo: "SN-1", currentDepartment: "Mechanical" }, { id: 2, serialNo: "SN-2", currentDepartment: "Trial" }];
const itemsB = { Mechanical: [{ code: "GBX", name: "Gearbox", unit: "Nos", stock: 5 }] };

test("B: Parts arrived leaves out every job the To give list shows (one Issue now per part)", () => {
  const jobs = [owed(1, 1, "GBX", 2, "2026-12-01"), owed(2, 2, "GBX", 9, "2026-12-02")];
  const all = partsArrivedForIssue({ jobs, machines: machinesB, items: itemsB });
  assert.equal(all.rows.length, 1, "fixture: job 1 is ready in both lists on main");
  const give = storeToGiveList({ jobs, machines: machinesB, items: itemsB });
  assert.equal(give.filter((r) => r.ready).length, 1);
  const shown = partsArrivedExcept({ jobs, machines: machinesB, items: itemsB }, give.map((r) => r.jobId));
  assert.deepEqual(shown, { rows: [], waiting: 0 }, "nothing repeated, so the panel renders nothing");
  // a job To give does not list stays
  const other = partsArrivedExcept({ jobs, machines: machinesB, items: itemsB }, [2]);
  assert.deepEqual(other.rows.map((r) => r.jobId), [1]);
  assert.equal(other.waiting, 0);
  assert.deepEqual(partsArrivedExcept({ jobs, machines: machinesB, items: itemsB }, null), all, "no exclusions: unchanged");
});

test("B: Pending Stock passes the To give jobs to Parts arrived", () => {
  const src = read("src/modules/pending-stock/PendingPage.jsx");
  assert.match(src, /<PartsArrivedPanel [^>]*excludeJobIds=\{toGiveIds\}/);
  assert.match(src, /const toGiveIds = useMemo\(\(\) => storeToGiveList\(/);
  assert.match(read("src/modules/pending-stock/PartsArrivedPanel.jsx"), /partsArrivedExcept\(\{ jobs, machines, items \}, excludeJobIds\)/);
});

test("B: 'Nothing is owed to any machine' only when no part is owed at all", () => {
  assert.match(toGiveEmptyText([], []), /^Nothing is owed to any machine/);
  const jobs = [owed(1, 99, "GBX", 2, "2026-12-01")];   // machine not in this screen's list
  assert.equal(storeToGiveList({ jobs, machines: machinesB, items: itemsB }).length, 0);
  assert.equal(toGiveEmptyText(jobs, []), "1 part is owed to machines not shown on this screen.");
  assert.equal(toGiveEmptyText(jobs, [{}]), "");
  assert.match(read("src/modules/pending-stock/StoreToGive.jsx"), /rows\.length === 0 \? emptyText/);
});

// ── C. whole numbers for "Nos" ──
test("C: BOM issue default is rounded DOWN to a whole number for Nos only", () => {
  assert.equal(wholeDefaultQty(2.5, "Nos"), 2);
  assert.equal(wholeDefaultQty(3, "nos"), 3);
  assert.equal(wholeDefaultQty(2.5, "Kg"), 2.5);
  assert.equal(wholeDefaultQty(2.9999999999, "Nos"), 3, "float noise is not floored away");
  assert.equal(qtyStepFor("Nos", "0.1"), "1");
  assert.equal(qtyStepFor("Meter", "0.1"), "0.1");
  const d = read("src/modules/bom/BOMDrawer.jsx");
  assert.match(d, /const maxIssue  = wholeDefaultQty\(Math\.min\(required, available\), inv\?\.unit\);/);
  assert.match(d, /step=\{qtyStepFor\(inv\?\.unit, "0\.1"\)\} value=\{ei\.qty\}/);
  assert.match(d, /const bad = qtyProblem\(qty, inv\.unit\); if \(bad\) \{ setAddErr\(bad\); return; \}/);
  assert.match(d, /bomLineWholeProblems\(editItems, findInv\)/);
});

test("C: BOM lines of a Nos item need whole numbers (message names them)", () => {
  const inv = { A: { unit: "Nos" }, B: { unit: "Kg" } };
  const findInv = (c) => inv[c];
  assert.equal(bomLineWholeProblems([{ code: "A", qty: 2 }, { code: "B", qty: 0.5 }], findInv), "");
  assert.match(bomLineWholeProblems([{ code: "A", qty: 1.5 }], findInv), /whole numbers.*A \(1\.5\)/);
});

test("C: PO Receive goods refuses a decimal Nos qty with a row message; Confirm stays off", () => {
  const rows = buildReceiveRows([{ code: "A", qty: 10, unit: "Nos" }, { code: "B", qty: 5, unit: "Kg" }], ["2.5", "1.5"]);
  const p = receiveRowProblems(rows);
  assert.match(p[0], /whole numbers/);
  assert.equal(p[1], "");
  assert.deepEqual(receiveRowProblems(buildReceiveRows([{ code: "A", qty: 10, unit: "Nos" }], ["0"])), [""]);
  const s = read("src/modules/order-pipeline/ReceiveGoodsSheet.jsx");
  assert.match(s, /disabled=\{busy \|\| nothing \|\| anyProblem\}/);
  assert.match(s, /if \(busy \|\| nothing \|\| anyProblem\) return;/);
});

test("C: Item Master ＋/－ stock box applies the whole-number rule and the 1,000,000 cap", () => {
  const s = read("src/modules/item-master/InventoryPage.jsx");
  assert.match(s, /const qtyBad = parsedN > 0 \? qtyProblem\(parsedN, item\.unit\) : "";/);
  assert.match(s, /if \(!\(parsedN > 0\) \|\| overRemove \|\| qtyBad\) return;/);
});

test("C: Super Admin Correct stock refuses a decimal for Nos (not for other units)", () => {
  assert.equal(stockCorrectionPreview(10, "12.5", "count", "Nos").valid, false);
  assert.match(stockCorrectionPreview(10, "12.5", "count", "Nos").error, /whole numbers/);
  assert.equal(stockCorrectionPreview(10, "12.5", "count", "Kg").valid, true);
  assert.equal(stockCorrectionPreview(10, "12", "count", "Nos").valid, true);
  assert.equal(wholeQtyProblem(2000000, "Nos"), "", "a stock level has no movement cap");
  assert.match(read("src/modules/item-master/ItemDetailModal.jsx"), /stockCorrectionPreview\(item\.stock, corrQty, corrReason, item\.unit\)/);
});

// ── E. store desk ──
test("E: store desk counts a rack machine under Assembly and labels a parked hand-over", () => {
  assert.equal(storeDeskDept("BOM Issued"), "Assembly");
  assert.equal(storeDeskDept("Trial"), "Trial");
  const m = { id: 6 };
  assert.equal(storeDeskWaitLabel(m, [parked]), "On rack — waiting to be sent");
  assert.equal(storeDeskWaitLabel(m, [{ ...parked, releasedAt: H(1) }]), "Waiting to accept");
  assert.equal(storeDeskWaitLabel({ id: 7 }, [toTrial]), "Waiting to accept");
  assert.equal(storeDeskWaitLabel({ id: 8 }, [toTrial]), "");
  // 2027-01-01 (owner 09:54): the department grouping and machine rows moved from StoreDeskView.jsx to
  // storeDeptBoard.js / StoreDeskMore.jsx (department dashboard); the same two rules are checked there.
  const src = read("src/modules/machine-tracker/StoreDeskMore.jsx");
  assert.match(read("src/modules/machine-tracker/storeDeptBoard.js"), /const d = storeDeskDept\(ownerOf\(m\)\);/);
  assert.match(src, /\{waitLabel\(m\)\}<\/span>/);
  assert.ok(!/>Waiting to accept</.test(src), "no hard-coded label left");
});

// ── F. UX ──
test("F: build badge hidden at 600px and below; sidebar bottom fade while more entries are below", () => {
  const g = read("src/shared/ui/glass.css");
  assert.match(g, /@media \(max-width: 600px\) \{\s*#erp-build-badge \{ display: none !important; \}/);
  assert.match(g, /\.app-sidebar nav\[data-more-below\] \{/);
  const sb = read("src/app/layout/Sidebar.jsx");
  assert.match(sb, /data-more-below=\{moreBelow \? "1" : undefined\}/);
});

function fakeStore() { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; }
test("F: the open page is remembered per user for the tab session, safely", () => {
  const ids = ["dashboard", "machines", "inventory"];
  const s = fakeStore();
  assert.equal(initialOpenPage(ids, s), "dashboard");
  writeOpenPage(5, "machines", s);
  assert.equal(initialOpenPage(ids, s), "machines");
  assert.deepEqual(readOpenPage(ids, s), { uid: "5", page: "machines" });
  assert.equal(rememberedFor("5", "machines", ids, s), true);
  assert.equal(rememberedForOtherUser(6, ids, s), true);
  assert.equal(rememberedForOtherUser(5, ids, s), false);
  s.setItem(OPEN_PAGE_KEY, JSON.stringify({ uid: 5, page: "secret-page" }));
  assert.equal(initialOpenPage(ids, s), "dashboard", "unknown page → Dashboard");
  s.setItem(OPEN_PAGE_KEY, "{broken");
  assert.equal(initialOpenPage(ids, s), "dashboard");
  const throwing = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  assert.equal(initialOpenPage(ids, throwing), "dashboard");
  assert.doesNotThrow(() => writeOpenPage(1, "machines", throwing));
  writeOpenPage(null, "machines", s);   // no user: nothing written
  assert.equal(initialOpenPage(ids, s), "dashboard");
  const app = read("src/app/App.jsx");
  assert.match(app, /useState\(\(\) => initialOpenPage\(NAV_PAGE_IDS\)\)/);
  assert.match(app, /writeOpenPage\(currentUser\.id, activePage\)/);
});
