// 2026-12-18 — the Trial Certificate fill / view modals load on demand, so the Machine Tracker
// page download stays inside its size budget ("the ERP must never get slower", owner 2026-12-17 16:32).
// Same names and same props as modules/trial-certificate (imported only through its index.js), so
// MachinePage renders <TrialCertificateModal …> / <TrialCertificatePrintModal …> exactly as before.
//   * the code is warmed when the browser is idle, so a tap normally opens the modal at once;
//   * while it downloads nothing extra shows; a failed download shows the shared
//     "Something went wrong — Reload" box for the modal only; the rest of the page keeps working.
import React, { Suspense, lazy } from "react";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { importWithReload } from "../../utils/lazyImport.js";

let started = null;
export function preloadTrialCert() {
  if (!started) started = importWithReload(() => import("../trial-certificate/index.js")).catch((e) => { started = null; throw e; });
  return started;
}

if (typeof window !== "undefined") {
  const go = () => { preloadTrialCert().catch(() => { /* opening the modal retries */ }); };
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(go, { timeout: 6000 });
  else window.setTimeout(go, 2500);
}

// "↻ Try again" after a failed download loads again: React.lazy keeps a failed load, so each
// error makes a fresh lazy component, and the boundary's render prop picks the fresh one up.
const mkFill = () => lazy(() => preloadTrialCert().then((m) => ({ default: m.TrialCertificateModal })));
const mkView = () => lazy(() => preloadTrialCert().then((m) => ({ default: m.TrialCertificatePrintModal })));
let LazyFill = mkFill();
let LazyView = mkView();

export function TrialCertificateModal(props) {
  return (
    <SafeBoundary name="mt-trial-cert" label="the trial certificate" onError={() => { LazyFill = mkFill(); }}
                  render={() => <Suspense fallback={null}><LazyFill {...props} /></Suspense>} />
  );
}

export function TrialCertificatePrintModal(props) {
  return (
    <SafeBoundary name="mt-trial-cert-view" label="the trial certificate" onError={() => { LazyView = mkView(); }}
                  render={() => <Suspense fallback={null}><LazyView {...props} /></Suspense>} />
  );
}
