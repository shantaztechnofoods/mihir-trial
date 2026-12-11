// tests/lowStockDrafts.test.mjs — IDEA-1 (2026-12-11) "Create draft POs for low stock".
// Grouping by default vendor, suggested qty = reorder level − stock (rounded up), Unassigned items never
// created, drafts only through the existing PO-create handler, the permission guard and the summary audit.
// Browser half: tests/e2e/low-stock-drafts.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  suggestedDraftQty, draftTargetLevel, draftLineRate, resolveDefaultVendor, groupLowStockByVendor,
  buildDraftPO, createLowStockDrafts, canCreateLowStockDrafts, lowStockDraftsAuditEntry, zeroRateDraftLines,
  LOW_STOCK_DRAFTS_BUTTON, LOW_STOCK_DRAFTS_AUDIT,
} from "../src/modules/order-pipeline/lowStockDrafts.js";

const V = [
  { id: "v-acme", name: "Acme Tools" },
  { id: "v-bharat", name: "Bharat Steel" },
];
const link = (vendorId, vendorName, role = "Preferred") => ({ vendorId, vendorName, role });
const it = (code, extra = {}) => ({ code, name: `Item ${code}`, unit: "Nos", stock: 0, min: 10, status: "critical", ...extra });

test("suggested qty = reorder level − current stock, rounded up", () => {
  assert.equal(suggestedDraftQty(it("A", { stock: 3, min: 0, reorderLevel: 10 })), 7);
  assert.equal(suggestedDraftQty(it("B", { stock: 2.4, min: 0, reorderLevel: 10 })), 8, "7.6 rounds up to 8");
  assert.equal(suggestedDraftQty(it("C", { stock: 0.5, min: 4, reorderLevel: 0 })), 4, "no reorder level → minimum stock is the level");
  assert.equal(suggestedDraftQty(it("D", { stock: 1, min: 12, reorderLevel: 5 })), 11, "minimum stock wins when it is higher");
  assert.equal(suggestedDraftQty(it("E", { stock: -2, min: 5 })), 7, "negative stock is ordered back up to the level");
  assert.equal(suggestedDraftQty(it("F", { stock: 10, min: 10 })), 0, "at the level → 0, never negative");
  assert.equal(suggestedDraftQty(it("G", { stock: 20, min: 10 })), 0);
  assert.equal(suggestedDraftQty({ code: "H", stock: "x", min: "6" }), 6, "bad numbers count as 0");
  assert.equal(draftTargetLevel({ min: 3, reorderLevel: 9 }), 9);
});

test("line rate: last purchase rate, else default rate, else 0", () => {
  assert.equal(draftLineRate({ lastPurchaseRate: 12, defaultPurchaseRate: 9 }), 12);
  assert.equal(draftLineRate({ lastPurchaseRate: 0, defaultPurchaseRate: 9 }), 9);
  assert.equal(draftLineRate({}), 0);
});

test("default vendor = 1st linked vendor by preference; legacy vendorId / name; never 'first vendor in the list'", () => {
  assert.equal(resolveDefaultVendor(it("A", { vendorLinks: [link("v-bharat", "Bharat Steel", "Backup"), link("v-acme", "Acme Tools", "Preferred")] }), V).id, "v-acme");
  assert.equal(resolveDefaultVendor(it("B", { vendorLinks: [link("v-gone", "Bharat Steel")] }), V).id, "v-bharat", "link id missing → its name");
  assert.equal(resolveDefaultVendor(it("C", { vendorId: "v-bharat" }), V).id, "v-bharat");
  assert.equal(resolveDefaultVendor(it("D", { vendor: "acme tools" }), V).id, "v-acme");
  assert.equal(resolveDefaultVendor(it("E", { vendor: "—" }), V), null);
  assert.equal(resolveDefaultVendor(it("F"), V), null, "no vendor at all → null, not V[0]");
  assert.equal(resolveDefaultVendor(it("G", { vendorLinks: [link("v-x", "Unknown Co")] }), V), null, "vendor not in the Vendor list → null");
});

