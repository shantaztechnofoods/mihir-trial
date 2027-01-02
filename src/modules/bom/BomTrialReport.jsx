// src/modules/bom/BomTrialReport.jsx — 2026-12-14 (owner 14:04 / 14:07 IST: "कस्टमाइज मैं अपने BOM से ही कर
// सकूँ ट्रायल रिपोर्ट"). Three pieces of BOM edit:
//  • BomEditTabs — the tab bar (Details · Parts · Department times · Checklists · Photo · Trial
//    report · Linked machines). Since 2026-12-14 17:47 real tabs: BomEditTabs.jsx (re-exported here).
//  • BomTrialReportStep — the trial report builder (2026-12-14 17:47: one ON/OFF switch per section,
//    tap a name to rename, fields under "Customise fields", live certificate preview beside it /
//    above it on a phone): switch sections / fields / speeds of the Standard
//    Trial Certificate on or off, rename labels, add custom fields (text / number / tick / from–to),
//    reorder inside a section. Default = today's full form. Saved by its own "Save trial report"
//    (handleSaveBomTrialTemplate; linked BOMs share it).
//    (2026-12-15 item 7: three numbered steps + ONE Save trial report button; same save())
//  • BomLinkedMachinesStep — pick up to 2 other BOMs trialled together with this one (M-10 <-> R-10);
//    links are symmetric and the group shares one trial report (handleSetBomTrialLinks).
// Only users with BOM edit (outward.editBOM) reach BOM edit; the database checks it again (migration 105).
import { sameId } from "../../utils/sameId.js";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { OrgStep } from "../../shared/ui/OrgLayout.jsx";
import { BomJoinPairStep } from "./BomJoinPairField.jsx";   // 2026-12-21: "Always joins with BOM" (migration 115)
import { trialPreviewModel, trialSectionCount } from "./trialPreviewModel.js";
import {
  TT_CUSTOM_TYPES, TT_MAX_LINK, isDefaultTrialTemplate, normalizeTrialTemplate, defaultTrialTemplate, trialTemplateOfBom,
  ttAddCustomField, ttLinkCandidates, ttLinkGroupKeys, ttMoveField, ttRemoveCustomField, ttRenameField, ttRenameSection,
  ttRenameSpeed, ttSetFieldOn, ttSetSectionOn, ttSetSpeedOn, ttSummary,
} from "../../utils/trialTemplate.js";

