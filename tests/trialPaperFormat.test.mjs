// 2027-01-02 (owner 11:32 + 11:41) — paper trial certificate format per BOM (utils/trialPaperFormat.js):
// the format model, the M-20 / R-20 seed (exactly the staff's paper sheet), storage inside the BOM's trial
// template json (no migration; kept by normalizeTrialTemplate and the BOM save handler; shared by linked BOMs),
// the editor helpers (add / rename / remove / move sections, rows, columns, header fields; number / text / yes-no;
// copy from another BOM), the fill rules (joined machines use ONE format + certificate; old certificates and BOMs
// without a format stay unchanged) and the screens rendered with esbuild (form: laptop table + phone cards;
// print sheet like the paper; BOM editor).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { loadJsx } from "./helpers/renderJsx.mjs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: { isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "x", SUPABASE_ANON_KEY: "x", USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "t", APP_ENV: "test" },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: false }) },
});
const P = await import("../src/utils/trialPaperFormat.js");
const T = await import("../src/utils/trialTemplate.js");
const { createBomTrialTemplateHandlers } = await import("../src/modules/bom/trialTemplateHandlers.js");
const { certModalSeed } = await import("../src/modules/machine-tracker/mtBugsA1224.js");

const J = await loadJsx({
  Sheet: "src/modules/trial-certificate/TrialCertificateSheet.jsx",
  Fields: "src/modules/trial-certificate/TcPaperFields.jsx",
  Modal: "src/modules/trial-certificate/TrialCertificateModal.jsx",
  Bom: "src/modules/bom/BomPaperFormat.jsx",
  Step: "src/modules/bom/BomTrialReport.jsx",
  Rpt: "src/modules/reports/reportFormat.js",
});

test("seed = the staff's paper sheet (M-20 SZKM20102608 9): header, Khakhra 4×3, cylinder timing 9×2 in 3 speed sets, Bhakhri 4×1 and 3×2", () => {
  const f = P.pfKhakhraPreset();
  assert.equal(f.title, "MACHINE TRIAL CERTIFICATE");
  assert.equal(f.subtitle, "Khakhra Making Machine | Parameter Set Value & Trial Record");
  assert.deepEqual(f.header.map((h) => h.label), ["Equipment", "Model No.", "Customer / Project", "Sr. No.", "Trial Date", "Trial Location"]);
  assert.deepEqual(f.header.map((h) => h.auto || ""), ["equipment", "model", "", "serial", "trialDate", ""]);
  const [k, kc, b, bc] = f.sections;
  assert.equal(k.label, "01 | PARAMETER SET VALUE – KHAKHRA MODE");
  assert.deepEqual(k.rows.map((r) => r.label), ["Main Frequency", "Reverse Frequency", "Jog Frequency", "Thickness"]);
  assert.deepEqual(k.cols.map((c) => c.label), ["Speed 1", "Speed 2", "Speed 3"]);
  assert.equal(kc.label, "CYLINDER TIMING – KHAKHRA MODE");
  assert.equal(kc.groupHead, "Speed set");
  assert.deepEqual(kc.cols.map((c) => c.label), ["On Time", "On Delay"]);
  assert.deepEqual(kc.rows.map((r) => `${r.group}/${r.label}`), ["Speed 1/Cutter", "Speed 1/CYL-2", "Speed 1/CYL-3", "Speed 2/Cutter", "Speed 2/CYL-2", "Speed 2/CYL-3", "Speed 3/Cutter", "Speed 3/CYL-2", "Speed 3/CYL-3"]);
  assert.equal(b.label, "02 | PARAMETER SET VALUE – BHAKHRI MODE");
  assert.deepEqual(b.cols.map((c) => c.label), ["Set Value"]);
  assert.equal(b.rows.length, 4);
  assert.deepEqual(bc.rows.map((r) => r.label), ["Cutter", "CYL-2", "CYL-3"]);
  assert.deepEqual(P.pfGroupSpans(kc).map((x) => x.groupSpan), [3, 0, 0, 3, 0, 0, 3, 0, 0]);
  assert.equal(P.pfSummary(f), "4 sections · 20 rows");
});

