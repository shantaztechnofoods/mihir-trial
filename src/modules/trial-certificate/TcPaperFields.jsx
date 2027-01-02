// src/modules/trial-certificate/TcPaperFields.jsx — 2027-01-02 (owner 11:32). The certificate form when the
// BOM (or the joined set's BOM) has a paper format (utils/trialPaperFormat.js). Loaded on demand by
// TrialCertificateModal, like SrmCertFields.
// • Laptop: the paper's layout — header fields, then every section as its table (rows × columns, "Speed set"
//   group cells), one box per cell; arrow keys move between boxes (tcGridKeyDown).
// • Phone: ONE scrolling page; every table row becomes a card ("Speed 1 · Cutter" → On Time / On Delay), single-
//   value rows are one line each; number keypad (inputMode decimal), 48 px boxes, 16 px text (no zoom).
// Values go to cert.paper.head / cert.paper.cells and the trial date to cert.trialDate (see trialPaperFormat.js).
// Only the form; sign-off, reason, video, preview, print and Confirm stay in the modal.
import React, { useEffect, useState } from "react";
import { TC_CARD, TC_CELL, TC_INP, TcLabel, TcReadOnly, TcSectionHead } from "./TrialCertificateSheet.jsx";
import { tcGridKeyDown } from "./tcGridNav.js";
import { pfCell, pfCellPath, pfGroupSpans, pfHasGroups, pfHeadPath, pfHeadValue, pfHint } from "../../utils/trialPaperFormat.js";

const CSS = `
.tcp-title{text-align:center}
.tcp-title b{display:block;font-size:16px;font-weight:900;letter-spacing:.08em;color:#0f172a}
.tcp-title span{display:block;font-size:12px;color:#475569;margin-top:2px}
.tcp-hgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.tcp-tbl{width:100%;border-collapse:collapse;font-size:12px}
.tc-form .tcp-tbl th{background:#0f172a !important;color:#fff !important;font-size:10px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;padding:7px 8px;text-align:left;border:1px solid #0f172a}
.tcp-tbl td{border:1px solid #e2e8f0;padding:4px 6px;vertical-align:middle}
.tcp-tbl td.tcp-g{background:#f8fafc;font-weight:800;color:#0f172a;white-space:nowrap}
.tcp-tbl td.tcp-l{font-weight:700;color:#334155;white-space:nowrap}
.tcp-cards{display:flex;flex-direction:column;gap:10px}
.tcp-card{border:1px solid #e2e8f0;border-radius:14px;background:#fff;padding:10px 12px}
.tcp-card-h{font-size:15px;font-weight:800;color:#0f172a;margin-bottom:8px}
.tcp-card-h small{display:inline-block;font-size:12px;font-weight:800;color:#1D3187;background:rgba(38,64,176,.08);border-radius:999px;padding:2px 8px;margin-right:6px}
.tcp-card-g{display:grid;grid-template-columns:repeat(auto-fit,minmax(88px,1fr));gap:8px}
.tcp-card-g .tcp-f{display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700;color:#475569}
.tcp-one{display:grid;grid-template-columns:minmax(0,1fr) 120px;align-items:center;gap:10px;padding:6px 0;border-top:1px solid #f1f5f9}
.tcp-one:first-child{border-top:0}
.tcp-one span{font-size:15px;font-weight:700;color:#0f172a}
.tc-form .tcp-ph input{min-height:48px;font-size:16px !important;text-align:center}
.tc-form .tcp-ph input.tcp-txt{text-align:left}
.tcp-yn{display:inline-grid;grid-template-columns:1fr 1fr;gap:4px;width:100%;min-width:96px}
.tcp-yn button{min-height:34px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;font-size:12px;font-weight:800;color:#334155}
.tcp-yn button[aria-pressed="true"][data-yn="Yes"]{background:#15803d;border-color:#15803d;color:#fff}
.tcp-yn button[aria-pressed="true"][data-yn="No"]{background:#b91c1c;border-color:#b91c1c;color:#fff}
.tc-form .tcp-ph .tcp-yn button{min-height:48px;font-size:15px}
@media (max-width:767.98px){.tcp-hgrid{grid-template-columns:1fr}}
`;

function HeaderFields({ fmt, cert, machine, upd, phone }) {
  return (
    <section className={TC_CARD + (phone ? " tcp-ph" : "")} data-tcp-header="">
      <div className="tcp-title mb-3"><b>{fmt.title || "MACHINE TRIAL CERTIFICATE"}</b>{fmt.subtitle ? <span>{fmt.subtitle}</span> : null}</div>
      <div className="tcp-hgrid">
        {fmt.header.map((h) => {
          if (h.auto === "trialDate") {
            return (
              <div key={h.id}>
                <TcLabel>{h.label}</TcLabel>
                <input type="date" value={cert.trialDate || ""} aria-label={h.label} onChange={(e) => upd("trialDate", e.target.value)} className={TC_INP + " tcp-txt"} data-tcp-head={h.id} />
              </div>
            );
          }
          if (h.auto) return <TcReadOnly key={h.id} label={h.label} value={pfHeadValue(h, cert, machine)} />;
          return (
            <div key={h.id}>
              <TcLabel>{h.label}</TcLabel>
              <input value={pfHeadValue(h, cert, machine)} aria-label={h.label} onChange={(e) => upd(pfHeadPath(h.id), e.target.value)} className={TC_INP + " tcp-txt"} data-tcp-head={h.id} data-empty={pfHeadValue(h, cert, machine).trim() ? undefined : "1"} />
            </div>
          );
        })}
      </div>
    </section>
  );
}

