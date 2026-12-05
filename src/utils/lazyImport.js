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

export function importWithReload(load) {
  return load().then((m) => { try { sessionStorage.removeItem(FLAG); } catch {} return m; }).catch((e) => {
    try {
      if (typeof window !== "undefined" && shouldReloadForChunkError(e, sessionStorage)) {
        window.location.reload();
        return new Promise(() => {});
      }
    } catch {}
    throw e;
  });
}
