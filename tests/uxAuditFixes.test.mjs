// 2026-12-07 (fix/ux) — UX audit fixes: offline page load stays in the app (01),
// correct plurals (06), Item Master "Safe" chip contrast (11), honest Settings
// placeholders (04). Browser proof: tests/e2e/offline-page-load.mjs.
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
  const out = await settleOrHang(lazy.importWithReload(() => Promise.reject(chunkErr())));
  assert.equal(b.reloads(), 1, "reloaded once for the new build");
  assert.equal(out, "hang", "the import waits for the reload");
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

// ── 11 · Safe chip contrast ─────────────────────────────────────────────────
const lum = (hex) => { const c = hex.match(/\w\w/g).map((h) => parseInt(h, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
test("Item Master Safe chip text is ≥ 4.5:1 on its tint (light)", () => {
  const css = read("src/modules/item-master/item-master.css");
  const m = css.match(/\.wu-imtable-box \.im-chip \{[^}]*background: rgba\(22, 163, 74, \.10\); color: (#[0-9a-f]{6});/i);
  assert.ok(m, "safe chip rule found");
  // rgba(22,163,74,.10) over the white card = #e8f6ed
  assert.ok(ratio(m[1].slice(1), "e8f6ed") >= 4.5, `${m[1]} = ${ratio(m[1].slice(1), "e8f6ed").toFixed(2)}:1`);
});

// ── 04 · honest placeholders ────────────────────────────────────────────────
test("Settings company placeholders are format hints, never realistic saved-looking data", () => {
  const src = read("src/modules/order-pipeline/POSettings.jsx");
  const groups = src.slice(src.indexOf("const FIELD_GROUPS"), src.indexOf("];", src.indexOf("const FIELD_GROUPS")));
  for (const bad of ["24AABCS1234L1ZN", "AABCS1234L", "50100123456789", "HDFC0001234", "HDFC Bank", "company@hdfcbank", "Shantaz Technofoods Pvt Ltd", "98765 43210"]) {
    assert.ok(!groups.includes(bad), `placeholder "${bad}" looks like real data`);
  }
  assert.match(groups, /"e\.g\. 15-character GSTIN"/);
  assert.match(groups, /"e\.g\. 11-character IFSC code"/);
});
