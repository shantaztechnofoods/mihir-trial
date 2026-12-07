// 2026-12-07 — fix/dashboard-analytics-audit-harden: Dashboard, Analytics and Audit Trail
// hardening. Each "bug:" test fails on the code before this PR; each "guard:" test locks
// in behaviour that was already right. Valid input gives the same result as before.
//
// This file runs in a NON-India time zone on purpose: the Audit Trail date filter must
// give the IST calendar day whatever zone the device is set to (owner rule 30 spirit).
process.env.TZ = "America/New_York";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { productionOverview } from "../src/modules/dashboard/dashboardStats.js";
import { buildProductionLine } from "../src/modules/dashboard/productionLine.js";
import { auditRowDate, escapeHtml, singleFlight } from "../src/modules/audit-trail/auditMerge.js";
import { loadJsx } from "./helpers/renderJsx.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const NOW = Date.parse("2026-12-07T06:30:00.000Z");     // Mon 7 Dec 2026, 12:00 IST
const ago = (min) => new Date(NOW - min * 60000).toISOString();

const jsx = loadJsx({
  Dash: "src/modules/dashboard/DashboardPage.jsx",
  Analytics: "src/modules/analytics/AnalyticsPage.jsx",
  Audit: "src/modules/audit-trail/AuditHistoryPage.jsx",
});

// ── Dashboard ──────────────────────────────────────────────────────────────
test("bug: Dashboard renders with null props, null category lists and null rows", async () => {
  const { render, Dash } = await jsx;
  const allow = () => true;
  const cases = {
    nullProps: { items: null, pos: null, machineLog: null, pendingLog: null, followUps: null, handovers: null, pendingHandoverItems: null, settings: null },
    nullCategory: { items: { Electrical: null, Mechanical: [null, { code: "A", name: "Bolt", stock: 1, min: 5, status: "warning" }] } },
    nullRows: { pos: [null, { id: "PO-1", status: "pending", amount: 100 }], machineLog: [null, { id: 1, status: "active", stage: "Assembly" }],
      pendingLog: [null, { code: "A", pendingQty: 2 }], handovers: [null], pendingHandoverItems: [null], followUps: [null] },
  };
  for (const [name, props] of Object.entries(cases)) {
    let html = "";
    assert.doesNotThrow(() => { html = render(Dash.DashboardPage, { canView: allow, ...props }); }, name);
    assert.match(html, /Total SKUs/, name);
    assert.doesNotMatch(html.replace(/<style[\s\S]*?<\/style>/g, ""), /NaN|Infinity/, name);
  }
});

test("guard: Dashboard on empty data shows the empty states, no NaN", async () => {
  const { render, Dash } = await jsx;
  const html = render(Dash.DashboardPage, { canView: () => true });
  assert.match(html, /No machines in production/);
  assert.match(html, /All stock levels safe/);
  assert.match(html, /No approvals pending/);
  assert.doesNotMatch(html.replace(/<style[\s\S]*?<\/style>/g, ""), /NaN|Infinity/);
});

test("guard: Dashboard renders a very large factory (20k items, 5k POs, 3k machines) without throwing", async () => {
  const { render, Dash } = await jsx;
  const items = { A: Array.from({ length: 20000 }, (_, i) => ({ code: `C${i}`, name: "n", stock: i % 7, min: 5, status: ["safe", "warning", "critical"][i % 3] })) };
  const pos = Array.from({ length: 5000 }, (_, i) => ({ id: `PO${i}`, status: ["pending", "approved", "received", "rejected"][i % 4], amount: 1000 + i, lineItems: [] }));
  const machineLog = Array.from({ length: 3000 }, (_, i) => ({ id: i, status: i % 5 ? "active" : "completed", stage: ["Assembly", "Mechanical", "Trial", "BOM Issued"][i % 4], departmentEnteredAt: ago(i % 600), history: [] }));
  const handovers = Array.from({ length: 9000 }, (_, i) => ({ id: `h${i}`, machineId: i % 3000, status: i % 7 ? "accepted" : "pending", sentAt: ago(30), toDepartment: "Trial" }));
  const pendingLog = Array.from({ length: 10000 }, (_, i) => ({ code: `C${i % 3000}`, pendingQty: 3, bomKey: `B${i % 9}` }));
  const html = render(Dash.DashboardPage, { canView: () => true, items, pos, machineLog, handovers, pendingLog });
  assert.match(html, /Total SKUs/);
});

test("guard: safeList hands back the SAME array for clean data (memoised panels do not re-run)", async () => {
  const { Dash } = await jsx;
  const clean = [{ id: 1 }, { id: 2 }];
  assert.equal(Dash.safeList(clean), clean);
  assert.deepEqual(Dash.safeList([null, { id: 1 }, undefined]), [{ id: 1 }]);
  assert.deepEqual(Dash.safeList(null), []);
  assert.deepEqual(Dash.safeList({ a: 1 }), []);
});

