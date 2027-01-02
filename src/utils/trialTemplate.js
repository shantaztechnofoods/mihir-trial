// SHANTAZ ERP — Trial report template per BOM (owner 2026-12-14 14:04 / 14:07 IST:
// "कस्टमाइज मैं अपने BOM से ही कर सकूँ ट्रायल रिपोर्ट"). Pure helpers, unit-tested in
// tests/bomTrialTemplate105.test.mjs.
//
// A template says which sections and fields of the Standard Trial Certificate are shown, with
// which label, in which order, plus the admin's own custom fields. It is stored on the BOM
// (bom_definitions.trial_template jsonb, migration 105; null = today's full form). BOMs linked
// for Trial (bom_definitions.trial_link_group, e.g. M-10 <-> R-10, up to 3) share ONE template:
// a save writes the same template to every BOM of the link group in one statement.
//
// The certificate keeps TODAY's keys for standard fields (khakhraMode.speed1.mainFrq,
// checkPoints.dbLevel, electricalLoad.rPhase, ...), so old certificates and reports still work.
// Custom fields go to cert.custom[sectionId][fieldId] (Khakhra: [fieldId][speedId]); a range is
// { from, to }. A certificate filled from a non-default template carries cert.templateSnapshot,
// and the sheet / print / reports render from that snapshot. No snapshot = today's full form.
// The SRM form (BOM setting "SRM") is not template-driven.

import { sameId } from "./sameId.js";
export const TT_VERSION = 1;
export const TT_MAX_LINK = 3;                 // at most 3 BOMs in one Trial link group
export const TT_CUSTOM_TYPES = [["text", "Text"], ["number", "Number"], ["tick", "Tick (OK)"], ["range", "From – to"]];

const MODE_ROWS = [
  ["mainFrq", "Main FRQ"], ["revFrq", "REV FRQ"], ["jogFrq", "JOG FRQ"], ["thickness", "Thickness"],
  ["cutter.onTm", "CUTTER — ON TM"], ["cutter.onDly", "CUTTER — ON DLY"],
  ["cyl2.onTm", "CYL-2 — ON TM"], ["cyl2.onDly", "CYL-2 — ON DLY"],
  ["cyl3.onTm", "CYL-3 — ON TM"], ["cyl3.onDly", "CYL-3 — ON DLY"],
];
// Same keys / labels / kinds as TRIAL_CHECKPOINTS in trial-certificate/TrialCertificateSheet.jsx
// (pinned by the unit test).
const CHECKS = [
  ["dbLevel", "DB Level", "cb"], ["dbHeight", "DB Height", "num", "mm"], ["photoSensorDist", "Photo Sensor Distance", "num", "mm"],
  ["cutterHeight", "Cutter Height", "num", "mm"], ["ptfeBeltCentre", "PTFE Belt Centre", "cb"], ["ptfeBeltTension", "PTFE Belt Tension", "cb"],
  ["pressingHeat", "Pressing Heat", "num", "°C"], ["metalPartCentre", "Metal Part Centre", "cb"], ["conveyorSpeed", "Conveyor Speed", "cb"],
  ["tawaAlignment", "Tawa Alignment", "cb"], ["thicknessWeight", "Thickness Weight", "range", "g"],
  ["roastingTawaAlignment", "Roasting Tawa Alignment", "cb"], ["roastingStopCentre", "Roasting Stop Centre", "cb"],
  ["oilPipeCentre", "Oil Pipe Centre", "cb"], ["nutBoltMarking", "Nut / Bolt Marking", "cb"], ["roastingRotateSpeed", "Roasting Rotate Speed", "num", "RPM"],
];

// Section order is fixed; fields inside a section can be reordered, renamed, switched off.
export const TT_SECTION_DEFS = [
  { id: "details", label: "Machine & Trial Details", fields: [["trialDate", "Trial Date", "date"]] },
  { id: "khakhra", label: "Parameter Set Value — Khakhra Mode", speeds: [["speed1", "Speed 1"], ["speed2", "Speed 2"], ["speed3", "Speed 3"]], fields: MODE_ROWS.map(([id, l]) => [id, l, "num"]) },
  { id: "bhakhri", label: "Bhakhri Mode", fields: MODE_ROWS.map(([id, l]) => [id, l, "num"]) },
  { id: "checks", label: "Check Points", fields: CHECKS },
  { id: "electrical", label: "Electrical Load (AMP)", fields: [["rPhase", "R Phase", "num", "AMP"], ["yPhase", "Y Phase", "num", "AMP"], ["bPhase", "B Phase", "num", "AMP"]] },
  // Sign-off: the main signer (Machine Set and Trial By, name + signature) is ALWAYS on and keeps
  // its title (owner rule 50); the two co-signers and the note can be switched off or renamed.
  { id: "sign", label: "Sign-off", fixed: true, fields: [["check", "Check By Service Engineer", "signer"], ["assist", "Assisted By (Technician)", "signer"], ["note", "Note", "note"]] },
];
const SEC_BY_ID = Object.fromEntries(TT_SECTION_DEFS.map((s) => [s.id, s]));
const CUSTOM_TYPE_IDS = TT_CUSTOM_TYPES.map(([t]) => t);

