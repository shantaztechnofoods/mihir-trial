// 2026-12-07 (fix/ux) — UX audit fixes: offline page load stays in the app (01),
// correct plurals (06). Browser proof: tests/e2e/offline-page-load.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const { countOf } = await import("../src/shared/format.js");
const lazy = await import("../src/utils/lazyImport.js");

// ── 01 · offline: never reload, mark the error, keep online reload ──────────
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const chunkErr = () => new TypeError("Failed to fetch dynamically imported module: https://x/assets/a.js");
function stubBrowser({ online, fetchOk = true }) {
  let reloads = 0;
  Object.defineProperty(globalThis, "navigator", { value: { onLine: online }, configurable: true, writable: true });
  globalThis.window = { location: { href: "https://erp.example/", reload: () => { reloads++; } } };
  globalThis.sessionStorage = mem();
  globalThis.fetch = async () => { if (!fetchOk) throw new TypeError("Failed to fetch"); return { ok: true, status: 200 }; };
  return { reloads: () => reloads };
}
const settleOrHang = (p, ms = 150) => Promise.race([p.then(() => "resolved", (e) => e), new Promise((r) => setTimeout(() => r("hang"), ms))]);

test("offline (navigator.onLine false): a chunk error does NOT reload and is marked erpOffline", async () => {
  const b = stubBrowser({ online: false });
  const out = await settleOrHang(lazy.importWithReload(() => Promise.reject(chunkErr())));
  assert.equal(b.reloads(), 0, "no reload while offline");
  assert.ok(out instanceof Error && lazy.isOfflineChunkError(out), "thrown error is marked offline");
});

test("Wi-Fi up but no internet (server unreachable): no reload, marked offline", async () => {
  const b = stubBrowser({ online: true, fetchOk: false });
  const out = await settleOrHang(lazy.importWithReload(() => Promise.reject(chunkErr())));
  assert.equal(b.reloads(), 0);
  assert.ok(lazy.isOfflineChunkError(out));
});

test("online with a missing chunk (new build): still reloads once (unchanged)", async () => {
  const b = stubBrowser({ online: true, fetchOk: true });
  // recoverDelays [] = no after-offline retries, i.e. a tab that was never offline
  const out = await settleOrHang(lazy.importWithReload(() => Promise.reject(chunkErr()), { recoverDelays: [] }));
  assert.equal(b.reloads(), 1, "reloaded once for the new build");
  assert.equal(out, "hang", "the import waits for the reload");
});

const FAST = { recoverDelays: [0, 5, 5, 5] };
test("back online, imports keep failing in the Wi-Fi wake-up race: retried with backoff, NO reload", async () => {
  stubBrowser({ online: false });
  await settleOrHang(lazy.importWithReload(() => Promise.reject(chunkErr())));   // the tab was offline
  const b = stubBrowser({ online: true, fetchOk: true });
  let calls = 0;
  const out = await settleOrHang(lazy.importWithReload(() => (++calls <= 3 ? Promise.reject(chunkErr()) : Promise.resolve({ ok: 1 })), { ...FAST, importUrl: () => Promise.reject(chunkErr()) }));
  assert.equal(b.reloads(), 0, "no reload: a later retry loaded the page");
  assert.equal(calls, 4, "first try + 3 retries");
  assert.deepEqual(out, "resolved");
  assert.deepEqual(lazy.RECOVER_DELAYS_MS.slice(0, 1), [0], "the first retry is immediate");
  assert.ok(lazy.RECOVER_DELAYS_MS.reduce((a, n) => a + n, 0) >= 3000, "retries span a few seconds of slow Wi-Fi");
});

test("a browser that remembers the failed import: the retry imports the chunk with a fresh URL, NO reload", async () => {
  const b = stubBrowser({ online: true, fetchOk: true });
  globalThis.location = { origin: "https://x" };
  const seen = [];
  const out = await settleOrHang(lazy.importWithReload(() => Promise.reject(chunkErr()),
    { ...FAST, importUrl: async (u) => { seen.push(u); return { fresh: 1 }; } }));
  assert.equal(b.reloads(), 0);
  assert.deepEqual(out, "resolved");
  assert.match(seen[0], /^https:\/\/x\/assets\/a\.js\?erp_retry=\d+$/, "same chunk, fresh query");
  delete globalThis.location;
});

test("chunkUrlOf: same-origin .js URL from Chrome / Firefox messages, null otherwise", () => {
  const o = "https://erp.example";
  assert.equal(lazy.chunkUrlOf(new TypeError("Failed to fetch dynamically imported module: https://erp.example/assets/index-Dq.js"), o), "https://erp.example/assets/index-Dq.js");
  assert.equal(lazy.chunkUrlOf(new TypeError("error loading dynamically imported module: https://erp.example/assets/a-b.js"), o), "https://erp.example/assets/a-b.js");
  assert.equal(lazy.chunkUrlOf(new TypeError("Importing a module script failed."), o), null, "Safari names no URL");
  assert.equal(lazy.chunkUrlOf(new TypeError("Failed to fetch dynamically imported module: https://evil.example/x.js"), o), null, "other origin");
  assert.equal(lazy.chunkUrlOf(undefined, o), null);
});

