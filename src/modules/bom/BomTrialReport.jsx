// src/modules/bom/BomTrialReport.jsx — 2026-12-14 (owner 14:04 / 14:07 IST: "कस्टमाइज मैं अपने BOM से ही कर
// सकूँ ट्रायल रिपोर्ट"). Three pieces of BOM edit:
//  • BomEditTabs — a sticky tab bar (Details · Parts · Department times · Checklists · Photo · Trial
//    report · Linked machines). A tab scrolls to its section; every section stays on the page, so no
//    BOM edit feature is hidden or removed.
//  • BomTrialReportStep — the trial report builder: switch sections / fields / speeds of the Standard
//    Trial Certificate on or off, rename labels, add custom fields (text / number / tick / from–to),
//    reorder inside a section. Default = today's full form. Saved by its own "Save trial report"
//    (handleSaveBomTrialTemplate; linked BOMs share it).
//  • BomLinkedMachinesStep — pick up to 2 other BOMs trialled together with this one (M-10 <-> R-10);
//    links are symmetric and the group shares one trial report (handleSetBomTrialLinks).
// Only users with BOM edit (outward.editBOM) reach BOM edit; the database checks it again (migration 105).
import { sameId } from "../../utils/sameId.js";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { OrgStep } from "../../shared/ui/OrgLayout.jsx";
import {
  TT_CUSTOM_TYPES, TT_MAX_LINK, isDefaultTrialTemplate, normalizeTrialTemplate, defaultTrialTemplate, trialTemplateOfBom,
  ttAddCustomField, ttLinkCandidates, ttLinkGroupKeys, ttMoveField, ttRemoveCustomField, ttRenameField, ttRenameSection,
  ttRenameSpeed, ttSetFieldOn, ttSetSectionOn, ttSetSpeedOn, ttSummary,
} from "../../utils/trialTemplate.js";

