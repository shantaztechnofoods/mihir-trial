// src/modules/settings/settingsUi.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React from "react";
import { Glyph } from "../../shared/components/LeadIcon.jsx";

// ─── SETTINGS PAGE ────────────────────────────────────────────────────────────

// Settings UI primitives — MODULE SCOPE (stable identity). Defining these inside
// SettingsPage caused inputs to lose focus on every keystroke (remount on re-render).
// fix/settings-form-labels (2026-12-15): pass `htmlFor` (the id of the one field the
// label names) and the text becomes a real <label>, so screen readers announce the
// field's name and a tap on the label focuses the field. Without it: same look, as before.
export const SLabel = ({ text, hint, htmlFor }) => (
  <div className="mb-1.5">
    {htmlFor
      ? <label htmlFor={htmlFor} className="block text-[12px] font-semibold text-slate-500">{text}</label>
      : <div className="text-[12px] font-semibold text-slate-500">{text}</div>}
    {hint && <div className="text-[10px] text-slate-600 mt-0.5">{hint}</div>}
  </div>
);

export const Toggle = ({ checked, onChange, label, desc }) => (
  <div className="st-toggle flex items-center justify-between py-3.5 border-b border-slate-200 last:border-0">
    <div>
      <div className="text-[13px] font-semibold text-slate-900">{label}</div>
      {desc && <div className="text-[11px] text-slate-500 mt-0.5">{desc}</div>}
    </div>
    {/* fix/settings-form-labels: the switch had no name and no on/off state for screen readers. */}
    <button type="button" role="switch" aria-checked={!!checked} aria-label={typeof label === "string" ? label : undefined}
            onClick={() => onChange(!checked)}
            className="st-switch relative flex-shrink-0 w-11 h-6 rounded-full">
      <div className="st-knob absolute top-0.5 h-5 w-5 rounded-full" />
    </button>
  </div>
);

export const Section = ({ icon, title, children }) => (
  <div className="st-section bg-white border border-slate-200 rounded-2xl overflow-hidden">
    <div className="st-section-head flex items-center gap-3 px-6 py-4 border-b border-slate-200">
      <span className="st-section-ico text-base"><Glyph e={icon} size={17} /></span>
      <span className="st-section-title text-[14px] font-bold text-slate-900">{title}</span>
    </div>
    <div className="st-section-body px-6 py-5">{children}</div>
  </div>
);
