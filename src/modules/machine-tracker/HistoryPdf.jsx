// src/modules/machine-tracker/HistoryPdf.jsx — "machine kundli": the INTERNAL full-history PDF
// (owner 2026-12-18 11:22, item 15: "15 wala hamare lie chahie customer ko vo nai dena he").
// Loaded only when "History PDF" is tapped (JourneyBar.jsx). Read only: no store write, no rule.
// Same PDF way as the other Machine Tracker reports: a full-screen sheet + the browser's
// Print / Save as PDF (printWithTitle). Every page says "Internal — not for customer".
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { collectHoldEvents, printWithTitle, rptCompany } from "../reports/index.js";
import "./historyPdf.css";
// The helpers the Machine Tracker chunk already has (journey, StageIcon, FocusDialog, formatters, signed
// photo URLs) come in as the `kit` prop from JourneyBar.jsx: importing them here would make Rollup split
// the tracker chunk into a facade (size budget). This file imports only React and the reports chunk.

const idEq = (a, b) => a != null && b != null && String(a) === String(b);
const nameOf = (users, id) => { if (!id) return ""; const u = (users || []).find((x) => idEq(x.id, id)); return u ? (u.fullName || u.username || "") : ""; };
const isImage = (a) => /^image\//i.test(a.mimeType || "") || /^data:image\//i.test(a.storagePath || "") || a.kind === "photo";
export const historyPdfTitle = (m) => (m ? `MH-${m.bomKey || "M"}-${m.serialNo || m.id}-internal` : "machine-history-internal");

function Sig({ svg, label, kit }) {
  if (!svg) return null;
  return <img className="mhp-sig" src={kit.svgDataUri(svg)} alt={`${label} signature`} />;
}

function Thumb({ a, kit }) {
  const [src, setSrc] = useState(String(a.storagePath || "").startsWith("data:") ? a.storagePath : null);
  useEffect(() => {
    if (src) return undefined;
    let live = true;
    kit.signedUrlFor(a).then((u) => { if (live && u) setSrc(u); }).catch(() => {});
    return () => { live = false; };
  }, [a, src, kit]);
  return (
    <figure className="mhp-photo">
      {src ? <img src={src} alt={a.caption || a.fileName || "Photo"} /> : <span className="mhp-photo-ph">Photo</span>}
      <figcaption>{a.caption || a.fileName || "Photo"} · {a.department || a.stage || ""} · {kit.fmtIst(a.uploadedAt)}</figcaption>
    </figure>
  );
}

const Sec = ({ title, count, children, attr }) => (
  <section className="mhp-sec" {...(attr || {})}>
    <h2>{title}{count != null && <span className="mhp-count">{count}</span>}</h2>
    {children}
  </section>
);
const None = ({ children }) => <p className="mhp-none">{children}</p>;