// CSS notes (2027-01-02: kept here as JS comments so they are no longer shipped inside the CSS string; rules unchanged):
//   Phone (2026-12-16, follow-up to item 7): the Reset / Save bar moves under the sections, so it is the
//   last thing after the work (step 3). Polish 2 (2026-12-16, review item 9): it is NOT sticky any more —
//   a second sticky save bar sat on top of the drawer's sticky Save BOM footer and the two covered step 2.
//   The drawer's Save BOM footer (.org-edit-footer) is now the ONE sticky bar on a phone. Same buttons,
//   same save. Laptop (>767px) is unchanged: the bar stays above the sections.
//   2026-12-17 (owner 14:04, MT layout batch 3 item 5): on a phone too, "Save trial report" sits inline right
//   after step 3 ("Preview … then tap Save trial report"), not after every section; still NOT sticky — the
//   drawer's Save BOM footer stays the ONE sticky bar.
//   Polish 2: at 390px "Reset to full form" wrapped onto two lines in its half; one full-width row each.
const CSS = `
.bte-row{display:grid;grid-template-columns:28px minmax(0,1fr) auto auto;gap:8px;align-items:center;padding:8px 12px;border-top:1px solid rgba(17,24,39,.08)}
.bte-row[data-on="0"] .bte-tap-text{color:#94a3b8;text-decoration:line-through}
.bte-row input[type=checkbox],.bte-speed input[type=checkbox]{width:20px;height:20px;accent-color:#2640B0}
.bte-lbl{width:100%;min-height:40px;border:1px solid rgba(38,64,176,.5);border-radius:8px;padding:0 10px;font-size:13px;background:#fff;color:#0f172a;box-shadow:0 0 0 3px rgba(38,64,176,.12);outline:none}
.bte-tap{display:inline-flex;align-items:center;gap:6px;min-height:40px;max-width:100%;padding:0 8px;margin-left:-8px;border-radius:8px;background:transparent;border:1px dashed transparent;text-align:left;color:#0f172a;font-size:13px;cursor:text}
.bte-tap:hover,.bte-tap:focus-visible{border-color:rgba(38,64,176,.35);background:rgba(38,64,176,.04);outline:none}
.bte-tap-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bte-tap-pen{flex-shrink:0;font-size:12px;color:#94a3b8}
.bte-tap:hover .bte-tap-pen{color:#2640B0}
.bte-kind{font-size:11px;font-weight:700;color:#475569;background:rgba(17,24,39,.06);border-radius:999px;padding:2px 8px;white-space:nowrap}
.bte-kind[data-custom="1"]{background:rgba(38,64,176,.10);color:#2640B0}
.bte-acts{display:flex;gap:4px}
.bte-acts button{width:40px;height:40px;border-radius:8px;border:1px solid rgba(17,24,39,.12);background:#fff;font-size:14px;color:#334155}
.bte-acts button:disabled{opacity:.35}
.bte-sec{border:1px solid rgba(17,24,39,.12);border-radius:12px;background:#fff;overflow:hidden}
.bte-sec[data-on="0"]{background:#f8fafc}
.bte-sec[data-on="0"] .bte-sec-name .bte-tap-text{color:#64748b}
.bte-sec-head{display:flex;align-items:center;gap:12px;padding:10px 12px;min-height:60px}
.bte-sec-name{flex:1;min-width:0;display:flex;flex-direction:column}
.bte-sec-name .bte-tap{font-size:15px;font-weight:700}
.bte-sec-sub{font-size:12px;color:#64748b;padding-left:0}
.bte-switch{position:relative;display:inline-flex;align-items:center;gap:8px;min-height:44px;cursor:pointer;flex-shrink:0;font-size:12px;font-weight:800;color:#334155}
.bte-switch input{position:absolute;opacity:0;width:52px;height:30px;margin:0;cursor:pointer}
.bte-switch-track{width:52px;height:30px;border-radius:999px;background:#cbd5e1;position:relative;flex-shrink:0;transition:background-color .15s ease}
.bte-switch-track::after{content:"";position:absolute;top:3px;left:3px;width:24px;height:24px;border-radius:999px;background:#fff;box-shadow:0 1px 2px rgba(17,24,39,.3);transition:transform .15s ease}
.bte-switch input:checked + .bte-switch-track{background:#15803d}
.bte-switch input:checked + .bte-switch-track::after{transform:translateX(22px)}
.bte-switch input:focus-visible + .bte-switch-track{outline:2px solid #2640B0;outline-offset:2px}
.bte-switch-word{min-width:26px}
.bte-sec-tools{display:flex;flex-wrap:wrap;gap:8px;padding:0 12px 12px}
.bte-more{min-height:44px;padding:0 14px;border-radius:10px;border:1px solid rgba(17,24,39,.14);background:#fff;font-size:13px;font-weight:700;color:#1D3187;display:inline-flex;align-items:center;gap:6px}
.bte-more[aria-expanded="true"]{background:rgba(38,64,176,.08);border-color:rgba(38,64,176,.35)}
.bte-fields{border-top:1px solid rgba(17,24,39,.08);background:#fcfdff}
.bte-add{display:grid;grid-template-columns:minmax(0,1fr) 140px 90px auto auto;gap:8px;padding:12px;margin:0 12px 12px;border:1px solid rgba(38,64,176,.25);border-radius:10px;background:rgba(38,64,176,.04)}
.bte-add select,.bte-add input{min-height:44px;border:1px solid rgba(17,24,39,.14);border-radius:8px;padding:0 10px;font-size:13px;background:#fff;color:#0f172a}
.bte-btn{min-height:44px;padding:0 16px;border-radius:10px;font-size:13px;font-weight:700;border:1px solid rgba(17,24,39,.14);background:#fff;color:#0f172a}
.bte-btn[data-primary]{background:#15803d;border-color:#15803d;color:#fff}
.bte-btn[data-blue]{background:#2640B0;border-color:#2640B0;color:#fff}
.bte-btn:disabled{opacity:.5;cursor:not-allowed}
.bte-note{font-size:12px;border-radius:10px;padding:8px 12px}
.bte-speeds{display:flex;flex-wrap:wrap;gap:8px;padding:10px 12px}
.bte-speeds-title{width:100%;font-size:11px;font-weight:800;color:#475569;text-transform:uppercase;letter-spacing:.04em}
.bte-speed{display:flex;align-items:center;gap:6px;border:1px solid rgba(17,24,39,.12);border-radius:10px;padding:2px 4px 2px 8px;background:#fff}
.btr{container-type:inline-size}
.btr-grid{display:grid;grid-template-columns:1fr;gap:16px;align-items:start}
.btr-preview{order:-1}
@container (min-width:860px){.btr-grid{grid-template-columns:minmax(0,1fr) minmax(300px,400px)}.btr-preview{order:0;position:sticky;top:64px}}
.btp{border:1px solid rgba(17,24,39,.14);border-radius:12px;background:#fff;box-shadow:0 1px 2px rgba(17,24,39,.06);overflow:hidden}
.btp-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;background:#0f172a;color:#fff;font-size:12px;font-weight:700}
.btp-live{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:700;color:#86efac}
.btp-live::before{content:"";width:7px;height:7px;border-radius:999px;background:#22c55e}
.btp-body{padding:12px;max-height:min(70vh,720px);overflow:auto;font-size:11px;color:#0f172a}
.btp-title{text-align:center;font-size:14px;font-weight:800;letter-spacing:.02em}
.btp-subt{text-align:center;font-size:11px;color:#64748b;margin-bottom:8px}
.btp-sec{margin-top:10px;border:1px solid rgba(17,24,39,.18);border-radius:6px;overflow:hidden}
.btp-sec-h{padding:4px 8px;background:rgba(17,24,39,.06);font-weight:800;font-size:11px}
.btp-row{display:grid;grid-template-columns:minmax(0,1.3fr) repeat(var(--cols,1),minmax(0,1fr));border-top:1px solid rgba(17,24,39,.10)}
.btp-row > *{padding:4px 8px;min-height:22px;border-left:1px solid rgba(17,24,39,.10);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.btp-row > :first-child{border-left:0}
.btp-row[data-head]{background:rgba(17,24,39,.03);font-weight:700;color:#475569}
.btp-row[data-custom="1"] > :first-child{color:#1D3187;font-weight:700}
.btp-box{color:#cbd5e1}
.btp-sign{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px;padding:8px}
.btp-sign > div{border-top:1px solid #0f172a;padding-top:3px;margin-top:22px;font-weight:700;font-size:10px}
.btp-empty{padding:6px 8px;color:#94a3b8;font-style:italic}
.btp-off{margin-top:10px;font-size:11px;color:#64748b}
.btl-pick{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px}
.btl-pick label{display:flex;align-items:center;gap:10px;min-height:48px;padding:8px 12px;border:1px solid rgba(17,24,39,.12);border-radius:10px;background:#fff;cursor:pointer}
.btl-pick label[data-on="1"]{border-color:#2640B0;background:rgba(38,64,176,.06)}
.btl-pick input{width:20px;height:20px;accent-color:#2640B0}
@media (max-width:640px){
  .bte-row{grid-template-columns:28px minmax(0,1fr) auto}
  .bte-row .bte-acts{grid-column:2/-1;justify-content:flex-end}
  .bte-add{grid-template-columns:1fr 1fr;margin:0 8px 12px}
  .bte-add > :first-child{grid-column:1/-1}
  .bte-tap,.bte-lbl,.bte-add select,.bte-add input{min-height:44px;font-size:16px}
  .bte-sec-name .bte-tap{font-size:16px}
  .bte-acts button{width:44px;height:44px}
  .btp-body{max-height:300px}
}
.bts-steps{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:1fr;gap:8px}
@container (min-width:640px){.bts-steps{grid-template-columns:repeat(3,minmax(0,1fr))}}
.bts-step{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border:1px solid rgba(17,24,39,.10);border-radius:12px;background:#fff}
.bts-n{flex-shrink:0;width:26px;height:26px;border-radius:999px;background:#2640B0;color:#fff;font-size:13px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;font-variant-numeric:tabular-nums}
.bts-t{display:block;font-size:13px;font-weight:800;color:#0f172a;line-height:1.3}
.bts-d{display:block;font-size:12px;color:#475569;line-height:1.35;margin-top:2px}
.bts-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.bts-acts{margin-left:auto;display:flex;flex-wrap:wrap;gap:8px}
.bts-save{min-width:180px}
.bts-save[data-idle="1"]{background:#86c29b;border-color:#86c29b}
.bts-msg{flex-basis:100%}
@media (max-width:767.98px){
  .btr{display:flex;flex-direction:column}
  .bts-bar{padding:8px 0}
}
@media (max-width:640px){
  .bts-acts{margin-left:0;width:100%;display:grid;grid-template-columns:1fr 1.4fr}
  .bts-acts .bte-btn{min-height:48px;font-size:15px;min-width:0}
}
@media (max-width:430px){
  .bts-acts{grid-template-columns:1fr}
}
@media (prefers-reduced-motion:reduce){.bte-switch-track,.bte-switch-track::after{transition:none}}
`;

