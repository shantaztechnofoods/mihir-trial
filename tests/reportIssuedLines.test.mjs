// 2026-12-07 — Company (A-to-Z) report: "N BOM lines issued" and "plus N other
// parts issued" count the lines this machine actually received (its own
// outward_log issue rows), not the current BOM. Editing a BOM after machines
// were issued must not change an old machine's numbers.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: { isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "x", SUPABASE_ANON_KEY: "x", USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "t", APP_ENV: "test" },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: false }) },
});
mock.module(new URL("../src/utils/brandLogo.js", import.meta.url).href, { namedExports: { BRAND_LOGO_DATA_URI: "data:," } });

const R = await import("../src/modules/reports/reportFormat.js");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const atoz = fs.readFileSync(path.join(root, "src/modules/reports/AtoZMachineReport.jsx"), "utf8");

const code = (n) => `SRM-${String(n).padStart(3, "0")}`;
const line = (n, qty = 1, extra = {}) => ({ code: code(n), name: `Part ${n}`, unit: "pcs", requiredQty: qty, issueQty: qty, pendingQty: 0, ...extra });

// BOM SRM-20 had 11 lines (001..011) when machine 002 was issued. 001 and 002
// are critical (Item Master flag). The BOM was then edited to 12 lines.
const issuedLines = Array.from({ length: 11 }, (_, i) => line(i + 1));
const bomBefore = { label: "SRM 20", items: issuedLines.map(({ code: c }) => ({ code: c, qty: 1 })) };
const bomAfter = { label: "SRM 20", items: [...bomBefore.items, { code: code(23), qty: 1 }] };
const machine = { id: 2, bomKey: "SRM-20", serialNo: "SZRKM201026002", issueId: "OUT-2", status: "completed" };
const outwardLog = [
  { id: "OUT-2", ref: "SRM-20", serialNo: "SZRKM201026002", items: issuedLines },
  // another machine's issue from the edited BOM: must not be counted for 002
  { id: "OUT-4", ref: "SRM-20", serialNo: "SZRKM201026004", items: [...issuedLines, line(23)] },
];
const items = { Parts: [{ code: code(1), isCritical: true }, { code: code(2), isCritical: true }] };

test("issued lines come from the machine's own issue rows, not the edited BOM (11 issued, BOM now 12)", () => {
  assert.equal(bomAfter.items.length, 12);
  const critical = R.rptCriticalItems({ machine, outwardLog, items });
  assert.deepEqual(critical.map((r) => r.code), [code(1), code(2)]);
  const c = R.rptIssuedLineCounts({ machine, outwardLog, critical });
  assert.equal(c.issued, 11);
  assert.equal(c.other, 9);
});

test("the count does not change whatever the current BOM looks like (no bomDefs input at all)", () => {
  const critical = R.rptCriticalItems({ machine, outwardLog, items });
  const shrunk = { label: "SRM 20", items: bomBefore.items.slice(0, 3) };
  const counts = [bomBefore, bomAfter, shrunk].map((bom) => R.rptIssuedLineCounts({ machine, outwardLog, critical, bomDefs: { "SRM-20": bom }, bom }));
  for (const c of counts) assert.deepEqual(c, { issued: 11, other: 9 });
});

test("a line not issued (issueQty 0) is not counted; duplicate codes count once", () => {
  const rows = [...issuedLines.slice(0, 10), line(11, 0, { issueQty: 0, pendingQty: 1 }), line(3)];
  const log = [{ id: "OUT-9", ref: "SRM-20", serialNo: "SN-9", items: rows }];
  const m = { id: 9, bomKey: "SRM-20", serialNo: "SN-9", issueId: "OUT-9" };
  const c = R.rptIssuedLineCounts({ machine: m, outwardLog: log, critical: [] });
  assert.equal(c.issued, 10);
  assert.equal(c.other, 10);
});

test("machine matched by BOM key + serial when it has no issueId; no rows gives 0", () => {
  const m = { id: 4, bomKey: "SRM-20", serialNo: "SZRKM201026004" };
  assert.equal(R.rptIssuedLineCounts({ machine: m, outwardLog, critical: [] }).issued, 12);
  assert.deepEqual(R.rptIssuedLineCounts({ machine: { id: 7, bomKey: "X", serialNo: "none" }, outwardLog }), { issued: 0, other: 0 });
  assert.deepEqual(R.rptIssuedLineCounts({ machine: null, outwardLog }), { issued: 0, other: 0 });
});

test("A-to-Z report wires both counts to the issue rows and no longer points at the current BOM", () => {
  assert.match(atoz, /rptIssuedLineCounts\(\{ machine, outwardLog, critical: criticalRows \}\)/);
  assert.match(atoz, /issuedLines\.issued \? `\$\{issuedLines\.issued\} BOM lines issued`/);
  assert.match(atoz, /const otherLines = issuedLines\.other;/);
  assert.match(atoz, /other part\{otherLines === 1 \? "" : "s"\} issued<\/span>/);
  assert.doesNotMatch(atoz, /as per BOM/);
  assert.doesNotMatch(atoz, /\(bom\.items \|\| \[\]\)\.length/);
});
