// 2026-12-16 — "Parts arrived for machines — Issue now" (pending-stock/partsArrivedIssue.js).
// A Stores-owed part job (part not issued at BOM Outward, owner rule 7) whose part is in stock again
// is listed for the people who can already issue parts, with the EXISTING Issue now
// (handleIssuePendingPart, gate canDo("outward","bom")). Read-only: the selector never writes, and
// it lists only what handleIssuePendingPart would accept (open, never received, item + qty, machine
// found, Item Master stock ≥ the full qty; stock shared oldest job first).
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub",
    USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "trial",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, { namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: true }) } });

const S = await import("../src/modules/pending-stock/partsArrivedIssue.js");
const { notifPage, visibleNotifications } = await import("../src/app/layout/notifAccess.js");

const M7 = { id: 7, bomKey: "M-10", serialNo: "SZKM101026007", stage: "Mechanical", currentDepartment: "Mechanical", status: "active" };
const M8 = { id: 8, bomKey: "R-10", serialNo: "SZKR101126008", stage: "BOM Issued", currentDepartment: null, status: "active" };
const MACHINES = [M7, M8];
const job = (o = {}) => ({
  id: 1, machineId: 7, status: "open", kind: "owed", assignedDepartment: "Stores", source: "not_issued",
  description: "Part not issued at BOM Outward: Bearing 6204 × 2 (M-10 · S/N SZKM101026007)",
  itemCode: "BRG-6204", itemName: "Bearing 6204", qty: 2, receivedQty: 0, receivedAt: null, raisedAt: "2026-12-10T05:00:00Z", ...o,
});
const inv = (stock, extra = {}) => ({ Bearings: [{ code: "BRG-6204", name: "Bearing 6204", unit: "pcs", stock, ...extra }] });
const list = (o = {}) => S.partsArrivedForIssue({ jobs: [job()], machines: MACHINES, items: inv(2), ...o });

test("an owed part whose stock now covers the qty is listed once, with its machine", () => {
  const { rows, waiting } = list();
  assert.equal(rows.length, 1);
  assert.equal(waiting, 0);
  const r = rows[0];
  assert.equal(r.jobId, 1);
  assert.equal(r.machine.serialNo, "SZKM101026007");
  assert.equal(r.code, "BRG-6204");
  assert.equal(r.qty, 2);
  assert.equal(r.stock, 2);
  assert.equal(r.category, "Bearings");
  assert.equal(r.department, "Mechanical");
});

test("stock below the FULL owed qty is not listed (Issue now refuses it) and counts as waiting", () => {
  const { rows, waiting } = list({ items: inv(1) });
  assert.deepEqual(rows, []);
  assert.equal(waiting, 1);
});

test("only jobs Issue now would accept: open, never received, item + qty, machine known, item in master", () => {
  const cases = [
    job({ status: "resolved" }),
    job({ receivedAt: "2026-12-11T00:00:00Z" }),
    job({ receivedQty: 1 }),
    job({ qty: 0 }),
    job({ qty: null }),
    job({ itemCode: "" }),
    job({ machineId: 999 }),
  ];
  for (const j of cases) assert.deepEqual(list({ jobs: [j] }).rows, [], JSON.stringify(j));
  assert.deepEqual(list({ jobs: [job({ itemCode: "NOPE-1" })] }).rows, [], "item not in Item Master");
});

test("only parts owed by Stores: not_issued source, the BOM Outward description, or owed + Stores", () => {
  assert.equal(list({ jobs: [job({ source: undefined, kind: "fault", assignedDepartment: "Mechanical" })] }).rows.length, 1, "description alone is enough");
  assert.equal(list({ jobs: [job({ source: undefined, description: "x" })] }).rows.length, 1, "owed + Stores");
  assert.equal(list({ jobs: [job({ source: undefined, description: "Fan cover", kind: "fault", assignedDepartment: "Mechanical" })] }).rows.length, 0, "a department's own part job is not Stores-owed");
  assert.equal(list({ jobs: [job({ source: undefined, description: "x", kind: "owed", assignedDepartment: "Electrical" })] }).rows.length, 0);
});

test("one item owed to two machines: stock goes to the oldest job; a younger one never jumps the queue", () => {
  const old = job({ id: 1, machineId: 7, qty: 2, raisedAt: "2026-12-10T05:00:00Z" });
  const young = job({ id: 2, machineId: 8, qty: 1, raisedAt: "2026-12-12T05:00:00Z" });
  assert.deepEqual(list({ jobs: [young, old], items: inv(3) }).rows.map((r) => r.jobId), [1, 2], "enough for both, oldest first");
  assert.deepEqual(list({ jobs: [young, old], items: inv(2) }).rows.map((r) => r.jobId), [1]);
  const r = list({ jobs: [young, old], items: inv(1) });
  assert.deepEqual(r.rows, [], "1 in stock: the older job (needs 2) keeps it; the younger (needs 1) does not jump ahead");
  assert.equal(r.waiting, 2);
});