test("grouping: one group per default vendor, Unassigned and nothing-to-order kept apart", () => {
  const low = [
    it("A1", { vendorLinks: [link("v-acme", "Acme Tools")], stock: 2, min: 10 }),
    it("B1", { vendorLinks: [link("v-bharat", "Bharat Steel")], stock: 1, min: 4 }),
    it("A2", { vendorLinks: [link("v-acme", "Acme Tools")], stock: 0, min: 5, lastPurchaseRate: 7 }),
    it("U1", { stock: 1, min: 6 }),
    it("U2", { vendor: "Nobody Pvt Ltd", stock: 0, min: 2 }),
    it("Z1", { vendorLinks: [link("v-acme", "Acme Tools")], stock: 5, min: 5, status: "warning" }),
    it("A1", { vendorLinks: [link("v-acme", "Acme Tools")], stock: 2, min: 10 }), // duplicate code
  ];
  const { groups, unassigned, nothingToOrder } = groupLowStockByVendor(low, V);
  assert.deepEqual(groups.map((g) => g.vendor.name), ["Acme Tools", "Bharat Steel"], "most items first");
  assert.deepEqual(groups[0].items.map((l) => [l.item.code, l.qty, l.rate]), [["A1", 8, 0], ["A2", 5, 7]]);
  assert.deepEqual(groups[1].items.map((l) => [l.item.code, l.qty]), [["B1", 3]]);
  assert.deepEqual(unassigned.map((u) => [u.item.code, u.qty]), [["U1", 5], ["U2", 2]]);
  assert.deepEqual(nothingToOrder.map((n) => n.item.code), ["Z1"]);
  assert.deepEqual(zeroRateDraftLines(groups[0]).map((l) => l.item.code), ["A1"]);
  assert.deepEqual(groupLowStockByVendor(null, V), { groups: [], unassigned: [], nothingToOrder: [] });
});

test("a draft is shaped like the PO wizard's Save Draft: status draft, vendor id, lines, GST totals", () => {
  const { groups } = groupLowStockByVendor([
    it("A1", { vendorLinks: [link("v-acme", "Acme Tools")], stock: 2, min: 10, lastPurchaseRate: 10, gstRate: 18 }),
    it("A2", { vendorLinks: [link("v-acme", "Acme Tools")], stock: 4, min: 5, status: "warning", lastPurchaseRate: 100 }),
  ], V);
  const po = buildDraftPO(groups[0], { settings: {}, categoryOf: (c) => (c === "A1" ? "Mechanical" : "Electrical") });
  assert.equal(po.status, "draft", "drafts only — never pending / approved");
  assert.equal(po.vendor, "Acme Tools");
  assert.equal(po.vendorId, "v-acme");
  assert.equal(po.priority, "urgent", "a critical item makes the draft urgent (same as + Create PO)");
  assert.equal(po.lineItems.length, 2);
  assert.deepEqual(po.lineItems.map((l) => [l.code, l.qty, l.rate, l.amount, l.category]), [["A1", 8, 10, 80, "Mechanical"], ["A2", 1, 100, 100, "Electrical"]]);
  assert.equal(po.subtotal, 180);
  assert.ok(po.amount >= po.subtotal, "amount includes GST");
  assert.equal(po.lineItems.every((l) => l.attachDesign === false), true);
  assert.equal("id" in po, false, "the PO number is left to the existing handler");
});

test("permission guard: only canDo('pipeline','create') may create drafts", async () => {
  assert.equal(canCreateLowStockDrafts(() => true), true);
  assert.equal(canCreateLowStockDrafts((m, a) => m === "pipeline" && a === "create"), true);
  assert.equal(canCreateLowStockDrafts((m, a) => !(m === "pipeline" && a === "create")), false);
  assert.equal(canCreateLowStockDrafts(undefined), false);
  assert.equal(canCreateLowStockDrafts(() => "yes"), false, "only a real true counts");
  let calls = 0;
  const { groups } = groupLowStockByVendor([it("A1", { vendorLinks: [link("v-acme", "Acme Tools")] })], V);
  const r = await createLowStockDrafts(groups, { canDo: () => false, getCreatePO: () => async () => { calls++; return { success: true, id: "PO-1" }; } });
  assert.equal(r.refused, true);
  assert.equal(calls, 0, "no PO handler call without the permission");
});

