// 2026-12-16 (fix/lazy-import-recover) — owner note 2026-12-16 (PR #678): when the
// Wi-Fi came back and the first requests failed, a SHARED chunk the page imports
// could fail and stay failed in the browser for the life of the page. The fresh
// ?erp_retry= URL only renewed the page chunk, so every retry failed and the app
// did its one-time reload: anything unsaved on screen was lost.
// Now the page chunk is re-imported with its failed shared chunks pointed at fresh
// copies (no reload), the tab counts as "was offline" from the browser's offline
// event, and the one unavoidable reload first shows a plain English notice.
import test from "node:test";
import assert from "node:assert/strict";

// The browser's "offline" listener is added when the module loads: give it a window first.
const listeners = {};
globalThis.window = { addEventListener: (t, fn) => { (listeners[t] ||= []).push(fn); }, location: { href: "https://x/", reload: () => {} } };
const lazy = await import("../src/utils/lazyImport.js");

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const chunkErr = (u = "https://x/assets/page-A.js") => new TypeError(`Failed to fetch dynamically imported module: ${u}`);
const FAST = { recoverDelays: [0, 5] };
const settleOrHang = (p, ms = 300) => Promise.race([p.then((v) => v, (e) => e), new Promise((r) => setTimeout(() => r("hang"), ms))]);

function fakeDoc() {
  const nodes = [];
  const el = () => ({ attrs: {}, style: {}, children: [], textContent: "", setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); } });
  return { nodes, createElement: el, body: { appendChild: (n) => nodes.push(n) } };
}
function stub({ online = true, fetchFn } = {}) {
  let reloads = 0;
  Object.defineProperty(globalThis, "navigator", { value: { onLine: online }, configurable: true, writable: true });
  globalThis.window = { location: { href: "https://x/", reload: () => { reloads++; } } };
  globalThis.location = { origin: "https://x" };
  globalThis.sessionStorage = mem();
  const doc = fakeDoc(); globalThis.document = doc;
  globalThis.fetch = fetchFn || (async () => ({ ok: true, status: 200 }));
  lazy.resetChunkRecovery();
  return { reloads: () => reloads, doc };
}

// The page chunk statically imports App (already loaded) and adminApi (failed and remembered).
const PAGE_SRC = 'import{d as b}from"./react-vendor-R.js";import{a as c}from"./App-P.js";import{adminCreateUser as u}from"./adminApi-D.js";const P=()=>null;export{P as UserManagementPage};';
function rememberingBrowser(extra = {}) {
  const seen = [], blobs = [];
  const importUrl = async (u) => {
    seen.push(u);
    if (u === "blob:page") return { UserManagementPage: "U" };
    if (/adminApi-D\.js\?erp_retry=/.test(u)) return { adminCreateUser: 1 };
    if (/react-vendor|App-P/.test(u) && !/erp_retry/.test(u)) return {};
    if (extra.importUrl) return extra.importUrl(u);
    throw chunkErr(u);   // the page chunk (any URL: its adminApi import is remembered) and plain adminApi
  };
  const fetchFn = async (u) => (/page-A\.js\?erp_retry=/.test(u) ? { ok: true, status: 200, text: async () => PAGE_SRC } : { ok: false, status: 404 });
  const makeModuleUrl = (code) => { blobs.push(code); return "blob:page"; };
  return { seen, blobs, importUrl, fetchFn, makeModuleUrl };
}

test("chunkDepsOf / rewriteChunkImports: relative .js imports only (static, re-export, side-effect, dynamic)", () => {
  const code = 'import{a}from"./a-1.js";export*from"./b-2.js";import"./c-3.js";const l=()=>import("./d-4.js");import x from"react";const s="./not-an-import.js";';
  assert.deepEqual(lazy.chunkDepsOf(code, "https://x/assets/p.js"),
    ["https://x/assets/a-1.js", "https://x/assets/b-2.js", "https://x/assets/c-3.js", "https://x/assets/d-4.js"]);
  const out = lazy.rewriteChunkImports(code, "https://x/assets/p.js", (u) => (u.endsWith("b-2.js") ? `${u}?erp_retry=9` : u));
  assert.match(out, /from"https:\/\/x\/assets\/a-1\.js"/);
  assert.match(out, /export\*from"https:\/\/x\/assets\/b-2\.js\?erp_retry=9"/);
  assert.match(out, /import"https:\/\/x\/assets\/c-3\.js"/);
  assert.match(out, /import\("https:\/\/x\/assets\/d-4\.js"\)/);
  assert.match(out, /from"react"/, "bare specifiers untouched");
  assert.match(out, /const s="\.\/not-an-import\.js"/, "a plain string is not an import");
});