test("which BOM uses it: M-20 and R-20 seeded; other BOMs keep today's certificate; own / off stored in trialTemplate.paper", () => {
  assert.ok(P.pfOfBom("M-20", {}) && P.pfOfBom("R-20", null), "seeded");
  assert.equal(P.pfOfBom("M-10", { label: "x" }), null, "no format = today's certificate");
  assert.equal(P.pfBomState("M-10", {}), "none");
  assert.equal(P.pfBomState("M-20", {}), "seed");
  assert.equal(P.pfOfBom("M-20", { trialTemplate: { sections: [], paper: { off: true } } }), null, "Use standard certificate");
  assert.equal(P.pfBomState("M-20", { trialTemplate: { sections: [], paper: { off: true } } }), "off");
  const own = P.pfAddSection(P.pfBlank(), "single", "Extra");
  assert.equal(P.pfBomState("M-10", { trialTemplate: { sections: [], paper: own } }), "own");
  assert.equal(P.pfOfBom("M-10", { trialTemplate: { sections: [], paper: own } }).sections.at(-1).label, "Extra");
  // garbage never crashes
  for (const bad of [null, 1, "x", [], { sections: "no" }]) assert.equal(P.pfNormalize(bad), null);
});

test("storage: no migration — normalizeTrialTemplate keeps paper; the Standard template logic never sees it", () => {
  const tpl = { ...T.defaultTrialTemplate(), paper: P.pfKhakhraPreset() };
  const n = T.normalizeTrialTemplate(tpl);
  assert.deepEqual(n.paper, P.pfKhakhraPreset());
  assert.ok(Array.isArray(n.sections), "RPC bom_save_trial_template needs sections[] — still there");
  assert.equal(T.isDefaultTrialTemplate(n), false, "a BOM with a paper format is stored (not null)");
  assert.equal(T.isDefaultTrialTemplate(P.pfStripPaper(n)), true, "its Standard form is still the full form");
  assert.equal(T.ttTemplateForFill(P.pfStripPaperBom({ trialTemplate: n }), null, false), null, "Standard form unchanged for BOMs with only a paper format");
  assert.equal(T.normalizeTrialTemplate(T.defaultTrialTemplate()).paper, undefined, "old templates unchanged");
  assert.deepEqual(T.normalizeTrialTemplate({ sections: [], paper: { off: true } }).paper, { off: true });
});

test("BOM save handler (local): paper format saved to the BOM AND its linked BOM, audit bom_trial_template_updated", async () => {
  let defs = { "M-20": { label: "M", trialLinkGroup: "g" }, "R-20": { label: "R", trialLinkGroup: "g" } };
  const audits = [];
  const h = createBomTrialTemplateHandlers({ bomDefs: defs, setBomDefs: (fn) => { defs = fn(defs); }, logAudit: (a) => audits.push(a), canDo: () => true });
  const fmt = P.pfAddRow(P.pfKhakhraPreset(), "bpar", "Oil Temp");
  const r = await h.handleSaveBomTrialTemplate("M-20", { ...T.defaultTrialTemplate(), paper: fmt });
  assert.ok(r.success);
  assert.equal(defs["R-20"].trialTemplate.paper.sections[2].rows.at(-1).label, "Oil Temp", "linked R-20 shares it");
  assert.equal(audits.at(-1).type, "bom_trial_template_updated");
  const no = createBomTrialTemplateHandlers({ bomDefs: defs, setBomDefs() {}, logAudit() {}, canDo: () => false });
  assert.equal((await no.handleSaveBomTrialTemplate("M-20", { paper: fmt })).success, false, "outward.editBOM still required");
});

