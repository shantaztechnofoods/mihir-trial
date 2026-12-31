// fix/idle-logout-1231 — BEHAVIOUR of the real AuthProvider (src/auth/AuthContext.jsx)
// when supabase-js drops the login on its own (watcher round 1, 2026-12-31).
//
// The real AuthContext.jsx is bundled with esbuild and run in node with a tiny hook
// runtime in place of React and a fake supabase client in place of
// src/supabase/client.js. On origin/main the first test FAILS on its assertion: the
// SDK's own SIGNED_OUT took the worker straight to the login page (currentUser null).
//
// Also: the data gate (saves wait while reconnecting, never go out without the login),
// the logout marker (another tab's Logout is never undone), single-flight reconnect.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SESSION_ENDED_MSG } from "../src/auth/sessionDecisions.js";
// New modules are imported inside their own tests, so on origin/main the AuthProvider
// tests run and fail on BEHAVIOUR (not on a missing import).
const LOGGED_OUT_KEY = "erp_logged_out_at";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const U = "piyush-1";
const tick = async (n = 30) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

// ── a minimal React: hooks + effects, enough to run AuthProvider ────────────
const FAKE_REACT = `
const st = { hooks: [], idx: 0, effects: [], comp: null, props: null, el: null, queued: false };
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((d, k) => Object.is(d, b[k]));
function run() {
  st.idx = 0; st.el = st.comp(st.props);
  const effs = st.effects; st.effects = [];
  for (const e of effs) e();
}
function schedule() { if (st.queued) return; st.queued = true; queueMicrotask(() => { st.queued = false; run(); }); }
export function useState(init) {
  const i = st.idx++;
  if (!(i in st.hooks)) st.hooks[i] = { v: typeof init === "function" ? init() : init };
  const h = st.hooks[i];
  h.set = h.set || ((x) => { const nv = typeof x === "function" ? x(h.v) : x; if (!Object.is(nv, h.v)) { h.v = nv; schedule(); } });
  return [h.v, h.set];
}
export function useRef(init) { const i = st.idx++; if (!(i in st.hooks)) st.hooks[i] = { current: init }; return st.hooks[i]; }
export function useMemo(fn, deps) { const i = st.idx++; const h = st.hooks[i]; if (h && same(h.deps, deps)) return h.v; const v = fn(); st.hooks[i] = { v, deps }; return v; }
export function useCallback(fn, deps) { return useMemo(() => fn, deps); }
export function useEffect(fn, deps) {
  const i = st.idx++; const h = st.hooks[i];
  if (h && same(h.deps, deps)) return;
  const rec = { deps, cleanup: h && h.cleanup };
  st.hooks[i] = rec;
  st.effects.push(() => { if (rec.cleanup) rec.cleanup(); rec.cleanup = fn() || null; });
}
export function createContext(d) { return { Provider: "Provider", d }; }
export function useContext(c) { return c.d; }
export function createElement(type, props, ...children) { return { type, props: { ...(props || {}), children } }; }
export const Fragment = "Fragment";
function unmount() { for (const h of st.hooks) if (h && typeof h.cleanup === "function") { try { h.cleanup(); } catch {} } st.hooks = []; st.effects = []; }
globalThis.__unmount = unmount;
globalThis.__mount = (Comp, props) => { unmount(); st.comp = Comp; st.props = props; run(); return () => st.el && st.el.props && st.el.props.value; };
export default { useState, useRef, useMemo, useCallback, useEffect, createContext, useContext, createElement, Fragment };
`;

