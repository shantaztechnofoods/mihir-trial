// SHANTAZ ERP — Outward: the BOM editor code loads after the page draws
// (2026-12-11, perf WP8, audit 04-5: Outward first open had a 911 ms long frame).
//
// BOMDrawer (the issue / edit drawer), Paste from Excel, the per-line check
// points popup and the department checklist slots are only drawn after a tap
// (Open BOM, + New BOM). They used to ship inside the Outward page chunk, so
// the browser had to download, parse and run them before the page could draw.
// They now come from their own chunk: the page draws first, then the chunk is
// fetched once the browser is idle (and at the latest when one of them is
// first drawn), so a tap normally finds the code already here.
//
// Pure loading change: the same components get exactly the same props. The
// import goes through the bom folder's index.js (folder rule); Rollup still
// gives the parts used only here their own chunk.
import React, { Suspense } from "react";
import { importWithReload, browserSaysOffline } from "../../utils/lazyImport.js";
import { lazyWithOfflineRetry } from "../../shared/components/OfflineRetry.jsx";

// One loader, so importWithReload shares one in-flight / loaded state.
// Destructured, so the folder scan (scripts/lib/module-scan.mjs) still lists the names used.
const loadBomEditor = async () => {
  const { BOMDrawer, BOMPasteLines, BomChecklistSlots, BomLineCheckPointsModal, BomJoinPairSelect, SerialBackGuard } = await import("../bom/index.js");
  return { BOMDrawer, BOMPasteLines, BomChecklistSlots, BomLineCheckPointsModal, BomJoinPairSelect, SerialBackGuard };   // 2026-12-21: + "Always joins with BOM" picker (Create BOM); 2026-12-23: + serial sheet Back (MT audit M1)
};
let started = null;
export function loadBomEditorModule() {
  if (!started) started = importWithReload(loadBomEditor).catch((e) => { started = null; throw e; });
  return started;
}

/** Fetch the BOM editor code in the background (no-op offline or when already started). Never throws. */
export function prefetchBomEditor() {
  if (started || browserSaysOffline()) return;
  loadBomEditorModule().catch(() => { /* the real open retries and shows its own error */ });
}

// Overlay parts: while offline and not loaded they render nothing and load when
// the connection is back (quiet), exactly like the "machines ready" popup.
function lazyPart(name) {
  const Lazy = lazyWithOfflineRetry(() => loadBomEditorModule().then((m) => m[name]), { quiet: true });
  function LazyBomPart(props) {
    return <Suspense fallback={null}><Lazy {...props} /></Suspense>;
  }
  LazyBomPart.displayName = `Lazy(${name})`;
  return LazyBomPart;
}

export const BOMDrawer               = lazyPart("BOMDrawer");
export const BOMPasteLines           = lazyPart("BOMPasteLines");
export const BomChecklistSlots       = lazyPart("BomChecklistSlots");
export const BomLineCheckPointsModal = lazyPart("BomLineCheckPointsModal");
export const BomJoinPairSelect       = lazyPart("BomJoinPairSelect");
export const SerialBackGuard         = lazyPart("SerialBackGuard");   // 2026-12-23 (MT audit M1): phone Back on the serial sheet (BackGuard stays out of the page chunk)   // 2026-12-21 (owner 12-18 19:08), migration 115

// Warm the editor as soon as the browser is idle after this module is loaded
// (the app prefetches the Outward page chunk after sign-in), so the drawer is
// ready even if the network drops later. Runs after the page's first paint.
if (typeof window !== "undefined") {
  const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 1200));
  try { idle(() => prefetchBomEditor(), { timeout: 3000 }); } catch { /* ignore */ }
}
