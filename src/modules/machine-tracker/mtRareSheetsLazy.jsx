// src/modules/machine-tracker/mtRareSheetsLazy.jsx — loads the rarely opened Machine Tracker windows (MtRareSheets.jsx:
// Issue detail, Machine report, report viewer, Admin Delete machine, Admin Pull back, rack-send / Sender Undo) in their own small chunk, so the
// Machine Tracker page chunk stays inside its size budget (2027-01-01, owner 16:08). Same pattern as deptPhoneLazy.jsx:
// the download starts the moment this file runs (when the tracker chunk loads or is warmed up), so by the time anyone
// taps one of them the code is already here and the window opens in the same frame as before. If it is
// still on its way the window waits for it (nothing else on the page moves); a failed download shows the shared
// "Something went wrong — Reload" box for that window only (SafeBoundary); the tracker keeps working.
import React, { Suspense, lazy, useState } from "react";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { importWithReload } from "../../utils/lazyImport.js";
// The component is chosen once per mount (never remounts mid-visit). Code shape fixed by scripts/split-accounting.mjs (E2).

const load = () => import("./MtRareSheets.jsx");
let Mod = null;
load().then((m) => { Mod = m; }).catch(() => null);
function sheet(name) {
  const Lazy = lazy(() => (Mod ? Promise.resolve(Mod) : importWithReload(load)).then((m) => ({ default: m[name] })));
  return function LazySheet(props) {
    const [C] = useState(() => (Mod && Mod[name]) || Lazy);
    return <SafeBoundary name={`lazy-sheet-${name}`} label="this window"><Suspense fallback={null}><C {...props} /></Suspense></SafeBoundary>;
  };
}
export const IssueDetailSheet = sheet("IssueDetailSheet");
export const MachineReportSheet = sheet("MachineReportSheet");
export const ReportDocSheet = sheet("ReportDocSheet");
export const DeleteMachineSheet = sheet("DeleteMachineSheet");
export const PullBackSheet = sheet("PullBackSheet");
export const RackSendUndoSheet = sheet("RackSendUndoSheet");
export const SenderUndoSheet = sheet("SenderUndoSheet");
