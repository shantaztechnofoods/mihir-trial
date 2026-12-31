// 2026-12-10 — small mandatory bug batch (owner 2026-12-10 17:42). One test per fix;
// each fails on main before the fix. Fixes #6, #9 and #11 need mocked modules and live in
// tests/smallBugBatch1210Mocks.test.mjs; #10 is the AUDIT_EVENT_TYPES inventory in
// tests/regression.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ── #1 AI Assistant: the model's function-call parts go back to Gemini whole ──
test("#1 ai-assistant echoes the model's functionCall parts whole (thoughtSignature kept)", () => {
  const src = read("supabase/functions/ai-assistant/index.ts");
  assert.match(src, /contents\.push\(\{ role: "model", parts: functionCalls \}\)/);
  assert.doesNotMatch(src, /functionCalls\.map\(\(p\) => \(\{ functionCall: p\.functionCall \}\)\)/,
    "rebuilding { functionCall } drops thoughtSignature and Gemini rejects the next round");
});

// ── #2 AI Assistant: internet mode comes from the server, not the browser ──
test("#2 ai-assistant reads allowInternet from get_org_settings with the caller's JWT, default OFF", () => {
  const src = read("supabase/functions/ai-assistant/index.ts");
  assert.doesNotMatch(src, /snapshot\.settings\?\.ai\?\.allowInternet/, "browser snapshot must not switch internet mode on");
  assert.match(src, /let allowInternet = false;/);
  assert.match(src, /userClient\.rpc\("get_org_settings"\)/);
  assert.match(src, /\?\.ai\?\.allowInternet === true/);
});

// ── #3 History: From/To also filters Vendor History and fulfilled Pending rows ──
test("#3 history date filter: POs and fulfilled pending audit rows outside From/To are dropped", async () => {
  const { posInDateRange, auditInDateRange } = await import("../src/modules/reports/historyDate.js");
  const pos = [{ id: "A", date: "2 Dec 2026" }, { id: "B", date: "9 Dec 2026" }, { id: "C", date: "2026-12-20" }, { id: "D" }];
  assert.deepEqual(posInDateRange(pos, "2026-12-05", "2026-12-10").map((p) => p.id), ["B"]);
  assert.equal(posInDateRange(pos, "", "").length, 4, "no range = every PO, even undated");
  const audit = [
    { type: "pending_fulfilled", ts: new Date(2026, 11, 1, 10).toISOString() },
    { type: "pending_fulfilled", ts: new Date(2026, 11, 8, 10).toISOString() },
    { type: "pending_fulfilled", date: "9 Dec 2026" },
  ];
  assert.equal(auditInDateRange(audit, "2026-12-05", "2026-12-10").length, 2);
  const page = read("src/modules/reports/HistoryPage.jsx");
  assert.match(page, /posInDateRange\(pos, dateFrom, dateTo\)\.forEach/, "Vendor History aggregates only POs in range");
  assert.match(page, /auditInDateRange\(pendingFulfilled, dateFrom, dateTo\)\.filter/, "fulfilled Pending rows use the range");
});

// ── #4 Dashboard: badges show the real totals ──
test("#4 dashboard badges count every blocking material and active machine (lists stay capped)", () => {
  const src = read("src/modules/dashboard/DashboardPage.jsx");
  assert.match(src, />\{blockingAll\.length\}<\/span>/);
  assert.match(src, />\{activeMachinesAll\.length\}<\/span>/);
  assert.doesNotMatch(src, />\{blockingMaterials\.length\}<\/span>/);
  assert.doesNotMatch(src, />\{activeMachines\.length\}<\/span>/);
  assert.match(src, /blockingAll\.slice\(0, 5\)/);
  assert.match(src, /activeMachinesAll\.slice\(0, 4\)/);
});

