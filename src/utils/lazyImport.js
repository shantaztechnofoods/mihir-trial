// 2026-11-04 (fix/perf-1) — on-demand chunks (lazy pages, charts). After a new
// deploy an already-open tab may ask for a chunk file that no longer exists;
// reload ONCE per tab to pick up the new build instead of showing an error.
//
// 2026-12-05 (dev-audit-a) — Sentry MIHIR-TRIAL-ERP-2 ("Importing a module
// script failed.", iOS Safari) still reached the error screen. Two gaps:
//  * the guard was a plain "1" flag, so a tab that had reloaded once (and whose
//    next import also failed before any success cleared it) could never reload
//    again for a LATER deploy. The flag now holds the reload time and only
//    blocks a second reload inside RELOAD_WINDOW_MS — still no reload loop.
//  * any error reloaded the page; now only a chunk-load failure does. A real
//    bug inside a module is thrown straight to the error boundary.
const FLAG = "erp_chunk_reload";
export const RELOAD_WINDOW_MS = 30_000;

// Chrome: "Failed to fetch dynamically imported module"; Safari: "Importing a
// module script failed."; Firefox: "error loading dynamically imported module";
// Vite preload: "Unable to preload CSS"; webpack-style: ChunkLoadError.
const CHUNK_RE = /dynamically imported module|Importing a module script failed|Unable to preload CSS|Loading (CSS )?chunk|ChunkLoadError/i;
export function isChunkLoadError(e) {
  if (!e) return false;
  return e.name === "ChunkLoadError" || CHUNK_RE.test(String(e.message || e));
}

/** Decide whether to reload now; records the reload time when it says yes.
 *  Pure except for the storage object passed in (sessionStorage in the app). */
export function shouldReloadForChunkError(e, storage, now = Date.now()) {
  if (!isChunkLoadError(e)) return false;
  try {
    const last = Number(storage.getItem(FLAG)) || 0;
    if (last && now - last < RELOAD_WINDOW_MS) return false;   // just reloaded: don't loop
    storage.setItem(FLAG, String(now));
    return true;
  } catch {
    return false;   // storage blocked (private mode): never risk a loop
  }
}

// 2026-12-07 (fix/ux-offline) — UX audit finding 01 (Critical): a chunk that
// failed to load because the Wi-Fi dropped also reloaded the page, and the
// reload had no network, so the worker landed on Chrome's "No internet" page
// and lost the ERP (a background prefetch could even do this with no tap).
// Now: offline = never reload. The error is marked `erpOffline` and thrown, and
// the page wrapper (shared/components/OfflineRetry.jsx) shows an in-app
// "No internet — Try again" card that retries the import. Online, a missing
// chunk still reloads ONCE to pick up the new build (unchanged).

/** True for a chunk-load error that happened while there was no internet. */
export function isOfflineChunkError(e) {
  return !!(e && e.erpOffline === true);
}

/** Pure: is the browser offline? navigator.onLine === false only (no navigator = online). */
export function browserSaysOffline(nav = typeof navigator !== "undefined" ? navigator : undefined) {
  return !!nav && nav.onLine === false;
}

/** The browser can say "online" while the Wi-Fi has no internet. Before a
 *  reload, ask the server for the page itself (no cache): if even that fails,
 *  we are offline and must not reload. Resolves true when the server answered. */
export async function serverReachable(fetchFn = typeof fetch !== "undefined" ? fetch : undefined, href = typeof window !== "undefined" ? window.location.href : "") {
  if (!fetchFn || !href) return true;   // cannot tell: keep the old reload behaviour
  try {
    const url = new URL(href);
    url.hash = "";
    url.searchParams.set("_erp_net_check", String(Date.now()));
    await fetchFn(url.toString(), { method: "HEAD", cache: "no-store" });
    return true;                          // any HTTP answer = the network is up
  } catch {
    return false;
  }
}