let bundled = null;
async function loadAuthContext() {
  if (bundled) return bundled;
  const envPath = join(ROOT, "src/config/env.js");
  const plugin = {
    name: "fakes",
    setup(b) {
      b.onResolve({ filter: /^react$/ }, () => ({ path: "react", namespace: "fake" }));
      b.onResolve({ filter: /supabase\/client\.js$/ }, () => ({ path: "client", namespace: "fake" }));
      b.onResolve({ filter: /config\/env\.js$/ }, (a) => (a.namespace === "fake" ? undefined : { path: "env", namespace: "fake" }));
      b.onLoad({ filter: /.*/, namespace: "fake" }, (a) => {
        if (a.path === "react") return { contents: FAKE_REACT, loader: "js" };
        if (a.path === "client") return { contents: "export const getSupabase = () => globalThis.__fakeSupa; export const sessionHold = (globalThis.__sessionHold = globalThis.__sessionHold || { wait: null });", loader: "js" };
        return { contents: `export * from ${JSON.stringify(envPath)}; export const isSupabaseEnabled = () => true;`, loader: "js", resolveDir: ROOT };
      });
    },
  };
  const out = await build({
    entryPoints: [join(ROOT, "src/auth/AuthContext.jsx")], bundle: true, write: false, format: "esm", platform: "node",
    jsx: "transform", plugins: [plugin], logLevel: "silent", absWorkingDir: ROOT,
  });
  const dir = mkdtempSync(join(tmpdir(), "authctx-"));
  // the fake react module is bundled too; it puts __mount / __unmount on globalThis
  const code = out.outputFiles[0].text;
  const file = join(dir, "auth.mjs");
  writeFileSync(file, code);
  bundled = await import(pathToFileURL(file).href);
  return bundled;
}

// ── fake storage + fake supabase (auth-js-like) ─────────────────────────────
function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() };
}
function fakeSupa({ refreshMode = "ok" } = {}) {
  const server = { valid: new Set(["rt-1"]), n: 1 };
  const st = { session: { access_token: "at-1", refresh_token: "rt-1", user: { id: U } }, cbs: [], refreshMode, log: [] };
  const emit = (ev, sess) => st.cbs.forEach((cb) => cb(ev, sess));
  const rows = { users: [{ id: U, username: "piyush", full_name: "Piyush", role_key: "store_manager", status: "active" }], roles: [{ key: "store_manager", label: "Store Manager", pages: ["dashboard"], actions: {} }] };
  const query = (table) => {
    const q = { _single: false, select() { return q; }, eq() { return q; }, order() { return q; }, limit() { return q; }, insert() { return q; }, update() { return q; }, upsert() { return q; }, maybeSingle() { q._single = true; return q; },
      then(res, rej) { const data = q._single ? (rows[table] || [])[0] || null : rows[table] || []; return Promise.resolve({ data, error: null }).then(res, rej); } };
    return q;
  };
  const client = {
    from: query,
    auth: {
      async getSession() { return { data: { session: st.session }, error: null }; },
      onAuthStateChange(cb) { st.cbs.push(cb); setTimeout(() => cb("INITIAL_SESSION", st.session), 0); return { data: { subscription: { unsubscribe() {} } } }; },
      async getUser() { return st.session ? { data: { user: { id: U } }, error: null } : { data: { user: null }, error: { name: "AuthSessionMissingError", status: 400 } }; },
      async refreshSession(arg) {
        const token = arg?.refresh_token || st.session?.refresh_token;
        st.log.push(`refresh:${token || "none"}`);
        if (!token) return { data: { session: null }, error: { name: "AuthSessionMissingError", status: 400, message: "Auth session missing!" } };
        if (st.refreshMode === "network") return { data: { session: null }, error: { name: "AuthRetryableFetchError", status: 0, message: "Failed to fetch" } };
        if (!server.valid.has(token)) return { data: { session: null }, error: { name: "AuthApiError", status: 400, code: "refresh_token_not_found", message: "Invalid Refresh Token" } };
        server.valid.delete(token); server.n += 1;
        st.session = { access_token: `at-${server.n}`, refresh_token: `rt-${server.n}`, user: { id: U } };
        server.valid.add(st.session.refresh_token);
        emit("TOKEN_REFRESHED", st.session);
        return { data: { session: st.session }, error: null };
      },
      async signOut() { st.log.push("signOut"); st.session = null; emit("SIGNED_OUT", null); return { error: null }; },
      async signInWithPassword() { return { data: { user: null }, error: { status: 400, message: "Invalid login credentials" } }; },
    },
  };
  // supabase-js dropping the stored session on its own (one failed refresh)
  const sdkDrop = () => { st.session = null; emit("SIGNED_OUT", null); };
  return { client, server, st, sdkDrop };
}