test("bug: On Hold counts an unknown machine once, even with two overdue hand-overs for it", () => {
  const ho = (id) => ({ id, machineId: "gone-7", status: "pending", sentAt: ago(600), acceptTimeoutMinutes: 120 });
  const r = productionOverview({ machineLog: [], handovers: [ho("h1"), ho("h2")], now: NOW });
  assert.equal(r.holdCount, 1);
  // two DIFFERENT unknown machines are still two
  const r2 = productionOverview({ machineLog: [], handovers: [ho("h1"), { ...ho("h2"), machineId: "gone-8" }], now: NOW });
  assert.equal(r2.holdCount, 2);
});

test("guard: On Hold for known machines is unchanged (held by hand + overdue, each machine once)", () => {
  const machineLog = [
    { id: 1, status: "active", stage: "Assembly", holdActive: true },
    { id: 2, status: "active", stage: "Mechanical" },
  ];
  const handovers = [{ id: "h1", machineId: 1, status: "pending", sentAt: ago(600), acceptTimeoutMinutes: 120 },
    { id: "h2", machineId: 2, status: "pending", sentAt: ago(600), acceptTimeoutMinutes: 120 }];
  assert.equal(productionOverview({ machineLog, handovers, now: NOW }).holdCount, 2);
});

// ── Production line: pending hand-over lookup ─────────────────────────────
test("bug: Production line reads each hand-over's status a bounded number of times (was machines × hand-overs)", () => {
  let reads = 0;
  const M = 300, H = 1200;
  const machines = Array.from({ length: M }, (_, i) => ({ id: i, status: "active", stage: "Assembly", currentDepartment: "Assembly", departmentEnteredAt: ago(60) }));
  const handovers = Array.from({ length: H }, (_, i) => {
    const h = { id: `h${i}`, machineId: i % M, toDepartment: "Mechanical", sentAt: ago(30) };
    const status = i === 5 ? "pending" : "accepted";
    Object.defineProperty(h, "status", { get: () => { reads += 1; return status; }, enumerable: true });
    return h;
  });
  const line = buildProductionLine({ machines, handovers, now: NOW });
  assert.equal(line.stages.find((s) => s.key === "Mechanical").incoming, 1);
  // old code: ~M × H = 360,000 reads; now: H (one pass) + a few per machine.
  assert.ok(reads < H + 5 * M, `status read ${reads} times`);
});

test("guard: Production line still picks the FIRST pending hand-over that matches (by id or machine)", () => {
  const machines = [{ id: "m1", status: "active", stage: "Assembly", currentDepartment: "Assembly", pendingHandoverId: "h9", departmentEnteredAt: ago(60) }];
  const handovers = [
    { id: "h0", machineId: "m1", status: "accepted", toDepartment: "Trial" },
    { id: "h2", machineId: "m1", status: "pending", toDepartment: "Mechanical", sentAt: ago(10) },
    { id: "h9", machineId: "m1", status: "pending", toDepartment: "Electrical", sentAt: ago(10) },
  ];
  const line = buildProductionLine({ machines, handovers, now: NOW });
  const by = Object.fromEntries(line.stages.map((s) => [s.key, s]));
  assert.equal(by.Mechanical.incoming, 1);
  assert.equal(by.Electrical.incoming, 0);
  assert.equal(by.Assembly.count, 0);
  // no pending hand-over → the machine stands in its own department
  const line2 = buildProductionLine({ machines, handovers: handovers.map((h) => ({ ...h, status: "accepted" })), now: NOW });
  assert.equal(line2.stages.find((s) => s.key === "Assembly").count, 1);
});

// ── Analytics ──────────────────────────────────────────────────────────────
test("bug: Analytics renders with null items / settings, null category lists, null rows and null PO lines", async () => {
  const { render, Analytics } = await jsx;
  const cases = {
    nothing: {},
    nulls: { items: null, pos: null, settings: null },
    nullCategory: { items: { Electrical: null, Mechanical: [null, { code: "A", status: "critical", stock: 0 }] } },
    nullLines: { items: {}, pos: [null, { id: "P", status: "approved", amount: 500, lineItems: [null, { category: "Electrical", amount: 500 }] }, { id: "Q", status: "approved", amount: 1, lineItems: { not: "an array" } }] },
  };
  for (const [name, props] of Object.entries(cases)) {
    let html = "";
    assert.doesNotThrow(() => { html = render(Analytics.AnalyticsPage, props); }, name);
    assert.match(html, /Total PO Spend/, name);
    assert.doesNotMatch(html, /NaN|Infinity/, name);
  }
});