test("editor helpers: add / rename / remove / move sections, rows, columns, header fields; types; limits; copy from another BOM", () => {
  let f = P.pfKhakhraPreset();
  f = P.pfSetTitle(f, "TRIAL SHEET", "Sub");
  assert.equal(f.title, "TRIAL SHEET");
  f = P.pfAddHeader(f, "Customer phone", "hph");
  assert.equal(f.header.at(-1).label, "Customer phone");
  f = P.pfSetHeader(f, "hph", { label: "Phone", auto: "serial" });
  assert.equal(f.header.at(-1).auto, "serial");
  f = P.pfMoveHeader(f, "hph", -1);
  assert.equal(f.header.at(-2).id, "hph");
  f = P.pfRemoveHeader(f, "hph");
  assert.ok(!f.header.some((h) => h.id === "hph"));
  f = P.pfAddSection(f, "table", "03 | CHECKS", "chk");
  assert.deepEqual(f.sections.at(-1).cols.map((c) => c.label), ["Speed 1", "Speed 2", "Speed 3"]);
  f = P.pfSetSection(f, "chk", { type: "yesno", label: "03 | SAFETY CHECKS" });
  assert.equal(f.sections.at(-1).type, "yesno");
  f = P.pfAddRow(f, "chk", "Guard fitted", "", "rg");
  f = P.pfSetRow(f, "chk", "rg", { label: "Guard fitted OK" });
  f = P.pfMoveRow(f, "chk", "rg", -1);
  assert.equal(f.sections.at(-1).rows[0].label, "Guard fitted OK");
  f = P.pfAddCol(f, "chk", "Speed 4", "c4");
  f = P.pfSetCol(f, "chk", "c4", "Max speed");
  assert.equal(f.sections.at(-1).cols.at(-1).label, "Max speed");
  f = P.pfRemoveCol(f, "chk", "c4");
  assert.equal(f.sections.at(-1).cols.length, 3);
  let one = P.pfAddSection(P.pfBlank(), "single", "", "one");
  for (const c of one.sections.at(-1).cols) one = P.pfRemoveCol(one, "one", c.id);
  assert.equal(one.sections.at(-1).cols.length, 1, "a section keeps at least one column");
  f = P.pfMoveSection(f, "chk", -1);
  assert.equal(f.sections.at(-2).id, "chk");
  f = P.pfRemoveRow(f, "chk", "rg");
  f = P.pfRemoveSection(f, "chk");
  assert.equal(f.sections.length, 4);
  // cylinder rows: a new row continues the last group
  assert.equal(P.pfAddRow(P.pfKhakhraPreset(), "kcyl", "CYL-4").sections[1].rows.at(-1).group, "Speed 3");
  // limits
  let big = P.pfBlank();
  for (let i = 0; i < 60; i++) big = P.pfAddRow(big, big.sections[0].id);
  assert.equal(big.sections[0].rows.length, P.PF_MAX.rows);
  // types offered
  assert.deepEqual(P.PF_CELL_TYPES.map(([t]) => t), ["number", "text", "yesno"]);
  // copy from another BOM: seeded + own formats, never itself or archived ones
  const defs = { "M-20": {}, "R-20": {}, "M-10": { label: "M10" }, "X-1": { trialTemplate: { sections: [], paper: P.pfBlank() } }, "OLD": { retiredAt: "2026", trialTemplate: { sections: [], paper: P.pfBlank() } } };
  assert.deepEqual(P.pfCopySources(defs, "M-10").map((x) => x.key), ["M-20", "R-20", "X-1"]);
  assert.deepEqual(P.pfCopySources(defs, "M-20").map((x) => x.key), ["R-20", "X-1"]);
  assert.ok(P.pfSame(P.pfKhakhraPreset(), P.pfKhakhraPreset()) && !P.pfSame(P.pfKhakhraPreset(), f.title === "x" ? null : P.pfBlank()));
  assert.ok(P.pfSame(undefined, null));
});

test("fill rules: own BOM, joined set (fill ONCE — the saved certificate's copy wins), corrections and SRM unchanged", () => {
  const f20 = P.pfKhakhraPreset();
  assert.ok(P.pfFormatForFill({ bomKey: "M-20", bomDef: {} }));
  assert.equal(P.pfFormatForFill({ bomKey: "M-10", bomDef: {} }), null, "no format → today's form");
  assert.equal(P.pfFormatForFill({ bomKey: "M-20", bomDef: {}, isSrm: true }), null, "SRM keeps SRM");
  // joined: R-20 opened, but a plain BOM joined with a BOM that has a format → that format
  const custom = P.pfAddSection(P.pfBlank(), "single", "MY SECTION");
  const defs = { "K-1": { trialTemplate: { sections: [], paper: custom } } };
  const got = P.pfFormatForFill({ bomKey: "D-1", bomDef: {}, members: [{ bomKey: "D-1" }, { bomKey: "K-1" }], bomDefs: defs });
  assert.equal(got.sections.at(-1).label, "MY SECTION");
  // a certificate saved by the other member carries its copy → every member opens exactly that
  const saved = P.pfCertWithFormat({ trialDate: "2027-01-01", paper: { cells: { [P.pfCellKey("kpar", "main", "sp1")]: "35" } } }, f20);
  assert.deepEqual(P.pfFormatForFill({ bomKey: "D-1", bomDef: {}, initialCert: saved }), f20);
  // correction of an old certificate (no copy) stays on its old form even on M-20
  assert.equal(P.pfFormatForFill({ bomKey: "M-20", bomDef: {}, initialCert: { trialDate: "x" }, editOnly: true }), null);
  assert.equal(P.pfCertFormat({ form: "srm", paperFormat: f20 }), null);
  assert.equal(P.pfCell(saved, "kpar", "main", "sp1"), "35");
  assert.deepEqual(P.pfFill(saved, f20), { done: 1, total: 2 + 4 * 3 + 9 * 2 + 4 + 3 * 2 });
});

