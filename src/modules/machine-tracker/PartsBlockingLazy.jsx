// src/modules/machine-tracker/PartsBlockingLazy.jsx — loads the "Parts machines are waiting for" panel
// (owner 2026-12-18 11:14, item 7) in its own small chunk, so the Machine Tracker page chunk stays inside its
// size budget. Nothing shows while it loads (the panel is not a work action).
import React, { Suspense, lazy } from "react";

const Panel = lazy(() => import("./PartsBlockingPanel.jsx").then((m) => ({ default: m.PartsBlockingPanel })));

export function PartsBlockingLazy(props) {
  return <Suspense fallback={null}><Panel {...props} /></Suspense>;
}
