// SHANTAZ ERP — SRM Trial Certificate rules (pure, unit-tested in tests/srmCertRules.test.mjs).
// The SRM form is the second certificate layout, chosen per BOM (bomDef.trialCertForm = "srm",
// e.g. SRM-20, the semi robotic khakhra machine). Every other BOM keeps the Standard form.
// No JSX here so node --test can import it.
import { localIsoDate } from "../../stores/localDate.js";

export const TC_FORM_STANDARD = "standard";
export const TC_FORM_SRM = "srm";
export const TC_FORM_OPTIONS = [[TC_FORM_STANDARD, "Standard"], [TC_FORM_SRM, "SRM"]];

// Which form a certificate opens with. A saved SRM certificate always stays SRM;
// otherwise the BOM decides; anything missing or unknown is Standard.
export function tcFormOf(bomDef, initialCert = null) {
  if (initialCert && initialCert.form === TC_FORM_SRM) return TC_FORM_SRM;
  return bomDef && bomDef.trialCertForm === TC_FORM_SRM ? TC_FORM_SRM : TC_FORM_STANDARD;
}

// The BOM setting as stored: only "srm" is kept, everything else is Standard.
export const tcFormValue = (v) => (v === TC_FORM_SRM ? TC_FORM_SRM : TC_FORM_STANDARD);

export const SRM_SPEEDS = [["speed1", "Speed 1"], ["speed2", "Speed 2"], ["speed3", "Speed 3"]];
export const SRM_PARAMS = [
  ["mainFrq", "Main frequency", "Hz", "Main freq."],
  ["revFrq", "Reverse frequency", "Hz", "Reverse freq."],
  ["jogFrq", "Jog frequency", "Hz", "Jog freq."],
  ["thickness", "Thickness", "mm", "Thickness"],
];
export const SRM_CYLINDERS = [["cutter", "Cutter"], ["cyl2", "CYL-2"], ["cyl3", "CYL-3"]];
export const SRM_TIMINGS = [["onTm", "ON time"], ["onDly", "ON delay"]];

export const SRM_CHECKPOINTS = [
  { key: "dbLevel",               label: "DB level" },
  { key: "dbHeight",              label: "DB height" },
  { key: "photoSensorDist",       label: "Photo sensor distance" },
  { key: "cutterHeight",          label: "Cutter height" },
  { key: "ptfeBelt",              label: "PTFE belt centre & tension adjustment" },
  { key: "pressingHeat",          label: "Pressing heat (°C)", hint: "°C" },
  { key: "metalPartCentre",       label: "Metal part centre" },
  { key: "ptfeConveyorSpeed",     label: "PTFE belt conveyor speed" },
  { key: "tawaAlignment",         label: "Tawa alignment" },
  { key: "thicknessWeight",       label: "Thickness weight (from – to)", hint: "From – to" },
  { key: "roastingTawaAlignment", label: "Roasting tawa alignment" },
  { key: "roastingStopCentre",    label: "Roasting stop centre" },
  { key: "oilPipeCentre",         label: "Oil pipe centre" },
  { key: "nutBoltMarking",        label: "Check & tighten all nuts/bolts with marking" },
  { key: "roastingRotateSpeed",   label: "Roasting rotate speed" },
];

export const SRM_INSPECTION = [
  { key: "doughBallStepper",   label: "Dough ball stepper setting" },
  { key: "servoVBelt",         label: "Servo V-belt alignment" },
  { key: "encoderLength",      label: "Encoder length & distance (mm) setting", hint: "mm" },
  { key: "conveyorBeltDist",   label: "Conveyor belt distance setting" },
  { key: "plcHmiComm",         label: "PLC to HMI communication checking" },
  { key: "towerLight",         label: "Tower light & error indication checking" },
  { key: "roastingHome",       label: "Roasting machine home position setting" },
  { key: "robotInterlock",     label: "Robot interlock checking" },
  { key: "roastingInterlock",  label: "Roasting machine interlock checking" },
  { key: "robotXyLimit",       label: "Robot X-Y limit setting" },
  { key: "cameraXyLimit",      label: "Camera X-Y limit setting" },
  { key: "cameraTeachPoint",   label: "Camera teach point setting" },
  { key: "rotarySetting",      label: "Rotary setting" },
  { key: "wiringInspection",   label: "Complete machine wiring inspection" },
  { key: "phaseSequence",      label: "R-Y-B phase sequence checking" },
];

