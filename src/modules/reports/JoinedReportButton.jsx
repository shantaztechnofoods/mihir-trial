// src/modules/reports/JoinedReportButton.jsx — the "Combined report" entry point (2027-01-02, owner 2027-01-01 09:59).
// Shown in the top bar of a machine's Company / Customer report when that machine is joined with 1–2 others
// (trialGroupId). It opens the Combined report in its own full-screen sheet over the single report, with
// Back, Print / PDF and Close. Not joined, not allowed by Report Master, or another report kind → renders nothing,
// so a single machine's report is exactly as before. Small on purpose: the report code loads on demand.
import React, { Suspense, lazy, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { importWithReload } from "../../utils/lazyImport.js";
import { printWithTitle } from "./reportFormat.js";
import { isSupabaseEnabled } from "../../config/env.js";
import { fetchTrialGroupMembers } from "../../stores/machineJoinStore.js";
import { canOpenCombinedReport, combinedReportRef, joinedReportMembers, missingGroupMembers } from "./combinedReport.js";

const CombinedMachineReport = lazy(() => importWithReload(() => import("./CombinedMachineReport.jsx")).then((m) => ({ default: m.CombinedMachineReport })));

const Loading = () => (
  <div data-report-loading role="status" aria-busy="true" aria-label="Loading report" style={{ padding: 24, color: "#64748b", fontSize: 13 }}>Loading combined report…</div>
);

/** kind: "company" | "customer"; machine: the report's machine; every other prop goes to the report. */
export function JoinedReportButton({ kind, machine, machineLog = [], settings = {}, currentUser = null, ...reportProps }) {
  const [open, setOpen] = useState(false);
  // Supabase on: read the whole joined set (trial_group_members, read only) — department RLS can hide a partner
  // from this login's list, and the report must say so instead of printing a silently partial set.
  // null = not read (local mode, or the read failed) → the local list is the set.
  const [groupRows, setGroupRows] = useState(null);
  const gid = machine && machine.trialGroupId ? String(machine.trialGroupId) : "";
  useEffect(() => {
    if (!gid || !isSupabaseEnabled()) return undefined;
    let live = true;
    fetchTrialGroupMembers(machine.id)
      .then((r) => { if (live && r && r.success && Array.isArray(r.rows) && !r.local) setGroupRows(r.rows); })
      .catch(() => {});
    return () => { live = false; };
  }, [gid, machine && machine.id]);
  const anchor = useRef(null);
  const role = currentUser && currentUser.role;
  const allowed = canOpenCombinedReport({ kind, machine, machineLog, settings, role, groupRows });
  const missing = allowed ? missingGroupMembers(machineLog, machine, groupRows) : [];
  const local = allowed ? joinedReportMembers(machineLog, machine) : [];
  const members = !allowed ? [] : missing.length ? [...(local.length ? local : [machine]), ...missing] : local;
  useEffect(() => {
    if (!open) return undefined;
    // Esc closes only this sheet (the single report under it stays open).
    const onKey = (e) => { if (e.key === "Escape") { e.stopImmediatePropagation(); e.stopPropagation(); setOpen(false); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);
  if (!allowed || !members.length) return null;
  const title = members.map((m) => m.bomKey || "Machine").join(" + ");
  const heading = kind === "customer" ? "Combined customer report" : "Combined company report";
  const by = (currentUser && (currentUser.fullName || currentUser.name || currentUser.username)) || "";
  const print = () => printWithTitle(combinedReportRef(kind, members), { bodyClass: "print-machine-report" });
  // The sheet is a direct child of the tracker page (.mt-premium), next to the report it opens over, so the
  // tracker's print rules show it alone on paper.
  const host = open && typeof document !== "undefined" ? ((anchor.current && anchor.current.closest(".mt-premium")) || document.body) : null;
  return (
    <>
      <button type="button" ref={anchor} data-combined-report-open={kind} onClick={() => setOpen(true)}
              title={`One ${kind === "customer" ? "customer" : "company"} report for the ${members.length} joined machines`}
              className="h-9 px-3 rounded-lg text-[12px] font-black flex items-center gap-1.5"
              style={{ border: "1px solid #2640B0", color: "#2640B0", background: "var(--surface-card)" }}>
        Combined report <span className="hidden sm:inline">· {title}</span>
      </button>
      {host && createPortal(
        <FocusDialog className="mt-report-modal mt-combined-modal fixed inset-0 z-[96] flex flex-col" aria-label={heading} data-combined-viewer={kind}
             style={{ background: "rgba(17,24,39,0.55)", backdropFilter: "blur(6px)" }}>
          <div className="mt-report-bar flex items-center gap-2 px-3 sm:px-5 py-2.5 flex-shrink-0 flex-wrap"
               style={{ background: "var(--surface-card)", borderBottom: "1px solid var(--border-subtle)" }}>
            <button type="button" data-combined-back onClick={() => setOpen(false)}
                    className="h-9 px-3 rounded-lg text-[12px] font-black flex items-center gap-1.5"
                    style={{ border: "1px solid var(--border-rim)", color: "var(--text-strong)" }}>← This machine</button>
            <div className="text-[13px] font-black truncate flex-1 min-w-0" style={{ color: "var(--text-strong)" }}>{heading} · {title}</div>
            <button type="button" data-combined-print onClick={print}
                    className="h-9 px-3 rounded-lg text-[12px] font-black text-white flex items-center gap-1.5"
                    style={{ background: "#2640B0" }}>Print / PDF</button>
            <button type="button" aria-label="Close combined report" onClick={() => setOpen(false)}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-[15px] font-black"
                    style={{ background: "rgba(17,24,39,0.07)", color: "var(--text-dim)" }}>✕</button>
          </div>
          <div className="flex-1 overflow-y-auto p-2 sm:p-6" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
            <div className="mt-report-sheet mx-auto w-full max-w-4xl rounded-xl p-4 sm:p-8" style={{ background: "#fff", boxShadow: "0 24px 60px rgba(17,24,39,0.25)" }}>
              <SafeBoundary name="combined-report" label="this report">
                <Suspense fallback={<Loading />}>
                  <CombinedMachineReport kind={kind} machineId={machine.id} machineLog={machineLog} settings={settings} generatedBy={by} groupRows={groupRows} {...reportProps} />
                </Suspense>
              </SafeBoundary>
            </div>
          </div>
        </FocusDialog>, host)}
    </>
  );
}
