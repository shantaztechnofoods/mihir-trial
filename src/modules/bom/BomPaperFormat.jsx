// src/modules/bom/BomPaperFormat.jsx — 2027-01-02 (owner 11:32: "ऐसा फॉर्मेट का एडिट और चेंज वो सब वो बीओएम से ही
// करेगा"). BOM edit → Trial report → "Paper certificate format": the admin defines the certificate Trial fills
// when it finishes, laid out like the staff's paper sheet — title, header fields, and sections (each a table of
// rows × columns; one column = single-value rows; optional "Speed set" group per row). Add / rename / remove /
// move sections, rows, columns and header fields; live paper preview. M-20 and R-20 start with the Khakhra
// paper format (seed); "Use standard certificate" switches a BOM back to today's certificate.
// Loaded on demand by BomTrialReport.jsx. The format is part of the BOM's trial template (trialTemplate.paper),
// saved by the SAME "Save trial report" (handleSaveBomTrialTemplate → bom_save_trial_template, outward.editBOM,
// audit bom_trial_template_updated) and shared by linked BOMs. Model: utils/trialPaperFormat.js.
import React, { useEffect, useState } from "react";
import {
  PF_AUTO, PF_CELL_TYPES, PF_MAX, PF_SEED_KEYS, pfAddCol, pfAddHeader, pfAddRow, pfAddSection, pfBlank, pfBomState, pfGroupSpans,
  pfHasGroups, pfKhakhraPreset, pfMoveHeader, pfMoveRow, pfMoveSection, pfOfBom, pfRemoveCol, pfRemoveHeader, pfRemoveRow,
  pfRemoveSection, pfSetCol, pfSetHeader, pfSetRow, pfSetSection, pfSetTitle, pfSummary, pfCopySources, pfSame, pfClone,
} from "../../utils/trialPaperFormat.js";