// 2026-12-15 (owner item 7): the three steps shown above the builder (short English help).
const TRIAL_STEPS = [
  ["Choose which checks show", "Switch a part on or off. Tap a name to rename it."],
  ["Add a field", "Tap + Add field on a part, type the name, tap Add."],
  ["Preview", "Check the certificate preview, then tap Save trial report."],
];

// The tab bar lives in BomEditTabs.jsx since 2026-12-14 17:47 (real tabs); re-exported here so
// existing imports keep working.
export { BOM_EDIT_TABS, BomEditTabs, BomTabError } from "./BomEditTabs.jsx";

// A label shown as plain text; tap it to rename (Enter / leaving the box saves, Escape cancels;
// an empty box goes back to the standard name).
function TapLabel({ value, onCommit, label, maxLength = 80 }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(value);
  const btn = useRef(null);
  useEffect(() => { if (!edit) setV(value); }, [value, edit]);
  const close = (save) => { if (save && v !== value) onCommit(v); setEdit(false); setTimeout(() => btn.current && btn.current.focus(), 0); };
  if (edit) {
    return <input className="bte-lbl" value={v} aria-label={label} maxLength={maxLength} autoFocus
                  onChange={(e) => setV(e.target.value)} onBlur={() => close(true)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); close(true); } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setV(value); close(false); } }} />;
  }
  return (
    <button ref={btn} type="button" className="bte-tap" aria-label={`${label}: ${value}. Tap to rename`} title="Tap to rename" onClick={() => setEdit(true)} data-bte-rename="">
      <span className="bte-tap-text">{value}</span><span className="bte-tap-pen" aria-hidden="true">✎</span>
    </button>
  );
}

