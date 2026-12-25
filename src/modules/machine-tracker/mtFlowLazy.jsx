// src/modules/machine-tracker/mtFlowLazy.jsx — 2026-12-25 10:37 (owner: keep the structure, look like the video). The
// Factory line and Needs action load on demand (React.lazy), like dispatchLazy.jsx, so the Machine Tracker page chunk stays
// inside its size budget (speed guard, owner 2026-12-17 16:32). While the chunk loads, a same-size quiet placeholder holds
// the space (no layout shift); SafeBoundary keeps a broken chunk from taking the page down.
import React, { lazy, Suspense } from "react";
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import Count from "../../shared/ui/Count.jsx";
import { tapHaptic } from "../../utils/haptics.js";
import { factoryStages, stageTone, needsActionRows, ago } from "./mtFlow.js";

const UI = Object.freeze({ Count, tapHaptic, factoryStages, stageTone, needsActionRows, ago });
const load = () => importWithReload(() => import("./MtFlow.jsx")).then((m) => { m.setUi(UI); return m; });

const LazyLine = lazy(() => load().then((m) => ({ default: m.FactoryLine })));
const LazyNeeds = lazy(() => load().then((m) => ({ default: m.NeedsAction })));

export function FactoryLine(props) {
  return <SafeBoundary name="mt-factory-line" label="the Factory line" render={() => (
    <Suspense fallback={<section className="mtf-line mtf-wait" aria-busy="true" aria-label="Factory line loading" />}><LazyLine {...props} /></Suspense>
  )} />;
}
export function NeedsAction(props) {
  return <SafeBoundary name="mt-needs-action" label="Needs action" render={() => (
    <Suspense fallback={<section className="mtf-needs mtf-wait" aria-busy="true" aria-label="Needs action loading" />}><LazyNeeds {...props} /></Suspense>
  )} />;
}