// 2026-12-07 (PR #529 watcher) — the race behind the CI failure: when the Wi-Fi
// comes back, the browser fires "online" (and the offline card retries) a moment
// before the network really carries requests. That retry fails, navigator.onLine
// is already true and the server check a few ms later succeeds, so the online
// path below reloaded the page. On a slow machine the network can drop more
// than one request after "online", even after the server check answered. So:
// once this tab has been offline, an online chunk failure retries the import
// with backoff (RECOVER_DELAYS_MS); before every try the browser must say online
// AND the server check must answer, else it is treated as offline (the in-app
// card, never a reload). Only when every retry failed while the server answered
// (a new build's missing chunk) does it reload once, as before. A tab that was
// never offline behaves exactly as before.
export const RECOVER_DELAYS_MS = [0, 300, 800, 1500, 3000];
let sawOffline = false;
// 2026-12-16 (fix/lazy-import-recover) — the tab also counts as "has been
// offline" when the browser said so, even if no page was opened during the
// outage: the first requests after the Wi-Fi returns can fail then too, and
// they used to go straight to the reload instead of the backoff retries.
/** Record that this tab has been offline (called on the browser's "offline" event). */
export function noteWentOffline() { sawOffline = true; }
/** True once this tab has been offline (utils/selfHeal.js leaves those reloads to importWithReload). */
export function hasBeenOffline() { return sawOffline; }
// 2026-12-17 (feat/self-healing-errors): utils/selfHeal.js plugs its decideUpdateReload in
// here at boot (startSelfHeal). Without it the reload decision is the old one, unchanged.
let reloadDecider = null;
/** fn(e, { storage, why }) => "reload" | "prompt" | "skip". */
export function setReloadDecider(fn) { reloadDecider = typeof fn === "function" ? fn : null; }
function decideReload(e, why) {
  if (reloadDecider) return reloadDecider(e, { storage: sessionStorage, why });
  return shouldReloadForChunkError(e, sessionStorage) ? "reload" : "skip";
}
try {
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") window.addEventListener("offline", noteWentOffline);
} catch { /* no window events: nothing to listen to */ }