test("recoverChunkDeep: a SHARED chunk the page imports is remembered as failed: the page module still loads", async () => {
  stub();
  const r = rememberingBrowser();
  const mod = await lazy.recoverChunkDeep("https://x/assets/page-A.js", { importUrl: r.importUrl, fetchFn: r.fetchFn, makeModuleUrl: r.makeModuleUrl });
  assert.equal(mod.UserManagementPage, "U", "the page module loaded from the rewritten copy");
  assert.equal(r.blobs.length, 1);
  assert.match(r.blobs[0], /from"https:\/\/x\/assets\/App-P\.js"/, "a module that already loaded keeps its plain URL (one instance)");
  assert.match(r.blobs[0], /from"https:\/\/x\/assets\/react-vendor-R\.js"/);
  assert.match(r.blobs[0], /from"https:\/\/x\/assets\/adminApi-D\.js\?erp_retry=\d+"/, "the remembered shared chunk gets a fresh URL");
});

test("importWithReload uses the deep recovery: shared chunk remembered → page loads with no reload", async () => {
  const b = stub();
  const r = rememberingBrowser();
  globalThis.fetch = r.fetchFn;
  const origCreate = URL.createObjectURL;
  URL.createObjectURL = () => "blob:page";
  try {
    lazy.noteWentOffline();
    const out = await settleOrHang(lazy.importWithReload(() => Promise.reject(chunkErr()), { ...FAST, importUrl: r.importUrl }));
    assert.equal(b.reloads(), 0, "no reload: nothing unsaved is lost");
    assert.equal(out && out.UserManagementPage, "U");
    assert.ok(r.seen.includes("blob:page"));
    assert.equal(b.doc.nodes.length, 0, "no reload notice when nothing reloads");
  } finally { URL.createObjectURL = origCreate; }
});

test("a recovered chunk is shared: a second page needing it gets the SAME copy (one module instance)", async () => {
  stub();
  let n = 0;
  const importUrl = async (u) => { if (/erp_retry/.test(u)) { n++; return {}; } throw chunkErr(u); };
  const a = await lazy.recoverChunkUrl("https://x/assets/adminApi-D.js", { importUrl });
  const c = await lazy.recoverChunkUrl("https://x/assets/adminApi-D.js?erp_retry=1", { importUrl });
  assert.equal(a, c);
  assert.equal(n, 1, "imported once");
});

test("the browser's 'offline' event marks the tab: the first failures after 'online' are retried, not reloaded", async () => {
  assert.ok(listeners.offline && listeners.offline.length === 1, "listens for the browser's offline event");
  const b = stub();
  listeners.offline[0]();
  let calls = 0;
  const out = await settleOrHang(lazy.importWithReload(() => (++calls <= 2 ? Promise.reject(chunkErr()) : Promise.resolve({ ok: 1 })),
    { recoverDelays: [0, 5, 5], importUrl: () => Promise.reject(chunkErr()) }));
  assert.equal(b.reloads(), 0);
  assert.deepEqual(out, { ok: 1 });
});

test("new build (page chunk 404): falls back to the one-time reload, with an English notice first; the loop guard holds", async () => {
  const b = stub({ fetchFn: async () => ({ ok: false, status: 404 }) });
  lazy.noteWentOffline();
  assert.equal(await settleOrHang(lazy.importWithReload(() => Promise.reject(chunkErr()), { ...FAST, importUrl: () => Promise.reject(chunkErr()) })), "hang");
  assert.equal(b.reloads(), 1, "reloaded once");
  const n = b.doc.nodes[0];
  assert.ok(n, "a notice is shown before the reload");
  assert.equal(n.attrs.role, "status");
  assert.equal(n.children[0].textContent, "Reconnecting…");
  assert.equal(n.children[1].textContent, lazy.RELOAD_NOTICE_TEXT);
  assert.match(lazy.RELOAD_NOTICE_TEXT, /^[\x20-\x7E…]+$/, "English only");
  // Same tab, inside the reload window: the existing guard refuses a second reload.
  const again = await settleOrHang(lazy.importWithReload(() => Promise.reject(chunkErr()), { recoverDelays: [], importUrl: () => Promise.reject(chunkErr()) }));
  assert.equal(b.reloads(), 1, "no reload loop");
  assert.ok(again instanceof Error);
});

test("an import cycle among failed chunks gives up cleanly (the caller keeps its reload path)", async () => {
  stub();
  const src = { "https://x/assets/A.js": 'import"./B.js";', "https://x/assets/B.js": 'import"./A.js";' };
  const importUrl = async (u) => { throw chunkErr(u); };
  const fetchFn = async (u) => ({ ok: true, text: async () => src[u.split("?")[0]] });
  await assert.rejects(lazy.recoverChunkUrl("https://x/assets/A.js", { importUrl, fetchFn, makeModuleUrl: () => "blob:z" }));
});

test("showReloadNotice says 'Loading the latest ERP…' for a tab that was never offline, and is safe without a DOM", () => {
  const d = fakeDoc();
  const n = lazy.showReloadNotice(false, d);
  assert.equal(n.children[0].textContent, "Loading the latest ERP…");
  assert.equal(lazy.showReloadNotice(true, {}), null, "no body: nothing shown, no throw");
});