// A value box: number keypad for numbers, plain text, or two big Yes / No buttons (owner 11:41: yes-no fields).
const Box = ({ s, row, col, cert, upd, label, phone }) => {
  const v = pfCell(cert, s.id, row.id, col.id);
  const key = `${s.id}~${row.id}~${col.id}`;
  if (s.type === "yesno") {
    return (
      <span className="tcp-yn" role="group" aria-label={label} data-tcp-cell={key} data-empty={v ? undefined : "1"}>
        {["Yes", "No"].map((x) => (
          <button key={x} type="button" aria-pressed={v === x ? "true" : "false"} data-yn={x}
                  onClick={() => upd(pfCellPath(s.id, row.id, col.id), v === x ? "" : x)}>{x}</button>
        ))}
      </span>
    );
  }
  const hint = pfHint(s, row, v);   // owner 13:46: warn, never block
  return (<>
    <input value={v} inputMode={s.type === "number" ? "decimal" : "text"}
           onChange={(e) => upd(pfCellPath(s.id, row.id, col.id), e.target.value)}
           className={TC_CELL + (s.type === "text" ? " tcp-txt" : "")} aria-label={label}
           data-tcp-cell={key} data-empty={v.trim() ? undefined : "1"} data-hint={hint ? "1" : undefined} title={hint || undefined}
           {...(phone ? { enterKeyHint: "next" } : {})} />
    {hint && <span className="tcp-hint" data-tcp-hint={key}>{hint}</span>}
  </>);
};
const rowName = (s, row) => `${row.group ? `${row.group} ${row.label}` : row.label}`;

function SectionTable({ s, cert, upd }) {
  const groups = pfHasGroups(s);
  return (
    <div className="overflow-x-auto" onKeyDown={tcGridKeyDown} data-tc-grid={`paper-${s.id}`}>
      <table className="tcp-tbl rpt-table" style={{ minWidth: groups ? 480 : 320, maxWidth: s.cols.length === 1 && !groups ? 560 : undefined }}>
        <thead>
          <tr>
            {groups && <th>{s.groupHead || ""}</th>}
            <th>{s.rowHead}</th>
            {s.cols.map((c) => <th key={c.id} style={{ textAlign: "center" }}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {pfGroupSpans(s).map(({ row, groupSpan }) => (
            <tr key={row.id}>
              {groups && groupSpan > 0 && <td className="tcp-g" rowSpan={groupSpan}>{row.group || ""}</td>}
              <td className="tcp-l">{row.label}</td>
              {s.cols.map((c) => <td key={c.id}><Box s={s} row={row} col={c} cert={cert} upd={upd} label={`${s.label}: ${rowName(s, row)} – ${c.label}`} /></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SectionCards({ s, cert, upd }) {
  if (s.cols.length === 1 && !pfHasGroups(s)) {
    const c = s.cols[0];
    return (
      <div data-tcp-single="">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">{c.label}</div>
        {s.rows.map((row) => (
          <div key={row.id} className="tcp-one" data-tcp-card={`${s.id}~${row.id}`}>
            <span>{row.label}</span>
            <Box s={s} row={row} col={c} cert={cert} upd={upd} label={`${s.label}: ${row.label} – ${c.label}`} phone />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="tcp-cards">
      {s.rows.map((row) => (
        <div key={row.id} className="tcp-card" data-tcp-card={`${s.id}~${row.id}`}>
          <div className="tcp-card-h">{row.group ? <small>{row.group}</small> : null}{row.label}</div>
          <div className="tcp-card-g">
            {s.cols.map((c) => (
              <div key={c.id} className="tcp-f">{c.label}<Box s={s} row={row} col={c} cert={cert} upd={upd} label={`${s.label}: ${rowName(s, row)} – ${c.label}`} phone /></div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function TcPaperFields({ machine, cert, upd, fmt, phone = false }) {
  const [mark, setMark] = useState(false);
  // owner 13:46: progress line + Show empty / tap-to-jump (TcPaperAssist.jsx, on demand)
  const [A, setA] = useState(null);
  useEffect(() => { import("./TcPaperAssist.jsx").then(setA, () => {}); }, []);
  if (!fmt) return null;
  return (
    <div className="space-y-4" data-tcp-fields="" data-tcp-layout={phone ? "phone" : "table"} data-tcp-mark={mark ? "1" : "0"}>
      <style>{CSS}</style>
      {A && <A.TcPaperProgress cert={cert} fmt={fmt} mark={mark} setMark={setMark} />}
      <HeaderFields fmt={fmt} cert={cert} machine={machine} upd={upd} phone={phone} />
      {fmt.sections.map((s) => (
        <section key={s.id} className={TC_CARD + (phone ? " tcp-ph" : "")} data-tcp-section={s.id}>
          {phone ? <div className="tcp-sh" data-tcp-sticky="">{s.label}</div> : <TcSectionHead title={s.label} />}
          {phone ? <SectionCards s={s} cert={cert} upd={upd} /> : <SectionTable s={s} cert={cert} upd={upd} />}
        </section>
      ))}
    </div>
  );
}
