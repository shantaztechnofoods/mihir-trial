// src/modules/machine-tracker/startProductionLazy.jsx — 2027-01-02. The Fill rack slot and Start production popups
// (StartProductionModals.jsx) load on demand (React.lazy), like raiseIssueLazy.jsx, so the Machine Tracker page chunk
// stays inside its size budget after the 2 Jan batch (speed guard, owner 2026-12-17 16:32). Same props, same JSX.
// SafeBoundary keeps a broken chunk from taking the page down.
import React, { lazy, Suspense } from "react";
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";

const load = () => importWithReload(() => import("./StartProductionModals.jsx"));
const LazyFill = lazy(() => load().then((m) => ({ default: m.FillSlotModal })));
const LazyStart = lazy(() => load().then((m) => ({ default: m.StartProdModal })));

export function FillSlotModal(props) {
  return <SafeBoundary name="mt-fill-slot" label="Fill rack slot" render={() => <Suspense fallback={null}><LazyFill {...props} /></Suspense>} />;
}
export function StartProdModal(props) {
  return <SafeBoundary name="mt-start-prod" label="Start production" render={() => <Suspense fallback={null}><LazyStart {...props} /></Suspense>} />;
}
