// Restore: features hidden / removed without the owner's yes (UI / roles).
// Owner approval 2026-12-07 17:29: "the features that were removed to make things
// look nicer should be brought back, in Trial and Live". Each test below fails on
// main before this PR and passes after it. The browser proof is
// tests/e2e/restore-hidden-ui.mjs. Permission checks stay: handler refusals are
// tested in tests/outwardBomPermissions.test.mjs, RLS is unchanged.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { visibleNotifications, activeNotifications } from "../src/app/layout/notifAccess.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const outward   = read("src/modules/outward/OutwardPage.jsx");
const drawer    = read("src/modules/bom/BOMDrawer.jsx");
const handlers  = read("src/modules/bom/handlers.js");
const dash      = read("src/modules/dashboard/DashboardPage.jsx");
const app       = read("src/app/App.jsx");
const inventory = read("src/modules/item-master/InventoryPage.jsx");
const pipeline  = read("src/modules/order-pipeline/OrderPipelinePage.jsx");

test("item 8: Outward ⋮ BOM menu (Edit/View, Duplicate, Archive) is shown to outward.bom logins again (before ce54936)", () => {
  const either = String.raw`\(canDo\("outward","editBOM"\) \|\| canDo\("outward","bom"\)\)`;
  assert.match(outward, new RegExp(String.raw`\{${either} && \(\s*<button onClick=\{\(\) => \{ setActionsKey\(null\); setActiveSerial\(""\); setFillTarget\(null\); setOpenBOM\(bomKey\); \}\}`));
  assert.match(outward, new RegExp(String.raw`onDuplicateBOM && ${either} && \(`));
  assert.match(outward, new RegExp(String.raw`onDeleteBOM && computeBOMDeletionInfo && ${either} && \(`));
  assert.match(outward, />View BOM</, "logins without editBOM see it as View BOM");
  // ...and the permission checks are kept: drawer edit needs editBOM, the
  // handlers refuse Duplicate / Archive without editBOM (RLS unchanged).
  assert.match(drawer, /\{!rackSet && canEditBOM && \(/);
  assert.match(handlers, /const noEditBOM = \(what\) => \(typeof canDo === "function" && !canDo\("outward", "editBOM"\)\)/);
  assert.match(handlers, /const denied = noEditBOM\("Duplicate BOM"\);\s+if \(denied\) return denied;/);
  assert.match(handlers, /const denied = noEditBOM\("Archive BOM"\);\s+if \(denied\) return denied;/);
});

test("item 9: Dashboard PO tiles and the Pending PO Approvals card are shown to every Dashboard role again (before 0bf46b2)", () => {
  assert.match(dash, /const kpisShown = kpis;/);
  assert.doesNotMatch(dash, /showPOs/);
  assert.doesNotMatch(dash, /kpis\.filter\(\(k\) => k\.nav !== "pipeline"\)/);
  assert.match(dash, /Pending PO Approvals/);
  // the links stay role-aware (a role that can't open Order Pipeline gets no jump)
  assert.match(dash, /\{canOpen\("pipeline"\) && <button onClick=\{\(\) => go\("pipeline"\)\} className="btn-ghost text-\[11px\] px-3 py-1\.5 rounded-lg">Open Pipeline →<\/button>\}/);
});

test("item 10: bell + Global Search show every alert / result type to every login again, Production included (before 0bf46b2)", () => {
  assert.match(app, /const visibleNotifs = visibleNotifications\(notifications, null\);/);
  assert.match(app, /const activeNotifs  = activeNotifications\(notifications, null, dismissedIds\);/);
  assert.doesNotMatch(app, /visibleNotifications\(notifications, canOpenPage\)/);
  const search = app.slice(app.indexOf("<GlobalSearch"), app.indexOf("/>", app.indexOf("<GlobalSearch")));
  assert.doesNotMatch(search, /canOpen=/, "no page filter on search result types");
  // a tap still opens only an allowed page
  assert.match(app, /const openPageIfAllowed = \(id\) => \{ if \(canOpenPage\(id\)\) setActivePage\(id\); \};/);
  // what a Production login (pages: machines) now gets in its bell
  const list = [
    { id: "critical-A", type: "critical" }, { id: "warning-B", type: "warning" },
    { id: "approval-PO1", type: "approval" }, { id: "followup-F1", type: "followup" },
  ];
  assert.deepEqual(visibleNotifications(list, null).map((n) => n.type), ["critical", "warning", "approval", "followup"]);
  assert.equal(activeNotifications(list, null, new Set(["approval-PO1"])).length, 3);
});

test("item 11: Item Master ATTENTION panel is expanded by default again, phones too (before 17b9dbe)", () => {
  assert.match(inventory, /const \[attentionOpen, setAttentionOpen\] = useState\(true\);/);
  assert.doesNotMatch(inventory, /matchMedia\("\(max-width: 768px\)"\)\.matches\) return false/);
  assert.doesNotMatch(inventory, /erp_inventory_attention_open/, "no stored 'collapsed' preference that keeps it hidden");
  assert.match(inventory, /aria-expanded=\{attentionOpen\}/, "the Hide/Show toggle is still there");
});

test("item 12: Order Pipeline Low Stock column shows ALL rows again, no '+N more' (before b4436f2)", () => {
  assert.match(pipeline, /\{lowStock\.map\(item => \{/);
  assert.doesNotMatch(pipeline, /LOW_STOCK_COLLAPSED_LIMIT/);
  assert.doesNotMatch(pipeline, /more items`/);
  assert.doesNotMatch(pipeline, /lowStock\.slice\(/);
});

test("item 16: Clear Demo Data button is visible on phones again (before e4a2e99); still Super Admin / Admin only", () => {
  const i = inventory.indexOf("<LeadIcon e=\"🧹\" />Clear Demo Data\n          </button>");
  assert.ok(i > 0);
  const btn = inventory.slice(inventory.lastIndexOf("<button", i), i);
  assert.doesNotMatch(btn, /hidden sm:flex/);
  assert.match(btn, /transition-all flex min-w-max whitespace-nowrap items-center gap-1\.5/);
  assert.match(inventory, /\{canClearDemoData && canDo\("inventory","delete"\) && \(\s*<button onClick=\{\(\) => setShowClearDemo\(true\)\}/);
});

test("item 17: a BOM can be issued without a serial again (kit issue, before ce54936); still needs outward.bom", () => {
  assert.match(drawer, /const canIssueStock = canDo\("outward", "bom"\);/);
  assert.doesNotMatch(drawer, /canIssueStock = canDo\("outward", "bom"\) && !!\(serialNo/);
  assert.doesNotMatch(drawer, /close this and use Open BOM \(Issue\) with a serial number/);
  assert.match(drawer, /canDo = \(\) => false \}\) \{/, "default still denies");
  // no serial → no machine record (the pre-ce54936 branches are intact)
  assert.match(drawer, /const needsMachine = !!serialNo && /);
  assert.match(drawer, /const deptDurations = serialNo \? buildDeptDurations\(\) : null;/);
});
