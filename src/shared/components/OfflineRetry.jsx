// 2026-12-07 (fix/ux-offline) — UX audit finding 01 (Critical).
// Opening a page whose code is not downloaded yet, while the Wi-Fi is down,
// used to reload the whole ERP into Chrome's "No internet" page. importWithReload
// (utils/lazyImport.js) no longer reloads when offline; it throws an error marked
// `erpOffline`. This wrapper catches exactly that error and shows an in-app
// "No internet — Try again" card in place of the page. The shell, the sidebar,
// the offline banner and anything typed elsewhere stay as they are.
//
// React.lazy keeps the first result for ever, so the lazy() result here is a
// small wrapper component that retries the import itself (Try again, or by
// itself when the browser says it is back online) and then renders the real
// page with the same props. Any other error is thrown as before, to the page
// error boundary. Online behaviour (reload once for a new build) is unchanged.
import { lazy, useCallback, useEffect, useRef, useState } from "react";
import { WifiOff, RotateCw } from "lucide-react";
import { isOfflineChunkError } from "../../utils/lazyImport.js";

/** The in-app offline card. `retrying` disables the button while a retry runs. */
export function OfflinePageCard({ onRetry, retrying, stillOffline }) {
  return (
    <div className="flex-1 overflow-y-auto" data-offline-page>
      <div className="max-w-md mx-auto px-4 pt-24 pb-16">
        <div role="status" aria-live="polite" className="rounded-2xl p-6 text-center"
             style={{ background: "var(--surface-card)", border: "1px solid var(--border-rim)", boxShadow: "0 12px 32px rgba(15,20,28,0.10)" }}>
          <div className="mx-auto mb-3 flex items-center justify-center rounded-full"
               style={{ width: 48, height: 48, background: "var(--brand-pale)", color: "var(--brand-deep)" }}>
            <WifiOff size={24} strokeWidth={2.2} aria-hidden="true" />
          </div>
          <h2 className="text-base font-bold" style={{ color: "var(--text-strong)" }}>No internet</h2>
          <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
            {stillOffline ? "Still no connection. " : ""}This page will open when the connection is back.
          </p>
          <button type="button" onClick={onRetry} disabled={retrying} data-offline-retry
                  className="btn-primary-brand mt-4 inline-flex items-center justify-center gap-2 rounded-xl px-5 text-sm font-bold"
                  style={{ minHeight: 44, opacity: retrying ? 0.7 : 1 }}>
            <RotateCw size={16} strokeWidth={2.4} aria-hidden="true" className={retrying ? "animate-spin" : undefined} />
            {retrying ? "Trying…" : "Try again"}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * React.lazy that survives a dropped connection.
 * @param {() => Promise<Function>} loadComponent resolves to the component (goes through importWithReload)
 * @param {{ quiet?: boolean }} [opts] quiet = render nothing while offline (overlays), retry when back online;
 *   a quiet overlay given a `fallback` prop (a React element) renders that instead of nothing (2026-12-24: the bell).
 */
export function lazyWithOfflineRetry(loadComponent, opts = {}) {
  let loaded = null;   // the real component once a retry worked (shared by every mount)
  const quiet = !!opts.quiet;

  function OfflineRetryPage(props) {
    const [Comp, setComp] = useState(() => loaded);
    const [retrying, setRetrying] = useState(false);
    const [tries, setTries] = useState(0);
    const [, setCrash] = useState(null);
    const busy = useRef(false);
    const live = useRef(true);
    useEffect(() => () => { live.current = false; }, []);

    const retry = useCallback(() => {
      if (busy.current || loaded) { if (loaded) setComp(() => loaded); return; }
      busy.current = true; setRetrying(true);
      loadComponent().then((C) => {
        loaded = C;
        if (live.current) setComp(() => C);
      }, (e) => {
        if (!live.current) return;
        if (isOfflineChunkError(e)) setTries((n) => n + 1);
        else setCrash(() => { throw e; });   // a real error: to the page error boundary, as before
      }).finally(() => { busy.current = false; if (live.current) setRetrying(false); });
    }, []);

    // A quiet overlay opened again while online tries again at once (2026-12-24: the bell after an offline open).
    useEffect(() => { if (quiet && !loaded && typeof navigator !== "undefined" && navigator.onLine) retry(); }, [retry]);
    // Back online: try by itself (the worker may never see the card).
    useEffect(() => {
      if (Comp) return undefined;
      window.addEventListener("online", retry);
      return () => window.removeEventListener("online", retry);
    }, [Comp, retry]);

    if (Comp) return <Comp {...props} />;
    if (quiet) return props.fallback || null;
    return <OfflinePageCard onRetry={retry} retrying={retrying} stillOffline={tries > 0} />;
  }

  return lazy(() => loadComponent().then(
    (C) => ({ default: C }),
    (e) => { if (isOfflineChunkError(e)) return { default: OfflineRetryPage }; throw e; },
  ));
}
