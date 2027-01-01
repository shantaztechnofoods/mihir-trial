// src/modules/machine-tracker/storeDeskLazy.jsx — 2026-12-31 (owner 10:16 + 10:25, rule 44 reworded). The store desk
// (StoreDeskView.jsx: To give + machines by department) loads on demand (React.lazy), like mtFlowLazy.jsx, so the
// Machine Tracker page chunk stays inside its size budget (speed guard, owner 2026-12-17 16:32). Only a store login
// ever loads it. SafeBoundary keeps a broken chunk from taking the page down.
import React, { lazy, Suspense } from "react";
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";

// 2027-01-01 (owner 09:54): StoreDeskMore.jsx (Work to complete + department dashboard) loads in parallel with the
// desk and is handed to it as More, so both paint together (no layout shift) and neither chunk grows.
const LazyStoreDesk = lazy(() => Promise.all([importWithReload(() => import("./StoreDeskView.jsx")), importWithReload(() => import("./StoreDeskMore.jsx"))])
  .then(([m, x]) => ({ default: (p) => <m.StoreDeskView {...p} More={x.StoreDeskMore} /> })));

export function StoreDeskView(props) {
  return <SafeBoundary name="mt-store-desk" label="the store desk" render={() => (
    <Suspense fallback={<div className="parts-arrived" aria-busy="true" aria-label="Store desk loading" style={{ minHeight: 160 }} />}><LazyStoreDesk {...props} /></Suspense>
  )} />;
}
