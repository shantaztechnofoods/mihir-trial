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
import { StageIcon } from "./mtPremium.jsx";   // the summary line keeps the Waiting release / Ready department icons (owner 2026-12-17 premium item 1)

// 2026-12-25 15:04 (owner "decision aap lo" on "every count in ONE place"): the band's summary line (the six summary boxes) is its
// own small chunk; a same-height quiet line holds the space while it loads (no layout shift).
const LazyNav = lazy(() => importWithReload(() => import("./MtNavSummary.jsx")));
function NavSummary({ nav }) {
  if (!nav || !nav.cards || !nav.cards.length) return null;
  return <Suspense fallback={<div className="mtl-nav mtl-nav-wait" aria-hidden="true" />}><LazyNav nav={nav} Count={Count} tapHaptic={tapHaptic} StageIcon={StageIcon} /></Suspense>;
}
const UI = Object.freeze({ Count, tapHaptic, factoryStages, stageTone, needsActionRows, ago, NavSummary });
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
// 2026-12-25 11:52 (owner: the station tap must be clear): the filter bar above the cards, from the same on-demand chunk.
// While the chunk loads, a same-height quiet placeholder holds the space (no layout shift).
const LazyFilterBar = lazy(() => importWithReload(() => import("./MtFilterBar.jsx")).then((m) => ({ default: m.FilterBar })));
export function FilterBar(props) {
  return <SafeBoundary name="mt-filter-bar" label="the filter bar" render={() => (
    <Suspense fallback={<div className="mtf-fbar mtf-wait" aria-hidden="true" />}><LazyFilterBar {...props} /></Suspense>
  )} />;
}
// 2026-12-31 15:08 (owner: "कहाँ पे मुझे कौन सी मशीन पे एक्शन लेना है, क्या करना है ... अच्छे से प्रीव्यू"): "What to do now" for Admin /
// Production Head — its own on-demand chunk (AdminPreview.jsx), fetched at once so it paints with the board; the same-size
// placeholder (.adp-wait, src/mt-flow.css) holds its place while it loads (no layout shift). Same props as Needs action.
const adpLoad = () => importWithReload(() => import("./AdminPreview.jsx")); adpLoad().catch(() => null);
const LazyAdp = lazy(adpLoad);
export function AdminPreview(props) {
  return <SafeBoundary name="mt-admin-preview" label="What to do now" render={() => (
    <Suspense fallback={<section className="adp adp-wait" aria-busy="true" aria-label="What to do now loading" style={{ marginBottom: 60 }} />}><LazyAdp {...props} Desk={Desk} /></Suspense>
  )} />;
}

// 2027-01-01 (owner 18:39): the Departments Called "Issue Detail" popup — its own on-demand chunk (IssueDetailPopup.jsx), now
// with who raised / who completed each issue. Opens on tap only, so nothing is fetched before it is needed.
const LazyIssue = lazy(() => importWithReload(() => import("./IssueDetailPopup.jsx")));
export function IssueDetail(props) {
  return <SafeBoundary name="mt-issue-detail" label="the issue detail" render={() => <Suspense fallback={null}><LazyIssue {...props} /></Suspense>} />;
}

// 2027-01-01 (owner 18:37–18:41): the "Operate any department" desk (MtDesk.jsx, own chunk), handed to What to do now as `Desk`;
// `wait` holds the desk bar's 60 px while the chunk loads (no layout shift).
const LazyDesk = lazy(() => importWithReload(() => import("./MtDesk.jsx")));
function Desk({ wait = null, ...props }) {
  return <SafeBoundary name="mt-desk" label="Operate any department" render={() => <Suspense fallback={wait}><LazyDesk {...props} /></Suspense>} />;
}
