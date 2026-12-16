// 2026-12-16 — feat/dashboard-polish (premium-polish.md #2, #3, #4, #6, #11). UI only.
//  (a) Analytics: every PO category gets its own colour (was grey for all but three).
//  (b) Analytics: the always-empty "Inventory Turnover Rate" half-row is one slim honest line.
//  (c) Dashboard: KPI definitions live in the tile's tooltip + aria-description; numbers unchanged.
//  (d) Order Pipeline: phone stage switcher (pure helpers here; the e2e suites check it is on screen).
//  (e) Analytics: PO chart has ₹ axis ticks, a ₹ tooltip and solid bars.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadJsx } from "./helpers/renderJsx.mjs";
import { categoryColors, CATEGORY_PALETTE, OTHER_COLOR } from "../src/modules/analytics/chartColors.js";
import { PIPELINE_STAGES, pipelineStageTabs, activeStageIndex } from "../src/modules/order-pipeline/pipelineStages.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const jsx = loadJsx({
  Dash: "src/modules/dashboard/DashboardPage.jsx",
  Analytics: "src/modules/analytics/AnalyticsPage.jsx",
});

// ── (a) category colours ────────────────────────────────────────────────────
test("every category has its own colour; only 'Other' is grey", () => {
  const names = ["Electrical", "Mechanical", "Sheet Metal", "Hardware", "Packaging", "R&D", "Pneumatics", "Other"];
  const c = categoryColors(names);
  assert.equal(c.Other, OTHER_COLOR);
  const real = names.filter((n) => n !== "Other").map((n) => c[n]);
  assert.equal(new Set(real).size, real.length, "two categories share a colour");
  assert.ok(real.every((h) => h !== OTHER_COLOR), "a real category is drawn grey");
});

test("known categories keep their hue; colour follows the name, never the spend order", () => {
  const a = categoryColors(["Mechanical", "Electrical", "R&D", "Sheet Metal", "Hardware"]);
  assert.equal(a.Mechanical, "#2E50D6");
  assert.equal(a.Electrical, "#D97706");
  const b = categoryColors(["Hardware", "Sheet Metal", "R&D", "Electrical", "Mechanical"]);   // other order
  assert.deepEqual(a, b);
  // a fixed category missing from the set does not hand its slot to another one
  const only = categoryColors(["Hardware"]);
  assert.ok(![CATEGORY_PALETTE[0], CATEGORY_PALETTE[1], CATEGORY_PALETTE[2]].includes(only.Hardware));
});

test("categoryColors is safe on bad input and falls back to grey past the palette", () => {
  assert.deepEqual(categoryColors(null), {});
  assert.deepEqual(categoryColors([null, "", undefined]), {});
  const many = Array.from({ length: 12 }, (_, i) => `Cat ${String(i).padStart(2, "0")}`);
  const c = categoryColors(many);
  assert.equal(Object.keys(c).length, 12);
  assert.equal(new Set(many.slice(0, 5).map((n) => c[n])).size, 5);   // 5 free slots, all different
  assert.equal(c["Cat 11"], OTHER_COLOR);
});

