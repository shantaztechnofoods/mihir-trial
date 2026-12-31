// src/modules/pending-jobs/pendingWhoLazy.jsx — 2026-12-31 (owner 17:23). "Who must do it" on a Finish & Transfer
// pending row (PendingWho.jsx) loads on demand (React.lazy) so neither the Machine Tracker chunk nor the
// PendingJobRows chunk grows (speed guard, owner 2026-12-17 16:32). The fallback keeps the row's height (no jump).
import React, { lazy, Suspense } from "react";
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";

const LazyWho = /* @__PURE__ */ lazy(() => importWithReload(() => import("./PendingWho.jsx")).then((m) => ({ default: m.PendingWho })));

export function PendingWho(props) {
  return <SafeBoundary name="pending-who" label="Who must do it" render={() => <Suspense fallback={<div style={{ minHeight: 44 }} />}><LazyWho {...props} /></Suspense>} />;
}
