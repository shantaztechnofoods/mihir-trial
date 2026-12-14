// SHANTAZ ERP — Order Pipeline: the PO wizard code loads after the page draws
// (2026-12-11, perf WP8, audit 04-6: cold open 1.2 s, the PO wizard was not lazy).
//
// POModal (the create-PO wizard with its vendor / item pickers and price
// history) is only drawn after "+ New PO" or the vendor wizard. It used to ship
// inside the Order Pipeline page chunk. It now comes from its own chunk: the
// page draws first, then the chunk is fetched once the browser is idle (and at
// the latest on the first open), so a tap normally finds the code already here.
// Pure loading change: the same component gets exactly the same props.
import React, { Suspense } from "react";
import { importWithReload, browserSaysOffline } from "../../utils/lazyImport.js";
import { lazyWithOfflineRetry } from "../../shared/components/OfflineRetry.jsx";

const loadPOModal = () => import("./POModal.jsx");
let started = null;
export function loadPOModalModule() {
  if (!started) started = importWithReload(loadPOModal).catch((e) => { started = null; throw e; });
  return started;
}

/** Fetch the PO wizard code in the background (no-op offline or when already started). Never throws. */
export function prefetchPOModal() {
  if (started || browserSaysOffline()) return;
  loadPOModalModule().catch(() => { /* the real open retries and shows its own error */ });
}

// While offline and not loaded it renders nothing and loads when the connection is back.
const LazyPOModal = lazyWithOfflineRetry(() => loadPOModalModule().then((m) => m.POModal), { quiet: true });
export function POModal(props) {
  return <Suspense fallback={null}><LazyPOModal {...props} /></Suspense>;
}

// Warm the wizard once the browser is idle after this module is loaded (the app
// prefetches the Order Pipeline chunk after sign-in). Runs after the first paint.
if (typeof window !== "undefined") {
  const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 1200));
  try { idle(() => prefetchPOModal(), { timeout: 3000 }); } catch { /* ignore */ }
}