const str = (v, max = 80) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const stdField = ([id, label, kind, unit]) => ({ id, label, on: true, kind, ...(unit ? { unit } : {}) });

/** Today's full Standard form. */
export function defaultTrialTemplate() {
  return {
    v: TT_VERSION,
    sections: TT_SECTION_DEFS.map((s) => ({
      id: s.id, label: s.label, on: true,
      ...(s.speeds ? { speeds: s.speeds.map(([id, label]) => ({ id, label, on: true })) } : {}),
      fields: s.fields.map(stdField),
    })),
  };
}

/** Any stored value (null, partial, older) -> a full, safe template. Unknown keys are dropped. */
export function normalizeTrialTemplate(raw) {
  const base = defaultTrialTemplate();
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.sections)) return base;
  const rawById = {};
  for (const s of raw.sections) if (s && typeof s === "object" && SEC_BY_ID[s.id] && !rawById[s.id]) rawById[s.id] = s;
  base.sections = base.sections.map((sec) => {
    const r = rawById[sec.id];
    if (!r) return sec;
    const def = SEC_BY_ID[sec.id];
    const out = { ...sec, label: str(r.label) || sec.label, on: def.fixed ? true : r.on !== false };
    if (sec.speeds) {
      const rs = Array.isArray(r.speeds) ? r.speeds : [];
      out.speeds = sec.speeds.map((sp) => { const x = rs.find((y) => y && sameId(y.id, sp.id)); return x ? { ...sp, label: str(x.label) || sp.label, on: x.on !== false } : sp; });
    }
    const stdById = Object.fromEntries(sec.fields.map((f) => [f.id, f]));
    const seen = new Set();
    const fields = [];
    for (const f of Array.isArray(r.fields) ? r.fields : []) {
      if (!f || typeof f !== "object" || seen.has(f.id)) continue;
      if (stdById[f.id]) {
        seen.add(f.id);
        fields.push({ ...stdById[f.id], label: str(f.label) || stdById[f.id].label, on: f.on !== false });
      } else if (f.custom && /^c[a-z0-9_]{1,40}$/i.test(String(f.id || "")) && CUSTOM_TYPE_IDS.includes(f.type) && str(f.label)) {
        seen.add(f.id);
        fields.push({ id: String(f.id), label: str(f.label), on: f.on !== false, custom: true, type: f.type, ...(str(f.unit, 12) ? { unit: str(f.unit, 12) } : {}) });
      }
    }
    for (const f of sec.fields) if (!seen.has(f.id)) fields.push(f);   // a standard field never disappears from the template
    out.fields = fields;
    return out;
  });
  if (raw.paper && typeof raw.paper === "object" && !Array.isArray(raw.paper)) base.paper = raw.paper;   // 2027-01-02 (owner 11:32): keep the BOM's paper certificate format (read through utils/trialPaperFormat.js pfNormalize)
  return base;
}

/** True when the template is exactly today's full form (then the old screens are used). */
export function isDefaultTrialTemplate(tpl) {
  return JSON.stringify(normalizeTrialTemplate(tpl)) === JSON.stringify(defaultTrialTemplate());
}

/** The template a BOM uses (null / missing = today's full form). */
export const trialTemplateOfBom = (bomDef) => normalizeTrialTemplate(bomDef && bomDef.trialTemplate);

export const ttSection = (tpl, id) => (tpl && Array.isArray(tpl.sections) ? tpl.sections.find((s) => sameId(s.id, id)) : null) || null;
export const ttSectionOn = (tpl, id) => { const s = ttSection(tpl, id); return !!s && s.on !== false; };
export const ttFields = (tpl, id) => { const s = ttSection(tpl, id); return s && s.on !== false ? s.fields.filter((f) => f.on !== false) : []; };
export const ttSpeeds = (tpl) => { const s = ttSection(tpl, "khakhra"); return s && s.on !== false ? (s.speeds || []).filter((x) => x.on !== false) : []; };
export function ttFieldOn(tpl, sectionId, fieldId) { return ttFields(tpl, sectionId).some((f) => sameId(f.id, fieldId)); }
export function ttLabel(tpl, sectionId, fieldId, fallback = "") {
  const s = ttSection(tpl, sectionId);
  const f = s && s.fields.find((x) => sameId(x.id, fieldId));
  return (f && f.label) || fallback;
}