const CSS = `
.bpf{border:1px solid rgba(38,64,176,.28);border-radius:14px;background:#fff;overflow:clip}
.bpf-head{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:12px 14px;background:linear-gradient(180deg,rgba(38,64,176,.06),rgba(38,64,176,0))}
.bpf-head h4{margin:0;font-size:15px;font-weight:800;color:#0f172a;flex:1;min-width:200px}
.bpf-pill{font-size:12px;font-weight:800;border-radius:999px;padding:4px 10px;background:rgba(17,24,39,.06);color:#334155}
.bpf-pill[data-on="1"]{background:rgba(21,128,61,.12);color:#15803d}
.bpf-body{padding:0 14px 14px}
.bpf-note{font-size:12px;color:#475569;margin:0 0 10px}
.bpf-acts{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}
.bpf-btn{min-height:44px;padding:0 14px;border-radius:10px;font-size:13px;font-weight:700;border:1px solid rgba(17,24,39,.14);background:#fff;color:#0f172a;display:inline-flex;align-items:center;gap:6px}
.bpf-btn[data-blue]{background:#2640B0;border-color:#2640B0;color:#fff}
.bpf-btn[data-green]{background:#15803d;border-color:#15803d;color:#fff}
.bpf-btn[data-red]{color:#b91c1c;border-color:rgba(185,28,28,.35)}
.bpf-btn:disabled{opacity:.45;cursor:not-allowed}
.bpf-ico{width:40px;height:40px;border-radius:8px;border:1px solid rgba(17,24,39,.12);background:#fff;font-size:14px;color:#334155;flex-shrink:0}
.bpf-ico:disabled{opacity:.3}
.bpf-ico[data-red]{color:#b91c1c}
.bpf-in{min-height:40px;border:1px solid rgba(17,24,39,.16);border-radius:8px;padding:0 10px;font-size:13px;background:#fff;color:#0f172a;min-width:0;width:100%}
.bpf-in:focus{outline:none;border-color:#2640B0;box-shadow:0 0 0 3px rgba(38,64,176,.12)}
.bpf-lbl{display:block;font-size:11px;font-weight:800;color:#475569;text-transform:uppercase;letter-spacing:.04em;margin:0 0 4px}
.bpf-grid{display:grid;grid-template-columns:1fr;gap:14px;align-items:start}
@container (min-width:900px){.bpf-grid{grid-template-columns:minmax(0,1fr) minmax(300px,420px)}.bpf-prev{position:sticky;top:64px}}
.bpf-card{border:1px solid rgba(17,24,39,.12);border-radius:12px;padding:10px 12px;background:#fcfdff}
.bpf-card + .bpf-card{margin-top:10px}
.bpf-card-t{font-size:13px;font-weight:800;color:#0f172a;margin-bottom:8px}
.bpf-line{display:flex;align-items:center;gap:6px;margin-top:6px}
.bpf-line > .bpf-in{flex:1}
.bpf-line > select.bpf-in{flex:0 0 190px}
.bpf-line > .bpf-grp{flex:0 0 110px}
.bpf-cols{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}
.bpf-col{display:flex;align-items:center;gap:4px;border:1px solid rgba(17,24,39,.12);border-radius:10px;padding:3px 3px 3px 3px;background:#fff}
.bpf-col .bpf-in{width:120px;min-height:36px}
.bpf-col .bpf-ico{width:36px;height:36px}
.bpf-two{display:grid;grid-template-columns:1fr 1fr 150px;gap:8px;margin-top:8px}
.bpf-sec-foot{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px;padding-top:8px;border-top:1px dashed rgba(17,24,39,.12)}
.bpf-ask{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:8px;padding:8px 10px;border-radius:10px;background:rgba(185,28,28,.06);color:#991b1b;font-size:13px;font-weight:700}
.bpf-float{position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:96;width:min(92vw,460px);background:#fff;border-radius:12px;box-shadow:0 12px 40px rgba(15,23,42,.35)}
.bpf-float .bpf-ask{margin:0}
.bpf-msg{font-size:12px;border-radius:10px;padding:8px 12px;margin-top:8px}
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
@media (max-width:640px){
  .bpf-in{min-height:44px;font-size:16px}
  .bpf-ico{width:44px;height:44px}
  .bpf-line{flex-wrap:wrap}
  .bpf-line > select.bpf-in{flex:1 1 100%}
  .bpf-line > .bpf-grp{flex:1 1 100%}
  .bpf-two{grid-template-columns:1fr}
  .bpf-col .bpf-in{width:110px}
  .bpf-pv-body{max-height:340px}
}
.bpf-full{position:fixed;inset:0;z-index:95;background:rgba(15,23,42,.72);display:flex;flex-direction:column}
.bpf-full-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:10px 14px;background:#fff;border-bottom:1px solid rgba(17,24,39,.12)}
.bpf-full-bar b{font-size:15px;color:#0f172a}
.bpf-full-note{flex:1;min-width:160px;font-size:12px;color:#b45309;font-weight:700}
.bpf-full-body{flex:1;overflow:auto;padding:16px;display:flex;justify-content:center;align-items:flex-start}
.bpf-full-body .tc-sheet{box-shadow:0 10px 40px rgba(0,0,0,.35)}
.bpf-full-wait{color:#fff;font-size:15px;font-weight:700;padding:40px}
`;

