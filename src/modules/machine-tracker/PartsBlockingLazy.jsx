// src/modules/machine-tracker/PartsBlockingLazy.jsx — loads the "Parts machines are waiting for" panel
// (owner 2026-12-18 11:14, item 7) in its own small chunk, so the Machine Tracker page chunk stays inside its
// size budget. Nothing shows while it loads (the panel is not a work action); a failed download shows the
// shared "Something went wrong — Reload" box for the panel only (SafeBoundary); the tracker keeps working.
import React, { Suspense, lazy } from "react";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { importWithReload } from "../../utils/lazyImport.js";

const Panel = lazy(() => importWithReload(() => import("./PartsBlockingPanel.jsx")).then((m) => ({ default: m.PartsBlockingPanel })));

export function PartsBlockingLazy(props) {
  return <SafeBoundary name="parts-blocking" label="the parts list"><Suspense fallback={null}><Panel {...props} /></Suspense></SafeBoundary>;
}
