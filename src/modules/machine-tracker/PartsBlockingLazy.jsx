// src/modules/machine-tracker/PartsBlockingLazy.jsx — loads the "Parts machines are waiting for" panel
// (owner 2026-12-18 11:14, item 7) in its own small chunk, so the Machine Tracker page chunk stays inside its
// size budget. Nothing shows while it loads (the panel is not a work action); a failed download shows the
// shared "Something went wrong — Reload" box for the panel only (SafeBoundary); the tracker keeps working.
import React, { Suspense, lazy, useState } from "react";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { importWithReload } from "../../utils/lazyImport.js";

const Panel = lazy(() => importWithReload(() => import("./PartsBlockingPanel.jsx")).then((m) => ({ default: m.PartsBlockingPanel })));

// 2026-12-26 (MT CLS, owner 2026-12-25 16:49): the panel sits ABOVE the board, so arriving one beat after the page
// pushed every card down (layout shift 0.12–0.23). Its small chunk is now fetched in the first idle moment after the
// Machine Tracker chunk loads (the app warms that chunk up while idle), and once it is here the panel is drawn with
// the page's first paint. A failed warm-up is silent; the old on-demand path (with its reload-once guard) still runs.
let Ready = null;
const warm = () => { import("./PartsBlockingPanel.jsx").then((m) => { Ready = m.PartsBlockingPanel; }).catch(() => {}); };
try { if (typeof window !== "undefined") (window.requestIdleCallback || ((f) => setTimeout(f, 200)))(warm, { timeout: 2000 }); } catch { /* ignore */ }

export function PartsBlockingLazy(props) {
  const [P] = useState(() => Ready || Panel);   // chosen once per mount, so the panel never remounts mid-visit
  return <SafeBoundary name="parts-blocking" label="the parts list"><Suspense fallback={null}><P {...props} /></Suspense></SafeBoundary>;
}
