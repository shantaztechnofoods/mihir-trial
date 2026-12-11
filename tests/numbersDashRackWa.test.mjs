// 2026-12-11 — fix/report-numbers-rack-zero (owner approval 11:47, items 7, 8, 11 of the 11:45 list
// + the clear number bugs in 10-numbers.md). Each test fails on the code before this fix.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { dashboardPOCounts, machineCounts, PO_AWAITING_APPROVAL, PO_APPROVED_OPEN } from "../src/modules/dashboard/dashboardStats.js";
import { avgPricedPOValue, inventoryValue } from "../src/modules/analytics/poAnalytics.js";
import { reportNowCounts } from "../src/modules/reports/reportCenterLogic.js";
import { rackZeroLines, rackZeroLineText, rackZeroGate } from "../src/modules/bom/rackZeroLines.js";
import handler, { listChats, CHAKRA_TIMEOUT_MS, _resetChakraBodyMemory } from "../api/whatsapp-chats.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ── #5 Dashboard PO tiles ────────────────────────────────────────────────────
test("#5 'Pending POs' and 'Pending Approvals' count different statuses (never the same PO twice)", () => {
  const pos = [
    { status: "pending" }, { status: "review" }, { status: "draft" },
    { status: "approved" }, { status: "ordered" }, { status: "ordered" },
    { status: "received" }, { status: "rejected" }, { status: "cancelled" }, null,
  ];
  assert.deepEqual(dashboardPOCounts(pos), { awaitingApproval: 3, approvedNotReceived: 3 });
  assert.equal(PO_AWAITING_APPROVAL.some((s) => PO_APPROVED_OPEN.includes(s)), false);
  const src = read("src/modules/dashboard/DashboardPage.jsx");
  assert.match(src, /label: "Pending POs",\s+value: poCounts\.approvedNotReceived,.*sub: "approved, not received"/);
  assert.match(src, /label: "Pending Approvals", value: poCounts\.awaitingApproval,.*sub: "awaiting approval"/);
});

// ── #9 one in-progress / Ready definition ───────────────────────────────────
test("#9 Dashboard tiles and the Production overview use one Ready / in-progress rule", () => {
  const log = [
    { id: 1, status: "active", stage: "BOM Issued" },
    { id: 2, status: "active", stage: "Assembly" },
    { id: 3, status: "active", stage: "Ready" },        // at Ready, not yet completed → Ready
    { id: 4, status: "completed", stage: "Ready" },
  ];
  assert.deepEqual(machineCounts(log), { ready: 2, inProgress: 2 });
  const src = read("src/modules/dashboard/DashboardPage.jsx");
  assert.match(src, /label: "In Production",\s+value: mCounts\.inProgress,/);
  assert.match(src, /label: "Machines Ready",\s+value: mCounts\.ready,/);
  assert.match(src, /\{mCounts\.inProgress\} machine\{mCounts\.inProgress === 1 \? "" : "s"\} in progress · \{mCounts\.ready\} ready/);
  assert.doesNotMatch(src, /\{production\.live\} machine/);
});

// ── #6 / #7 Analytics ───────────────────────────────────────────────────────
test("#6 Avg PO Value is over priced POs only; rejected never counted", () => {
  const pos = [
    { status: "received", amount: 1000 }, { status: "received", amount: 3000 },
    { status: "received", amount: null }, { status: "ordered", amount: 0 },
    { status: "rejected", amount: 99999 },
  ];
  assert.deepEqual(avgPricedPOValue(pos), { avg: 2000, priced: 2, unpriced: 2 });   // was 1000 (÷ 4)
  assert.deepEqual(avgPricedPOValue([]), { avg: 0, priced: 0, unpriced: 0 });
  const src = read("src/modules/analytics/AnalyticsPage.jsx");
  assert.match(src, /const avgInfo = avgPricedPOValue\(pos\);/);
  assert.match(src, /priced POs/);
});