test("guard: Analytics figures for valid data are unchanged", async () => {
  const { render, Analytics } = await jsx;
  const items = { Electrical: [{ code: "A", status: "critical", stock: 2, lastPurchaseRate: 100 }, { code: "B", status: "safe", stock: 10, lastPurchaseRate: 50 }] };
  const pos = [
    { id: "P1", status: "approved", amount: 3000, vendor: "Shree", date: "05 Dec 2026", lineItems: [{ category: "Electrical", amount: 3000 }] },
    { id: "P2", status: "rejected", amount: 99999, vendor: "X", date: "05 Dec 2026", lineItems: [] },
    { id: "P3", status: "received", subtotal: 1000, vendor: "Shree", date: "06 Dec 2026", lineItems: [{ category: "Mechanical", amount: 1000 }] },
  ];
  const html = render(Analytics.AnalyticsPage, { items, pos });
  assert.match(html, /2 POs · 2 SKUs tracked/);
  assert.match(html, /₹4K/);    // total spend 3000 + 1000 (rejected left out)
  assert.match(html, /₹2K/);    // average of 2 POs
  assert.match(html, /₹700/);   // inventory value 2×100 + 10×50
  assert.match(html, /1 critical/);
  const text = html.replace(/<!-- -->/g, "");     // React's text separators
  assert.match(text, /Electrical <span[^>]*>75%/);
  assert.match(text, /Mechanical <span[^>]*>25%/);
});

// ── Audit Trail ────────────────────────────────────────────────────────────
test("bug: audit date filter gives the IST day on a device set to another time zone", () => {
  assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, "America/New_York");
  // 2026-12-05T20:30Z = 6 Dec 02:00 IST (= 5 Dec 15:30 in New York)
  assert.equal(auditRowDate("2026-12-05T20:30:00.000Z"), "2026-12-06");
  // 2026-12-06T18:29Z = 6 Dec 23:59 IST; 18:30Z = 7 Dec 00:00 IST
  assert.equal(auditRowDate("2026-12-06T18:29:59.000Z"), "2026-12-06");
  assert.equal(auditRowDate("2026-12-06T18:30:00.000Z"), "2026-12-07");
  assert.equal(auditRowDate("not a date"), "");
  assert.equal(auditRowDate(null), "");
});

test("bug: Excel export keeps every row when a cell holds <, <!-- or </table>", async () => {
  const { Audit } = await jsx;
  const rows = [
    { id: 1, ts: "2026-12-06T10:00:00Z", user: "Ravi", type: "inventory_edit", action: "Name changed to Bolt <M8> & nut", vendor: "A & B" },
    { id: 2, ts: "2026-12-06T09:00:00Z", user: "Ravi", type: "inventory_edit", action: "note <!-- hidden", ref: "</table>" },
    { id: 3, ts: "2026-12-06T08:00:00Z", user: "Asha", type: "po_created", action: "Created PO-9", ref: "PO-9" },
  ];
  const html = Audit.auditExcelHtml(rows);
  assert.equal((html.match(/<tr>/g) || []).length, rows.length + 1);   // header + every row
  assert.equal((html.match(/<\/table>/g) || []).length, 1);
  assert.doesNotMatch(html, /<!--|<M8>/);
  assert.match(html, /Bolt &lt;M8&gt; &amp; nut/);
  assert.match(html, /Created PO-9/);
  assert.match(html, /Item Updated/);                                    // type label still used
  assert.equal(escapeHtml(null), "");
  assert.equal(escapeHtml(0), "0");
  assert.equal(escapeHtml(`a"b'c`), "a&quot;b&#39;c");
});

test("bug: a burst of audit writes starts one DB read now and ONE after it (not one per write)", async () => {
  let runs = 0, release;
  const run = singleFlight(async () => { runs += 1; if (runs === 1) await new Promise((r) => { release = r; }); });
  run();
  for (let i = 0; i < 25; i++) run();      // 25 writes while the first read is out
  assert.equal(runs, 1);
  release();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(runs, 2);                   // one trailing read sees all 25
  // a failed read does not stop the next one
  const warn = console.warn; console.warn = () => {};
  let n = 0;
  const flaky = singleFlight(async () => { n += 1; if (n === 1) throw new Error("offline"); });
  await flaky(); await flaky();
  console.warn = warn;
  assert.equal(n, 2);
});

test("guard: Audit Trail wiring — single-flight read, Load older joins the rows read so far, Excel cells escaped", () => {
  const page = read("src/modules/audit-trail/AuditHistoryPage.jsx");
  assert.match(page, /const pull = singleFlight\(async \(\) => \{/);
  assert.match(page, /combinePages\(remoteRef\.current \|\| have, chunk\)/);
  assert.doesNotMatch(page, /<td \$\{td\}>\$\{enriched\[c\.key\] \?\? ""\}/);
  assert.match(page, /exportExcel\(sorted\)/);   // the export is the whole filtered list, not one page
  assert.match(page, /exportCSV\(sorted\)/);
});
