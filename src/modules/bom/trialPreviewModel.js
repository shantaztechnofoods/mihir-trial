// src/modules/bom/trialPreviewModel.js — what the live certificate PREVIEW in BOM edit → Trial report
// draws (owner 2026-12-14 17:47: make the trial report easy for an admin). Pure, read-only: it only
// READS a trial template (src/utils/trialTemplate.js, unchanged) and lists what Trial will see.
// Unit-tested in tests/bomEditTabs.test.mjs.
import { normalizeTrialTemplate, ttKind } from "../../utils/trialTemplate.js";
import { sameId } from "../../utils/sameId.js";

export const TT_MAIN_SIGNER = "Machine Set and Trial By";   // always on (owner rule 50)

/** { sections: [{ id, label, speeds|null, fields: [{ id, label, kind, unit, custom }], hiddenFields }], hidden: [labels] } */
export function trialPreviewModel(tpl) {
  const t = normalizeTrialTemplate(tpl);
  const sections = [];
  const hidden = [];
  for (const s of t.sections) {
    if (s.on === false) { hidden.push(s.label); continue; }
    const on = s.fields.filter((f) => f.on !== false);
    const fields = on.map((f) => ({ id: f.id, label: f.label, kind: ttKind(f), unit: f.unit || "", custom: !!f.custom }));
    if (sameId(s.id, "sign")) fields.unshift({ id: "main", label: TT_MAIN_SIGNER, kind: "signer", unit: "", custom: false, fixed: true });
    sections.push({
      id: s.id, label: s.label,
      speeds: Array.isArray(s.speeds) ? s.speeds.filter((x) => x.on !== false).map((x) => x.label) : null,
      fields, hiddenFields: s.fields.length - on.length,
    });
  }
  return { sections, hidden };
}

/** "8 of 10 fields" for one section card. */
export function trialSectionCount(sec) {
  const all = (sec && sec.fields ? sec.fields.length : 0);
  const on = (sec && sec.fields ? sec.fields.filter((f) => f.on !== false).length : 0);
  return `${on} of ${all} field${all === 1 ? "" : "s"}`;
}