const CSS = `
.bte-tabs{position:sticky;top:0;z-index:4;display:flex;gap:6px;overflow-x:auto;padding:8px 0;margin:-4px 0 0;background:var(--surface-page,#f4f6fa);scrollbar-width:none}
.bte-tabs::-webkit-scrollbar{display:none}
.bte-tabs button{flex-shrink:0;min-height:40px;padding:0 14px;border-radius:999px;border:1px solid rgba(17,24,39,.14);background:#fff;font-size:13px;font-weight:600;color:#334155;white-space:nowrap}
.bte-tabs button[aria-current="true"]{background:#2640B0;border-color:#2640B0;color:#fff}
.bte-row{display:grid;grid-template-columns:28px minmax(0,1fr) auto auto;gap:8px;align-items:center;padding:8px 10px;border-top:1px solid rgba(17,24,39,.08)}
.bte-row[data-on="0"] .bte-lbl{color:#94a3b8;text-decoration:line-through}
.bte-row input[type=checkbox],.bte-sec-head input[type=checkbox]{width:20px;height:20px;accent-color:#2640B0}
.bte-lbl{width:100%;min-height:40px;border:1px solid rgba(17,24,39,.14);border-radius:8px;padding:0 10px;font-size:13px;background:#fff;color:#0f172a}
.bte-kind{font-size:11px;font-weight:700;color:#475569;background:rgba(17,24,39,.06);border-radius:999px;padding:2px 8px;white-space:nowrap}
.bte-kind[data-custom="1"]{background:rgba(38,64,176,.10);color:#2640B0}
.bte-acts{display:flex;gap:4px}
.bte-acts button{width:40px;height:40px;border-radius:8px;border:1px solid rgba(17,24,39,.12);background:#fff;font-size:14px;color:#334155}
.bte-acts button:disabled{opacity:.35}
.bte-sec{border:1px solid rgba(17,24,39,.12);border-radius:12px;background:#fff;overflow:hidden}
.bte-sec[data-on="0"]{background:#f8fafc}
.bte-sec-head{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:10px 12px;background:rgba(17,24,39,.03)}
.bte-sec-head .bte-lbl{flex:1;min-width:180px;font-weight:700}
.bte-switch{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:#334155;min-height:40px;cursor:pointer}
.bte-add{display:grid;grid-template-columns:minmax(0,1fr) 140px 90px auto;gap:8px;padding:10px 12px;border-top:1px dashed rgba(17,24,39,.18);background:rgba(38,64,176,.03)}
.bte-add select,.bte-add input{min-height:40px;border:1px solid rgba(17,24,39,.14);border-radius:8px;padding:0 10px;font-size:13px;background:#fff;color:#0f172a}
.bte-btn{min-height:44px;padding:0 16px;border-radius:10px;font-size:13px;font-weight:700;border:1px solid rgba(17,24,39,.14);background:#fff;color:#0f172a}
.bte-btn[data-primary]{background:#15803d;border-color:#15803d;color:#fff}
.bte-btn:disabled{opacity:.5;cursor:not-allowed}
.bte-note{font-size:12px;border-radius:10px;padding:8px 12px}
.bte-speeds{display:flex;flex-wrap:wrap;gap:8px;padding:10px 12px;border-top:1px solid rgba(17,24,39,.08)}
.bte-speed{display:flex;align-items:center;gap:6px;border:1px solid rgba(17,24,39,.12);border-radius:10px;padding:4px 8px;background:#fff}
.bte-speed .bte-lbl{width:110px}
.btl-pick{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px}
.btl-pick label{display:flex;align-items:center;gap:10px;min-height:48px;padding:8px 12px;border:1px solid rgba(17,24,39,.12);border-radius:10px;background:#fff;cursor:pointer}
.btl-pick label[data-on="1"]{border-color:#2640B0;background:rgba(38,64,176,.06)}
.btl-pick input{width:20px;height:20px;accent-color:#2640B0}
@media (max-width:640px){
  .bte-row{grid-template-columns:28px minmax(0,1fr) auto}
  .bte-row .bte-acts{grid-column:2/-1;justify-content:flex-end}
  .bte-add{grid-template-columns:1fr 1fr}
  .bte-add > :first-child{grid-column:1/-1}
  .bte-lbl,.bte-add select,.bte-add input{min-height:44px;font-size:16px}
  .bte-acts button{width:44px;height:44px}
}
`;

export const BOM_EDIT_TABS = [
  ["details", "Details"], ["parts", "Parts"], ["time", "Department times"], ["checklists", "Checklists"],
  ["photo", "Photo"], ["trial", "Trial report"], ["links", "Linked machines"],
];