/** Where a field's value lives in the certificate. Standard: today's key; custom: custom.<sec>.<id>[.<speed>]. */
export function ttValuePath(sectionId, field, speedId = "") {
  if (field.custom) return `custom.${sectionId}.${field.id}${speedId ? `.${speedId}` : ""}`;
  if (sectionId === "details") return field.id;
  if (sectionId === "khakhra") return `khakhraMode.${speedId}.${field.id}`;
  if (sectionId === "bhakhri") return `bakhriMode.${field.id}`;
  if (sectionId === "checks") return field.kind === "range" ? "checkPoints.thicknessWeight" : `checkPoints.${field.id}`;
  if (sectionId === "electrical") return `electricalLoad.${field.id}`;
  if (sectionId === "sign") return sameId(field.id, "note") ? "note" : sameId(field.id, "check") ? "checkByName" : "helper2Name";
  return field.id;
}

/** The paths that hold the value(s) of one field (a range has two). */
export function ttValuePaths(sectionId, field, speedId = "") {
  const isRange = field.custom ? field.type === "range" : field.kind === "range";
  if (!isRange) return [ttValuePath(sectionId, field, speedId)];
  if (!field.custom) return ["checkPoints.thicknessWeightFrom", "checkPoints.thicknessWeightTo"];
  const p = ttValuePath(sectionId, field, speedId);
  return [`${p}.from`, `${p}.to`];
}

export function ttGet(obj, path) {
  let cur = obj;
  for (const k of String(path).split(".")) { if (cur == null) return undefined; cur = cur[k]; }
  return cur;
}

/** The kind used to draw a field's box: date | num | text | cb | range | signer | note. */
export function ttKind(field) {
  if (!field.custom) return field.kind;
  return field.type === "number" ? "num" : field.type === "tick" ? "cb" : field.type === "range" ? "range" : "text";
}

/** Printed value of one field (one speed for Khakhra). */
export function ttValueText(cert, sectionId, field, speedId = "") {
  const kind = ttKind(field);
  const unit = field.unit ? ` ${field.unit}` : "";
  if (kind === "cb") return ttGet(cert, ttValuePath(sectionId, field, speedId)) ? "✓ OK" : "Not checked";
  if (kind === "range") {
    const [a, b] = ttValuePaths(sectionId, field, speedId).map((p) => str(ttGet(cert, p), 60));
    return a || b ? `${a} to ${b}${unit}` : "";
  }
  const v = ttGet(cert, ttValuePath(sectionId, field, speedId));
  const s = v == null ? "" : String(v);
  if (!s.trim()) return "";
  return sectionId === "khakhra" || sectionId === "bhakhri" ? s : `${s}${kind === "num" ? unit : ""}`;
}

// ── Template editing (BOM → Trial report tab). Every helper returns a NEW template. ──
const mapSec = (tpl, sectionId, fn) => ({ ...normalizeTrialTemplate(tpl), sections: normalizeTrialTemplate(tpl).sections.map((s) => (sameId(s.id, sectionId) ? fn(s) : s)) });