const machine = { id: 9, bomKey: "M-20", bomLabel: "Khakhra Making Machine", serialNo: "SZKM20102608", stage: "Trial", currentDepartment: "Trial", history: [] };
const filled = () => {
  const cells = {};
  const put = (s, r, c, v) => { cells[P.pfCellKey(s, r, c)] = v; };
  put("kpar", "main", "sp1", "35"); put("kpar", "main", "sp2", "45"); put("kpar", "main", "sp3", "55");
  put("kpar", "thick", "sp2", "12.85"); put("kcyl", "s1cut", "on", "2"); put("kcyl", "s1cut", "dly", "3"); put("bpar", "main", "set", "20"); put("bcyl", "c3", "on", "14");
  return P.pfCertWithFormat({ trialDate: "2027-01-01", trialByName: "Ravi", paper: { head: { customer: "ABC Foods", location: "Factory" }, cells } }, P.pfKhakhraPreset());
};

test("print sheet: looks like the paper (title, header, tables, speed-set groups, values) — old certificates unchanged", () => {
  const h = J.render(J.Sheet.TrialCertificateSheet, { machine, cert: filled() });
  assert.ok(h.includes("data-tc-paper-sheet"));
  for (const s of ["MACHINE TRIAL CERTIFICATE", "Khakhra Making Machine | Parameter Set Value &amp; Trial Record", "Customer / Project", "ABC Foods", "Trial Location", "SZKM20102608",
    "01 | PARAMETER SET VALUE – KHAKHRA MODE", "CYLINDER TIMING – KHAKHRA MODE", "Speed set", "02 | PARAMETER SET VALUE – BHAKHRI MODE", "Set Value", "12.85", "Machine Set and Trial By"]) assert.ok(h.includes(s), s);
  assert.match(h, /rowSpan="3"|rowspan="3"/, "Speed 1 spans its 3 cylinder rows");
  const emb = J.render(J.Sheet.TrialCertificateSheet, { machine, cert: filled(), embedded: true });
  assert.ok(emb.includes("data-tc-paper-sheet") && emb.includes("12.85") && !emb.includes("tc-title"), "report (embedded) shows the same tables");
  const old = J.render(J.Sheet.TrialCertificateSheet, { machine, cert: { trialDate: "2026-12-01", khakhraMode: {}, bakhriMode: {}, checkPoints: {}, electricalLoad: {} } });
  assert.ok(!old.includes("data-tc-paper-sheet") && old.includes("Bhakhri Mode"), "old certificate prints as before");
});