async function mountProvider(opts) {
  globalThis.localStorage = memStorage();
  globalThis.sessionStorage = memStorage();
  globalThis.__sessionHold = globalThis.__sessionHold || { wait: null };
  globalThis.__sessionHold.wait = null;
  const f = fakeSupa(opts);
  globalThis.__fakeSupa = f.client;
  const mod = await loadAuthContext();
  const value = globalThis.__mount(mod.AuthProvider, { children: null });
  await tick();
  return { f, value };
}

test("AuthProvider: supabase-js drops the login after idle → the worker STAYS signed in (fails on main)", async () => {
  const { f, value } = await mountProvider();
  assert.equal(value()?.currentUser?.id, U, "signed in after the session load");
  f.sdkDrop();                               // the SDK's own SIGNED_OUT, nobody pressed Logout
  await tick(60);
  assert.equal(value()?.currentUser?.id, U, "must NOT go back to the login page");
  assert.equal(value()?.authLoadError, null);
  assert.ok(f.st.log.includes("refresh:rt-1"), "the login was refreshed with the last token");
  assert.equal(value()?.sessionReconnecting, false, "reconnect finished");
  assert.equal(globalThis.__sessionHold.wait, null, "saves are no longer held");
});

test("AuthProvider: refresh token revoked → signed out with a message", async () => {
  const { f, value } = await mountProvider();
  f.server.valid.clear();
  f.sdkDrop();
  await tick(60);
  assert.equal(value()?.currentUser, null);
  assert.equal(value()?.authLoadError, SESSION_ENDED_MSG);
});

test("AuthProvider: network down → stays signed in, bar shows, saves wait; ONE loop for two SIGNED_OUTs", async () => {
  const { f, value } = await mountProvider({ refreshMode: "network" });
  f.sdkDrop();
  f.sdkDrop();                               // a second quick SIGNED_OUT joins the running loop
  await tick(60);
  assert.equal(value()?.currentUser?.id, U);
  assert.equal(value()?.sessionReconnecting, true, "the sticky Reconnecting bar shows");
  assert.equal(f.st.log.filter((l) => l.startsWith("refresh")).length, 2, "one loop: stored session + last token, once");
  // a save made now waits for the login instead of going out without it
  const sent = [];
  const send = async (i, n) => { sent.push(n?.headers?.get?.("Authorization") || null); return { ok: true }; };
  const p = globalThis.__sessionHold.wait("https://x.supabase.co/rest/v1/inward_log", { method: "POST", headers: {} }, send);
  await tick(10);
  assert.equal(sent.length, 0, "the save is held");
  // the network is back and another tab refreshed the login (broadcast TOKEN_REFRESHED)
  f.st.refreshMode = "ok";
  await f.client.auth.refreshSession();
  await p;
  assert.deepEqual(sent, ["Bearer at-2"], "sent once, with the fresh login");
  assert.equal(value()?.sessionReconnecting, false);
});

test("AuthProvider: Logout in another tab (marker) is never undone by this tab's old token", async () => {
  const { f, value } = await mountProvider();
  globalThis.localStorage.setItem(LOGGED_OUT_KEY, String(Date.now() + 1000));
  f.sdkDrop();                               // the other tab's SIGNED_OUT
  await tick(60);
  assert.ok(!f.st.log.includes("refresh:rt-1"), "the old token is not reused");
  assert.equal(value()?.currentUser, null);
});

test("AuthProvider: Logout here writes the marker and uses scope local", async () => {
  const { f, value } = await mountProvider();
  await value().logout();
  await tick();
  assert.equal(value()?.currentUser, null);
  assert.ok(Number(globalThis.localStorage.getItem(LOGGED_OUT_KEY)) > 0);
  assert.ok(f.st.log.includes("signOut"));
  assert.ok(!f.st.log.some((l) => l.startsWith("refresh")), "our own SIGNED_OUT is final (no reconnect)");
});

after(() => { if (globalThis.__unmount) globalThis.__unmount(); });