export function ttSetSectionOn(tpl, sectionId, on) {
  if (SEC_BY_ID[sectionId] && SEC_BY_ID[sectionId].fixed) return normalizeTrialTemplate(tpl);
  return mapSec(tpl, sectionId, (s) => ({ ...s, on: !!on }));
}
export function ttRenameSection(tpl, sectionId, label) {
  return mapSec(tpl, sectionId, (s) => ({ ...s, label: str(label) || SEC_BY_ID[sectionId].label }));
}
export function ttSetFieldOn(tpl, sectionId, fieldId, on) {
  return mapSec(tpl, sectionId, (s) => ({ ...s, fields: s.fields.map((f) => (sameId(f.id, fieldId) ? { ...f, on: !!on } : f)) }));
}
export function ttRenameField(tpl, sectionId, fieldId, label) {
  const def = SEC_BY_ID[sectionId] && SEC_BY_ID[sectionId].fields.find(([id]) => id === fieldId);
  return mapSec(tpl, sectionId, (s) => ({ ...s, fields: s.fields.map((f) => (sameId(f.id, fieldId) ? { ...f, label: str(label) || (def ? def[1] : f.label) } : f)) }));
}
export function ttSetSpeedOn(tpl, speedId, on) {
  return mapSec(tpl, "khakhra", (s) => ({ ...s, speeds: s.speeds.map((x) => (sameId(x.id, speedId) ? { ...x, on: !!on } : x)) }));
}
export function ttRenameSpeed(tpl, speedId, label) {
  const def = SEC_BY_ID.khakhra.speeds.find(([id]) => id === speedId);
  return mapSec(tpl, "khakhra", (s) => ({ ...s, speeds: s.speeds.map((x) => (sameId(x.id, speedId) ? { ...x, label: str(label) || def[1] } : x)) }));
}
/** Move a field up (-1) or down (+1) inside its section. */
export function ttMoveField(tpl, sectionId, fieldId, dir) {
  return mapSec(tpl, sectionId, (s) => {
    const i = s.fields.findIndex((f) => sameId(f.id, fieldId));
    const j = i + (dir < 0 ? -1 : 1);
    if (i < 0 || j < 0 || j >= s.fields.length) return s;
    const fields = s.fields.slice();
    [fields[i], fields[j]] = [fields[j], fields[i]];
    return { ...s, fields };
  });
}
export const ttNewFieldId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** Add a custom field at the end of a section. "" label or unknown type: unchanged. */
export function ttAddCustomField(tpl, sectionId, { label, type, unit = "" } = {}, id = ttNewFieldId()) {
  if (!SEC_BY_ID[sectionId] || !CUSTOM_TYPE_IDS.includes(type) || !str(label)) return normalizeTrialTemplate(tpl);
  return mapSec(tpl, sectionId, (s) => ({ ...s, fields: [...s.fields, { id, label: str(label), on: true, custom: true, type, ...(str(unit, 12) ? { unit: str(unit, 12) } : {}) }] }));
}
/** Remove a CUSTOM field from the template (standard fields are only switched off). Old certificates keep their snapshot. */
export function ttRemoveCustomField(tpl, sectionId, fieldId) {
  return mapSec(tpl, sectionId, (s) => ({ ...s, fields: s.fields.filter((f) => !(f.custom && sameId(f.id, fieldId))) }));
}

/** "12 of 49 fields on · 2 custom" — the summary pill on the BOM tab. */
export function ttSummary(tpl) {
  const t = normalizeTrialTemplate(tpl);
  let on = 0, all = 0, custom = 0;
  for (const s of t.sections) for (const f of s.fields) { all++; if (f.custom) custom++; if (s.on !== false && f.on !== false) on++; }
  return { on, all, custom, isDefault: isDefaultTrialTemplate(t) };
}

// ── Filling a certificate from a template ──

/** Phone steps for a template: Details, each enabled speed, Bhakhri, Check points, Electrical, Sign. */
export function ttPhoneSteps(tpl) {
  const t = normalizeTrialTemplate(tpl);
  const out = [["details", "Details"]];
  if (ttFields(t, "khakhra").length) for (const sp of ttSpeeds(t)) out.push([sp.id, sp.label]);
  if (ttFields(t, "bhakhri").length) out.push(["bhakhri", ttSection(t, "bhakhri").label]);
  if (ttFields(t, "checks").length) out.push(["checks", ttSection(t, "checks").label]);
  if (ttFields(t, "electrical").length) out.push(["electrical", ttSection(t, "electrical").label]);
  out.push(["sign", "Sign"]);
  return out;
}

const filledV = (v) => v === true || (typeof v === "string" ? v.trim() !== "" : (v != null && v !== false && v !== ""));
function fillOf(cert, paths) { let done = 0; for (const p of paths) if (filledV(ttGet(cert, p))) done++; return { done, total: paths.length }; }

/** { stepId: { done, total } } for the phone step dots. */
export function ttStepFills(cert, tpl) {
  const t = normalizeTrialTemplate(tpl);
  const paths = (sec, sp = "") => ttFields(t, sec).filter((f) => sec !== "sign").flatMap((f) => ttValuePaths(sec, f, sp));
  const out = { details: fillOf(cert, paths("details")), bhakhri: fillOf(cert, paths("bhakhri")), checks: fillOf(cert, paths("checks")),
                electrical: fillOf(cert, paths("electrical")), sign: fillOf(cert, ["trialByName", "trialBySignature"]) };
  for (const sp of ttSpeeds(t)) out[sp.id] = fillOf(cert, paths("khakhra", sp.id));
  return out;
}