test("form: laptop = paper table with number boxes; phone = one card per row, big boxes, number keypad; yes-no buttons", () => {
  const cert = filled();
  const fmt = P.pfCertFormat(cert);
  const upd = () => {};
  const lap = J.render(J.Fields.TcPaperFields, { machine, cert, upd, fmt, phone: false });
  assert.ok(lap.includes('data-tcp-layout="table"') && lap.includes("<table"));
  assert.ok(lap.includes('data-tcp-cell="kpar~main~sp1"') && lap.includes('value="35"') && lap.includes('inputMode="decimal"'));
  assert.ok(lap.includes('data-tcp-head="customer"') && lap.includes('value="ABC Foods"'));
  const ph = J.render(J.Fields.TcPaperFields, { machine, cert, upd, fmt, phone: true });
  assert.ok(ph.includes('data-tcp-layout="phone"') && !ph.includes("<table"), "no tables on a phone");
  assert.equal((ph.match(/data-tcp-card="kcyl~/g) || []).length, 9, "9 cylinder cards");
  assert.ok(ph.includes('data-tcp-single=""'), "single-value rows as lines");
  assert.ok(ph.includes('enterKeyHint="next"'));
  const yn = P.pfSetSection(fmt, "bcyl", { type: "yesno" });
  const hy = J.render(J.Fields.TcPaperFields, { machine, cert, upd, fmt: yn, phone: true });
  assert.ok(hy.includes('data-yn="Yes"') && hy.includes('data-yn="No"'));
});

test("certificate modal: M-20 opens in the paper format, M-10 keeps today's form, SRM keeps SRM", () => {
  const base = { nowTick: Date.now(), workflow: null, busy: false, onClose() {}, onSubmit() {}, company: null, machineLog: [] };
  const h20 = J.render(J.Modal.TrialCertificateModal, { ...base, machine, bomDef: { label: "K" } });
  assert.ok(h20.includes("Paper format"), "header says Paper format");
  assert.ok(!h20.includes("Parameter Set Value — Khakhra Mode"), "standard tables not shown");
  assert.ok(h20.includes("Machine Set and Trial By"), "sign-off stays");
  const h10 = J.render(J.Modal.TrialCertificateModal, { ...base, machine: { ...machine, bomKey: "M-10" }, bomDef: { label: "K" } });
  assert.ok(!h10.includes("Paper format") && h10.includes("Parameter Set Value — Khakhra Mode"));
  const hs = J.render(J.Modal.TrialCertificateModal, { ...base, machine, bomDef: { label: "K", trialCertForm: "srm" } });
  assert.ok(!hs.includes("Paper format"));
});

test("BOM editor renders: state pill, edit / standard / copy / undo / cancel / save buttons, preview", () => {
  const tpl = T.normalizeTrialTemplate(T.defaultTrialTemplate());
  const common = { tpl, setTpl() {}, save() {}, bomDefs: { "M-20": {}, "D-1": {} } };
  const seed = J.render(J.Bom.BomPaperFormat, { p: { ...common, bomKey: "M-20" } });
  assert.ok(seed.includes('data-bpf-state="seed"') && seed.includes("ON · 4 sections · 20 rows"));
  for (const s of ["Edit format", "Use standard certificate", "Save paper format", "Undo", "Cancel changes"]) assert.ok(seed.includes(s), s);
  const none = J.render(J.Bom.BomPaperFormat, { p: { ...common, bomKey: "D-1" } });
  assert.ok(none.includes("OFF · standard certificate") && none.includes("Use Khakhra paper format") && none.includes("Start a blank format"));
  assert.ok(none.includes("Copy the format from another BOM") && none.includes('value="M-20"'));
  assert.ok(seed.includes("Preview"), "Preview button (owner 12:30)");
  // the Trial report tab still has today's builder, and the pill ignores the paper format
  const step = J.render(J.Step.BomTrialReportStep, { bomKey: "M-20", bom: { trialTemplate: { ...tpl, paper: P.pfKhakhraPreset() } }, bomDefs: {}, canEdit: true, onSave() {} });
  assert.ok(step.includes("Full standard form") && step.includes("Save trial report"));
});

test("review B1: an EXISTING standard certificate never turns into an empty paper form (correction AND Finish → Ready send, own or joined partner's)", () => {
  const old = { trialDate: "2026-12-20", khakhraMode: { speed1: { mainFrq: "35" } }, trialByName: "Old" };
  // correction (editOnly) and the send path (editOnly = false, machine-tracker finishCertSeed) both keep the old form
  assert.equal(P.pfFormatForFill({ bomKey: "M-20", bomDef: {}, initialCert: old, editOnly: true }), null);
  assert.equal(P.pfFormatForFill({ bomKey: "M-20", bomDef: {}, initialCert: old }), null);
  const m20 = { id: 1, bomKey: "M-20", trialCertificate: old };
  const seed = certModalSeed({ machine: m20, editOnly: false }, null);
  assert.equal(seed, old, "Finish → Ready passes the saved certificate");
  assert.equal(P.pfFormatForFill({ bomKey: "M-20", bomDef: {}, initialCert: seed }), null, "send path keeps the standard form");
  // a joined machine without its own certificate carries the partner's standard one → standard form too
  const r20 = { id: 2, bomKey: "R-20" };
  const carried = certModalSeed({ machine: r20, editOnly: false }, [m20, r20]);
  assert.equal(carried, old);
  assert.equal(P.pfFormatForFill({ bomKey: "R-20", bomDef: {}, members: [m20, r20], bomDefs: { "M-20": {}, "R-20": {} }, initialCert: carried }), null);
  // brand-new fill (no certificate anywhere) → paper format
  assert.ok(P.pfFormatForFill({ bomKey: "M-20", bomDef: {}, initialCert: certModalSeed({ machine: { id: 3, bomKey: "M-20" }, editOnly: false }, null) }));
  // a certificate already in the paper format keeps it (joined set fills once)
  const paper = P.pfCertWithFormat({ trialDate: "2027-01-02" }, P.pfKhakhraPreset());
  assert.ok(P.pfFormatForFill({ bomKey: "R-20", bomDef: {}, initialCert: paper }));
});

test("review M3: a BOM whose definition is not loaded = no format (never the Khakhra seed when the admin may have turned it off)", () => {
  assert.equal(P.pfFormatForFill({ bomKey: "M-20", bomDef: null }), null, "own definition missing");
  assert.equal(P.pfFormatForFill({ bomKey: "D-1", bomDef: {}, members: [{ bomKey: "D-1" }, { bomKey: "R-20" }], bomDefs: {} }), null, "partner definition missing");
  assert.ok(P.pfFormatForFill({ bomKey: "D-1", bomDef: {}, members: [{ bomKey: "D-1" }, { bomKey: "R-20" }], bomDefs: { "R-20": {} } }), "partner loaded → its seed");
  const off = { trialTemplate: { sections: [], paper: { off: true } } };
  assert.equal(P.pfFormatForFill({ bomKey: "D-1", bomDef: {}, members: [{ bomKey: "D-1" }, { bomKey: "R-20" }], bomDefs: { "R-20": off } }), null, "partner turned off");
});

test("review M2: the customer report does not warn 'no check point results' for a paper-format certificate", () => {
  const warn = (cert) => J.Rpt.rptCustomerReview({ machine: { id: 1, status: "completed", trialCertificate: cert } }).some((x) => /no check point results/.test(x));
  assert.equal(warn(P.pfCertWithFormat({ trialDate: "2027-01-02" }, P.pfKhakhraPreset())), false);
  assert.equal(warn({ trialDate: "2027-01-02", checkPoints: {} }), true, "standard certificate still warned");
});

test("review lows: JSON clone, SRM BOM shows no editor, zero sections cannot be saved", () => {
  const f = P.pfKhakhraPreset();
  const c = P.pfClone(f);
  assert.deepEqual(c, f); assert.notEqual(c, f);
  const tpl = T.normalizeTrialTemplate(T.defaultTrialTemplate());
  const srm = J.render(J.Bom.BomPaperFormat, { p: { bomKey: "M-20", tpl, setTpl() {}, save() {}, isSrm: true } });
  assert.ok(srm.includes('data-bpf-state="srm"') && srm.includes("SRM certificate form") && !srm.includes("Edit format"));
  let empty = P.pfKhakhraPreset();
  for (const s of empty.sections.slice()) empty = P.pfRemoveSection(empty, s.id);
  const h = J.render(J.Bom.BomPaperFormat, { p: { bomKey: "D-1", tpl: { ...tpl, paper: empty }, setTpl() {}, save() {}, dirty: true } });
  assert.ok(h.includes("data-bpf-no-sections") && /disabled=""[^>]*data-bpf-save=""/.test(h), "save disabled with 0 sections");
});

test("fill help (owner 13:46): warn-only hints, empty boxes in reading order, progress counts", () => {
  const f = P.pfKhakhraPreset();
  const [kpar, kcyl] = f.sections;
  const row = (s, id) => s.rows.find((r) => r.id === id);
  assert.equal(P.pfHint(kpar, row(kpar, "main"), "150"), "Usually 0–100");
  assert.equal(P.pfHint(kpar, row(kpar, "main"), "35"), "");
  assert.equal(P.pfHint(kpar, row(kpar, "thick"), "60"), "Usually 0–50");
  assert.equal(P.pfHint(kpar, row(kpar, "thick"), "12,85"), "", "comma decimals accepted");
  assert.equal(P.pfHint(kpar, row(kpar, "thick"), "abc"), "Numbers only");
  assert.equal(P.pfHint(kcyl, row(kcyl, "s1cut"), "999"), "", "no range for cylinder timing");
  assert.equal(P.pfHint({ ...kpar, type: "text" }, row(kpar, "main"), "abc"), "", "text sections never hinted");
  const cert = P.pfCertWithFormat({ paper: { head: { customer: "A" }, cells: { [P.pfCellKey("kpar", "main", "sp1")]: "35" } } }, f);
  const empty = P.pfEmpty(cert, f);
  assert.equal(empty.length, 42 - 2);
  assert.equal(empty[0].key, "head:location", "typed header first");
  assert.equal(empty[1].key, P.pfCellKey("kpar", "main", "sp2"), "then row by row, speed by speed");
  assert.equal(empty.find((x) => x.key === P.pfCellKey("kcyl", "s2c2", "dly")).label, "Speed 2 · CYL-2 · On Delay");
  assert.deepEqual(P.pfFill(cert, f), { done: 2, total: 42 });
});