export default function HistoryPdf({ kit, machine, handovers = [], nowMs = Date.now(), pendingHandoverItems = [], checklistResponses = [], attachments = [], auditLog = [], allUsers = [], settings = {}, generatedBy = "", onClose }) {
  const { machineJourney, fmtIst, journeyColor, StageIcon, FocusDialog, formatDuration } = kit;
  const m = machine || {};
  const rows = machineJourney({ machine: m, handovers, nowMs });
  const hs = (handovers || []).filter((h) => idEq(h.machineId, m.id)).slice().sort((a, b) => String(a.sentAt || "").localeCompare(String(b.sentAt || "")));
  const holds = collectHoldEvents({ machineLog: [m], handovers: hs, auditLog, allUsers, nowMs }).filter((h) => idEq(h.machineId, m.id));
  const jobs = (pendingHandoverItems || []).filter((p) => idEq(p.machineId, m.id)).slice().sort((a, b) => String(a.raisedAt || "").localeCompare(String(b.raisedAt || "")));
  const checks = (checklistResponses || []).filter((c) => idEq(c.machineId, m.id)).slice().sort((a, b) => String(a.submittedAt || a.createdAt || "").localeCompare(String(b.submittedAt || b.createdAt || "")));
  const files = (attachments || []).filter((a) => idEq(a.machineId, m.id));
  const photos = files.filter(isImage);
  const notes = (m.history || []).filter((h) => h && h.note);
  const company = rptCompany(settings);
  const customer = (m.trialCertificate && (m.trialCertificate.customer || m.trialCertificate.customerName)) || m.customerName || m.customer || "";
  const total = rows.filter((r) => Number.isFinite(r.minutes)).reduce((a, r) => a + r.minutes, 0) || 1;
  const print = () => printWithTitle(historyPdfTitle(m), { bodyClass: "print-mt-history" });

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose && onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const body = (
    <FocusDialog className="mhp-modal" role="dialog" aria-label="Machine history PDF — internal" data-history-pdf={m.id}>
      <div className="mhp-bar">
        <button type="button" className="mhp-btn" data-history-pdf-back onClick={onClose}>← Back</button>
        <div className="mhp-bar-t">History PDF · {m.bomKey}{m.serialNo ? ` · ${m.serialNo}` : ""}</div>
        <button type="button" className="mhp-btn mhp-btn-main" data-history-pdf-print onClick={print}>Print / Save PDF</button>
        <button type="button" className="mhp-btn mhp-x" aria-label="Close History PDF" onClick={onClose}>✕</button>
      </div>
      <div className="mhp-scroll" onClick={(e) => e.target === e.currentTarget && onClose && onClose()}>
        <article className="mhp-sheet" data-history-pdf-sheet>
          <div className="mhp-internal" data-internal-mark>Internal — not for customer</div>
          <header className="mhp-head">
            <div>
              <div className="mhp-co">{company.name}</div>
              <h1>Machine history (full record)</h1>
              <div className="mhp-sub">Generated {fmtIst(nowMs)}{generatedBy ? ` by ${generatedBy}` : ""}</div>
            </div>
            {company.logo && <img className="mhp-logo" src={company.logo} alt="" />}
          </header>

          <dl className="mhp-facts" data-history-pdf-facts>
            <div><dt>Machine</dt><dd>{m.bomLabel || "—"} ({m.bomKey || "—"})</dd></div>
            <div><dt>Serial no.</dt><dd>{m.serialNo || "—"}</dd></div>
            <div><dt>Customer</dt><dd>{customer || "—"}</dd></div>
            <div><dt>Now</dt><dd>{m.status === "completed" ? "Ready" : (m.currentDepartment || m.stage || "—")}{m.holdActive ? " · ON HOLD" : ""}</dd></div>
            <div><dt>Started</dt><dd>{m.createdDate || "—"}</dd></div>
            <div><dt>Ready</dt><dd>{m.completedDate || "—"}</dd></div>
          </dl>

          <Sec title="Department journey" count={rows.length} attr={{ "data-history-pdf-journey": "" }}>
            {rows.length ? (
              <>
                <div className="mhp-strip" aria-hidden="true">{rows.filter((r) => Number.isFinite(r.minutes) && r.minutes > 0).map((r, i) => <i key={i} style={{ flexGrow: r.minutes / total, background: journeyColor(r.dept) }} />)}</div>
                <table className="mhp-table">
                  <thead><tr><th>#</th><th>Department</th><th>Entered (IST)</th><th>Left (IST)</th><th className="num">Time</th><th>Accepted by</th><th>Finished by</th></tr></thead>
                  <tbody>
                    {rows.map((r, i) => {
                      const inH = r.inHandover, outH = r.outHandover;
                      const acc = inH ? (inH.acceptedByName || nameOf(allUsers, inH.acceptedBy)) : "";
                      const fin = outH ? (outH.mainEmployeeName || nameOf(allUsers, outH.sentBy)) : "";
                      return (
                        <tr key={i} data-history-pdf-step={r.dept}>
                          <td className="num">{i + 1}</td>
                          <td><StageIcon stage={r.dept} size={13} /> <b>{r.dept}</b></td>
                          <td>{fmtIst(r.enteredAt)}</td>
                          <td>{r.dept === "Ready" ? "—" : r.ongoing ? "Still here" : outH && outH.status === "pending" ? `${fmtIst(r.leftAt)} (waiting accept)` : fmtIst(r.leftAt)}</td>
                          <td className="num">{Number.isFinite(r.minutes) ? `${formatDuration(r.minutes)}${r.ongoing ? " so far" : ""}` : "—"}</td>
                          <td>{acc || "—"}<Sig svg={inH && inH.acceptedSignatureSvg} label="Accept" kit={kit} /></td>
                          <td>{fin || "—"}<Sig svg={outH && outH.mainEmployeeSignatureSvg} label="Finish" kit={kit} />{outH && outH.overrunNarration ? <div className="mhp-note">{outH.overrunNarration}</div> : null}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="mhp-foot">Times are working time (closed days not counted). “—” = not recorded; nothing is estimated.</p>
              </>
            ) : <None>No department step recorded yet.</None>}
          </Sec>

          <Sec title="Holds" count={holds.length} attr={{ "data-history-pdf-holds": "" }}>
            {holds.length ? (
              <table className="mhp-table">
                <thead><tr><th>Hold</th><th>Department</th><th>From (IST)</th><th>To (IST)</th><th className="num">Time</th><th>Reason</th><th>By</th></tr></thead>
                <tbody>{holds.map((h) => (
                  <tr key={h.key}><td>{h.label}</td><td>{h.from || "—"}{h.to ? ` → ${h.to}` : ""}</td><td>{fmtIst(h.startAt)}</td><td>{h.open ? "Still on hold" : fmtIst(h.endAt)}</td>
                    <td className="num">{Number.isFinite(h.minutes) ? formatDuration(h.minutes) : "—"}</td><td>{h.reason || "—"}</td><td>{h.by || "—"}{h.releasedBy ? ` · released by ${h.releasedBy}` : ""}</td></tr>
                ))}</tbody>
              </table>
            ) : <None>No hold recorded.</None>}
          </Sec>

          <Sec title="Pending jobs and calls" count={jobs.length} attr={{ "data-history-pdf-jobs": "" }}>
            {jobs.length ? (
              <table className="mhp-table">
                <thead><tr><th>Type</th><th>Job</th><th>Raised (IST)</th><th>Department</th><th>Status</th><th>Closed (IST)</th></tr></thead>
                <tbody>{jobs.map((p) => {
                  const closed = p.resolvedAt || p.receivedAt || null;
                  return (
                    <tr key={p.id}><td>{p.kind === "fault" ? "Call" : p.kind === "owed" ? "Owed" : (p.kind || "Job")}</td>
                      <td>{p.description || p.itemName || "—"}{p.reason ? <div className="mhp-note">{p.reason}</div> : null}{p.resolutionNotes ? <div className="mhp-note">Done: {p.resolutionNotes}</div> : null}</td>
                      <td>{fmtIst(p.raisedAt)}{p.raisedBy ? ` · ${nameOf(allUsers, p.raisedBy) || ""}` : ""}</td>
                      <td>{p.raisedInDepartment || "—"} → {p.assignedDepartment || "—"}</td>
                      <td>{p.status || "—"}</td>
                      <td>{closed ? `${fmtIst(closed)}${p.resolvedBy || p.receivedBy ? ` · ${nameOf(allUsers, p.resolvedBy || p.receivedBy)}` : ""}` : "—"}</td></tr>
                  );
                })}</tbody>
              </table>
            ) : <None>No pending job or call.</None>}
          </Sec>

          <Sec title="Checklists" count={checks.length} attr={{ "data-history-pdf-checks": "" }}>
            {checks.length ? checks.map((c) => {
              const ans = c.answers || [];
              return (
                <div key={c.id} className="mhp-check">
                  <div className="mhp-check-h"><StageIcon stage={c.department} size={12} /> <b>{c.department}</b> · {c.templateName || "Checklist"} · {ans.filter((a) => a.checked).length}/{ans.length} done · {fmtIst(c.submittedAt || c.createdAt)}{c.submittedBy ? ` · ${nameOf(allUsers, c.submittedBy)}` : ""}</div>
                  <ul>{ans.map((a, i) => <li key={i} className={a.checked ? "ok" : "no"}><span aria-label={a.checked ? "Done" : "Not done"}>{a.checked ? "✓" : "✗"}</span> {a.label}{a.remark ? ` — ${a.remark}` : ""}{!a.checked && a.reason ? ` — ${a.reason}` : ""}</li>)}</ul>
                </div>
              );
            }) : <None>No checklist submitted.</None>}
          </Sec>

          {notes.length > 0 && (
            <Sec title="Stage notes" count={notes.length}>
              <ul className="mhp-notes">{notes.map((h, i) => <li key={i}><b>{h.date}</b> · {h.stage}: {h.note}</li>)}</ul>
            </Sec>
          )}

          <Sec title="Photos and files" count={files.length} attr={{ "data-history-pdf-photos": "" }}>
            {photos.length ? <div className="mhp-photos">{photos.map((a) => <Thumb key={a.id} a={a} kit={kit} />)}</div> : null}
            {files.length > photos.length && <ul className="mhp-notes">{files.filter((a) => !isImage(a)).map((a) => <li key={a.id}>{a.fileName || "File"} · {a.department || ""} · {fmtIst(a.uploadedAt)}</li>)}</ul>}
            {!files.length && <None>No photo or file stored.</None>}
          </Sec>

          <footer className="mhp-pagefoot">Internal — not for customer · {company.name} · {historyPdfTitle(m)}</footer>
        </article>
      </div>
    </FocusDialog>
  );
  return typeof document !== "undefined" ? createPortal(body, document.body) : body;
}