function Preview({ fmt, bomKey }) {
  return (
    <div className="bpf-pv" data-bpf-preview="" aria-label="Paper certificate preview">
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

/**
 * Owner 2027-01-02 12:30: "Preview" shows EXACTLY how the certificate will look after the edits, before saving —
 * the real printed sheet (TrialCertificateSheet → TcPaperSheet, loaded on demand from the trial-certificate module)
 * with empty boxes, for a sample machine of this BOM. Nothing is saved. Close with ✕, Close or Esc.
 */
function FullPreview({ fmt, bomKey, bomLabel, onClose }) {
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

/** Inline "Are you sure?" naming what goes. */
function AskRemove({ what, onYes, onNo }) {
  return (
    <div className="bpf-ask" role="alertdialog" aria-label={`Remove ${what}?`} data-bpf-ask="">
      <span className="flex-1 min-w-0">Are you sure? Remove “{what}”.</span>
      <button type="button" className="bpf-btn" onClick={onNo} autoFocus>Keep</button>
      <button type="button" className="bpf-btn" data-red="" onClick={onYes} data-bpf-ask-yes="">Remove</button>
    </div>
  );
}

function SectionEditor({ s, i, n, fmt, set, ask: askDo }) {
  const [ask, setAsk] = useState(false);
  const full = s.rows.length >= PF_MAX.rows;
  return (
    <div className="bpf-card" data-bpf-section={s.id}>
      <label className="bpf-lbl" htmlFor={`bpf-s-${s.id}`}>Section {i + 1} name</label>
      <input id={`bpf-s-${s.id}`} className="bpf-in" value={s.label} maxLength={100} onChange={(e) => set(pfSetSection(fmt, s.id, { label: e.target.value }))} data-bpf-section-name="" />
      <div className="bpf-two">
        <div><label className="bpf-lbl">First column heading</label><input className="bpf-in" value={s.rowHead} maxLength={40} onChange={(e) => set(pfSetSection(fmt, s.id, { rowHead: e.target.value }))} aria-label="First column heading" /></div>
        <div><label className="bpf-lbl">Group column heading</label><input className="bpf-in" value={s.groupHead || ""} maxLength={40} placeholder="e.g. Speed set (optional)" onChange={(e) => set(pfSetSection(fmt, s.id, { groupHead: e.target.value }))} aria-label="Group column heading" /></div>
        <div><label className="bpf-lbl">Field type</label>
          <select className="bpf-in" value={s.type} onChange={(e) => set(pfSetSection(fmt, s.id, { type: e.target.value }))} aria-label="Field type" data-bpf-type="">
            {PF_CELL_TYPES.map(([t, l]) => <option key={t} value={t}>{l}</option>)}
          </select>
        </div>
      </div>
      <div className="bpf-lbl" style={{ marginTop: 10 }}>Columns ({s.cols.length === 1 ? "one value per row" : `${s.cols.length} values per row`})</div>
      <div className="bpf-cols" data-bpf-cols="">
        {s.cols.map((c) => (
          <span key={c.id} className="bpf-col" data-bpf-col={c.id}>
            <input className="bpf-in" value={c.label} maxLength={40} aria-label="Column name" onChange={(e) => set(pfSetCol(fmt, s.id, c.id, e.target.value))} />
            <button type="button" className="bpf-ico" data-red="" aria-label={`Remove column ${c.label}`} title="Remove column" disabled={s.cols.length <= 1} onClick={() => askDo(`column ${c.label || ""}`.trim(), () => set(pfRemoveCol(fmt, s.id, c.id)))}>✕</button>
          </span>
        ))}
        <button type="button" className="bpf-btn" disabled={s.cols.length >= PF_MAX.cols} onClick={() => set(pfAddCol(fmt, s.id))} data-bpf-add-col="">+ Column</button>
      </div>
      <div className="bpf-lbl" style={{ marginTop: 10 }}>Rows</div>
      {s.rows.map((r, j) => (
        <div key={r.id} className="bpf-line" data-bpf-row={r.id}>
          <input className="bpf-in bpf-grp" value={r.group || ""} maxLength={40} placeholder="Group" aria-label={`Group of ${r.label}`} onChange={(e) => set(pfSetRow(fmt, s.id, r.id, { group: e.target.value }))} />
          <input className="bpf-in" value={r.label} maxLength={80} aria-label="Row name" onChange={(e) => set(pfSetRow(fmt, s.id, r.id, { label: e.target.value }))} data-bpf-row-name="" />
          <button type="button" className="bpf-ico" aria-label={`Move ${r.label} up`} disabled={j === 0} onClick={() => set(pfMoveRow(fmt, s.id, r.id, -1))}>↑</button>
          <button type="button" className="bpf-ico" aria-label={`Move ${r.label} down`} disabled={j === s.rows.length - 1} onClick={() => set(pfMoveRow(fmt, s.id, r.id, 1))}>↓</button>
          <button type="button" className="bpf-ico" data-red="" aria-label={`Remove row ${r.label}`} onClick={() => askDo(`row ${r.group ? `${r.group} ` : ""}${r.label || ""}`.trim(), () => set(pfRemoveRow(fmt, s.id, r.id)))} data-bpf-remove-row="">✕</button>
        </div>
      ))}
      <div className="bpf-sec-foot">
        <button type="button" className="bpf-btn" data-blue="" disabled={full} onClick={() => set(pfAddRow(fmt, s.id))} data-bpf-add-row="">+ Row</button>
        <span className="flex-1" />
        <button type="button" className="bpf-ico" aria-label={`Move section ${s.label} up`} disabled={i === 0} onClick={() => set(pfMoveSection(fmt, s.id, -1))}>↑</button>
        <button type="button" className="bpf-ico" aria-label={`Move section ${s.label} down`} disabled={i === n - 1} onClick={() => set(pfMoveSection(fmt, s.id, 1))}>↓</button>
        <button type="button" className="bpf-btn" data-red="" onClick={() => setAsk(true)} data-bpf-remove-section="">Remove section</button>
      </div>
      {ask && <AskRemove what={s.label || `Section ${i + 1}`} onNo={() => setAsk(false)} onYes={() => { setAsk(false); set(pfRemoveSection(fmt, s.id)); }} />}
    </div>
  );
}

/**
 * p = { bomKey, tpl (the BOM's trial template being edited, with .paper), stored (the saved one), bomDefs,
 *       setTpl (the parent's editor setter — marks it unsaved), save (the parent's "Save trial report"), busy, dirty, msg }.
 */
export function BomPaperFormat({ p }) {
  const { bomKey, tpl, stored, bomDefs = {}, setTpl, save: onSave, busy = false, dirty = false, msg = null, isSrm = false } = p;
  const storedPaper = stored ? stored.paper : undefined;
  // a new paper value into the template being edited (undefined / null = no paper key: normalizeTrialTemplate drops it)
  const setPaper = (v) => setTpl((t) => ({ ...t, paper: v == null ? undefined : v }));
  const bomView = { trialTemplate: tpl };
  const state = pfBomState(bomKey, bomView);
  const fmt = pfOfBom(bomKey, bomView);
  const [open, setOpen] = useState(false);
  const [askOff, setAskOff] = useState(false);
  const [copyFrom, setCopyFrom] = useState("");
  const [full, setFull] = useState(false);   // owner 12:30: Preview = the real certificate, before saving
  // review L3: removing a row / column / header field asks first, naming it (floating, so it shows wherever the ✕ was).
  const [pending, setPending] = useState(null);
  const askRemove = (what, fn) => setPending({ what, fn });
  const noSections = !!fmt && fmt.sections.length === 0;   // review L4: a format needs at least one section to be saved
  // Owner 11:41: undo / cancel before save. Every change keeps the previous value; Undo steps back one change,
  // "Cancel changes" goes back to what is saved. Nothing is saved until "Save paper format".
  const [history, setHistory] = useState([]);
  const cur = tpl ? tpl.paper : undefined;
  const changed = !pfSame(cur, storedPaper);
  const set = (next) => { setHistory((h) => [...h.slice(-49), cur]); setPaper(next); };
  const undo = () => { if (!history.length) return; const prev = history[history.length - 1]; setHistory((h) => h.slice(0, -1)); setPaper(prev); };
  const cancel = () => { setHistory([]); setPaper(storedPaper); };
  const sources = pfCopySources(bomDefs, bomKey);
  const copy = () => { const src = sources.find((x) => x.key === copyFrom); if (src) { set(pfClone(src.fmt)); setOpen(true); setCopyFrom(""); } };
  // review L2: an SRM BOM keeps the SRM certificate form — no paper format editor.
  if (isSrm) return <section className="bpf" data-bpf="" data-bpf-state="srm"><style>{CSS}</style><div className="bpf-head"><h4>Paper certificate format</h4><span className="bpf-pill">OFF · SRM form</span></div><div className="bpf-body"><p className="bpf-note">This BOM uses the SRM certificate form. Switch the form to Standard to use a paper format.</p></div></section>;
  return (
    <section className="bpf" data-bpf="" data-bpf-state={state}>
      <style>{CSS}</style>
      <div className="bpf-head">
        <h4>Paper certificate format</h4>
        <span className="bpf-pill" data-on={fmt ? "1" : "0"} data-bpf-pill="">{fmt ? `ON · ${pfSummary(fmt)}` : "OFF · standard certificate"}</span>
        {changed && <span className="bpf-pill" style={{ background: "rgba(180,83,9,.12)", color: "#b45309" }} data-bpf-unsaved="">Unsaved changes</span>}
      </div>
      <div className="bpf-body">
        <p className="bpf-note">
          {fmt ? "When Trial finishes, the certificate opens in this format (easy on a phone) and prints like the paper. Joined machines fill it once."
               : "Trial fills the standard certificate below. Turn on a paper format to make the certificate look like your printed sheet."}
          {state === "seed" ? ` Ready-made Khakhra format for ${PF_SEED_KEYS.join(" and ")} — edit it here.` : ""}
        </p>
        <div className="bpf-acts">
          {fmt ? (<>
            <button type="button" className="bpf-btn" data-blue="" aria-expanded={open ? "true" : "false"} onClick={() => setOpen((v) => !v)} data-bpf-edit="">{open ? "▲ Close editor" : "✎ Edit format"}</button>
            <button type="button" className="bpf-btn" onClick={() => setFull(true)} data-bpf-preview-btn="">👁 Preview</button>
            <button type="button" className="bpf-btn" onClick={() => setAskOff(true)} data-bpf-off="">Use standard certificate</button>
          </>) : (<>
            <button type="button" className="bpf-btn" data-blue="" onClick={() => { set(pfKhakhraPreset()); setOpen(true); }} data-bpf-use-khakhra="">Use Khakhra paper format</button>
            <button type="button" className="bpf-btn" onClick={() => { set(pfBlank()); setOpen(true); }} data-bpf-blank="">Start a blank format</button>
          </>)}
          <button type="button" className="bpf-btn" data-green="" disabled={busy || !dirty || noSections} onClick={onSave} data-bpf-save="">{busy ? "Saving…" : "Save paper format"}</button>
          <button type="button" className="bpf-btn" disabled={busy || !history.length} onClick={undo} data-bpf-undo="">↶ Undo</button>
          <button type="button" className="bpf-btn" disabled={busy || !changed} onClick={cancel} data-bpf-cancel="">Cancel changes</button>
        </div>
        {sources.length > 0 && (
          <div className="bpf-line" style={{ marginBottom: 12 }} data-bpf-copy="">
            <select className="bpf-in" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} aria-label="Copy the format from another BOM" data-bpf-copy-from="">
              <option value="">Copy the format from another BOM…</option>
              {sources.map((x) => <option key={x.key} value={x.key}>{x.key}{x.label ? ` · ${x.label}` : ""} ({pfSummary(x.fmt)})</option>)}
            </select>
            <button type="button" className="bpf-btn" disabled={!copyFrom || busy} onClick={copy} data-bpf-copy-btn="">Copy</button>
          </div>
        )}
        {pending && <div className="bpf-float"><AskRemove what={pending.what} onNo={() => setPending(null)} onYes={() => { const f = pending.fn; setPending(null); f(); }} /></div>}
        {noSections && <div className="bpf-msg" role="status" style={{ background: "rgba(185,28,28,.08)", color: "#b91c1c" }} data-bpf-no-sections="">Add at least one section before saving (or tap Use standard certificate).</div>}
        {askOff && <AskRemove what={`paper format of ${bomKey}`} onNo={() => setAskOff(false)} onYes={() => { setAskOff(false); setOpen(false); set({ off: true }); }} />}
        {msg && <div className="bpf-msg" role="status" style={msg.bad ? { background: "rgba(185,28,28,.08)", color: "#b91c1c" } : { background: "rgba(21,128,61,.08)", color: "#15803d" }}>{msg.text}</div>}
        {fmt && full && <FullPreview fmt={fmt} bomKey={bomKey} bomLabel={(bomDefs[bomKey] || {}).label} onClose={() => setFull(false)} />}
        {fmt && open && (
          <div className="bpf-grid" data-bpf-editor="">
            <div className="min-w-0">
              <div className="bpf-card">
                <div className="bpf-card-t">Title</div>
                <input className="bpf-in" value={fmt.title} maxLength={80} aria-label="Certificate title" onChange={(e) => set(pfSetTitle(fmt, e.target.value, null))} data-bpf-title="" />
                <input className="bpf-in" style={{ marginTop: 6 }} value={fmt.subtitle} maxLength={120} placeholder="Subtitle (optional)" aria-label="Certificate subtitle" onChange={(e) => set(pfSetTitle(fmt, null, e.target.value))} />
              </div>
              <div className="bpf-card" data-bpf-header="">
                <div className="bpf-card-t">Header fields</div>
                {fmt.header.map((h, j) => (
                  <div key={h.id} className="bpf-line" data-bpf-head={h.id}>
                    <input className="bpf-in" value={h.label} maxLength={40} aria-label="Header field name" onChange={(e) => set(pfSetHeader(fmt, h.id, { label: e.target.value }))} />
                    <select className="bpf-in" value={h.auto || ""} aria-label={`How ${h.label} is filled`} onChange={(e) => set(pfSetHeader(fmt, h.id, { auto: e.target.value || undefined }))}>
                      {PF_AUTO.map(([a, l]) => <option key={a || "typed"} value={a}>{l}</option>)}
                    </select>
                    <button type="button" className="bpf-ico" aria-label={`Move ${h.label} up`} disabled={j === 0} onClick={() => set(pfMoveHeader(fmt, h.id, -1))}>↑</button>
                    <button type="button" className="bpf-ico" aria-label={`Move ${h.label} down`} disabled={j === fmt.header.length - 1} onClick={() => set(pfMoveHeader(fmt, h.id, 1))}>↓</button>
                    <button type="button" className="bpf-ico" data-red="" aria-label={`Remove ${h.label}`} onClick={() => askRemove(`header field ${h.label || ""}`.trim(), () => set(pfRemoveHeader(fmt, h.id)))}>✕</button>
                  </div>
                ))}
                <div className="bpf-acts" style={{ marginTop: 8, marginBottom: 0 }}>
                  <button type="button" className="bpf-btn" disabled={fmt.header.length >= PF_MAX.header} onClick={() => set(pfAddHeader(fmt))} data-bpf-add-head="">+ Header field</button>
                </div>
              </div>
              {fmt.sections.map((s, i) => <SectionEditor key={s.id} s={s} i={i} n={fmt.sections.length} fmt={fmt} set={set} ask={askRemove} />)}
              <div className="bpf-acts" style={{ marginTop: 10 }}>
                <button type="button" className="bpf-btn" data-blue="" disabled={fmt.sections.length >= PF_MAX.sections} onClick={() => set(pfAddSection(fmt, "table"))} data-bpf-add-table="">+ Table section (Speed 1–3)</button>
                <button type="button" className="bpf-btn" disabled={fmt.sections.length >= PF_MAX.sections} onClick={() => set(pfAddSection(fmt, "single"))} data-bpf-add-single="">+ Single-value section</button>
              </div>
              <div className="bpf-acts">
                <button type="button" className="bpf-btn" onClick={() => setFull(true)}>👁 Preview</button>
                <button type="button" className="bpf-btn" data-green="" disabled={busy || !dirty || noSections} onClick={onSave} data-bpf-save2="">{busy ? "Saving…" : "Save paper format"}</button>
                <button type="button" className="bpf-btn" disabled={busy || !history.length} onClick={undo}>↶ Undo</button>
                <button type="button" className="bpf-btn" disabled={busy || !changed} onClick={cancel}>Cancel changes</button>
              </div>
              <div className="text-[12px] text-slate-500">Certificates already saved keep their old format.</div>
            </div>
            <aside className="bpf-prev min-w-0"><Preview fmt={fmt} bomKey={bomKey} /></aside>
          </div>
        )}
      </div>
    </section>
  );
}
