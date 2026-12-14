// 2026-12-11 — perf/role-aware-prefetch (audit 04-8, BACKLOG WP6).
// After sign-in the idle warm-up downloaded EVERY page chunk for every role
// (lazyPages.js prefetchPagesWhenIdle), plus the charts chunk on Data saver / 2G.
// Loading only: these tests fail on main (no role filter, no saveData check).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("background prefetch only fetches pages the role may open (asked at each page's turn)", async () => {
  const { runPrefetchQueue, roleAwareLoad } = await import("../src/utils/lazyImport.js");
  const loaded = [];
  // A store keeper: no Settings, no Vendors, no Analytics.
  let allowed = new Set(["inventory", "inward", "outward"]);
  const pending = [];
  const step = async () => { await wait(5); const cb = pending.shift(); if (cb) cb(); await wait(5); };
  const next = runPrefetchQueue(["inventory", "settings", "inward", "vendors", "analytics", "outward", "reports"], {
    load: roleAwareLoad(async (id) => { loaded.push(id); }, (id) => allowed.has(id)),
    idle: (cb) => pending.push(cb),
    offline: () => false,
  });
  next();
  for (let i = 0; i < 5; i += 1) await step(); // inventory … outward done, reports not yet asked
  assert.deepEqual(loaded, ["inventory", "inward", "outward"]);
  // The role finishes loading late and now also allows Reports: honoured at its turn.
  allowed = new Set([...allowed, "reports"]);
  for (let i = 0; i < 3; i += 1) await step();
  assert.deepEqual(loaded, ["inventory", "inward", "outward", "reports"]);
});

test("roleAwareLoad: no gate = old behaviour; a throwing gate skips the page", async () => {
  const { roleAwareLoad } = await import("../src/utils/lazyImport.js");
  const load = (id) => `loaded:${id}`;
  assert.equal(roleAwareLoad(load), load, "no canOpen keeps every page");
  assert.equal(roleAwareLoad(load, () => { throw new Error("roles not ready"); })("settings"), undefined);
  assert.equal(roleAwareLoad(load, () => true)("settings"), "loaded:settings");
});

test("saveDataConnection: Data saver or 2G skips the background warm-up", async () => {
  const { saveDataConnection } = await import("../src/utils/lazyImport.js");
  assert.equal(saveDataConnection(undefined), false);
  assert.equal(saveDataConnection({}), false, "no Network Information API = prefetch as before");
  assert.equal(saveDataConnection({ connection: { saveData: true, effectiveType: "4g" } }), true);
  assert.equal(saveDataConnection({ connection: { effectiveType: "2g" } }), true);
  assert.equal(saveDataConnection({ connection: { effectiveType: "slow-2g" } }), true);
  assert.equal(saveDataConnection({ connection: { effectiveType: "3g", saveData: false } }), false);
  assert.equal(saveDataConnection({ connection: { effectiveType: "4g" } }), false);
});

test("App wires the role gate into the idle prefetch and skips charts on Data saver", () => {
  const pages = read("src/app/lazyPages.js");
  assert.match(pages, /export function prefetchPagesWhenIdle\(order, canOpen\)/);
  assert.match(pages, /if \(saveDataConnection\(\)\) return;/);
  assert.match(pages, /load: roleAwareLoad\(load, canOpen\)/);
  const app = read("src/app/App.jsx");
  assert.match(app, /canOpenPageRef\.current = canOpenPage;/);
  assert.match(app, /prefetchPagesWhenIdle\(\[[^\]]+\], \(id\) => canOpenPageRef\.current\(id\)\);/);
  assert.match(app, /if \(!currentUser \|\| saveDataConnection\(\) \|\| !\(canOpenPage\("analytics"\) \|\| canOpenPage\("history"\)\)\) return undefined;/);
});
