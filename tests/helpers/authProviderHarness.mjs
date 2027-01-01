// fix/session-user-race-0101 — the AuthProvider test harness (same as tests/idleLogoutProvider.test.mjs):
// the real src/auth/AuthContext.jsx bundled with esbuild, a tiny hook runtime in place of React and
// globalThis.__fakeSupa in place of src/supabase/client.js. Not a test file itself (tests/helpers).
import { build } from "esbuild";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const tick = async (n = 30) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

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

const bundled = {};
// opts.failGuard — the on-demand src/auth/sessionUserGuard.js chunk fails to load (import rejects).
export async function loadAuthContext(opts = {}) {
  const key = opts.failGuard ? "failGuard" : "plain";
  if (bundled[key]) return bundled[key];
  const envPath = join(ROOT, "src/config/env.js");
  const plugin = {
    name: "fakes",
    setup(b) {
      b.onResolve({ filter: /^react$/ }, () => ({ path: "react", namespace: "fake" }));
      if (opts.failGuard) b.onResolve({ filter: /sessionUserGuard\.js$/ }, () => ({ path: "guardfail", namespace: "fake" }));
      b.onResolve({ filter: /supabase\/client\.js$/ }, () => ({ path: "client", namespace: "fake" }));
      b.onResolve({ filter: /config\/env\.js$/ }, (a) => (a.namespace === "fake" ? undefined : { path: "env", namespace: "fake" }));
      b.onLoad({ filter: /.*/, namespace: "fake" }, (a) => {
        if (a.path === "react") return { contents: FAKE_REACT, loader: "js" };
        if (a.path === "guardfail") return { contents: "throw new TypeError('Failed to fetch dynamically imported module');", loader: "js" };
        if (a.path === "client") return { contents: "export const getSupabase = () => globalThis.__fakeSupa; export const sessionHold = (globalThis.__sessionHold = globalThis.__sessionHold || { wait: null });", loader: "js" };
        return { contents: `export * from ${JSON.stringify(envPath)}; export const isSupabaseEnabled = () => true;`, loader: "js", resolveDir: ROOT };
      });
    },
  };
  const out = await build({
    entryPoints: [join(ROOT, "src/auth/AuthContext.jsx")], bundle: true, write: false, format: "esm", platform: "node",
    jsx: "transform", plugins: [plugin], logLevel: "silent", absWorkingDir: ROOT,
  });
  const dir = mkdtempSync(join(tmpdir(), `authctx-${key}-`));
  // the fake react module is bundled too; it puts __mount / __unmount on globalThis
  const code = out.outputFiles[0].text;
  const file = join(dir, "auth.mjs");
  writeFileSync(file, code);
  bundled[key] = await import(pathToFileURL(file).href);
  return bundled[key];
}