// The two OK/NG lists: where each one keeps its result, value and NG remark.
export const SRM_LISTS = {
  checks:     { id: "checks",     title: "Trial check points",           items: SRM_CHECKPOINTS, res: "checkPoints", val: "checkValues",      rem: "checkRemarks" },
  inspection: { id: "inspection", title: "Machine setting & inspection", items: SRM_INSPECTION,  res: "inspection",  val: "inspectionValues", rem: "inspectionRemarks" },
};
export const SRM_PHASES = [["rPhase", "R phase"], ["yPhase", "Y phase"], ["bPhase", "B phase"]];

export const SRM_NG_TEXT = "An NG point needs a reason. Write the reason for every NG point to continue.";

const srmSpd = () => ({ mainFrq: "", revFrq: "", jogFrq: "", thickness: "",
  cutter: { onTm: "", onDly: "" }, cyl2: { onTm: "", onDly: "" }, cyl3: { onTm: "", onDly: "" } });
const keyMap = (items, v) => Object.fromEntries(items.map((i) => [i.key, v]));

export function mkSrmCert(today = localIsoDate()) {
  return {
    form: TC_FORM_SRM,
    trialDate: today, customer: "", location: "",
    khakhraMode: { speed1: srmSpd(), speed2: srmSpd(), speed3: srmSpd() },
    bakhriMode: srmSpd(),
    checkPoints: keyMap(SRM_CHECKPOINTS, ""), checkValues: keyMap(SRM_CHECKPOINTS, ""), checkRemarks: keyMap(SRM_CHECKPOINTS, ""),
    inspection: keyMap(SRM_INSPECTION, ""), inspectionValues: keyMap(SRM_INSPECTION, ""), inspectionRemarks: keyMap(SRM_INSPECTION, ""),
    electricalLoad: { rPhase: "", yPhase: "", bPhase: "" },
    trialByName: "", trialBySignature: "", checkByName: "", checkBySignature: "", helper2Name: "", helper2Signature: "", note: "",
  };
}

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
function deepMerge(base, over) {
  if (!isObj(over)) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isObj(v) && isObj(base[k]) ? deepMerge(base[k], v) : v;
  return out;
}

// The state the SRM form opens with. A saved SRM certificate is filled in again;
// a Standard certificate (BOM switched to SRM later) opens EMPTY and is kept,
// untouched, under legacyStandard so nothing already recorded is lost.
export function srmInitialCert(initialCert, today = localIsoDate()) {
  const base = mkSrmCert(today);
  if (!initialCert) return base;
  if (initialCert.form === TC_FORM_SRM) return deepMerge(base, initialCert);
  return { ...base, legacyStandard: initialCert };
}

export const srmGet = (obj, path) => String(path).split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
const filled = (v) => v !== undefined && v !== null && String(v).trim() !== "";

// Every number field on the form, as paths into the certificate.
export const SRM_PARAM_PATHS = [
  ...SRM_SPEEDS.flatMap(([s]) => SRM_PARAMS.map(([f]) => `khakhraMode.${s}.${f}`)),
  ...SRM_PARAMS.map(([f]) => `bakhriMode.${f}`),
];
export const SRM_CYL_PATHS = [
  ...SRM_SPEEDS.flatMap(([s]) => SRM_CYLINDERS.flatMap(([c]) => SRM_TIMINGS.map(([t]) => `khakhraMode.${s}.${c}.${t}`))),
  ...SRM_CYLINDERS.flatMap(([c]) => SRM_TIMINGS.map(([t]) => `bakhriMode.${c}.${t}`)),
];
export const SRM_ELEC_PATHS = SRM_PHASES.map(([k]) => `electricalLoad.${k}`);
export const SRM_VALUE_PATHS = [
  ...SRM_CHECKPOINTS.map((c) => `checkValues.${c.key}`),
  ...SRM_INSPECTION.map((c) => `inspectionValues.${c.key}`),
];