/** The certificate as saved: today's keys + custom + (only for a non-default template) templateSnapshot. */
export function ttCertWithTemplate(cert, tpl) {
  if (!cert || cert.form === "srm") return cert;
  if (isDefaultTrialTemplate(tpl)) {
    if (!("templateSnapshot" in cert)) return cert;
    const { templateSnapshot: _t, ...rest } = cert;
    return rest;
  }
  return { ...cert, templateSnapshot: normalizeTrialTemplate(tpl) };
}

/** The template a SAVED certificate was filled with; null = today's full form (render as before). */
export function ttCertTemplate(cert) {
  if (!cert || cert.form === "srm" || !cert.templateSnapshot) return null;
  const t = normalizeTrialTemplate(cert.templateSnapshot);
  return isDefaultTrialTemplate(t) ? null : t;
}

/** Co-signer visible on a certificate (Standard form)? Main signer is always on. */
export function ttSignerOn(tpl, key) { return !tpl || ttFieldOn(tpl, "sign", key); }

// ── Linked BOMs (Trial link group) ──

/** Keys of every live BOM in key's Trial link group (key first), [key] when not linked. */
export function ttLinkGroupKeys(bomDefs, key) {
  const defs = bomDefs || {};
  const me = defs[key];
  const g = me && me.trialLinkGroup;
  if (!g) return [key];
  const others = Object.keys(defs).filter((k) => k !== key && defs[k] && !defs[k].retiredAt && defs[k].trialLinkGroup === g).sort();
  return [key, ...others];
}

/** BOMs that can be picked as links of key: live, not key, not archived. */
export function ttLinkCandidates(bomDefs, key) {
  const defs = bomDefs || {};
  return Object.keys(defs).filter((k) => k !== key && defs[k] && !defs[k].retiredAt).sort();
}

/** "" when key + partners is a valid link group, else the message. */
export function ttLinkProblem(key, partners) {
  const list = (partners || []).filter(Boolean);
  if (list.includes(key)) return "A BOM cannot be linked with itself.";
  if (new Set(list).size !== list.length) return "The same BOM is picked twice.";
  if (list.length + 1 > TT_MAX_LINK) return `At most ${TT_MAX_LINK} BOMs can be linked for one trial.`;
  return "";
}

/**
 * The new bomDefs after key's link group becomes exactly {key} + partners (local mode and the
 * screen's optimistic copy; the database does the same in bom_set_trial_links). Members that
 * leave a group of 1 are unlinked; every member of the new group gets key's template.
 */
export function ttApplyLinks(bomDefs, key, partners, groupId) {
  const defs = { ...(bomDefs || {}) };
  const list = (partners || []).filter((k) => k && k !== key && defs[k]);
  const oldGroups = new Set([key, ...list].map((k) => defs[k] && defs[k].trialLinkGroup).filter(Boolean));
  const next = new Set(list.length ? [key, ...list] : []);
  const tpl = defs[key] ? (defs[key].trialTemplate || null) : null;
  for (const k of Object.keys(defs)) {
    const d = defs[k];
    if (!d) continue;
    if (next.has(k)) defs[k] = { ...d, trialLinkGroup: groupId, trialTemplate: tpl };
    else if (d.trialLinkGroup && oldGroups.has(d.trialLinkGroup)) defs[k] = { ...d, trialLinkGroup: null };
  }
  // A former group left with one BOM is dissolved (already null above: every old member not in
  // the new set was unlinked, so the leftovers never keep a group of one).
  return defs;
}

/** The new bomDefs after saving tpl on key: every BOM of key's link group gets the same template. */
export function ttApplyTemplate(bomDefs, key, tpl) {
  const defs = { ...(bomDefs || {}) };
  const stored = isDefaultTrialTemplate(tpl) ? null : normalizeTrialTemplate(tpl);
  for (const k of ttLinkGroupKeys(defs, key)) if (defs[k]) defs[k] = { ...defs[k], trialTemplate: stored };
  return defs;
}

/**
 * The template the certificate FORM uses, or null for today's full form (unchanged screens).
 * A correction of a saved certificate keeps the template it was filled with (its snapshot; an
 * old certificate without one stays on today's form). A new fill uses the BOM's template.
 */
export function ttTemplateForFill(bomDef, initialCert, editOnly) {
  if (editOnly && initialCert) return ttCertTemplate(initialCert);
  const t = trialTemplateOfBom(bomDef);
  return isDefaultTrialTemplate(t) ? null : t;
}