test("item lookup is the handler's: exact code, first category that has it", () => {
  const items = { A: [{ code: "BRG-6204", name: "Bearing 6204", stock: 0 }], B: [{ code: "BRG-6204", name: "dup", stock: 9 }] };
  assert.deepEqual(list({ items }).rows, [], "first category wins, as in handleIssuePendingPart");
  assert.deepEqual(list({ items: { A: [{ code: "brg-6204", stock: 9 }] } }).rows, [], "no case folding: the handler matches the exact code");
});

test("BOM Issued (on the rack) belongs to Assembly", () => {
  assert.equal(list({ jobs: [job({ machineId: 8 })] }).rows[0].department, "Assembly");
});

test("bad shapes never throw", () => {
  assert.deepEqual(S.partsArrivedForIssue(), { rows: [], waiting: 0 });
  assert.deepEqual(S.partsArrivedForIssue({ jobs: null, machines: null, items: null }), { rows: [], waiting: 0 });
  assert.deepEqual(S.partsArrivedForIssue({ jobs: [null, 5], machines: [null], items: { X: null } }), { rows: [], waiting: 0 });
  assert.deepEqual(S.partsArrivedIssueBell(), []);
});

test("the selector is pure: inputs are not changed", () => {
  const jobs = [job()]; const items = inv(5); const snap = JSON.stringify({ jobs, items, MACHINES });
  list({ jobs, items });
  S.partsArrivedIssueBell({ jobs, machines: MACHINES, items, canIssue: true });
  assert.equal(JSON.stringify({ jobs, items, MACHINES }), snap);
});

// ── bell ─────────────────────────────────────────────────────────────────────
const bell = (o = {}) => S.partsArrivedIssueBell({ jobs: [job({ id: 1, machineId: 7 }), job({ id: 2, machineId: 8, qty: 1, raisedAt: "2026-12-12T00:00:00Z" })], machines: MACHINES, items: inv(3), canIssue: true, ...o });

test("bell: one line per item for a login that can issue parts", () => {
  const rows = bell();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].type, "parts_arrived_issue");
  assert.equal(rows[0].title, "Bearing 6204 arrived · 2 machines waiting");
  assert.match(rows[0].desc, /^Issue now from Pending Stock · 3 pcs in store · BRG-6204 · SZKM101026007, SZKR101126008$/);
  assert.match(rows[0].id, /^parts_arrived_issue-BRG-6204@[0-9a-z]+$/);
});

test("bell: nobody without the Issue now permission gets it", () => {
  assert.deepEqual(bell({ canIssue: false }), []);
  assert.deepEqual(bell({ canIssue: undefined }), []);
});

test("bell id changes when the jobs or their qty change, so a dismissal hides only what was seen", () => {
  const a = bell()[0].id;
  assert.equal(bell()[0].id, a, "stable");
  const b = S.partsArrivedIssueBell({ jobs: [job({ id: 1 })], machines: MACHINES, items: inv(3), canIssue: true })[0].id;
  assert.notEqual(a, b);
});

test("bell opens Pending Stock (the store keeper has no Machine Tracker, rule 44) and hides for logins that cannot open it", () => {
  assert.equal(notifPage("parts_arrived_issue"), "pending");
  const n = bell();
  assert.deepEqual(visibleNotifications(n, (p) => p === "pending").length, 1);
  assert.deepEqual(visibleNotifications(n, (p) => p === "machines").length, 0);
});

// ── wiring (static: the UI reuses the existing handler and gate; no new write) ──
test("wiring: App passes the existing handleIssuePendingPart and gates the bell on outward.bom", () => {
  const app = readSrc("src/app/App.jsx");
  assert.match(app, /\.\.\.partsArrivedIssueBell\(\{ jobs: pendingHandoverItems, machines: safeMachines, items: safeItems, canIssue: !!authCanDo\("outward", "bom"\) \}\)/);
  assert.match(app, /pendingJobs=\{pendingHandoverItems\} onIssuePendingPart=\{handleIssuePendingPart\}/);
  // the existing part_arrived bell is still there
  assert.match(app, /\.\.\.partArrivedBellNotifications\(/);
  assert.match(readSrc("src/app/layout/NotificationPanel.jsx"), /parts_arrived_issue: \{ label: "Parts arrived — Issue now"/);
});

test("wiring: the panel's Issue now uses the same gate and two-step confirm as the Rack View", () => {
  const panel = readSrc("src/modules/pending-stock/PartsArrivedPanel.jsx");
  assert.match(panel, /const canIssue = !!onIssue && canDo\("outward", "bom"\);/);
  assert.match(panel, />Issue now</);
  assert.match(panel, /Confirm issue × \$\{r\.qty\}/);
  assert.match(panel, /Parts arrived for machines/);
  // read-only helpers: no store / database import in the selector or the panel
  for (const f of ["src/modules/pending-stock/partsArrivedIssue.js", "src/modules/pending-stock/PartsArrivedPanel.jsx"]) {
    const src = readSrc(f);
    assert.doesNotMatch(src, /supabase|createPending|updatePending|receivePendingItem|handleUpdateStock|logAudit/i, f);
  }
  assert.match(readSrc("src/modules/pending-stock/PendingPage.jsx"), /<PartsArrivedPanel jobs=\{pendingJobs\} machines=\{machineLog\} items=\{items\} onIssue=\{onIssuePendingPart\} canDo=\{canDo\}/);
});