/** Sticky tab bar for BOM edit: tap = scroll to that section (all sections stay on the page). */
export function BomEditTabs() {
  const ref = useRef(null);
  const [active, setActive] = useState("details");
  useEffect(() => {
    const scroller = ref.current && ref.current.closest(".overflow-y-auto");
    if (!scroller) return undefined;
    const onScroll = () => {
      const top = scroller.getBoundingClientRect().top + 70;
      let cur = BOM_EDIT_TABS[0][0];
      for (const [id] of BOM_EDIT_TABS) {
        const el = scroller.querySelector(`#org-step-${id}`);
        if (el && el.getBoundingClientRect().top <= top) cur = id;
      }
      setActive(cur);
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, []);
  const go = (id) => {
    setActive(id);
    const scroller = ref.current && ref.current.closest(".overflow-y-auto");
    const el = scroller && scroller.querySelector(`#org-step-${id}`);
    if (el && scroller) scroller.scrollTo({ top: el.offsetTop - 56, behavior: "smooth" });
  };
  return (
    <nav ref={ref} className="bte-tabs" aria-label="BOM edit sections" data-bom-edit-tabs="">
      <style>{CSS}</style>
      {BOM_EDIT_TABS.map(([id, label]) => (
        <button key={id} type="button" data-bom-edit-tab={id} aria-current={active === id ? "true" : "false"} onClick={() => go(id)}>{label}</button>
      ))}
    </nav>
  );
}

// A label box that commits on blur / Enter (an empty box goes back to the standard name).
function LabelInput({ value, onCommit, label, maxLength = 80, className = "bte-lbl", style }) {
  const [v, setV] = useState(value);
  useEffect(() => { setV(value); }, [value]);
  const commit = () => { if (v !== value) onCommit(v); };
  return <input className={className} style={style} value={v} aria-label={label} maxLength={maxLength}
                onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} />;
}

const KIND_LABEL = { num: "Number", cb: "Tick", range: "From – to", date: "Date", signer: "Co-signer", note: "Note", text: "Text", number: "Number", tick: "Tick" };
const fieldKind = (f) => (f.custom ? KIND_LABEL[f.type] || f.type : KIND_LABEL[f.kind] || f.kind);

function AddField({ onAdd }) {
  const [label, setNewLabel] = useState("");
  const [type, setType] = useState("text");
  const [unit, setUnit] = useState("");
  const add = () => { if (!label.trim()) return; onAdd({ label, type, unit }); setNewLabel(""); setUnit(""); };
  return (
    <div className="bte-add" data-bte-add="">
      <input value={label} onChange={(e) => setNewLabel(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
             placeholder="New field name, e.g. Oil temperature" aria-label="New field name" maxLength={80} />
      <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Field type">
        {TT_CUSTOM_TYPES.map(([t, l]) => <option key={t} value={t}>{l}</option>)}
      </select>
      <input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="Unit" aria-label="Unit (optional)" maxLength={12} disabled={type === "tick" || type === "text"} />
      <button type="button" className="bte-btn" onClick={add} disabled={!label.trim()} data-bte-add-btn="">+ Add field</button>
    </div>
  );
}

function SectionCard({ sec, setTpl }) {
  const fixed = sameId(sec.id, "sign");
  const n = sec.fields.length;
  return (
    <section className="bte-sec" data-bte-section={sec.id} data-on={sec.on ? "1" : "0"}>
      <div className="bte-sec-head">
        {fixed ? <span className="bte-kind">Always on</span> : (
          <label className="bte-switch">
            <input type="checkbox" checked={sec.on} onChange={(e) => setTpl((t) => ttSetSectionOn(t, sec.id, e.target.checked))} data-bte-section-on={sec.id} />
            {sec.on ? "ON" : "OFF"}
          </label>
        )}
        <LabelInput value={sec.label} label="Section name" onCommit={(x) => setTpl((t) => ttRenameSection(t, sec.id, x))} />
      </div>
      {sec.on && (<>
        {fixed && <div className="bte-note" style={{ margin: "8px 12px 0", background: "rgba(17,24,39,.04)", color: "#475569" }}>Machine Set and Trial By (name + signature) is always required and cannot be switched off.</div>}
        {sec.speeds && (
          <div className="bte-speeds" data-bte-speeds="">
            {sec.speeds.map((sp) => (
              <span key={sp.id} className="bte-speed">
                <input type="checkbox" checked={sp.on} aria-label={`Show ${sp.label}`} onChange={(e) => setTpl((t) => ttSetSpeedOn(t, sp.id, e.target.checked))} data-bte-speed-on={sp.id} />
                <LabelInput value={sp.label} label="Speed name" maxLength={40} onCommit={(x) => setTpl((t) => ttRenameSpeed(t, sp.id, x))} />
              </span>
            ))}
          </div>
        )}
        {sec.fields.map((f, i) => (
          <div key={f.id} className="bte-row" data-on={f.on ? "1" : "0"} data-bte-field={`${sec.id}.${f.id}`}>
            <input type="checkbox" checked={f.on} aria-label={`Show ${f.label}`} onChange={(e) => setTpl((t) => ttSetFieldOn(t, sec.id, f.id, e.target.checked))} />
            <LabelInput value={f.label} label="Field name" onCommit={(x) => setTpl((t) => ttRenameField(t, sec.id, f.id, x))} />
            <span className="bte-kind" data-custom={f.custom ? "1" : "0"}>{f.custom ? "Custom · " : ""}{fieldKind(f)}{f.unit ? ` (${f.unit})` : ""}</span>
            <span className="bte-acts">
              <button type="button" aria-label={`Move ${f.label} up`} title="Move up" disabled={i === 0} onClick={() => setTpl((t) => ttMoveField(t, sec.id, f.id, -1))}>↑</button>
              <button type="button" aria-label={`Move ${f.label} down`} title="Move down" disabled={i === n - 1} onClick={() => setTpl((t) => ttMoveField(t, sec.id, f.id, 1))}>↓</button>
              {f.custom && <button type="button" aria-label={`Remove ${f.label}`} title="Remove custom field" onClick={() => setTpl((t) => ttRemoveCustomField(t, sec.id, f.id))} style={{ color: "#b91c1c" }}>✕</button>}
            </span>
          </div>
        ))}
        <AddField onAdd={(x) => setTpl((t) => ttAddCustomField(t, sec.id, x))} />
      </>)}
    </section>
  );
}

/** BOM edit → Trial report: the builder. */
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
  const sum = ttSummary(tpl);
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
    <div className="space-y-3" data-bom-trial-report="">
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
      <div className="flex flex-wrap items-center gap-2">
        <span className="org-step-pill" data-done={sum.isDefault ? "1" : "0"} data-bte-summary="">
          {sum.isDefault ? "Full standard form" : `Custom · ${sum.on} of ${sum.all} fields on${sum.custom ? ` · ${sum.custom} custom` : ""}`}
        </span>
        {dirty && <span className="org-step-pill" style={{ background: "rgba(180,83,9,.12)", color: "#b45309" }}>Unsaved changes</span>}
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" className="bte-btn" disabled={busy || sum.isDefault} data-bte-reset=""
                  onClick={() => setTpl(() => defaultTrialTemplate())}>Reset to full form</button>
          <button type="button" className="bte-btn" data-primary="" disabled={busy || !dirty} onClick={save} data-bte-save="">
            {busy ? "Saving…" : "Save trial report"}
          </button>
        </div>
      </div>
      <div className="text-[12px] text-slate-500">Tick what Trial must fill. Rename any label, add your own fields, and use ↑ ↓ to change the order. Certificates already saved keep the form they were filled with.</div>
      {msg && <div className="bte-note" role="status" style={msg.bad ? { background: "rgba(185,28,28,.08)", color: "#b91c1c" } : { background: "rgba(21,128,61,.08)", color: "#15803d" }}>{msg.text}</div>}
      {tpl.sections.map((sec) => <SectionCard key={sec.id} sec={sec} setTpl={setTpl} />)}
      {dirty && (
        <div className="flex justify-end">
          <button type="button" className="bte-btn" data-primary="" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save trial report"}</button>
        </div>
      )}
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
export function BomTrialSteps({ bomKey, bom, bomDefs = {}, isSrm = false, canEdit = false, onSaveTrialTemplate = null, onSetTrialLinks = null, formField = null }) {
  return (<>
    <OrgStep n={6} id="trial" title="Trial report" hint="What Trial fills on the certificate for this model: switch fields on or off, rename them, add your own.">
      <div className="space-y-3">
        {formField}
        <BomTrialReportStep bomKey={bomKey} bom={bom} bomDefs={bomDefs} isSrm={isSrm} canEdit={canEdit && !!onSaveTrialTemplate} onSave={onSaveTrialTemplate} />
      </div>
    </OrgStep>
    <OrgStep n={7} id="links" title="Linked machines" hint="Models trialled together (M-10 with R-10). Linked models share one trial report.">
      <BomLinkedMachinesStep bomKey={bomKey} bomDefs={bomDefs} canEdit={canEdit && !!onSetTrialLinks} onSave={onSetTrialLinks} />
    </OrgStep>
  </>);
}