test("drafts go one by one through the existing create handler (fresh handler each time), failures are reported", async () => {
  const { groups } = groupLowStockByVendor([
    it("A1", { vendorLinks: [link("v-acme", "Acme Tools")] }),
    it("A2", { vendorLinks: [link("v-acme", "Acme Tools")] }),
    it("B1", { vendorLinks: [link("v-bharat", "Bharat Steel")] }),
    it("U1"),
  ], V);
  const saved = [];
  let n = 0;
  let inFlight = 0;
  const handlerFor = () => async (data) => {
    inFlight++; assert.equal(inFlight, 1, "never two creates at the same time (the PO-create lock would refuse the second)");
    await new Promise((r) => setTimeout(r, 5));
    inFlight--;
    if (data.vendor === "Bharat Steel") return { success: false, error: "network" };
    n++; saved.push({ id: `PO-${n}`, ...data }); return { success: true, id: `PO-${n}` };
  };
  let handlersAsked = 0;
  const waited = [];
  const r = await createLowStockDrafts(groups, {
    canDo: () => true, settings: {},
    getCreatePO: () => { handlersAsked++; return handlerFor(); },
    afterEach: async (id) => { waited.push(id); },
  });
  assert.deepEqual(r.created, ["PO-1"]);
  assert.deepEqual(r.failed, [{ vendor: "Bharat Steel", error: "network" }]);
  assert.equal(handlersAsked, 2, "the newest handler is read before every PO");
  assert.deepEqual(waited, ["PO-1"]);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].status, "draft");
  assert.deepEqual(saved[0].lineItems.map((l) => l.code), ["A1", "A2"]);
  assert.ok(!saved.some((p) => p.lineItems.some((l) => l.code === "U1")), "Unassigned items are never created");
  const thrown = await createLowStockDrafts(groups.slice(0, 1), { canDo: () => true, getCreatePO: () => async () => { throw new Error("boom"); } });
  assert.deepEqual(thrown.failed, [{ vendor: "Acme Tools", error: "boom" }]);
});

test("summary audit entry", () => {
  const e = lowStockDraftsAuditEntry({ created: ["PO-7", "PO-8"], failed: [{ vendor: "Bharat Steel" }], unassigned: [{ item: { code: "U1" } }] });
  assert.equal(e.type, LOW_STOCK_DRAFTS_AUDIT);
  assert.equal(e.type, "po_low_stock_drafts");
  assert.equal(e.module, "Purchase");
  assert.equal(e.ref, "PO-7");
  assert.match(e.action, /2 created \(PO-7, PO-8\)/);
  assert.deepEqual(e.details, { created: ["PO-7", "PO-8"], failedVendors: ["Bharat Steel"], unassignedItems: ["U1"] });
});

test("the button and the audit handler are guarded by the Order Pipeline create permission", () => {
  const page = readFileSync(new URL("../src/modules/order-pipeline/OrderPipelinePage.jsx", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/app/App.jsx", import.meta.url), "utf8");
  assert.equal(LOW_STOCK_DRAFTS_BUTTON, "Create draft POs for low stock");
  assert.match(page, /lowStock\.length > 0 && canCreateLowStockDrafts\(canDo\) && \(\s*<button[^>]*onClick=\{openLowStockDrafts\}/, "button only for canDo('pipeline','create')");
  assert.match(page, /draftPlan && canCreateLowStockDrafts\(canDo\) && \(/, "sheet only for canDo('pipeline','create')");
  assert.match(page, /const openLowStockDrafts = \(\) => \{\s*if \(!canCreateLowStockDrafts\(canDo\)\) return;/);
  assert.match(page, /getCreatePO: \(\) => createPORef\.current/, "drafts go through the existing onCreatePO (handleCreatePO)");
  assert.match(app, /const handleLowStockDraftsDone = \(entry\) => \{\s*if \(!canDo\("pipeline", "create"\) \|\| !entry\) return;\s*logAudit\(\{ \.\.\.entry, type: "po_low_stock_drafts", module: "Purchase" \}\);/);
  assert.match(app, /onLowStockDraftsDone=\{handleLowStockDraftsDone\}/);
});
