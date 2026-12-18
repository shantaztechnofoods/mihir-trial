// src/modules/machine-tracker/PartsBlockingLazy.jsx — loads the "Parts machines are waiting for" panel
// (owner 2026-12-18 11:14, item 7) in its own chunk, so the Machine Tracker page chunk does not grow.
import React, { Suspense, lazy } from "react";

const Panel = lazy(() => import("./PartsBlockingPanel.jsx").then((m) => ({ default: m.PartsBlockingPanel })));

export function PartsBlockingLazy(props) {
  return <Suspense fallback={null}><Panel {...props} /></Suspense>;
}
