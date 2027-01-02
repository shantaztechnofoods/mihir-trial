// src/modules/reports/joinedReportButtonLazy.jsx — 2027-01-02: the "Combined report" button (JoinedReportButton.jsx)
// loads on demand, only when a joined machine's report viewer is open, so the shared report chunk stays
// inside its size budget (docs/perf/size-budget.json). Same props, same button; nothing shows until loaded.
import React, { Suspense, lazy } from "react";
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";

const Impl = lazy(() => importWithReload(() => import("./JoinedReportButton.jsx")).then((m) => ({ default: m.JoinedReportButton })));

export function JoinedReportButton(props) {
  return <SafeBoundary name="joined-report-button" label="combined report"><Suspense fallback={null}><Impl {...props} /></Suspense></SafeBoundary>;
}