const KIND_LABEL = { num: "Number", cb: "Tick", range: "From – to", date: "Date", signer: "Co-signer", note: "Note", text: "Text", number: "Number", tick: "Tick" };
const fieldKind = (f) => (f.custom ? KIND_LABEL[f.type] || f.type : KIND_LABEL[f.kind] || f.kind);

// "+ Add field" is one button; the tiny form opens under it.
function AddField({ onAdd, sectionLabel }) {
  const [open, setOpen] = useState(false);
  const [label, setNewLabel] = useState("");
  const [type, setType] = useState("text");
  const [unit, setUnit] = useState("");
  const add = () => { if (!label.trim()) return; onAdd({ label, type, unit }); setNewLabel(""); setUnit(""); setOpen(false); };
  if (!open) return <button type="button" className="bte-more" onClick={() => setOpen(true)} data-bte-add-open="">+ Add field</button>;
  return (
    <div className="bte-add" data-bte-add="" role="group" aria-label={`Add a field to ${sectionLabel}`} style={{ flexBasis: "100%", margin: 0 }}>
      <input value={label} autoFocus onChange={(e) => setNewLabel(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); } }}
             placeholder="e.g. Oil temperature" aria-label="New field name" maxLength={80} />
      <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Field type">
        {TT_CUSTOM_TYPES.map(([t, l]) => <option key={t} value={t}>{l}</option>)}
      </select>
      <input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="Unit" aria-label="Unit (optional)" maxLength={12} disabled={type === "tick" || type === "text"} />
      <button type="button" className="bte-btn" data-blue="" onClick={add} disabled={!label.trim()} data-bte-add-btn="">Add</button>
      <button type="button" className="bte-btn" onClick={() => setOpen(false)}>Cancel</button>
    </div>
  );
}