test("Analytics page uses categoryColors and draws each category's legend square in its own colour", async () => {
  const src = read("src/modules/analytics/AnalyticsPage.jsx");
  assert.match(src, /const catColors = categoryColors\(Object\.keys\(catSpend\)\);/);
  assert.doesNotMatch(src, /catColors\[name\] \|\| "#6b7280"/, "the grey fallback for unknown categories is back");
  const { render, Analytics } = await jsx;
  const line = (category, amount) => ({ code: category, category, qty: 1, rate: amount, amount });
  const pos = [{ id: "PO-1", status: "approved", date: "2026-12-01", amount: 900,
    lineItems: [line("Electrical", 300), line("Sheet Metal", 200), line("Hardware", 150), line("Packaging", 100), line("Mechanical", 150)] }];
  const html = render(Analytics.AnalyticsPage, { items: {}, pos });
  const squares = [...html.matchAll(/w-2\.5 h-2\.5 rounded-sm" style="background:(#[0-9a-fA-F]{6})/g)].map((m) => m[1]);
  const catSquares = squares.slice(0, 5);   // Spend by Category legend comes before Stock Status
  assert.equal(new Set(catSquares).size, 5, `category legend colours repeat: ${catSquares}`);
  assert.ok(!catSquares.includes(OTHER_COLOR));
});

// ── (b) turnover: one slim, honest line ────────────────────────────────────
test("Inventory Turnover is a slim note (no empty chart, no sample figures); the PO chart has the full row", async () => {
  const src = read("src/modules/analytics/AnalyticsPage.jsx");
  assert.doesNotMatch(src, /<AreaChart data=\{\[\]\}>/, "the always-empty turnover chart is back");
  assert.doesNotMatch(src, /turnoverData\}/, "turnover must never plot the sample figures");
  const { render, Analytics } = await jsx;
  const html = render(Analytics.AnalyticsPage, { items: {}, pos: [] });
  assert.match(html, /data-chart-empty="turnover"/);
  assert.match(html, /Inventory Turnover Rate/);
  assert.match(html, /Not enough data yet/);
  assert.match(html, /PO Value by Month/);
});

// ── (e) PO chart craft ─────────────────────────────────────────────────────
test("PO Value chart: ₹ ticks via fmtVal, a ₹ + PO-count tooltip, solid bars", () => {
  const src = read("src/modules/analytics/AnalyticsPage.jsx");
  assert.match(src, /tickFormatter=\{\(v\) => fmtVal\(\(Number\(v\) \|\| 0\) \* 1000\)\}/);
  assert.match(src, /<Tooltip content=\{<POValueTooltip fmt=\{fmtVal\} \/>\}/);
  assert.match(src, /dataKey="value" name="PO Value \(₹K\)" fill="#2E50D6"/);
  assert.doesNotMatch(src, /fill="#2E50D620"/, "PO bars are a 12% tint again");
});

// ── (c) KPI tiles: definition in tooltip / aria-description ────────────────
test("Dashboard KPI tiles keep every number and put the definition in title + aria-description", async () => {
  const src = read("src/modules/dashboard/DashboardPage.jsx");
  assert.match(src, /title=\{kpi\.hint\} aria-description=\{kpi\.hint\}/);
  assert.match(src, /<div className="dash-tile-sub">\{kpi\.caption\}<\/div>/);
  const { render, Dash } = await jsx;
  const items = { A: [{ code: "A1", name: "Bolt", stock: 0, min: 5, status: "critical" }, { code: "A2", name: "Nut", stock: 4, min: 5, status: "warning" },
    { code: "A3", name: "Pin", stock: 50, min: 5, status: "safe" }] };
  const pos = [{ id: "PO-1", status: "approved", amount: 1000, lineItems: [] }, { id: "PO-2", status: "pending", amount: 500, lineItems: [] }];
  const html = render(Dash.DashboardPage, { canView: () => true, items, pos });
  for (const label of ["Total SKUs", "Critical Stock", "Pending POs", "Open PO Value", "In Production", "Machines Ready", "Pending Materials", "Pending Approvals", "In Follow Up"]) {
    assert.match(html, new RegExp(`dash-tile-label">${label}<`), `tile ${label} missing`);
  }
  assert.match(html, /aria-description="Approved or ordered POs not fully received yet/);
  assert.match(html, /title="POs in pending, review or draft: awaiting approval\."/);
  // number captions are shown unchanged
  assert.match(html, /dash-tile-sub">1 safe</);
  assert.match(html, /dash-tile-sub">1 warning</);
  // long definitions are short on screen, full in the tooltip
  assert.match(html, /dash-tile-sub">to receive</);
  assert.match(html, /dash-tile-sub">being built</);
  assert.ok((html.match(/class="dash-tile[ "]/g) || []).length >= 9);
});

// ── (d) Order Pipeline phone stage switcher ────────────────────────────────
test("pipelineStageTabs: the 5 board columns in order, counts made safe", () => {
  assert.deepEqual(PIPELINE_STAGES.map((s) => s.title), ["Low Stock", "PO Approval", "Make Order", "Follow Up", "Received"]);
  const t = pipelineStageTabs({ low: 3, approval: "2", order: null, followup: -1, received: 4.7 });
  assert.deepEqual(t.map((s) => s.count), [3, 2, 0, 0, 4]);
  assert.deepEqual(pipelineStageTabs(undefined).map((s) => s.count), [0, 0, 0, 0, 0]);
});

test("activeStageIndex picks the column whose left edge is nearest the scroll position", () => {
  const lefts = [16, 378, 740, 1102, 1464];   // columns of 346 px + 16 px gap, board padding 16
  assert.equal(activeStageIndex(0, lefts, 16), 0);
  assert.equal(activeStageIndex(362, lefts, 16), 1);
  assert.equal(activeStageIndex(500, lefts, 16), 1);
  assert.equal(activeStageIndex(600, lefts, 16), 2);
  assert.equal(activeStageIndex(99999, lefts, 16), 4);
  assert.equal(activeStageIndex(100, [], 16), 0);
  assert.equal(activeStageIndex(NaN, null), 0);
});

test("Order Pipeline renders the stage switcher above the same 5 columns", () => {
  const src = read("src/modules/order-pipeline/OrderPipelinePage.jsx");
  assert.match(src, /data-pipeline-stages=""/);
  assert.equal((src.match(/data-pipeline-col="[1-5]"/g) || []).length, 5);
  assert.match(src, /ref=\{boardRef\} onScroll=\{onBoardScroll\}/);
  const css = read("src/modules/order-pipeline/order-pipeline.css");
  assert.match(css, /\.pipe-stages \{ display: none; \}/, "the switcher must stay hidden on desktop / tablet");
  assert.match(css, /@media screen and \(max-width: 767\.98px\)/);
});
