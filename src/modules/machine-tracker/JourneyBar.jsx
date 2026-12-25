// src/modules/machine-tracker/JourneyBar.jsx — owner 2026-12-18 11:13 (item 1, "machine journey") and
// 11:22 (item 15, internal History PDF). Display only: no store, no write, no rule.
//  * The Active Builds card gets ONE compact line: a thin strip in the department colours plus
//    "Assembly 3 days · Mechanical 5 days" with the department icons (the one shared formatDuration, owner rule 31) (journey.js, recorded data only).
//    Hover (title) or tap (the line opens) shows the exact entered / left dates in IST.
//  * "History PDF" (admin / heads, gate passed in by MachinePage) opens the internal full-history
//    sheet. Its code loads only when tapped (HistoryPdf.jsx), so the tracker download stays the same.
import React, { Suspense, useEffect, useMemo, useState } from "react";
import { machineJourney, journeySegments, fmtIst, journeyColor } from "./journey.js";
import "./journey.css";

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
const datesLine = (formatDuration, s) => `${s.dept}: ${fmtIst(s.enteredAt)} → ${s.ongoing ? "now" : fmtIst(s.leftAt)} · ${formatDuration(s.minutes)}${s.ongoing ? " so far" : ""}`;

// Owner decision 2026-12-18 (option B, coordinator): phones (< 768 px) never get the line on the card (the
// mt-card-guards-3 phone height budget stays as on main); there it shows inside the opened History panel
// (placement="history"). Laptop / desktop: on the card only.
const PHONE = "(max-width: 767px)";
function usePhone() {
  const mm = () => (typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(PHONE) : null);
  const [phone, setPhone] = useState(() => { const q = mm(); return !!(q && q.matches); });
  useEffect(() => {
    const q = mm(); if (!q) return undefined;
    const on = () => setPhone(q.matches); on();
    if (q.addEventListener) q.addEventListener("change", on); else if (q.addListener) q.addListener(on);
    return () => { if (q.removeEventListener) q.removeEventListener("change", on); else if (q.removeListener) q.removeListener(on); };
  }, []);
  return phone;
}

// Loaded on demand by journeyLazy.jsx; the tracker-chunk helpers come in as `kit` (see the note there).
// 2026-12-24 (owner 10:07, leftovers 1): placement "docs" = only the History PDF button (+ its sheet), drawn as a direct
// child of the card's actions so it sits in the grey "Documents" row of a Ready card (same handler, same gate, every
// width; 44 px on a phone via mtPolish.css). `noPdf` keeps the card line itself without the button there (no duplicate).
export function JourneyRow({ kit, machine, handovers, nowMs, canPdf, pdfData, placement = "card", noPdf = false }) {
  const { StageIcon, formatDuration, FileText, SafeBoundary, HistoryPdf } = kit;
  const [pdf, setPdf] = useState(false);
  const phone = usePhone();
  const segs = useMemo(() => journeySegments(machineJourney({ machine, handovers, nowMs })), [machine, handovers, nowMs]);
  const pdfSheet = pdf && (
    <SafeBoundary name="mt-history-pdf" label="the History PDF">
      <Suspense fallback={null}>
        <HistoryPdf kit={{ ...kit, machineJourney, fmtIst, journeyColor }} machine={machine} handovers={handovers} nowMs={nowMs} {...pdfData} onClose={() => setPdf(false)} />
      </Suspense>
    </SafeBoundary>
  );
  if (placement === "docs") {
    if (!canPdf) return null;
    return (
      <>
        <button type="button" data-act="records" data-card-history-pdf={machine.id} data-docs-history-pdf={machine.id} onClick={() => setPdf(true)}
                className="text-[12px] font-bold px-2 py-1.5 rounded-lg border transition-all"
                style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
                title="Full machine history as a PDF — internal, not for the customer">
          <FileText size={14} aria-hidden="true" />History PDF
        </button>
        {pdfSheet}
      </>
    );
  }
  if (placement === "history" ? !phone : phone) return null;
  const showPdf = canPdf && !noPdf;
  if (!segs.length && !showPdf) return null;
  const total = segs.reduce((a, s) => a + s.minutes, 0) || 1;
  return (
    <div className="mt-journey" style={placement === "history" ? { ...S.row, marginBottom: 12 } : S.row} data-journey={machine.id} data-journey-place={placement}>
      {segs.length > 0 ? (
        <details className="mt-journey-d" style={S.det}>
          <summary className="mt-journey-s" style={S.sum} title={`Time in each department (working time)\n${segs.map((s) => datesLine(formatDuration, s)).join("\n")}`}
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
      {showPdf && (
        <button type="button" className="mt-journey-pdf" style={S.pdf} data-card-history-pdf={machine.id} onClick={() => setPdf(true)}
                title="Full machine history as a PDF — internal, not for the customer">
          <FileText size={14} aria-hidden="true" />History PDF
        </button>
      )}
      {pdfSheet}
    </div>
  );
}

export default JourneyRow;