function SectionCard({ sec, setTpl }) {
  const fixed = sameId(sec.id, "sign");
  const [open, setOpen] = useState(false);
  const n = sec.fields.length;
  const panelId = `bte-fields-${sec.id}`;
  return (
    <section className="bte-sec" data-bte-section={sec.id} data-on={sec.on ? "1" : "0"}>
      <div className="bte-sec-head">
        {fixed ? <span className="bte-kind" title="Sign-off is always on the certificate">Always on</span> : (
          <label className="bte-switch">
            <input type="checkbox" role="switch" checked={sec.on} aria-checked={sec.on ? "true" : "false"} aria-label={`Show ${sec.label} on the certificate`}
                   onChange={(e) => setTpl((t) => ttSetSectionOn(t, sec.id, e.target.checked))} data-bte-section-on={sec.id} />
            <span className="bte-switch-track" aria-hidden="true" />
            <span className="bte-switch-word" aria-hidden="true">{sec.on ? "ON" : "OFF"}</span>
          </label>
        )}
        <div className="bte-sec-name">
          <TapLabel value={sec.label} label="Section name" onCommit={(x) => setTpl((t) => ttRenameSection(t, sec.id, x))} />
          <span className="bte-sec-sub">{sec.on ? `${trialSectionCount(sec)} shown${sec.speeds ? ` · ${sec.speeds.filter((s) => s.on).length} speeds` : ""}` : "Hidden from the certificate"}</span>
        </div>
      </div>
      {sec.on && (<>
        {fixed && <div className="bte-note" style={{ margin: "0 12px 10px", background: "rgba(17,24,39,.04)", color: "#475569" }}>Machine Set and Trial By (name + signature) is always required and cannot be switched off.</div>}
        <div className="bte-sec-tools">
          <button type="button" className="bte-more" aria-expanded={open ? "true" : "false"} aria-controls={panelId} onClick={() => setOpen((v) => !v)} data-bte-customise={sec.id}>
            {open ? "▲" : "▼"} Customise fields
          </button>
          <AddField sectionLabel={sec.label} onAdd={(x) => { setTpl((t) => ttAddCustomField(t, sec.id, x)); setOpen(true); }} />
        </div>
        {open && (
          <div className="bte-fields" id={panelId}>
            {sec.speeds && (
              <div className="bte-speeds" data-bte-speeds="">
                <span className="bte-speeds-title">Speeds</span>
                {sec.speeds.map((sp) => (
                  <span key={sp.id} className="bte-speed">
                    <input type="checkbox" checked={sp.on} aria-label={`Show ${sp.label}`} onChange={(e) => setTpl((t) => ttSetSpeedOn(t, sp.id, e.target.checked))} data-bte-speed-on={sp.id} />
                    <TapLabel value={sp.label} label="Speed name" maxLength={40} onCommit={(x) => setTpl((t) => ttRenameSpeed(t, sp.id, x))} />
                  </span>
                ))}
              </div>
            )}
            {sec.fields.map((f, i) => (
              <div key={f.id} className="bte-row" data-on={f.on ? "1" : "0"} data-bte-field={`${sec.id}.${f.id}`}>
                <input type="checkbox" checked={f.on} aria-label={`Show ${f.label}`} onChange={(e) => setTpl((t) => ttSetFieldOn(t, sec.id, f.id, e.target.checked))} />
                <TapLabel value={f.label} label="Field name" onCommit={(x) => setTpl((t) => ttRenameField(t, sec.id, f.id, x))} />
                <span className="bte-kind" data-custom={f.custom ? "1" : "0"}>{f.custom ? "Custom · " : ""}{fieldKind(f)}{f.unit ? ` (${f.unit})` : ""}</span>
                <span className="bte-acts">
                  <button type="button" aria-label={`Move ${f.label} up`} title="Move up" disabled={i === 0} onClick={() => setTpl((t) => ttMoveField(t, sec.id, f.id, -1))}>↑</button>
                  <button type="button" aria-label={`Move ${f.label} down`} title="Move down" disabled={i === n - 1} onClick={() => setTpl((t) => ttMoveField(t, sec.id, f.id, 1))}>↓</button>
                  {f.custom && <button type="button" aria-label={`Remove ${f.label}`} title="Remove custom field" onClick={() => setTpl((t) => ttRemoveCustomField(t, sec.id, f.id))} style={{ color: "#b91c1c" }}>✕</button>}
                </span>
              </div>
            ))}
          </div>
        )}
      </>)}
    </section>
  );
}

