// src/modules/bom/BomPaperPreview.jsx — 2027-01-02 (owner 12:30: "Preview" in the BOM paper format editor shows exactly how the
// certificate will look after the edits, before saving). Loaded on demand by BomPaperFormat.jsx when Preview is tapped.
import React, { useEffect, useState } from "react";
import { pfGroupSpans, pfHasGroups } from "../../utils/trialPaperFormat.js";

const CSS = `
.bpf-pv{border:1px solid rgba(17,24,39,.14);border-radius:12px;overflow:hidden;background:#fff}
.bpf-pv-bar{padding:8px 12px;background:#0f172a;color:#fff;font-size:12px;font-weight:700}
.bpf-pv-body{padding:10px;max-height:min(72vh,760px);overflow:auto;font-size:10.5px;color:#0f172a}
.bpf-pv-t{text-align:center;font-weight:900;font-size:13px;letter-spacing:.06em}
.bpf-pv-s{text-align:center;color:#64748b;font-size:10px;margin-bottom:6px}
.bpf-pv-h{display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;margin-bottom:6px}
.bpf-pv-h div{border-bottom:1px solid #0f172a;padding:2px 0;font-weight:700;font-size:9.5px;text-transform:uppercase;color:#475569}
.bpf-pv-sec{margin-top:8px;font-weight:800;font-size:10.5px;border-bottom:1.5px solid #0f172a;padding-bottom:2px}
.bpf-pv table{width:100%;border-collapse:collapse;table-layout:fixed}
.bpf-pv th{background:#0f172a;color:#fff;font-size:9px;text-transform:uppercase;padding:3px 4px;text-align:left}
.bpf-pv td{border-bottom:1px solid #e2e8f0;padding:3px 4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bpf-pv td.g{background:#f8fafc;font-weight:800}
.bpf-pv td.v{color:#cbd5e1;text-align:center}
@media (max-width:640px){.bpf-pv-body{max-height:340px}}
.bpf-full{position:fixed;inset:0;z-index:95;background:rgba(15,23,42,.72);display:flex;flex-direction:column}
.bpf-full-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:10px 14px;background:#fff;border-bottom:1px solid rgba(17,24,39,.12)}
.bpf-full-bar b{font-size:15px;color:#0f172a}
.bpf-full-note{flex:1;min-width:160px;font-size:12px;color:#b45309;font-weight:700}
.bpf-full-body{flex:1;overflow:auto;padding:16px;display:flex;justify-content:center;align-items:flex-start}
.bpf-full-body .tc-sheet{box-shadow:0 10px 40px rgba(0,0,0,.35)}
.bpf-full-wait{color:#fff;font-size:15px;font-weight:700;padding:40px}
`;

/**
 * Owner 2027-01-02 12:30: "Preview" shows EXACTLY how the certificate will look after the edits, before saving —
 * the real printed sheet (TrialCertificateSheet → TcPaperSheet, loaded on demand from the trial-certificate module)
 * with empty boxes, for a sample machine of this BOM. Nothing is saved. Close with ✕, Close or Esc.
 */
/** The live mini preview beside the editor (paper layout, empty boxes). */
export function Preview({ fmt, bomKey }) {
  return (
    <div className="bpf-pv" data-bpf-preview="" aria-label="Paper certificate preview">
      <style>{CSS}</style>
      <div className="bpf-pv-bar">Paper certificate preview · {bomKey}</div>
      <div className="bpf-pv-body">
        <div className="bpf-pv-t">{fmt.title || "MACHINE TRIAL CERTIFICATE"}</div>
        {fmt.subtitle && <div className="bpf-pv-s">{fmt.subtitle}</div>}
        <div className="bpf-pv-h">{fmt.header.map((h) => <div key={h.id}>{h.label || "—"}</div>)}</div>
        {fmt.sections.map((s) => {
          const g = pfHasGroups(s);
          return (
            <div key={s.id} data-bpf-pv-sec={s.id}>
              <div className="bpf-pv-sec">{s.label || "—"}</div>
              <table className="rpt-table">
                <thead><tr>{g && <th>{s.groupHead || ""}</th>}<th>{s.rowHead}</th>{s.cols.map((c) => <th key={c.id} style={{ textAlign: "center" }}>{c.label}</th>)}</tr></thead>
                <tbody>
                  {pfGroupSpans(s).map(({ row, groupSpan }) => (
                    <tr key={row.id} data-bpf-pv-row={`${s.id}~${row.id}`}>
                      {g && groupSpan > 0 && <td className="g" rowSpan={groupSpan}>{row.group || ""}</td>}
                      <td>{row.label}</td>
                      {s.cols.map((c) => <td key={c.id} className="v">____</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function FullPreview({ fmt, bomKey, bomLabel, onClose }) {
  const [TC, setTC] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { import("../trial-certificate/index.js").then(setTC, () => setFailed(true)); }, []);
  useEffect(() => {
    const k = (e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose]);
  const zoom = typeof window !== "undefined" ? Math.min(1, (window.innerWidth - 32) / 800) : 1;
  const machine = { bomKey, bomLabel: bomLabel || bomKey, serialNo: "" };
  const cert = { trialDate: "", paperFormat: fmt, paper: { head: {}, cells: {} } };
  return (
    <div className="bpf-full" role="dialog" aria-modal="true" aria-label="Certificate preview" data-bpf-full="">
      <style>{CSS}</style>
      <div className="bpf-full-bar">
        <b>Preview · how the certificate will look</b>
        <span className="bpf-full-note">Not saved yet — tap Save paper format to keep it.</span>
        <button type="button" className="bpf-btn" onClick={onClose} data-bpf-full-close="" autoFocus>✕ Close</button>
      </div>
      <div className="bpf-full-body">
        {TC ? (<>
          <style>{TC.TC_SHEET_CSS}</style>
          <div style={{ zoom }} data-bpf-full-sheet=""><TC.TrialCertificateSheet machine={machine} cert={cert} /></div>
        </>) : <div className="bpf-full-wait">{failed ? "Preview could not load. Check the internet and try again." : "Please wait…"}</div>}
      </div>
    </div>
  );
}

