// src/modules/machine-tracker/JourneyBar.jsx — owner 2026-12-18 11:13 (item 1, "machine journey") and
// 11:22 (item 15, internal History PDF). Display only: no store, no write, no rule.
//  * The Active Builds card gets ONE compact line: a thin strip in the department colours plus
//    "Assembly 3 days · Mechanical 5 days" with the department icons (the one shared formatDuration, owner rule 31) (journey.js, recorded data only).
//    Hover (title) or tap (the line opens) shows the exact entered / left dates in IST.
//  * "History PDF" (admin / heads, gate passed in by MachinePage) opens the internal full-history
//    sheet. Its code loads only when tapped (HistoryPdf.jsx), so the tracker download stays the same.
import React, { Suspense, lazy, useMemo, useState } from "react";
import { FileText } from "lucide-react";
import { StageIcon } from "../../shared/ui/StageIcon.jsx";
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";
import { svgDataUri } from "../../shared/format.js";
import { signedUrlFor } from "../../stores/attachmentsStore.js";
import { formatDuration } from "../../utils/handoverLogic.js";
import { machineJourney, journeySegments, fmtIst, journeyColor } from "./journey.js";
import "./journey.css";

const HistoryPdf = lazy(() => importWithReload(() => import("./HistoryPdf.jsx")));
// Handed to the lazy HistoryPdf (see the note there): it must not import tracker-chunk modules itself.
const KIT = { machineJourney, fmtIst, journeyColor, StageIcon, FocusDialog, formatDuration, svgDataUri, signedUrlFor };
const S = {
  row: { flex: "1 1 100%", minWidth: 0, maxWidth: "100%", display: "flex", alignItems: "flex-start", gap: 8 },
  det: { flex: "1 1 auto", minWidth: 0 },
  sum: { listStyle: "none", minHeight: "var(--mtj-h, 32px)", cursor: "pointer", display: "flex", flexDirection: "column", justifyContent: "center", gap: 3, borderRadius: 8, padding: "0 2px" },
  strip: { display: "flex", gap: 2, height: 4, width: "100%", maxWidth: 420 },
  txt: { display: "block", fontSize: 12, lineHeight: "16px", height: 16, color: "var(--text-dim, #475569)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontVariantNumeric: "tabular-nums" },
  icon: { display: "inline-block", verticalAlign: -2, marginRight: 3 },
  b: { color: "var(--text-strong, #0f172a)", fontWeight: 800 },
  dot: { margin: "0 6px" },
  none: { flex: "1 1 auto", fontSize: 12, lineHeight: "16px", alignSelf: "center", color: "var(--text-dim, #64748b)" },
  dates: { margin: "4px 0 2px", padding: "8px 10px", listStyle: "none", borderRadius: 8, fontSize: 12, lineHeight: 1.5, background: "var(--surface-sunk, rgba(15,23,42,0.04))", color: "var(--text-strong, #0f172a)", overflowWrap: "anywhere" },
  pdf: { minHeight: "var(--mtj-h, 32px)", flex: "0 0 auto", display: "inline-flex", alignItems: "center", gap: 5, padding: "0 10px", borderRadius: 8, border: "1px solid var(--border-rim, #cbd5e1)", background: "var(--surface-card, #fff)", color: "var(--text-strong, #0f172a)", fontSize: 12, fontWeight: 800, whiteSpace: "nowrap", transition: "transform 120ms ease-out" },
};
const datesLine = (s) => `${s.dept}: ${fmtIst(s.enteredAt)} → ${s.ongoing ? "now" : fmtIst(s.leftAt)} · ${formatDuration(s.minutes)}${s.ongoing ? " so far" : ""}`;

export function JourneyRow({ machine, handovers, nowMs, canPdf, pdfData }) {
  const [pdf, setPdf] = useState(false);
  const segs = useMemo(() => journeySegments(machineJourney({ machine, handovers, nowMs })), [machine, handovers, nowMs]);
  if (!segs.length && !canPdf) return null;
  const total = segs.reduce((a, s) => a + s.minutes, 0) || 1;
  return (
    <div className="mt-journey" style={S.row} data-journey={machine.id}>
      {segs.length > 0 ? (
        <details className="mt-journey-d" style={S.det}>
          <summary className="mt-journey-s" style={S.sum} title={`Time in each department (working time)\n${segs.map(datesLine).join("\n")}`}
                   aria-label={`Time in each department: ${segs.map((s) => `${s.dept} ${formatDuration(s.minutes)}`).join(", ")}. Tap for dates.`}>
            <span className="mt-journey-strip" style={S.strip} aria-hidden="true">
              {segs.map((s, i) => <i key={i} style={{ display: "block", height: 4, minWidth: 6, borderRadius: 2, flexGrow: Math.max(s.minutes / total, 0.04), background: journeyColor(s.dept) }} />)}
            </span>
            <span className="mt-journey-txt" style={S.txt}>
              {segs.map((s, i) => (
                <span key={i} className="mt-journey-seg" data-jseg={s.dept} data-jmin={s.minutes} data-jlive={s.ongoing ? "1" : undefined}>
                  {i > 0 && <span style={S.dot} aria-hidden="true">·</span>}
                  <span style={S.icon}><StageIcon stage={s.dept} size={12} /></span>{s.dept} <b style={S.b}>{formatDuration(s.minutes)}</b>
                </span>
              ))}
            </span>
          </summary>
          <ul style={S.dates} data-journey-dates={machine.id}>
            {segs.map((s, i) => (
              <li key={i}><span style={S.icon}><StageIcon stage={s.dept} size={12} /></span><b style={{ marginRight: 6 }}>{s.dept}</b> {fmtIst(s.enteredAt)} → {s.ongoing ? "now" : fmtIst(s.leftAt)} · {formatDuration(s.minutes)}{s.ongoing ? " so far" : ""}</li>
            ))}
          </ul>
        </details>
      ) : <span className="mt-journey-none" style={S.none}>No department times recorded yet</span>}
      {canPdf && (
        <button type="button" className="mt-journey-pdf" style={S.pdf} data-card-history-pdf={machine.id} onClick={() => setPdf(true)}
                title="Full machine history as a PDF — internal, not for the customer">
          <FileText size={14} aria-hidden="true" />History PDF
        </button>
      )}
      {pdf && (
        <SafeBoundary name="mt-history-pdf" label="the History PDF">
          <Suspense fallback={null}>
            <HistoryPdf kit={KIT} machine={machine} handovers={handovers} nowMs={nowMs} {...pdfData} onClose={() => setPdf(false)} />
          </Suspense>
        </SafeBoundary>
      )}
    </div>
  );
}

export default JourneyRow;