const BOX = { num: "____", text: "________", date: "__ / __ / ____", cb: "☐ OK", range: "__ to __", note: "________________" };
/** Live preview of the certificate Trial will fill (read-only picture of the template). */
export function TrialCertPreview({ tpl, bomKey = "" }) {
  const m = trialPreviewModel(tpl);
  return (
    <div className="btp" data-bte-preview="" aria-label="Certificate preview">
      <div className="btp-bar"><span>Certificate preview</span><span className="btp-live">Live</span></div>
      <div className="btp-body">
        <div className="btp-title">TRIAL CERTIFICATE</div>
        <div className="btp-subt">{bomKey ? `${bomKey} · ` : ""}what Trial will fill</div>
        {m.sections.map((s) => {
          const signers = s.fields.filter((f) => f.kind === "signer");
          const rows = s.fields.filter((f) => f.kind !== "signer");
          const cols = s.speeds ? Math.max(1, s.speeds.length) : 1;
          return (
            <div key={s.id} className="btp-sec" data-btp-section={s.id}>
              <div className="btp-sec-h">{s.label}</div>
              {s.speeds && s.speeds.length > 0 && rows.length > 0 && (
                <div className="btp-row" data-head="" style={{ "--cols": cols }}><span>Parameter</span>{s.speeds.map((x, i) => <span key={i}>{x}</span>)}</div>
              )}
              {rows.map((f) => (
                <div key={f.id} className="btp-row" data-custom={f.custom ? "1" : "0"} style={{ "--cols": cols }} data-btp-field={`${s.id}.${f.id}`}>
                  <span title={f.label}>{f.label}{f.unit ? ` (${f.unit})` : ""}</span>
                  {Array.from({ length: cols }, (_, i) => <span key={i} className="btp-box">{BOX[f.kind] || "____"}</span>)}
                </div>
              ))}
              {signers.length > 0 && <div className="btp-sign">{signers.map((f) => <div key={f.id}>{f.label}</div>)}</div>}
              {!rows.length && !signers.length && <div className="btp-empty">No field is on in this section.</div>}
              {s.speeds && s.speeds.length === 0 && rows.length > 0 && <div className="btp-empty">No speed is on.</div>}
            </div>
          );
        })}
        {m.hidden.length > 0 && <div className="btp-off" data-btp-hidden="">Hidden: {m.hidden.join(" · ")}</div>}
      </div>
    </div>
  );
}

