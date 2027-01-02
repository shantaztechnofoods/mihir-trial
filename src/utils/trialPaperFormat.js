// SHANTAZ ERP — Paper trial certificate format per BOM (owner 2027-01-02 11:32: "आप भी ऐसा फॉर्मेट बना दो
// जिससे वो फिनिश ट्रायल होकर फिनिश पे दबाए, ट्रायल का सर्टिफिकेट पड़े तो ऐसा फॉर्मेट में आए, और ऐसा फॉर्मेट का
// एडिट और चेंज वो सब वो बीओएम से ही करेगा"). Pure helpers, unit-tested in tests/trialPaperFormat.test.mjs.
//
// A paper format is the trial certificate laid out like the staff's printed sheet ("MACHINE TRIAL
// CERTIFICATE — Khakhra Making Machine"): a title, header fields (Equipment, Model No., Customer /
// Project, Sr. No., Trial Date, Trial Location) and any number of sections. Every section is a table:
// rows × columns (one column = single-value rows, e.g. "Set Value"); rows may carry a group label
// (the "Speed set" column of CYLINDER TIMING: Speed 1 → Cutter, CYL-2, CYL-3, …).
//
// STORAGE — no migration: the format lives inside the BOM's existing trial template json
// (bom_definitions.trial_template, migration 105) as trialTemplate.paper, so it is saved by the same
// bom_save_trial_template RPC (outward.editBOM, audit bom_trial_template_updated) and BOMs linked for
// Trial share it. paper = { off: true } → the BOM uses the standard certificate.
// A BOM with NO paper key: M-20 and R-20 use the seeded Khakhra format (PF_SEED_KEYS); every other BOM
// keeps today's certificate.
//
// CERTIFICATE — a certificate filled in this format keeps its own copy: cert.paperFormat (snapshot)
// and the values in cert.paper = { head: { <headerId>: text }, cells: { "<sec>~<row>~<col>": text } }.
// The trial date stays in cert.trialDate and the sign-off in today's keys (trialByName, …), so lists,
// reports, signatures and the Ready rules keep working. Old certificates have no paperFormat and
// render exactly as before.

import { sameId } from "./sameId.js";

export const PF_VERSION = 1;
export const PF_SEED_KEYS = ["M-20", "R-20"];
export const PF_MAX = { sections: 24, rows: 40, cols: 8, header: 16 };
export const PF_AUTO = [
  ["", "Typed by Trial"],
  ["equipment", "Machine name (from BOM)"],
  ["model", "Model (BOM key)"],
  ["serial", "Serial number"],
  ["trialDate", "Trial date"],
];
export const PF_CELL_TYPES = [["number", "Numbers"], ["text", "Text"], ["yesno", "Yes / No"]];   // owner 11:41: number / text / yes-no
const CELL_TYPE_IDS = PF_CELL_TYPES.map(([t]) => t);
const AUTO_IDS = PF_AUTO.map(([a]) => a);