// ── pure pieces ─────────────────────────────────────────────────────────────
test("gate: data requests wait while closed, go out with the fresh token on open, never unsent-as-anon", async () => {
  const { createSessionGate, holdRequest, isDataRequest, GATE_WAIT_MSG } = await import("../src/supabase/sessionGate.js");
  const g = createSessionGate();
  assert.equal(isDataRequest("https://x.supabase.co/rest/v1/items"), true);
  assert.equal(isDataRequest("https://x.supabase.co/storage/v1/object/a"), true);
  assert.equal(isDataRequest("https://x.supabase.co/functions/v1/ai"), true);
  assert.equal(isDataRequest("https://x.supabase.co/auth/v1/token?grant_type=refresh_token"), false);
  g.close();
  let done = null;
  const p = holdRequest(g, "https://x/rest/v1/t", { headers: { Authorization: "Bearer anon" } }, async () => "at-9").then((r) => { done = r; });
  await tick(5);
  assert.equal(done, null, "held while closed");
  g.open();
  await p;
  assert.equal(done[1].headers.get("Authorization"), "Bearer at-9");
  // closed then failed → rejected, nothing sent
  g.close();
  const q = holdRequest(g, "https://x/rest/v1/t", {}, async () => "x");
  g.fail("gone");
  await assert.rejects(q, /gone/);
  // open but no token came back → rejected, not sent with the anon key
  await assert.rejects(holdRequest(createSessionGate(), "https://x/rest/v1/t", {}, async () => null), (e) => e.message === GATE_WAIT_MSG);
  // a request that waits too long fails with the plain message
  const g2 = createSessionGate(); g2.close();
  await assert.rejects(g2.wait(10), (e) => e.message === GATE_WAIT_MSG);
});

test("timeout fetch: while a holder is set every request goes through it (before the time limit)", async () => {
  const { makeTimeoutFetch } = await import("../src/supabase/timeoutFetch.js");
  const hold = { wait: null };
  const base = async (input) => ({ sent: String(input) });
  const f = makeTimeoutFetch(base, { hold: () => hold.wait, request: 50 });
  assert.deepEqual(await f("https://x/rest/v1/t", {}), { sent: "https://x/rest/v1/t" }, "no holder → straight out");
  const seen = [];
  hold.wait = async (input, init, send) => { seen.push(String(input)); await new Promise((r) => setTimeout(r, 120)); return send(input, init); };
  assert.deepEqual(await f("https://x/rest/v1/t", {}), { sent: "https://x/rest/v1/t" }, "waited longer than the 50 ms limit, then sent");
  assert.deepEqual(seen, ["https://x/rest/v1/t"]);
});

test("pickRefreshToken: a token seen before a Logout marker is never reused", async () => {
  const { pickRefreshToken } = await import("../src/auth/sessionRecovery.js");
  assert.equal((await import("../src/auth/sessionDecisions.js")).LOGGED_OUT_KEY, LOGGED_OUT_KEY);
  const s = memStorage();
  assert.equal(pickRefreshToken(() => ["rt", 100], s), "rt");
  s.setItem(LOGGED_OUT_KEY, "200");
  assert.equal(pickRefreshToken(() => ["rt", 100], s), null);
  assert.equal(pickRefreshToken(() => ["rt", 300], s), "rt", "a later login is fine");
  assert.equal(pickRefreshToken("plain", s), "plain");
  assert.equal(pickRefreshToken(() => [null, 999], s), null);
});

test("runRecoveryLoop: ok / signout / stay-and-retry / abort", async () => {
  const { runRecoveryLoop } = await import("../src/auth/sessionRecovery.js");
  const calls = [];
  const base = { live: () => true, onOk: () => calls.push("ok"), onSignedOut: () => calls.push("out"), onAbort: () => calls.push("abort"), schedule: (fn, ms) => calls.push(`retry:${ms}`), delay: (a) => 5000 * 2 ** a, timeoutMs: 500 };
  assert.equal(await runRecoveryLoop({ ...base, refresh: async () => ({ data: { session: {} }, error: null }) }), "ok");
  assert.equal(await runRecoveryLoop({ ...base, refreshToken: "rt", refresh: async () => ({ data: { session: null }, error: { status: 400, code: "refresh_token_not_found" } }) }), "signout");
  assert.equal(await runRecoveryLoop({ ...base, refreshToken: "rt", refresh: async () => ({ data: { session: null }, error: { name: "AuthRetryableFetchError", status: 0 } }) }), "stay");
  assert.equal(await runRecoveryLoop({ ...base, live: () => false, refresh: async () => ({}) }), "abort");
  assert.deepEqual(calls, ["ok", "out", "retry:5000", "abort"]);
});