// Some browsers (the CI Chromium, older Safari / Firefox) remember a failed
// dynamic import: import() of the same URL fails again at once, with no
// request, until the page reloads. So each retry also imports the chunk named
// in the error with a fresh query (a new module URL the browser does fetch).
// Chrome: "Failed to fetch dynamically imported module: https://…/assets/x.js";
// Firefox: "error loading dynamically imported module: https://…". Safari names
// no URL: then only the plain retry runs (and, if it keeps failing, the reload).
/** Pure: the same-origin .js URL named in a chunk-load error, or null. */
export function chunkUrlOf(e, origin = typeof location !== "undefined" ? location.origin : "") {
  const m = String((e && e.message) || "").match(/(https?:\/\/[^\s'"]+?\.js)(?=$|[\s'"?#])/);
  if (!m) return null;
  try { const u = new URL(m[1]); return origin && u.origin !== origin ? null : u.href; } catch { return null; }
}

/** A page's stylesheet that failed while offline is never asked for again by
 *  Vite's preload helper: add a fresh copy of each same-origin /assets/ one. */
function retryFailedStyles(tag) {
  try {
    for (const l of document.querySelectorAll('link[rel="stylesheet"][href*="/assets/"]')) {
      if (l.sheet || l.dataset.erpRetried || new URL(l.href).origin !== location.origin) continue;
      l.dataset.erpRetried = "1";
      const n = l.cloneNode(); n.href = `${l.href.split("?")[0]}?erp_retry=${tag}`; l.after(n);
    }
  } catch { /* no DOM: nothing to do */ }
}

const importFresh = (url) => import(/* @vite-ignore */ url);

// 2026-12-16 (fix/lazy-import-recover) — the case the ?erp_retry= retry above
// cannot reach (owner note 2026-12-16, PR #678): when the Wi-Fi comes back and
// the first requests fail, a SHARED chunk the page imports (e.g. adminApi, used
// by Settings AND User Management) can fail and the browser then remembers that
// failure for the life of the page. The fresh page URL still imports the shared
// chunk by its plain URL, so every retry failed and the app did its one-time
// reload — anything unsaved on screen was lost. Now, when the fresh page URL
// also fails, the page chunk's source is fetched once (with a fresh query), each
// relative import is pointed at an absolute URL — the plain one when that module
// loads, else a fresh copy of it, recovered the same way (depth-limited) — and
// the rewritten page module is imported from a blob: URL. Modules that already
// loaded keep their one instance (plain URL). A recovered URL is remembered per
// chunk for the life of the tab, so a later page shares the same copy. Any
// failure here (new build: 404; cycles; no Blob) falls back to the existing
// reload-once path, unchanged.
export const DEEP_RECOVER_MAX_DEPTH = 4;
const SPEC_RE = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(["'])(\.{1,2}\/[^"'\s]+?\.js)\2/g;
const plainUrl = (u) => String(u).split(/[?#]/)[0];

/** Pure: the absolute URLs of the relative .js imports (static, re-export, dynamic) in a chunk. */
export function chunkDepsOf(code, baseUrl) {
  const out = new Set();
  for (const m of String(code).matchAll(SPEC_RE)) {
    try { out.add(new URL(m[3], baseUrl).href); } catch { /* not a URL */ }
  }
  return [...out];
}

/** Pure: point each relative .js import at `urlFor(absoluteUrl)` (default: the absolute URL). */
export function rewriteChunkImports(code, baseUrl, urlFor = (u) => u) {
  return String(code).replace(SPEC_RE, (all, head, q, spec) => {
    let abs; try { abs = new URL(spec, baseUrl).href; } catch { return all; }
    return `${head}${q}${urlFor(abs)}${q}`;
  });
}

const recovered = new Map();   // plain chunk URL -> Promise<url that imports>
/** Test helper: forget the recovered chunk URLs of this tab. */
export function resetChunkRecovery() { recovered.clear(); }

const blobModuleUrl = (code) => URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
const loads = (p) => p.then(() => true, () => false);

/** A URL from which `url`'s module imports in this tab, even when the browser
 *  remembers a failed import of it or of a chunk it imports. Rejects when it
 *  cannot (then the caller keeps its old path). */
export function recoverChunkUrl(url, {
  importUrl = importFresh,
  fetchFn = typeof fetch !== "undefined" ? fetch : undefined,
  makeModuleUrl = blobModuleUrl,
  depth = 0,
  stack = new Set(),
} = {}) {
  const key = plainUrl(url);
  if (recovered.has(key)) return recovered.get(key);
  const run = (async () => {
    const tagged = `${key}?erp_retry=${Date.now()}`;
    if (await loads(importUrl(tagged))) return tagged;      // its imports load: the fresh URL is enough
    if (depth >= DEEP_RECOVER_MAX_DEPTH || !fetchFn) throw new Error("chunk recovery: give up");
    const res = await fetchFn(tagged, { cache: "no-store" });
    if (!res || !res.ok || typeof res.text !== "function") throw new Error("chunk recovery: chunk not served");
    const code = await res.text();
    const inner = new Set(stack); inner.add(key);
    const map = new Map();
    for (const dep of chunkDepsOf(code, key)) {
      if (await loads(importUrl(dep))) { map.set(dep, dep); continue; }   // loaded (or loads): keep its one instance
      if (inner.has(plainUrl(dep))) throw new Error("chunk recovery: import cycle");
      map.set(dep, await recoverChunkUrl(dep, { importUrl, fetchFn, makeModuleUrl, depth: depth + 1, stack: inner }));
    }
    const fresh = makeModuleUrl(rewriteChunkImports(code, key, (u) => map.get(u) || u));
    if (!(await loads(importUrl(fresh)))) throw new Error("chunk recovery: rewritten chunk failed");
    return fresh;
  })();
  recovered.set(key, run);
  run.catch(() => { if (recovered.get(key) === run) recovered.delete(key); });
  return run;
}

/** Import `url`'s module through recoverChunkUrl. */
export function recoverChunkDeep(url, opts = {}) {
  const importUrl = opts.importUrl || importFresh;
  return recoverChunkUrl(url, { ...opts, importUrl }).then((u) => importUrl(u));
}

// Before the one unavoidable reload, say so in plain English. Drafts (Inward
// form, Machine Tracker Accept / Finish) are already saved on every change by
// their own pages and come back after the reload; nothing here touches them.
export const RELOAD_NOTICE_TITLE_OFFLINE = "Reconnecting…";
export const RELOAD_NOTICE_TITLE_UPDATE = "Loading the latest ERP…";
export const RELOAD_NOTICE_TEXT = "The page reloads in a moment. Drafts saved on this device come back after it.";
export function showReloadNotice(afterOffline, doc = typeof document !== "undefined" ? document : undefined) {
  try {
    if (!doc || !doc.body || !doc.createElement) return null;
    const box = doc.createElement("div");
    box.setAttribute("role", "status");
    box.setAttribute("aria-live", "polite");
    box.setAttribute("data-erp-reload-notice", afterOffline ? "offline" : "update");
    box.style.cssText = "position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:2147483647;max-width:calc(100vw - 32px);"
      + "padding:12px 16px;border-radius:12px;background:var(--surface-card,#fff);color:var(--text-strong,#111827);"
      + "border:1px solid var(--border-rim,#e5e7eb);box-shadow:0 12px 32px rgba(15,20,28,.16);font:600 14px/1.4 system-ui,sans-serif;";
    const title = doc.createElement("div");
    title.textContent = afterOffline ? RELOAD_NOTICE_TITLE_OFFLINE : RELOAD_NOTICE_TITLE_UPDATE;
    const text = doc.createElement("div");
    text.textContent = RELOAD_NOTICE_TEXT;
    text.style.cssText = "font-weight:400;opacity:.8;";
    box.appendChild(title); box.appendChild(text);
    doc.body.appendChild(box);
    return box;
  } catch { return null; }
}

/** Reload after the notice has painted (two frames); at once where there are no frames. */
function reloadAfterPaint() {
  const raf = typeof window !== "undefined" && typeof window.requestAnimationFrame === "function" ? window.requestAnimationFrame.bind(window) : null;
  if (raf) raf(() => raf(() => window.location.reload()));
  else window.location.reload();
}

function markOffline(e) {
  sawOffline = true;
  try { e.erpOffline = true; return e; } catch { /* frozen error */ }
  const w = new Error(String((e && e.message) || e)); w.name = "ChunkLoadError"; w.erpOffline = true; w.cause = e;
  return w;
}

// Loader functions whose module has loaded (or is loading) in this tab. Offline,
// such a loader is still tried: its code is already here, nothing is downloaded
// (e.g. Role Management after User Management — they share one loader).
const loadedLoaders = new WeakSet();
const inFlightLoaders = new WeakSet();

export function importWithReload(load, { recoverDelays = RECOVER_DELAYS_MS, importUrl = importFresh } = {}) {
  if (typeof load === "function" && (loadedLoaders.has(load) || inFlightLoaders.has(load))) {
    return importWithReloadRun(load, recoverDelays, importUrl);
  }
  // 2026-12-10 — offline: do not ask for the chunk at all. A page chunk's request
  // also fetches its shared chunks (Vite preloads them); in the CI Chromium (and
  // older Safari / Firefox) a shared chunk that failed stays failed until a reload,
  // and the fresh-URL retry below cannot reach it (its import keeps the plain URL).
  // Only when the browser says offline AND the server check fails; otherwise the
  // import runs exactly as before (a real bug in the module still surfaces).
  // The in-app "No internet" card shows as before and loads the page on "online".
  if (browserSaysOffline()) {
    return serverReachable().then((up) => {
      if (up) return importWithReloadRun(load, recoverDelays, importUrl);
      const off = new Error("Failed to fetch dynamically imported module: not requested, the browser is offline");
      off.name = "ChunkLoadError";
      throw markOffline(off);
    });
  }
  return importWithReloadRun(load, recoverDelays, importUrl);
}

function importWithReloadRun(load, recoverDelays, importUrl) {
  const track = typeof load === "function";
  if (track) inFlightLoaders.add(load);
  const done = (m) => { if (track) { inFlightLoaders.delete(load); loadedLoaders.add(load); } return m; };
  const failed = (e) => { if (track) inFlightLoaders.delete(load); throw e; };
  return importWithReloadInner(load, recoverDelays, importUrl).then(done, failed);
}

function importWithReloadInner(load, recoverDelays, importUrl) {
  return load().then((m) => { try { sessionStorage.removeItem(FLAG); } catch {} return m; }).catch(async (e) => {
    let realBug = null;
    if (!isChunkLoadError(e)) throw e;                 // a real bug: straight to the error boundary
    if (browserSaysOffline()) throw markOffline(e);    // offline: never reload
    try {
      if (typeof window !== "undefined") {
        if (!(await serverReachable())) throw markOffline(e);   // Wi-Fi up, internet down
        if (sawOffline) {                                      // was offline: retry with backoff first
          for (const ms of recoverDelays) {
            if (ms > 0) await new Promise((r) => setTimeout(r, ms));
            if (browserSaysOffline() || !(await serverReachable())) throw markOffline(e);
            let m = await load().then((mod) => ({ mod }), (err) => ({ err }));
            const url = m.err && isChunkLoadError(m.err) && (chunkUrlOf(m.err) || chunkUrlOf(e));
            if (url) {                                         // the browser may remember the failure: fresh URL
              const tag = Date.now();
              retryFailedStyles(tag);
              m = await importUrl(`${url}?erp_retry=${tag}`).then((mod) => ({ mod }), (err) => ({ err }));
              if (m.err && isChunkLoadError(m.err)) {          // a SHARED chunk it imports is the one remembered
                const deep = await recoverChunkDeep(url, { importUrl }).then((mod) => ({ mod }), () => null);
                if (deep) m = deep;
              }
            }
            if (!m.err) { try { sessionStorage.removeItem(FLAG); } catch {} return m.mod; }
            if (!isChunkLoadError(m.err)) { realBug = m.err; break; }   // a real bug: to the error boundary
          }
        }
        if (realBug) throw realBug;
        // 2026-12-17 (feat/self-healing-errors): the one reload now goes through
        // decideReload → utils/selfHeal.js decideUpdateReload — same 30-second guard, plus: never
        // while the worker has unsaved input on screen ("New version ready — tap to
        // refresh" instead), the "Updated to the latest version" note after it, and
        // a self_heal=true report to Sentry.
        if (decideReload(e, sawOffline ? "after_offline" : "page") === "reload") {
          showReloadNotice(sawOffline);                        // say what is happening before the page goes
          reloadAfterPaint();
          return new Promise(() => {});
        }
      }
    } catch (err) {
      if (isOfflineChunkError(err) || err === realBug) throw err;
    }
    throw e;
  });
}

// 2026-12-10 (fix/small-bugs-1210, e2e offline-page-load) — the background page
// prefetch kept running while the internet was down. Each page chunk it asked for
// failed, and so did the shared chunks it imports (e.g. adminApi, used by Settings
// AND User Management). The CI Chromium (like older Safari / Firefox) remembers a
// failed module for the life of the page: the ?erp_retry= retry above gives the
// page chunk a fresh URL, but its static imports keep their plain URLs and keep
// failing, so after "online" User Management could only load by a full reload.
// Now the prefetch never asks for code while the browser says offline: it waits
// for "online", lets the network settle (PREFETCH_RESUME_DELAY_MS) and carries on
// with the same queue. Opening a page offline is unchanged (in-app card + retry).
export const PREFETCH_RESUME_DELAY_MS = 2000;

function waitForOnline(cb) {
  if (typeof window === "undefined" || !window.addEventListener) return;
  window.addEventListener("online", () => cb(), { once: true });
}

/** Fetch the queued ids one at a time with `load`, pausing while offline.
 *  Pure apart from the injected helpers (tests pass their own). */
export function runPrefetchQueue(queue, {
  load,
  idle = (cb) => setTimeout(cb, 0),
  offline = () => browserSaysOffline(),
  onOnline = waitForOnline,
  resumeDelayMs = PREFETCH_RESUME_DELAY_MS,
} = {}) {
  const next = () => {
    if (!queue.length) return;
    if (offline()) { onOnline(() => setTimeout(next, resumeDelayMs)); return; }
    const id = queue.shift();
    Promise.resolve().then(() => load(id)).catch(() => {}).finally(() => idle(next));
  };
  return next;
}


// 2026-12-11 (perf/role-aware-prefetch, audit 04-8) — background warm-up used to
// download every page chunk (and the charts chunk) for every role, also on
// "Data saver" / 2G phones. Loading only: opening a page still loads its code
// on demand exactly as before, and hover / focus warm-up is unchanged.

/** True when the browser asks us to save data (Data saver on, or a 2G link).
 *  Background prefetch is skipped then; nothing else changes. */
export function saveDataConnection(nav = typeof navigator !== "undefined" ? navigator : undefined) {
  const c = nav && nav.connection;
  if (!c) return false;
  if (c.saveData === true) return true;
  return /(^|-)2g$/i.test(String(c.effectiveType || ""));
}

/** Wrap a page loader so background prefetch only fetches pages the signed-in
 *  role may open. `canOpen(id)` is asked when the page's turn comes (not when
 *  the queue is built), so a role that finishes loading late is still honoured.
 *  No `canOpen` = old behaviour (every page). A throwing `canOpen` = skip. */
export function roleAwareLoad(load, canOpen) {
  if (typeof canOpen !== "function") return load;
  return (id) => {
    let ok = false;
    try { ok = !!canOpen(id); } catch { ok = false; }
    return ok ? load(id) : undefined;
  };
}