const str = (v, max = 80) => String(v == null ? "" : v).replace(/\s+/g, " ").slice(0, max);
const clean = (v, max = 80) => str(v, max).trim();
const ID_RE = /^[a-z0-9_-]{1,40}$/i;
let seq = 0;
export const pfNewId = (p = "x") => `${p}${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** Give every item a safe, unique id (keeps good ids, replaces bad / repeated ones with stable ones). */
function uniqIds(list, prefix) {
  const seen = new Set();
  return list.map((x, i) => {
    let id = ID_RE.test(String(x.id || "")) ? String(x.id) : `${prefix}${i + 1}`;
    while (seen.has(id)) id = `${id}_${i + 1}`;
    seen.add(id);
    return { ...x, id };
  });
}

const rowsOf = (labels, group = "") => labels.map((label) => ({ label, ...(group ? { group } : {}) }));
const cylRows = (speeds) => speeds.flatMap((sp, i) => ["Cutter", "CYL-2", "CYL-3"].map((label, j) => ({ id: `s${i + 1}${["cut", "c2", "c3"][j]}`, label, group: sp })));

/** The format of the staff's paper sheet for M-20 SZKM20102608 9 (Khakhra Making Machine). */
export function pfKhakhraPreset() {
  const params = ["Main Frequency", "Reverse Frequency", "Jog Frequency", "Thickness"];
  const pid = ["main", "rev", "jog", "thick"];
  return pfNormalize({
    v: PF_VERSION,
    title: "MACHINE TRIAL CERTIFICATE",
    subtitle: "Khakhra Making Machine | Parameter Set Value & Trial Record",
    header: [
      { id: "equipment", label: "Equipment", auto: "equipment" },
      { id: "model", label: "Model No.", auto: "model" },
      { id: "customer", label: "Customer / Project" },
      { id: "srno", label: "Sr. No.", auto: "serial" },
      { id: "date", label: "Trial Date", auto: "trialDate" },
      { id: "location", label: "Trial Location" },
    ],
    sections: [
      { id: "kpar", label: "01 | PARAMETER SET VALUE – KHAKHRA MODE", rowHead: "Parameter", type: "number",
        cols: [{ id: "sp1", label: "Speed 1" }, { id: "sp2", label: "Speed 2" }, { id: "sp3", label: "Speed 3" }],
        rows: params.map((label, i) => ({ id: pid[i], label })) },
      { id: "kcyl", label: "CYLINDER TIMING – KHAKHRA MODE", rowHead: "Cylinder", groupHead: "Speed set", type: "number",
        cols: [{ id: "on", label: "On Time" }, { id: "dly", label: "On Delay" }],
        rows: cylRows(["Speed 1", "Speed 2", "Speed 3"]) },
      { id: "bpar", label: "02 | PARAMETER SET VALUE – BHAKHRI MODE", rowHead: "Parameter", type: "number",
        cols: [{ id: "set", label: "Set Value" }],
        rows: params.map((label, i) => ({ id: pid[i], label })) },
      { id: "bcyl", label: "CYLINDER TIMING – BHAKHRI MODE", rowHead: "Cylinder", type: "number",
        cols: [{ id: "on", label: "On Time" }, { id: "dly", label: "On Delay" }],
        rows: [{ id: "cut", label: "Cutter" }, { id: "c2", label: "CYL-2" }, { id: "c3", label: "CYL-3" }] },
    ],
  });
}

/** An empty format to start from (one section, one row, one value column). */
export function pfBlank() {
  return pfNormalize({
    v: PF_VERSION, title: "MACHINE TRIAL CERTIFICATE", subtitle: "",
    header: [{ id: "equipment", label: "Equipment", auto: "equipment" }, { id: "srno", label: "Sr. No.", auto: "serial" }, { id: "date", label: "Trial Date", auto: "trialDate" }],
    sections: [{ id: "s1", label: "01 | PARAMETER SET VALUE", rowHead: "Parameter", type: "number", cols: [{ id: "set", label: "Set Value" }], rows: rowsOf(["Parameter 1"]) }],
  });
}

function normSection(s, i) {
  const cols = uniqIds((Array.isArray(s.cols) ? s.cols : []).filter((c) => c && typeof c === "object").slice(0, PF_MAX.cols)
    .map((c) => ({ id: c.id, label: str(c.label, 40) })), "c");
  const rows = uniqIds((Array.isArray(s.rows) ? s.rows : []).filter((r) => r && typeof r === "object").slice(0, PF_MAX.rows)
    .map((r) => ({ id: r.id, label: str(r.label), ...(clean(r.group, 40) ? { group: str(r.group, 40) } : {}) })), "r");
  return {
    id: s.id, label: str(s.label, 100) , rowHead: str(s.rowHead == null ? "Parameter" : s.rowHead, 40),
    ...(clean(s.groupHead, 40) ? { groupHead: str(s.groupHead, 40) } : {}),
    type: CELL_TYPE_IDS.includes(s.type) ? s.type : "number",
    cols: cols.length ? cols : [{ id: "set", label: "Set Value" }],
    rows,
  };
}

/**
 * Any stored value -> a safe format, or null when it is not a format. { off: true } stays { off: true }
 * (the BOM chose the standard certificate). Labels may be empty while the admin types.
 */
export function pfNormalize(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  if (raw.off === true) return { off: true };
  if (!Array.isArray(raw.sections)) return null;
  const header = uniqIds((Array.isArray(raw.header) ? raw.header : []).filter((h) => h && typeof h === "object").slice(0, PF_MAX.header)
    .map((h) => ({ id: h.id, label: str(h.label, 40), ...(AUTO_IDS.includes(h.auto) && h.auto ? { auto: h.auto } : {}) })), "h");
  const sections = uniqIds(raw.sections.filter((s) => s && typeof s === "object").slice(0, PF_MAX.sections), "s").map(normSection);
  return { v: PF_VERSION, title: str(raw.title, 80), subtitle: str(raw.subtitle, 120), header, sections };
}

/** A usable format (not off, not null). */
export const pfIsFormat = (f) => !!f && !f.off && Array.isArray(f.sections);

/** The paper format of one BOM: its own (trialTemplate.paper), the Khakhra seed for M-20 / R-20, or null. */
export function pfOfBom(bomKey, bomDef) {
  const t = bomDef && bomDef.trialTemplate;
  if (t && typeof t === "object" && t.paper) {
    const f = pfNormalize(t.paper);
    if (f) return pfIsFormat(f) ? f : null;
  }
  return PF_SEED_KEYS.includes(String(bomKey || "")) ? pfKhakhraPreset() : null;
}

/** Stored state of a BOM, for the BOM screen: "own" | "seed" | "off" | "none". */
export function pfBomState(bomKey, bomDef) {
  const t = bomDef && bomDef.trialTemplate;
  const f = t && typeof t === "object" && t.paper ? pfNormalize(t.paper) : null;
  if (f) return pfIsFormat(f) ? "own" : "off";
  return PF_SEED_KEYS.includes(String(bomKey || "")) ? "seed" : "none";
}

/** The format saved with a certificate, or null (old certificate / standard / SRM). */
export function pfCertFormat(cert) {
  if (!cert || cert.form === "srm" || !cert.paperFormat) return null;
  const f = pfNormalize(cert.paperFormat);
  return pfIsFormat(f) ? f : null;
}

/**
 * The format the certificate FORM uses, or null (standard / template / SRM screens as before).
 * - SRM: never.
 * - A certificate that already has a paper format (a correction, or the joined set's certificate)
 *   keeps its own snapshot — fill ONCE, every member uses it.
 * - ANY existing certificate without one (a correction, OR Finish → Ready re-opening a certificate saved earlier —
 *   machine-tracker/mtBugsA1224.js finishCertSeed, also a joined partner's carried one) stays on its own form, so
 *   old readings never vanish (review B1, 2027-01-02).
 * - New fill (no certificate yet): the machine's BOM format, else the first joined member's BOM format (M-20 + R-20).
 *   A BOM whose definition is not loaded counts as "no format" (never falls back to the Khakhra seed — review M3).
 */
export function pfFormatForFill({ bomKey = "", bomDef = null, members = null, bomDefs = null, initialCert = null, editOnly = false, isSrm = false } = {}) {
  if (isSrm) return null;
  const snap = pfCertFormat(initialCert);
  if (snap) return snap;
  if (initialCert) return null;   // editOnly or not: an existing certificate keeps its own form
  void editOnly;
  const own = bomDef ? pfOfBom(bomKey, bomDef) : null;
  if (own) return own;
  const defs = bomDefs || {};
  for (const m of Array.isArray(members) ? members : []) {
    if (!m || !m.bomKey || m.bomKey === bomKey || !defs[m.bomKey]) continue;
    const f = pfOfBom(m.bomKey, defs[m.bomKey]);
    if (f) return f;
  }
  return null;
}

/** A BOM def without its paper key (for the Standard-form template logic, which must not see it). */
export function pfStripPaperBom(bomDef) {
  const t = bomDef && bomDef.trialTemplate;
  if (!t || typeof t !== "object" || !("paper" in t)) return bomDef;
  const { paper: _p, ...rest } = t;
  return { ...bomDef, trialTemplate: rest };
}
export function pfStripPaper(tpl) {
  if (!tpl || typeof tpl !== "object" || !("paper" in tpl)) return tpl;
  const { paper: _p, ...rest } = tpl;
  return rest;
}

// ── Values ──
export const pfCellKey = (secId, rowId, colId) => `${secId}~${rowId}~${colId}`;
export const pfCellPath = (secId, rowId, colId) => `paper.cells.${pfCellKey(secId, rowId, colId)}`;
export const pfHeadPath = (hid) => `paper.head.${hid}`;
export function pfCell(cert, secId, rowId, colId) {
  const v = cert && cert.paper && cert.paper.cells ? cert.paper.cells[pfCellKey(secId, rowId, colId)] : "";
  return v == null ? "" : String(v);
}

/** Header value: auto ones from the machine / certificate, typed ones from cert.paper.head. */
export function pfHeadValue(h, cert, machine, fmtDate = (x) => x) {
  const m = machine || {};
  if (h.auto === "equipment") return m.bomLabel || m.bomKey || "";
  if (h.auto === "model") return m.bomKey || "";
  if (h.auto === "serial") return m.serialNo || "";
  if (h.auto === "trialDate") return cert && cert.trialDate ? fmtDate(cert.trialDate) : "";
  const v = cert && cert.paper && cert.paper.head ? cert.paper.head[h.id] : "";
  return v == null ? "" : String(v);
}

/** The certificate as saved: + its own copy of the format. */
export function pfCertWithFormat(cert, fmt) {
  if (!cert || !pfIsFormat(fmt)) return cert;
  return { ...cert, paperFormat: pfNormalize(fmt), paper: { head: { ...((cert.paper && cert.paper.head) || {}) }, cells: { ...((cert.paper && cert.paper.cells) || {}) } } };
}

/** { done, total } of the value cells (+ typed header fields) — the phone progress. */
export function pfFill(cert, fmt) {
  if (!pfIsFormat(fmt)) return { done: 0, total: 0 };
  let done = 0, total = 0;
  for (const h of fmt.header) if (!h.auto) { total++; if (pfHeadValue(h, cert, null).trim()) done++; }
  for (const s of fmt.sections) for (const r of s.rows) for (const c of s.cols) { total++; if (pfCell(cert, s.id, r.id, c.id).trim()) done++; }
  return { done, total };
}

/** Rows of a section with the group cell span (print / laptop table): [{ row, groupSpan }] (0 = covered). */
export function pfGroupSpans(sec) {
  const rows = (sec && sec.rows) || [];
  const out = rows.map((row) => ({ row, groupSpan: 1 }));
  for (let i = 0; i < rows.length; i++) {
    if (out[i].groupSpan === 0) continue;
    let j = i + 1;
    while (j < rows.length && (rows[j].group || "") === (rows[i].group || "")) { out[j].groupSpan = 0; j++; }
    out[i].groupSpan = j - i;
  }
  return out;
}
export const pfHasGroups = (sec) => !!(sec && (sec.groupHead || sec.rows.some((r) => r.group)));

// ── Editing (BOM → Trial report → Paper format). Every helper returns a NEW, normalized format. ──
/** Deep copy that works on every phone browser (no structuredClone). */
export function pfClone(x) { try { return JSON.parse(JSON.stringify(x)); } catch { return x; } }
const edit = (fmt, fn) => pfNormalize(fn(pfIsFormat(fmt) ? pfClone(fmt) : pfBlank()));
const secEdit = (fmt, secId, fn) => edit(fmt, (f) => ({ ...f, sections: f.sections.map((s) => (sameId(s.id, secId) ? fn(s) : s)) }));
const move = (list, i, dir) => { const j = i + (dir < 0 ? -1 : 1); if (i < 0 || j < 0 || j >= list.length) return list; const a = list.slice(); [a[i], a[j]] = [a[j], a[i]]; return a; };

export const pfSetTitle = (fmt, title, subtitle) => edit(fmt, (f) => ({ ...f, ...(title != null ? { title } : {}), ...(subtitle != null ? { subtitle } : {}) }));
export const pfAddHeader = (fmt, label = "New field", id = pfNewId("h")) => edit(fmt, (f) => (f.header.length >= PF_MAX.header ? f : { ...f, header: [...f.header, { id, label }] }));
export const pfSetHeader = (fmt, hid, patch) => edit(fmt, (f) => ({ ...f, header: f.header.map((h) => (sameId(h.id, hid) ? { ...h, ...patch } : h)) }));
export const pfRemoveHeader = (fmt, hid) => edit(fmt, (f) => ({ ...f, header: f.header.filter((h) => !sameId(h.id, hid)) }));
export const pfMoveHeader = (fmt, hid, dir) => edit(fmt, (f) => ({ ...f, header: move(f.header, f.header.findIndex((h) => sameId(h.id, hid)), dir) }));

/** kind "table" (rows × Speed 1..3) or "single" (rows × one Set Value column). */
export function pfAddSection(fmt, kind = "single", label = "", id = pfNewId("s")) {
  const cols = kind === "table" ? [{ id: "c1", label: "Speed 1" }, { id: "c2", label: "Speed 2" }, { id: "c3", label: "Speed 3" }] : [{ id: "set", label: "Set Value" }];
  return edit(fmt, (f) => (f.sections.length >= PF_MAX.sections ? f : {
    ...f, sections: [...f.sections, { id, label: label || `${String(f.sections.length + 1).padStart(2, "0")} | NEW SECTION`, rowHead: "Parameter", type: "number", cols, rows: [{ id: "r1", label: "Parameter 1" }] }],
  }));
}
export const pfSetSection = (fmt, secId, patch) => secEdit(fmt, secId, (s) => ({ ...s, ...patch }));
export const pfRemoveSection = (fmt, secId) => edit(fmt, (f) => ({ ...f, sections: f.sections.filter((s) => !sameId(s.id, secId)) }));
export const pfMoveSection = (fmt, secId, dir) => edit(fmt, (f) => ({ ...f, sections: move(f.sections, f.sections.findIndex((s) => sameId(s.id, secId)), dir) }));
export const pfAddRow = (fmt, secId, label = "", group = "", id = pfNewId("r")) => secEdit(fmt, secId, (s) => (s.rows.length >= PF_MAX.rows ? s : {
  ...s, rows: [...s.rows, { id, label: label || `Row ${s.rows.length + 1}`, ...((group || (s.rows.length && s.rows[s.rows.length - 1].group)) ? { group: group || s.rows[s.rows.length - 1].group } : {}) }],
}));
export const pfSetRow = (fmt, secId, rowId, patch) => secEdit(fmt, secId, (s) => ({ ...s, rows: s.rows.map((r) => (sameId(r.id, rowId) ? { ...r, ...patch } : r)) }));
export const pfRemoveRow = (fmt, secId, rowId) => secEdit(fmt, secId, (s) => ({ ...s, rows: s.rows.filter((r) => !sameId(r.id, rowId)) }));
export const pfMoveRow = (fmt, secId, rowId, dir) => secEdit(fmt, secId, (s) => ({ ...s, rows: move(s.rows, s.rows.findIndex((r) => sameId(r.id, rowId)), dir) }));
export const pfAddCol = (fmt, secId, label = "", id = pfNewId("c")) => secEdit(fmt, secId, (s) => (s.cols.length >= PF_MAX.cols ? s : { ...s, cols: [...s.cols, { id, label: label || `Column ${s.cols.length + 1}` }] }));
export const pfSetCol = (fmt, secId, colId, label) => secEdit(fmt, secId, (s) => ({ ...s, cols: s.cols.map((c) => (sameId(c.id, colId) ? { ...c, label } : c)) }));
export const pfRemoveCol = (fmt, secId, colId) => secEdit(fmt, secId, (s) => (s.cols.length <= 1 ? s : { ...s, cols: s.cols.filter((c) => !sameId(c.id, colId)) }));

/** "4 sections · 29 rows" — the pill on the BOM screen. */
export function pfSummary(fmt) {
  if (!pfIsFormat(fmt)) return "";
  const rows = fmt.sections.reduce((n, s) => n + s.rows.length, 0);
  return `${fmt.sections.length} section${fmt.sections.length === 1 ? "" : "s"} · ${rows} row${rows === 1 ? "" : "s"}`;
}

/** BOMs whose format can be copied into bomKey (owner 11:41: "copy the format from another BOM"): [{ key, label, fmt }]. */
export function pfCopySources(bomDefs, bomKey) {
  const defs = bomDefs || {};
  const out = [];
  for (const k of Object.keys(defs).sort()) {
    const d = defs[k];
    if (k === bomKey || !d || d.retiredAt) continue;
    const fmt = pfOfBom(k, d);
    if (fmt) out.push({ key: k, label: d.label || "", fmt });
  }
  return out;
}

/** Same format? (Unsaved-changes check of the paper editor.) */
export function pfSame(a, b) {
  const n = (x) => JSON.stringify(x == null ? null : pfNormalize(x));
  return n(a) === n(b);
}

// ── Filling help (owner 2027-01-02 13:46 "फटाफट, अच्छे से, बिना गलती के"): warn, never block ──
/** Usual ranges by row name: a value outside gets an amber hint; the certificate can still be confirmed. */
export const PF_HINTS = [[/frequency/i, 0, 100], [/thickness/i, 0, 50]];
/** "" | "Numbers only" | "Usually 0–100" for one typed value. */
export function pfHint(sec, row, value) {
  const v = String(value == null ? "" : value).trim();
  if (!v || !sec || sec.type !== "number") return "";
  const n = Number(v.replace(",", "."));
  if (!Number.isFinite(n)) return "Numbers only";
  const r = PF_HINTS.find(([re]) => re.test((row && row.label) || ""));
  return r && (n < r[1] || n > r[2]) ? `Usually ${r[1]}–${r[2]}` : "";
}
/** Empty typed header fields and value cells, in reading order: [{ key, label, sec }] (key = data-tcp-cell / data-tcp-head value). */
export function pfEmpty(cert, fmt) {
  if (!pfIsFormat(fmt)) return [];
  const out = [];
  for (const h of fmt.header) if (!h.auto && !pfHeadValue(h, cert, null).trim()) out.push({ key: `head:${h.id}`, label: h.label, sec: "Header" });
  for (const s of fmt.sections) for (const r of s.rows) for (const c of s.cols) {
    if (!pfCell(cert, s.id, r.id, c.id).trim()) out.push({ key: pfCellKey(s.id, r.id, c.id), label: `${r.group ? `${r.group} · ` : ""}${r.label} · ${c.label}`, sec: s.label });
  }
  return out;
}
