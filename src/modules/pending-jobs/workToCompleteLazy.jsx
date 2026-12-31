// src/modules/pending-jobs/workToCompleteLazy.jsx — 2026-12-31 (owner 17:23). "Work to complete" (WorkToComplete.jsx)
// loads on demand (React.lazy) so the Machine Tracker page chunk stays inside its size budget (speed guard, owner
// 2026-12-17 16:32). SafeBoundary keeps a broken chunk from taking the page down.
import React, { lazy, Suspense } from "react";
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";

const LazyWork = /* @__PURE__ */ lazy(() => importWithReload(() => import("./WorkToComplete.jsx")).then((m) => ({ default: m.WorkToComplete })));

export function WorkToComplete(props) {
  return <SafeBoundary name="work-to-complete" label="Work to complete" render={() => <Suspense fallback={null}><LazyWork {...props} /></Suspense>} />;
}
