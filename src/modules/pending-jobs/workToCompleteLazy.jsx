// src/modules/pending-jobs/workToCompleteLazy.jsx — 2026-12-31 (owner 17:23). "Work to complete" (WorkToComplete.jsx)
// is its own small chunk so the Machine Tracker page chunk stays inside its size budget (speed guard, owner
// 2026-12-17 16:32). MachinePage calls preloadWorkToComplete() when its chunk loads (not at first render, as React.lazy
// would), so it is normally ready before the staff view first paints — no layout shift when it appears.
// SafeBoundary keeps a broken chunk from taking the page down.
import React, { useEffect, useState } from "react";
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";

let Loaded = null;
let loading = null;
export const preloadWorkToComplete = () => (loading ||= importWithReload(() => import("./WorkToComplete.jsx")).then((m) => { Loaded = m.WorkToComplete; return Loaded; }).catch(() => null));

export function WorkToComplete(props) {
  const [, setReady] = useState(!!Loaded);
  useEffect(() => { let on = true; if (!Loaded) preloadWorkToComplete().then(() => { if (on) setReady(true); }); return () => { on = false; }; }, []);
  if (!Loaded) return null;
  const C = Loaded;
  return <SafeBoundary name="work-to-complete" label="Work to complete" render={() => <C {...props} />} />;
}