test("#7 Inventory Value counts in-stock items with no rate so the card can say so", () => {
  const items = [
    { stock: 22, lastPurchaseRate: null }, { stock: 5, lastPurchaseRate: 10 },
    { stock: 0, lastPurchaseRate: 0 }, { stock: 3, lastPurchaseRate: "0" }, null,
  ];
  assert.deepEqual(inventoryValue(items), { value: 50, noRate: 2 });
  const src = read("src/modules/analytics/AnalyticsPage.jsx");
  assert.match(src, /no rate/);
  assert.match(src, /const invInfo = inventoryValue\(allItems\);/);
  assert.match(src, /invInfo\.noRate \? `\$\{invInfo\.noRate\} item/);
});

// ── #10 Report Center "now" numbers ─────────────────────────────────────────
test("#10 Report Center Active / Open pending are counted without the date filter", () => {
  assert.deepEqual(reportNowCounts(
    [{ status: "active" }, { status: "completed" }, { status: "active" }, null],
    [{ status: "open" }, { status: "resolved" }, { status: "open" }],
  ), { active: 2, openPending: 2 });
  const src = read("src/modules/reports/ReportCenterPage.jsx");
  assert.match(src, /const nowCounts = reportNowCounts\(nowMachines, nowPending\);/);
  assert.match(src, /const active = nowCounts\.active;/);
  assert.match(src, /const openPending = nowCounts\.openPending;/);
  // the "now" lists are not cut by the date range
  const nowBlock = src.slice(src.indexOf("const nowMachines"), src.indexOf("const filteredHandovers"));
  assert.doesNotMatch(nowBlock, /machineInDateRange|inRange\(/);
});

// ── Item 8: rack BOM issue with parts at 0 ──────────────────────────────────
test("item 8: a rack issue lists in-stock parts typed as 0 before confirming", () => {
  const lines = [
    { code: "BLT-1", name: "Bolt set", unit: "Nos", required: 2, available: 20, issueQty: 0 },   // typed 0 → listed
    { code: "FRM-10", name: "Frame", unit: "Nos", required: 1, available: 4, issueQty: 1 },       // issued
    { code: "NO-STK", name: "Heater", unit: "Nos", required: 1, available: 0, issueQty: 0 },      // ordinary short line
    { code: "CRIT", name: "PLC", unit: "Nos", required: 1, available: 3, issueQty: 0 },           // critical not issued by design
  ];
  assert.deepEqual(rackZeroLines(lines, new Set(["CRIT"])).map((l) => l.code), ["BLT-1"]);
  assert.equal(rackZeroLineText(lines[0]), "Bolt set — need 2 Nos, 20 in stock");
  const src = read("src/modules/bom/BOMDrawer.jsx");
  // the gate runs right before any stock moves, and "Issue anyway" re-enters with zeroConfirmed
  assert.match(src, /if \(rackZeroGate\(\{ zeroConfirmed, finalDest, serialNo, rackSet, checkedE, skippedCodes, chosenDest, slot, setZeroWarn,[^\n]*\|\| !issueLock\.tryAcquire\(\)\) return;/);
  assert.match(src, /<RackZeroWarn warn=\{zeroWarn\}[^\n]*doIssue\(zeroWarn\.dest, \{ durationConfirmed: true, slot: zeroWarn\.slot, zeroConfirmed: true \}\)/);
  assert.match(read("src/modules/bom/RackZeroWarn.jsx"), /Issue anyway/);
});

test("item 8: rackZeroGate stops only an unconfirmed rack issue with a line at 0", () => {
  const lines = [{ code: "B", name: "Bolt", required: 2, available: 20, issueQty: 0 }];
  let warn = "unset"; const setZeroWarn = (w) => { warn = w; };
  const base = { finalDest: "rack", serialNo: "SN-1", rackSet: null, checkedE: lines, skippedCodes: new Set(), chosenDest: "rack", slot: "M-10:1", setZeroWarn };
  assert.equal(rackZeroGate({ ...base, zeroConfirmed: false }), true);
  assert.deepEqual(warn, { lines, dest: "rack", slot: "M-10:1" });
  assert.equal(rackZeroGate({ ...base, zeroConfirmed: true }), false);            // "Issue anyway"
  assert.equal(warn, null);
  assert.equal(rackZeroGate({ ...base, finalDest: "direct" }), false);            // Direct Production unchanged
  assert.equal(rackZeroGate({ ...base, checkedE: [{ ...lines[0], issueQty: 2 }] }), false);
});

// ── Item 11: WhatsApp unread badge polling ──────────────────────────────────
test("item 11: the unread badge polls every 5 minutes, one request at a time, only on a visible tab", () => {
  const src = read("src/app/App.jsx");
  assert.match(src, /export const WA_UNREAD_POLL_MS = 5 \* 60 \* 1000;/);
  assert.match(src, /const t = setInterval\(poll, WA_UNREAD_POLL_MS\);/);
  assert.doesNotMatch(src, /setInterval\(poll, 60000\)/);
  assert.match(src, /if \(document\.hidden\) return;/);
  assert.match(src, /if \(inFlight\) \{ again = true; return; \}/);
});

function fakeRes() {
  const r = { code: 0, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; }, end() { return r; } };
  return r;
}
const okBody = { _data: [{ id: "c1", primaryContact: { name: "Ramesh" }, latestMessageTs: 5, latestMessage: { text: "hi" } }] };

test("item 11: whatsapp-chats does not pay the 400 → retry on every call", async () => {
  _resetChakraBodyMemory();
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const b = JSON.parse(opts.body);
    sent.push(b);
    assert.ok(opts.signal, "every Chakra call carries an abort signal");
    if (Object.keys(b).length) return new Response("{}", { status: 400 });
    return new Response(JSON.stringify(okBody), { status: 200 });
  };
  try {
    const r1 = fakeRes(); await listChats({ method: "POST", body: { apiKey: "k" } }, r1);
    assert.equal(r1.code, 200); assert.equal(r1.body.chats[0].name, "Ramesh");
    assert.equal(sent.length, 2);                         // first call: 400 then the minimal body (as before)
    const r2 = fakeRes(); await listChats({ method: "POST", body: { apiKey: "k" } }, r2);
    assert.equal(r2.code, 200); assert.equal(r2.body.chats.length, 1);
    assert.equal(sent.length, 3);                         // next call: ONE request, no 400 first
  } finally { globalThis.fetch = realFetch; _resetChakraBodyMemory(); }
});

test("item 11: whatsapp-chats gives up after 8 s with a 504", async () => {
  assert.equal(CHAKRA_TIMEOUT_MS, 8000);
  const realFetch = globalThis.fetch, realSet = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...a) => realSet(fn, ms === CHAKRA_TIMEOUT_MS ? 5 : ms, ...a);   // 8 s → 5 ms for the test
  globalThis.fetch = (url, opts) => new Promise((_, reject) => {
    opts.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
  });
  try {
    const r = fakeRes(); await listChats({ method: "POST", body: { apiKey: "k" } }, r);
    assert.equal(r.code, 504);
    assert.match(r.body.error, /did not answer within 8 s/);
  } finally { globalThis.fetch = realFetch; globalThis.setTimeout = realSet; _resetChakraBodyMemory(); }
});

test("item 11: the sign-in check (#570 requireUser) still runs before any Chakra call", async () => {
  const realFetch = globalThis.fetch; let fetched = 0;
  globalThis.fetch = async () => { fetched++; return new Response("{}", { status: 200 }); };
  try {
    const r = fakeRes(); await handler({ method: "POST", headers: {}, body: { apiKey: "k" } }, r);
    assert.equal(r.code, 401); assert.equal(fetched, 0);
  } finally { globalThis.fetch = realFetch; }
  assert.match(read("api/whatsapp-chats.js"), /if \(!\(await requireUser\(req, res\)\)\) return;\n  return listChats\(req, res\);/);
});