// A point counts as done when it has a result, and an NG result also has its reason.
const pointDone = (cert, list, key) => {
  const r = srmGet(cert, `${list.res}.${key}`);
  return r === "ok" || (r === "ng" && filled(srmGet(cert, `${list.rem}.${key}`)));
};
const state = (done, total) => ({ done, total, state: done === 0 ? "empty" : done >= total ? "complete" : "partial" });

// Completeness of each part of the form: { state: empty | partial | complete, done, total }.
export function srmSectionStatus(cert) {
  const c = cert || {};
  const cnt = (paths) => paths.filter((p) => filled(srmGet(c, p))).length;
  const kh = [...SRM_PARAM_PATHS, ...SRM_CYL_PATHS].filter((p) => p.startsWith("khakhraMode."));
  const bh = [...SRM_PARAM_PATHS, ...SRM_CYL_PATHS].filter((p) => p.startsWith("bakhriMode."));
  const list = (l) => state(l.items.filter((i) => pointDone(c, l, i.key)).length, l.items.length);
  return {
    details: state(filled(c.trialDate) ? 1 : 0, 1),
    khakhra: state(cnt(kh), kh.length),
    bhakhri: state(cnt(bh), bh.length),
    checks: list(SRM_LISTS.checks),
    inspection: list(SRM_LISTS.inspection),
    electrical: state(cnt(SRM_ELEC_PATHS), SRM_ELEC_PATHS.length),
    signoff: state((filled(c.trialByName) ? 1 : 0) + (filled(c.trialBySignature) ? 1 : 0), 2),
  };
}

const SECTION_NAMES = { details: "Details", khakhra: "Khakhra mode", bhakhri: "Bhakhri mode", checks: "Trial check points",
  inspection: "Machine setting & inspection", electrical: "Electrical load", signoff: "Sign-off" };
// Parts not yet complete (advisory only, like the Standard form: nothing is mandatory but the NG reasons).
export function srmIncomplete(cert) {
  const st = srmSectionStatus(cert);
  return Object.keys(SECTION_NAMES).filter((k) => st[k].state !== "complete").map((k) => SECTION_NAMES[k]);
}

// NG points with no reason yet, in form order: [{ list, key, no, label }].
export function srmNgMissing(cert) {
  const c = cert || {};
  return Object.values(SRM_LISTS).flatMap((l) => l.items.map((it, i) => ({ list: l.id, key: it.key, no: i + 1, label: it.label }))
    .filter((x) => srmGet(c, `${l.res}.${x.key}`) === "ng" && !filled(srmGet(c, `${l.rem}.${x.key}`))));
}

// "Mark all OK": every point without a result becomes OK. An NG point is left as it is.
export function srmMarkAllOk(cert, listId) {
  const l = SRM_LISTS[listId];
  if (!l) return cert;
  const res = { ...((cert && cert[l.res]) || {}) };
  for (const it of l.items) if (res[it.key] !== "ng") res[it.key] = "ok";
  return { ...cert, [l.res]: res };
}

const certTime = (c) => {
  for (const v of [c.updatedAt, c.signedAt, c.trialDate]) { const t = Date.parse(v || ""); if (!Number.isNaN(t)) return t; }
  return 0;
};
// Saved SRM certificates of the same BOM on other machines, newest first.
export function srmPeerCerts(machines, bomKey, excludeId = null) {
  return (Array.isArray(machines) ? machines : [])
    .filter((m) => m && m.bomKey === bomKey && String(m.id) !== String(excludeId) && m.trialCertificate && m.trialCertificate.form === TC_FORM_SRM)
    .map((m) => ({ machine: m, cert: m.trialCertificate, t: certTime(m.trialCertificate) }))
    .sort((a, b) => b.t - a.t);
}
// "Copy from last SRM machine": the most recent saved SRM certificate of this BOM, or null.
export function srmPickLastCert(machines, bomKey, excludeId = null) {
  const p = srmPeerCerts(machines, bomKey, excludeId)[0];
  return p ? { machine: p.machine, cert: p.cert } : null;
}