/** BOM edit → Trial report: the builder (switches per section, fields under "Customise fields") + live preview. */
export function BomTrialReportStep({ bomKey, bom, bomDefs = {}, isSrm = false, canEdit = false, onSave = null }) {
  const stored = bom && bom.trialTemplate;
  const [tpl, setTplRaw] = useState(() => trialTemplateOfBom(bom));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const tplRef = useRef(tpl);   // the latest template, also when Save is tapped right after a label edit (blur commits first)
  const setTpl = (fn) => { const next = normalizeTrialTemplate(fn(tplRef.current)); tplRef.current = next; setDirty(true); setMsg(null); setTplRaw(next); };
  // A save from another BOM of the link group (or another device) refreshes the builder when not editing.
  const storedKey = JSON.stringify(stored || null);
  useEffect(() => { if (!dirty) { tplRef.current = trialTemplateOfBom(bom); setTplRaw(tplRef.current); } }, [storedKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  const group = ttLinkGroupKeys(bomDefs, bomKey).filter((k) => k !== bomKey);
  const sum = ttSummary({ ...tpl, paper: 0 });   // 2027-01-02: the Standard-form pill ignores the paper format (tpl.paper)
  // 2027-01-02 (owner 11:32 / 11:41) — the paper certificate format editor (BomPaperFormat.jsx), loaded on demand; it edits
  // tpl.paper through setTpl and is saved by the same save() below (one trial template per BOM / link group).
  const [PF, setPF] = useState(null);
  useEffect(() => { import("./BomPaperFormat.jsx").then(setPF, () => {}); }, []);
  const save = async () => {
    if (!onSave || busy) return;
    setBusy(true);
    try {
      const cur = tplRef.current;
      const r = await onSave(bomKey, isDefaultTrialTemplate(cur) ? null : cur);
      if (r && r.success === false) { setMsg({ bad: true, text: `Trial report not saved. ${r.error || "Please try again."}` }); return; }
      setDirty(false);
      setMsg({ bad: false, text: group.length ? `Trial report saved for ${[bomKey, ...group].join(" + ")}.` : "Trial report saved." });
    } finally { setBusy(false); }
  };
  if (!canEdit) return <div className="bte-note" style={{ background: "rgba(17,24,39,.04)" }}>Only an admin with BOM edit permission can change the trial report.</div>;
  return (
    <div className="btr space-y-3" data-bom-trial-report="">
      <style>{CSS}</style>
      {isSrm && (
        <div className="bte-note" style={{ background: "rgba(180,83,9,.08)", color: "#92400e", border: "1px solid rgba(180,83,9,.25)" }}>
          This BOM uses the SRM certificate form (above). The trial report builder below applies to the Standard form; switch the form to Standard to use it.
        </div>
      )}
      {group.length > 0 && (
        <div className="bte-note" data-bte-shared="" style={{ background: "rgba(38,64,176,.07)", color: "#1e3a8a", border: "1px solid rgba(38,64,176,.25)" }}>
          🔗 Shared with {group.join(" + ")} — this is ONE trial report for the linked machines. A change here changes it for {group.join(" and ")} too.
        </div>
      )}
      {/* 2026-12-15 (owner item 7, 23:20): three short steps + ONE "Save trial report" (was a long
          paragraph and two Save buttons that both called the same save()). Same save, same template. */}
      <ol className="bts-steps" data-bte-steps="" aria-label="How to set up the trial report">
        {TRIAL_STEPS.map(([title, text], i) => (
          <li key={title} className="bts-step" data-bte-step={i + 1}>
            <span className="bts-n" aria-hidden="true">{i + 1}</span>
            <span className="min-w-0"><b className="bts-t">{title}</b><span className="bts-d">{text}</span></span>
          </li>
        ))}
      </ol>
      <div className="bts-bar" data-bte-savebar="">
        <span className="org-step-pill" data-done={sum.isDefault ? "1" : "0"} data-bte-summary="">
          {sum.isDefault ? "Full standard form" : `Custom · ${sum.on} of ${sum.all} fields on${sum.custom ? ` · ${sum.custom} custom` : ""}`}
        </span>
        {dirty && <span className="org-step-pill" style={{ background: "rgba(180,83,9,.12)", color: "#b45309" }}>Unsaved changes</span>}
        <div className="bts-acts">
          <button type="button" className="bte-btn" disabled={busy || sum.isDefault} data-bte-reset=""
                  onClick={() => setTpl((t) => ({ ...defaultTrialTemplate(), paper: t.paper }))}>Reset to full form</button>
          <button type="button" className="bte-btn bts-save" data-primary="" data-idle={!dirty ? "1" : undefined} disabled={busy}
                  onClick={() => (dirty ? save() : setMsg({ bad: false, text: "No changes to save yet. Switch a part on or off, or add a field." }))} data-bte-save="">
            {busy ? "Saving…" : "Save trial report"}
          </button>
        </div>
        {msg && <div className="bte-note bts-msg" role="status" style={msg.bad ? { background: "rgba(185,28,28,.08)", color: "#b91c1c" } : { background: "rgba(21,128,61,.08)", color: "#15803d" }}>{msg.text}</div>}
      </div>
      {PF && <PF.BomPaperFormat p={{ bomKey, tpl, stored, bomDefs, setTpl, save, busy, dirty, msg, isSrm }} />}
      <div className="btr-grid">
        <div className="space-y-3 min-w-0" data-bte-builder="">
          {tpl.sections.map((sec) => <SectionCard key={sec.id} sec={sec} setTpl={setTpl} />)}
          <div className="text-[12px] text-slate-500">Certificates already saved keep their old form.</div>
        </div>
        <aside className="btr-preview min-w-0"><TrialCertPreview tpl={tpl} bomKey={bomKey} /></aside>
      </div>
    </div>
  );
}

/** BOM edit → Linked machines. */
export function BomLinkedMachinesStep({ bomKey, bomDefs = {}, canEdit = false, onSave = null }) {
  const current = useMemo(() => ttLinkGroupKeys(bomDefs, bomKey).filter((k) => k !== bomKey), [bomDefs, bomKey]);
  const [picked, setPicked] = useState(current);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const curKey = current.join("|");
  useEffect(() => { setPicked(current); }, [curKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  const cands = ttLinkCandidates(bomDefs, bomKey);
  const shown = cands.filter((k) => !q.trim() || `${k} ${(bomDefs[k] && bomDefs[k].label) || ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  const full = picked.length >= TT_MAX_LINK - 1;
  const changed = picked.slice().sort().join("|") !== current.slice().sort().join("|");
  const toggle = (k) => { setMsg(null); setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : p.length >= TT_MAX_LINK - 1 ? p : [...p, k])); };
  const save = async () => {
    if (!onSave || busy) return;
    setBusy(true);
    try {
      const r = await onSave(bomKey, picked);
      if (r && r.success === false) { setMsg({ bad: true, text: `Links not saved. ${r.error || "Please try again."}` }); return; }
      setMsg({ bad: false, text: picked.length ? `Linked: ${[bomKey, ...picked].join(" + ")}. They now share one trial report.` : `${bomKey} is no longer linked.` });
    } finally { setBusy(false); }
  };
  if (!canEdit) return <div className="bte-note" style={{ background: "rgba(17,24,39,.04)" }}>Only an admin with BOM edit permission can link BOMs.</div>;
  return (
    <div className="space-y-3" data-bom-linked="">
      <style>{CSS}</style>
      <div className="text-[12px] text-slate-600">
        Pick the machine models that are trialled together with <b>{bomKey}</b> (for example M-10 with R-10). Up to {TT_MAX_LINK} models in one link.
        Links show on both BOMs, they share ONE trial report, and when their machines are joined in Trial one certificate covers all serials.
      </div>
      <div className="flex flex-wrap items-center gap-2" data-btl-current="">
        <span className="text-[12px] font-bold text-slate-700">Linked now:</span>
        {current.length ? current.map((k) => <span key={k} className="org-step-pill" data-done="1">🔗 {k}</span>) : <span className="org-step-pill">Not linked</span>}
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search BOM key or model…" aria-label="Search BOMs"
             className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 outline-none modal-input" />
      <div className="btl-pick" data-btl-pick="">
        {shown.map((k) => {
          const on = picked.includes(k);
          const other = bomDefs[k] && bomDefs[k].trialLinkGroup && !current.includes(k) ? ttLinkGroupKeys(bomDefs, k).filter((x) => x !== k) : [];
          return (
            <label key={k} data-on={on ? "1" : "0"} data-btl-bom={k}>
              <input type="checkbox" checked={on} disabled={!on && full} onChange={() => toggle(k)} />
              <span className="min-w-0">
                <span className="block text-[13px] font-bold text-slate-900">{k}</span>
                <span className="block text-[11px] text-slate-500 truncate">{(bomDefs[k] && bomDefs[k].label) || ""}{other.length ? ` · now linked with ${other.join(", ")}` : ""}</span>
              </span>
            </label>
          );
        })}
        {shown.length === 0 && <div className="text-[12px] text-slate-500">No other BOM matches.</div>}
      </div>
      {full && <div className="text-[11px] text-slate-500">Maximum reached: {TT_MAX_LINK} models in one link.</div>}
      {changed && picked.length > 0 && (
        <div className="bte-note" style={{ background: "rgba(180,83,9,.08)", color: "#92400e" }}>
          On save, {picked.join(" and ")} will use {bomKey}'s trial report (their own trial report is replaced).
        </div>
      )}
      {msg && <div className="bte-note" role="status" style={msg.bad ? { background: "rgba(185,28,28,.08)", color: "#b91c1c" } : { background: "rgba(21,128,61,.08)", color: "#15803d" }}>{msg.text}</div>}
      <div className="flex justify-end">
        <button type="button" className="bte-btn" data-primary="" disabled={busy || !changed} onClick={save} data-btl-save="">{busy ? "Saving…" : "Save links"}</button>
      </div>
    </div>
  );
}

/** BOM edit steps 6 + 7 (kept out of BOMDrawer.jsx, which is at its size cap). `formField` = the
 *  Standard / SRM certificate form dropdown (moved here from Details; still saved with Save BOM). */
export function BomTrialSteps({ bomKey, bom, bomDefs = {}, isSrm = false, canEdit = false, onSaveTrialTemplate = null, onSetTrialLinks = null, formField = null, onSetJoinPair = null }) {   // 2026-12-21: + onSetJoinPair (migration 115)
  return (<>
    <OrgStep n={6} id="trial" title="Trial report" hint="What Trial fills on the certificate for this model: switch fields on or off, rename them, add your own.">
      <div className="space-y-3">
        {formField}
        <BomTrialReportStep bomKey={bomKey} bom={bom} bomDefs={bomDefs} isSrm={isSrm} canEdit={canEdit && !!onSaveTrialTemplate} onSave={onSaveTrialTemplate} />
      </div>
    </OrgStep>
    <OrgStep n={7} id="links" title="Linked machines" hint="Models trialled together (M-10 with R-10). Linked models share one trial report.">
      <BomLinkedMachinesStep bomKey={bomKey} bomDefs={bomDefs} canEdit={canEdit && !!onSetTrialLinks} onSave={onSetTrialLinks} />
      {onSetJoinPair && <BomJoinPairStep bomKey={bomKey} bomDefs={bomDefs} canEdit={canEdit} onSave={onSetJoinPair} />}{/* 2026-12-21 (owner 12-18 19:08): "Always joins with BOM" */}
    </OrgStep>
  </>);
}
