// 2026-12-16 — feat/dashboard-polish (premium-polish.md #3, #6, #11). UI only.
//  (a) Analytics: every PO category gets its own colour (was grey for all but three).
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

// ── (e) PO chart craft ─────────────────────────────────────────────────────
test("PO Value chart: ₹ ticks via fmtVal, a ₹ + PO-count tooltip, solid bars", () => {
  const src = read("src/modules/analytics/AnalyticsPage.jsx");
  assert.match(src, /tickFormatter=\{\(v\) => fmtVal\(\(Number\(v\) \|\| 0\) \* 1000\)\}/);
  assert.match(src, /<Tooltip content=\{<POValueTooltip fmt=\{fmtVal\} \/>\}/);
  assert.match(src, /dataKey="value" name="PO Value \(₹K\)" fill="#2E50D6"/);
  assert.doesNotMatch(src, /fill="#2E50D620"/, "PO bars are a 12% tint again");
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

// Fix 2026-12-16 (Trial main e2e big-ui shard 6/7): the phone stage switcher labels were 11.5 px;
// the phone rule is no text under 12 px.
test("Order Pipeline phone stage labels are at least 12 px", () => {
  const css = readFileSync(new URL("../src/modules/order-pipeline/order-pipeline.css", import.meta.url), "utf8");
  const m = css.match(/\.pipe-stage-label\s*\{[^}]*font-size:\s*([\d.]+)px/);
  assert.ok(m, "pipe-stage-label sets a px font-size");
  assert.ok(Number(m[1]) >= 12, `pipe-stage-label is ${m[1]} px, must be >= 12`);
});
