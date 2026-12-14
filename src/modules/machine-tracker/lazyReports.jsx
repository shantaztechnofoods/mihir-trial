// SHANTAZ ERP — Machine Tracker: the report screens load on demand.
// 2026-12-11 (owner approved item 10, 11:47 — MT speed).
//
// MachinePage used to import the Company (A–Z) report and the Customer /
// On-hold / Pending-jobs reports statically, so their code (and the report
// barrel behind them) was part of the Machine Tracker download even though
// most visits never open a report. They are now fetched the first time a
// report opens — and quietly in the background once the page is idle, so the
// Print button normally finds them already there.
//
// Pure loading change: the same components get the same props; while the code
// arrives a small grey skeleton shows inside the white report sheet. A failed
// download shows the shared "Something went wrong — Reload" box (SafeBoundary)
// for that report only; the tracker keeps working.
import React, { Suspense, lazy } from "react";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { importWithReload } from "../../utils/lazyImport.js";

// Named (destructured) so the module manifest lists exactly what is used.
const loadReports = async () => {
  const { AtoZMachineReport, CustomerMachineReport, OnHoldReport, PendingJobsReport } = await import("../reports/index.js");
  return { AtoZMachineReport, CustomerMachineReport, OnHoldReport, PendingJobsReport };
};
let started = null;

/** Start (or reuse) the report code download. Rejects only for the caller that waits on it. */
export function preloadMtReports() {
  if (!started) started = importWithReload(loadReports).catch((e) => { started = null; throw e; });
  return started;
}

/** Once the tracker is idle, warm the report code in the background (never throws). */
export function preloadMtReportsWhenIdle(win = typeof window !== "undefined" ? window : null) {
  if (!win) return () => {};
  const go = () => { preloadMtReports().catch(() => { /* opening a report retries and shows its own box */ }); };
  if (typeof win.requestIdleCallback === "function") {
    const id = win.requestIdleCallback(go, { timeout: 4000 });
    return () => { if (typeof win.cancelIdleCallback === "function") win.cancelIdleCallback(id); };
  }
  const t = win.setTimeout(go, 1500);
  return () => win.clearTimeout(t);
}

/** Grey placeholder shown inside the white report sheet while the code arrives. */
export function MtReportSkeleton() {
  const bar = (w, h = 12) => ({ width: w, height: h, borderRadius: 6, background: "rgba(17,24,39,0.08)", marginBottom: 10 });
  return (
    <div data-report-loading role="status" aria-busy="true" aria-label="Loading report" className="mt-report-skeleton">
      <div style={bar("42%", 20)} />
      <div style={bar("68%")} />
      <div style={{ ...bar("100%", 96), marginTop: 18 }} />
      <div style={bar("88%")} />
      <div style={bar("76%")} />
      <div style={bar("54%")} />
      <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Loading report…</span>
    </div>
  );
}

function onDemand(name) {
  const Lazy = lazy(() => preloadMtReports().then((m) => ({ default: m[name] })));
  function MtLazyReport(props) {
    return (
      <SafeBoundary name={`mt-report-${name}`} label="this report">
        <Suspense fallback={<MtReportSkeleton />}>
          <Lazy {...props} />
        </Suspense>
      </SafeBoundary>
    );
  }
  MtLazyReport.displayName = `Lazy(${name})`;
  return MtLazyReport;
}

// Warm the report code once the browser is idle after this chunk runs (the
// Machine Tracker page has drawn by then). MachinePage is at its size cap
// (tests/moduleGuards chaukidar 16), so this lives here, not in a page effect.
preloadMtReportsWhenIdle();

// Same names as the reports module's exports, so MachinePage's JSX is unchanged.
export const AtoZMachineReport = onDemand("AtoZMachineReport");
export const CustomerMachineReport = onDemand("CustomerMachineReport");
export const OnHoldReport = onDemand("OnHoldReport");
export const PendingJobsReport = onDemand("PendingJobsReport");