// Copies only the parameter, cylinder and electrical values. Never names,
// signatures, dates, check results, notes or customer details.
export function srmCopyFromLast(cert, src) {
  if (!src) return cert;
  let next = { ...cert, khakhraMode: { ...cert.khakhraMode }, bakhriMode: { ...cert.bakhriMode }, electricalLoad: { ...cert.electricalLoad } };
  for (const p of [...SRM_PARAM_PATHS, ...SRM_CYL_PATHS, ...SRM_ELEC_PATHS]) {
    const v = srmGet(src, p);
    if (filled(v)) next = srmSet(next, p, String(v));
  }
  return next;
}

// Immutable path setter ("khakhraMode.speed1.cutter.onTm").
export function srmSet(obj, path, val) {
  const keys = String(path).split(".");
  const next = { ...obj };
  let cur = next;
  for (let i = 0; i < keys.length - 1; i++) { cur[keys[i]] = { ...(cur[keys[i]] || {}) }; cur = cur[keys[i]]; }
  cur[keys[keys.length - 1]] = val;
  return next;
}

export const srmNum = (v) => {
  if (!filled(v)) return NaN;
  const s = String(v).trim().replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
};
export const SRM_MEDIAN_MIN = 2;   // a hint needs at least two earlier certificates
// Median of each number field across earlier saved SRM certificates: { path: median }.
export function srmMedians(peerCerts) {
  const certs = (peerCerts || []).map((p) => (p && p.cert) || p).filter(Boolean);
  const out = {};
  for (const path of [...SRM_PARAM_PATHS, ...SRM_CYL_PATHS, ...SRM_ELEC_PATHS, ...SRM_VALUE_PATHS]) {
    const xs = certs.map((c) => srmNum(srmGet(c, path))).filter(Number.isFinite).sort((a, b) => a - b);
    if (xs.length < SRM_MEDIAN_MIN) continue;
    const h = Math.floor(xs.length / 2);
    out[path] = xs.length % 2 ? xs[h] : (xs[h - 1] + xs[h]) / 2;
  }
  return out;
}
const fmtNum = (n) => String(Math.round(n * 100) / 100);
// Amber hint when a value is more than 50% away from the median; never blocking.
export function srmOutOfRange(value, median) {
  const v = srmNum(value);
  if (!Number.isFinite(v) || !Number.isFinite(median) || median === 0) return "";
  return Math.abs(v - median) > 0.5 * Math.abs(median) ? `Usually ~${fmtNum(median)}` : "";
}

// Draft autosave (per machine, this browser only). Every access is wrapped:
// private mode / blocked storage simply means no draft.
export const srmDraftKey = (machineId) => `erp_srm_cert_draft_${machineId}`;
const store = (s) => s || (typeof localStorage !== "undefined" ? localStorage : null);
export function readSrmDraft(machineId, storage = null) {
  try {
    const raw = store(storage) && store(storage).getItem(srmDraftKey(machineId));
    const d = raw ? JSON.parse(raw) : null;
    return d && d.cert && d.cert.form === TC_FORM_SRM ? d : null;
  } catch { return null; }
}
export function writeSrmDraft(machineId, cert, storage = null, nowIso = new Date().toISOString()) {
  try { store(storage).setItem(srmDraftKey(machineId), JSON.stringify({ cert, savedAt: nowIso })); return true; } catch { return false; }
}
export function clearSrmDraft(machineId, storage = null) {
  try { store(storage).removeItem(srmDraftKey(machineId)); } catch { /* no storage: nothing to clear */ }
}
