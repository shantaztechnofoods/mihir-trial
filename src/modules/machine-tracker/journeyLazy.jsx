// src/modules/machine-tracker/journeyLazy.jsx — loads the card journey line (JourneyBar.jsx) and the History PDF
// on demand (owner 2026-12-18 11:13 / 11:22), so the Machine Tracker chunk stays inside its size budget
// (docs/perf/size-budget.json). The download starts as soon as this chunk runs, so the line is normally there
// with the first cards. Helpers the tracker chunk already holds go in as `kit` (importing them from the lazy
// file would make Rollup split the tracker chunk into a facade). Display only.
import React, { Suspense, lazy } from "react";
import { FileText } from "lucide-react";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { importWithReload } from "../../utils/lazyImport.js";
import { StageIcon } from "../../shared/ui/StageIcon.jsx";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";
import { svgDataUri } from "../../shared/format.js";
import { signedUrlFor } from "../../stores/attachmentsStore.js";
import { formatDuration } from "../../utils/handoverLogic.js";

const loadBar = () => import("./JourneyBar.jsx");
const loadPdf = () => import("./HistoryPdf.jsx");
const Bar = lazy(() => importWithReload(loadBar));
const HistoryPdf = lazy(() => importWithReload(loadPdf));
importWithReload(loadBar).catch(() => { /* the card retries on render and shows its own box */ });

const KIT = { StageIcon, FocusDialog, svgDataUri, signedUrlFor, formatDuration, FileText, SafeBoundary, HistoryPdf };

export function JourneyRow(props) {
  return (
    <SafeBoundary name="mt-journey" label="the journey line">
      <Suspense fallback={null}><Bar {...props} kit={KIT} /></Suspense>
    </SafeBoundary>
  );
}
