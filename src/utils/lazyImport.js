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

function markOffline(e) {
  sawOffline = true;
  try { e.erpOffline = true; return e; } catch { /* frozen error */ }
  const w = new Error(String((e && e.message) || e)); w.name = "ChunkLoadError"; w.erpOffline = true; w.cause = e;
  return w;
}

export function importWithReload(load, { recoverDelays = RECOVER_DELAYS_MS, importUrl = importFresh } = {}) {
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
            }
            if (!m.err) { try { sessionStorage.removeItem(FLAG); } catch {} return m.mod; }
            if (!isChunkLoadError(m.err)) { realBug = m.err; break; }   // a real bug: to the error boundary
          }
        }
        if (realBug) throw realBug;
        if (shouldReloadForChunkError(e, sessionStorage)) {
          window.location.reload();
          return new Promise(() => {});
        }
      }
    } catch (err) {
      if (isOfflineChunkError(err) || err === realBug) throw err;
    }
    throw e;
  });
}
