// src/modules/machine-tracker/raiseIssueLazy.jsx — 2026-12-31 (owner 17:21 / 17:23). The "Report an issue" popup
// (RaiseIssueModal.jsx, now with Stores and the Item Master part picker) loads on demand (React.lazy), like
// storeDeskLazy.jsx, so the Machine Tracker page chunk stays inside its size budget (speed guard, owner 2026-12-17
// 16:32). Same props, same JSX. SafeBoundary keeps a broken chunk from taking the page down.
import React, { lazy, Suspense } from "react";
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";

const LazyRaise = lazy(() => importWithReload(() => import("./RaiseIssueModal.jsx")).then((m) => ({ default: m.RaiseIssueModal })));

export function RaiseIssueModal(props) {
  return <SafeBoundary name="mt-raise-issue" label="Report an issue" render={() => <Suspense fallback={null}><LazyRaise {...props} /></Suspense>} />;
}