test("back online, the server stops answering during the retries: offline card, NO reload", async () => {
  const b = stubBrowser({ online: true, fetchOk: true });
  let checks = 0;
  globalThis.fetch = async () => { if (++checks > 1) throw new TypeError("Failed to fetch"); return { ok: true }; };
  const out = await settleOrHang(lazy.importWithReload(() => Promise.reject(chunkErr()), FAST));
  assert.equal(b.reloads(), 0);
  assert.ok(lazy.isOfflineChunkError(out), "marked offline, so the in-app card shows");
});

test("after an offline spell: a new build's missing chunk still reloads once, a real bug is thrown", async () => {
  const b = stubBrowser({ online: true, fetchOk: true });
  assert.equal(await settleOrHang(lazy.importWithReload(() => Promise.reject(chunkErr()), { ...FAST, importUrl: () => Promise.reject(chunkErr()) })), "hang");
  assert.equal(b.reloads(), 1, "every retry failed while the server answered: reload once");
  const b2 = stubBrowser({ online: true, fetchOk: true });
  let calls = 0;
  const bug = new TypeError("x is undefined");
  const out = await settleOrHang(lazy.importWithReload(() => (++calls === 1 ? Promise.reject(chunkErr()) : Promise.reject(bug)), FAST));
  assert.equal(out, bug, "the real error reaches the error boundary");
  assert.equal(b2.reloads(), 0);
});

test("a real bug (not a chunk error) is thrown as before, never marked offline", async () => {
  const b = stubBrowser({ online: false });
  const out = await settleOrHang(lazy.importWithReload(() => Promise.reject(new TypeError("x is undefined"))));
  assert.equal(b.reloads(), 0);
  assert.ok(out instanceof Error && !lazy.isOfflineChunkError(out));
});

test("browserSaysOffline / serverReachable are pure and safe", async () => {
  assert.equal(lazy.browserSaysOffline({ onLine: false }), true);
  assert.equal(lazy.browserSaysOffline({ onLine: true }), false);
  assert.equal(lazy.browserSaysOffline({}), false, "no onLine flag = online");
  assert.equal(await lazy.serverReachable(async () => ({}), "https://a.b/x#h"), true);
  assert.equal(await lazy.serverReachable(async () => { throw new Error("net"); }, "https://a.b/"), false);
  assert.equal(await lazy.serverReachable(undefined, ""), true, "cannot tell = keep the old reload behaviour");
});

test("every lazy page goes through the offline-retry wrapper", () => {
  const pages = read("src/app/lazyPages.js");
  assert.match(pages, /const page = \(id, name\) => lazyWithOfflineRetry\(/);
  assert.match(pages, /ReadyMachinesPopup = lazyWithOfflineRetry\([\s\S]*?\{ quiet: true \}\)/);
  const app = read("src/app/App.jsx");
  for (const n of ["UserManagementPage", "RoleManagementPage", "AuditHistoryPage"]) {
    assert.match(app, new RegExp(`export const ${n} = lazyWithOfflineRetry\\(\\(\\) => importWithReload\\(`), n);
  }
  const card = read("src/shared/components/OfflineRetry.jsx");
  assert.match(card, />No internet</);
  assert.match(card, /This page will open when the connection is back\./);
  assert.match(card, /"Try again"/);
  assert.match(card, /addEventListener\("online", retry\)/, "retries by itself when back online");
  assert.doesNotMatch(card, /location\.reload/, "the offline card never reloads");
});

// ── 06 · plurals ────────────────────────────────────────────────────────────
test("countOf: singular for 1, plural otherwise", () => {
  assert.equal(countOf(1, "BOM"), "1 BOM");
  assert.equal(countOf(2, "BOM"), "2 BOMs");
  assert.equal(countOf(0, "component"), "0 components");
  assert.equal(countOf(1, "component"), "1 component");
  assert.equal(countOf(1, "record"), "1 record");
  assert.equal(countOf(3, "entry", "entries"), "3 entries");
});

test("countOf: a missing or bad count never prints \"undefined\" or \"NaN\"", () => {
  assert.equal(countOf(undefined, "BOM"), "0 BOMs");
  assert.equal(countOf(null, "BOM"), "0 BOMs");
  assert.equal(countOf(NaN, "item"), "0 items");
  assert.equal(countOf("abc", "item"), "0 items");
  assert.equal(countOf("1", "item"), "1 item");
});

test("no hard-coded plural counts left in Outward, Pending Stock, BOM and Reports", () => {
  const files = ["src/modules/outward/OutwardPage.jsx", "src/modules/pending-stock/PendingPage.jsx",
    "src/modules/bom/BOMDrawer.jsx", "src/modules/reports/HistoryPage.jsx"];
  for (const f of files) {
    const src = read(f);
    assert.doesNotMatch(src, /\.length\} (BOMs|components|records|items|machines)\b/, f);
    assert.doesNotMatch(src, /\.length\)?\} (BOMs|components|records|items)\b/, f);
  }
  assert.match(read("src/modules/outward/OutwardPage.jsx"), /countOf\(boms\.length, "BOM"\)/);
  assert.match(read("src/modules/reports/HistoryPage.jsx"), /countOf\(activityRows\.length, "record"\)/);
});