// ── #5 Item import: same normalised name = same item; one run at a time ──
test("#5 item import: repeated names in one sheet and spacing/case variants never create duplicates", async () => {
  const { parseRows, normItemName } = await import("../src/modules/item-master/itemImport.js");
  assert.equal(normItemName("  Bolt   M8 "), "bolt m8");
  const existing = [{ code: "HX1", name: "Hex  Nut M6", category: "Mechanical" }];
  const out = parseRows([
    { Name: "Bolt M8" },
    { Name: "  bolt   m8 " },     // same item again in the same sheet
    { Name: "hex nut m6" },       // existing item, different spacing/case
    { Name: "Washer", "HSN Code": "W1" },
    { Name: "Washer flat", "HSN Code": "w1" }, // same code again
  ], existing);
  assert.deepEqual(out.map((r) => r._status), ["ready", "duplicate", "update", "ready", "duplicate"]);
  assert.equal(out[2]._existingCode, "HX1");
  assert.equal(out.filter((r) => r._status === "ready").length, 2, "only two new items are created");
});

test("#5 item import: the Import buttons are disabled while an import runs", () => {
  const page = read("src/modules/item-master/InventoryPage.jsx");
  assert.match(page, /if \(importBusyRef\.current\) return;/);
  assert.match(page, /disabled=\{importBusy\}/);
  assert.match(page, /busy=\{importBusy\}/);
  const modal = read("src/modules/item-master/ItemImportModal.jsx");
  assert.match(modal, /disabled=\{busy \|\| !rows/);
  assert.match(modal, /r\._status === "ready" \|\| r\._status === "update"/, "duplicate rows are never sent");
});

// ── #7 Date sorting by real date, not text ──
test("#7 dateSortValue orders '9 Dec 2026', '10 Dec 2026' and ISO dates by the real day", async () => {
  const { dateSortValue } = await import("../src/utils/parseDate.js");
  const dates = ["9 Dec 2026", "10 Dec 2026", "2026-12-11", "1 Jan 2027", "5 Sept 2026"];
  const sorted = [...dates].sort((a, b) => dateSortValue(b) - dateSortValue(a));
  assert.deepEqual(sorted, ["1 Jan 2027", "2026-12-11", "10 Dec 2026", "9 Dec 2026", "5 Sept 2026"]);
  assert.equal(dateSortValue(""), 0);
  assert.equal(dateSortValue("rubbish"), 0);
  for (const f of ["src/modules/order-pipeline/POModal.jsx", "src/modules/vendors/VendorsPage.jsx"]) {
    assert.doesNotMatch(read(f), /b\.date\.localeCompare\(a\.date\)/, `${f} still sorts dates as text`);
  }
});

// ── #8 Error boundaries report to Sentry ──
test("#8 PageErrorBoundary and SafeBoundary call reportError in componentDidCatch", () => {
  for (const f of ["src/shared/components/PageErrorBoundary.jsx", "src/shared/components/SafeBoundary.jsx"]) {
    const src = read(f);
    assert.match(src, /import \{ reportError(, reportSelfHeal)? \} from "\.\.\/sentry\.js";/, f);   // 2026-12-17: PageErrorBoundary also imports reportSelfHeal
    const catchBody = src.slice(src.indexOf("componentDidCatch("), src.indexOf("componentDidCatch(") + 900);
    assert.match(catchBody, /reportError\(error, \{ (page|area):/, f);
  }
});

// ── e2e offline-page-load (CI): background prefetch never fetches code while offline ──
test("prefetch queue pauses while offline and resumes after 'online' with the same queue", async () => {
  const { runPrefetchQueue, PREFETCH_RESUME_DELAY_MS } = await import("../src/utils/lazyImport.js");
  assert.ok(PREFETCH_RESUME_DELAY_MS > 0);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let isOff = false; let onlineCb = null;
  const loaded = [];
  const next = runPrefetchQueue(["machines", "settings", "history"], {
    load: async (id) => { if (isOff) throw new Error("fetched while offline: " + id); loaded.push(id); },
    idle: (cb) => setTimeout(cb, 0),
    offline: () => isOff,
    onOnline: (cb) => { onlineCb = cb; },
    resumeDelayMs: 5,
  });
  isOff = true; next(); await wait(30);
  assert.deepEqual(loaded, [], "nothing is fetched while offline");
  assert.equal(typeof onlineCb, "function", "paused, waiting for online");
  isOff = false; onlineCb(); await wait(60);
  assert.deepEqual(loaded, ["machines", "settings", "history"], "resumed with the same queue, in order");
  const pages = read("src/app/lazyPages.js");
  assert.match(pages, /runPrefetchQueue\(queue,/);
  assert.match(pages, /if \(browserSaysOffline\(\)\) return;/, "hover / focus warm-up skipped offline");
});

test("offline + server unreachable: importWithReload does not request the chunk at all (no poisoned shared chunks)", async () => {
  const lazy = await import("../src/utils/lazyImport.js");
  const saved = { nav: Object.getOwnPropertyDescriptor(globalThis, "navigator"), win: globalThis.window, fetch: globalThis.fetch };
  try {
    Object.defineProperty(globalThis, "navigator", { value: { onLine: false }, configurable: true, writable: true });
    globalThis.window = { location: { href: "https://erp.example/", reload: () => { throw new Error("must not reload"); } } };
    globalThis.fetch = async () => { throw new TypeError("Failed to fetch"); };
    let calls = 0;
    const out = await lazy.importWithReload(() => { calls++; return Promise.resolve({}); }).then(() => "resolved", (e) => e);
    assert.equal(calls, 0, "no chunk request while offline");
    assert.ok(out instanceof Error && lazy.isOfflineChunkError(out), "the in-app No internet card gets an offline error");
  } finally {
    if (saved.nav) Object.defineProperty(globalThis, "navigator", saved.nav); else delete globalThis.navigator;
    globalThis.window = saved.win; globalThis.fetch = saved.fetch;
  }
});

test("offline: a loader that already loaded (shared chunk) is still tried; an unloaded one is not requested", async () => {
  const lazy = await import("../src/utils/lazyImport.js");
  const saved = { nav: Object.getOwnPropertyDescriptor(globalThis, "navigator"), win: globalThis.window, fetch: globalThis.fetch };
  const setOnline = (on) => Object.defineProperty(globalThis, "navigator", { value: { onLine: on }, configurable: true, writable: true });
  try {
    globalThis.window = { location: { href: "https://erp.example/", reload: () => { throw new Error("must not reload"); } } };
    let calls = 0; const mod = { RoleManagementPage: "R", UserManagementPage: "U" };
    const usersRoles = () => { calls++; return Promise.resolve(mod); };   // one shared loader (App.jsx)
    setOnline(true); globalThis.fetch = async () => ({ ok: true });
    assert.equal((await lazy.importWithReload(usersRoles)).UserManagementPage, "U");   // User Management opened online
    setOnline(false); globalThis.fetch = async () => { throw new TypeError("Failed to fetch"); };
    const role = await lazy.importWithReload(usersRoles).then((m) => m.RoleManagementPage, (e) => e);
    assert.equal(role, "R", "Role Management opens offline: its code is already loaded");
    assert.equal(calls, 2);
    let other = 0;
    const out = await lazy.importWithReload(() => { other++; return Promise.resolve({}); }).then(() => "resolved", (e) => e);
    assert.equal(other, 0, "a page never loaded is not requested offline");
    assert.ok(lazy.isOfflineChunkError(out));
  } finally {
    if (saved.nav) Object.defineProperty(globalThis, "navigator", saved.nav); else delete globalThis.navigator;
    globalThis.window = saved.win; globalThis.fetch = saved.fetch;
  }
  const app = read("src/app/App.jsx");
  assert.match(app, /UserManagementPage = lazyWithOfflineRetry\(\(\) => importWithReload\(loadUsersRolesModule\)/);
  assert.match(app, /RoleManagementPage = lazyWithOfflineRetry\(\(\) => importWithReload\(loadUsersRolesModule\)/);
  const pages = read("src/app/lazyPages.js");
  assert.match(pages, /history:\s+loadReportsModule,/);
  assert.match(pages, /reports:\s+loadReportsModule,/);
  // 2026-12-31: the Ready popup is its own chunk; its loader is still ONE module-level function (never an inline arrow),
  // so once it has loaded the offline rule above still tries it
  assert.match(pages, /^const loadReadyPopup = \(\) => import\("\.\.\/modules\/machine-tracker\/ReadyMachinesPopup\.jsx"\);$/m);
  assert.match(pages, /ReadyMachinesPopup = lazyWithOfflineRetry\(\(\) => importWithReload\(loadReadyPopup\)/);
});
