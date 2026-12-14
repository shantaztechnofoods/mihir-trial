// 2026-12-14 — owner 12:16 / 12:18 (Trial Certificate is LOCKED; layout-only change approved):
// "मोबाइल में ट्रायल रिपोर्ट अच्छे से नहीं भर पा रहे" — on a phone the Speed 1 / 2 / 3 table did not
// fit and would not swipe. On a phone the form is now filled step by step (Details → Speed 1 →
// Speed 2 → Speed 3 → Bhakhri → Check points → Electrical → Sign) with full-width number boxes.
// These tests prove the SAVED CERTIFICATE SHAPE IS UNCHANGED: the phone boxes write exactly the
// same paths as the desktop table, nothing more, nothing less, through the same upd(path, value).
import test from "node:test";
import assert from "node:assert/strict";
import { loadJsx } from "./helpers/renderJsx.mjs";
import { readSrc } from "./helpers/source.mjs";

const M = await loadJsx({
  Sheet: "src/modules/trial-certificate/TrialCertificateSheet.jsx",
  Phone: "src/modules/trial-certificate/TcPhoneForm.jsx",
  Steps: "src/modules/trial-certificate/tcPhoneSteps.js",
  Srm: "src/modules/trial-certificate/srmCertRules.js",
});
const { mkTrialCert, TC_FRQ_FIELDS, TC_TIMING_FIELDS, TC_SPEEDS, TRIAL_CHECKPOINTS } = M.Sheet;

// The modal's own upd(path, value) — copied verbatim; the source check below keeps it in step.
const upd = (prev, path, val) => {
  const next = { ...prev };
  const keys = path.split(".");
  let cur = next;
  for (let i = 0; i < keys.length - 1; i++) { cur[keys[i]] = { ...cur[keys[i]] }; cur = cur[keys[i]]; }
  cur[keys[keys.length - 1]] = val;
  return next;
};
const leaves = (o, pre = "") => Object.entries(o).flatMap(([k, v]) =>
  (v && typeof v === "object" ? leaves(v, `${pre}${k}.`) : [`${pre}${k}`]));
const fieldsIn = (html) => [...html.matchAll(/data-tc-field="([^"]+)"/g)].map((m) => m[1]);
const noop = () => {};

test("modal upd(path, value) is unchanged (phone and desktop share it)", () => {
  const src = readSrc("src/modules/trial-certificate/TrialCertificateModal.jsx");
  assert.match(src, /const upd = \(path, val\) => \{\s*dirtyRef\.current = true;\s*setCert\(\(prev\) => \{\s*const next = \{ \.\.\.prev \};\s*const keys = path\.split\("\."\);/);
});

test("phone Speed 1 / 2 / 3 + Bhakhri boxes cover exactly the khakhraMode / bakhriMode fields", () => {
  const cert = mkTrialCert();
  const phone = [];
  for (const [s] of TC_SPEEDS) {
    phone.push(...fieldsIn(M.render(M.Phone.TcPhoneModeFields, { cert, upd: noop, base: `khakhraMode.${s}`, frqFields: TC_FRQ_FIELDS, timingFields: TC_TIMING_FIELDS })));
  }
  phone.push(...fieldsIn(M.render(M.Phone.TcPhoneModeFields, { cert, upd: noop, base: "bakhriMode", frqFields: TC_FRQ_FIELDS, timingFields: TC_TIMING_FIELDS })));
  const want = leaves(cert).filter((p) => /^(khakhraMode|bakhriMode)\./.test(p));
  assert.equal(want.length, 40);
  assert.deepEqual([...phone].sort(), [...want].sort());
  assert.equal(new Set(phone).size, phone.length, "no box twice");
});

test("phone check points cover exactly the checkPoints fields; number boxes use the decimal keypad", () => {
  const cert = mkTrialCert();
  const html = M.render(M.Phone.TcPhoneCheckPoints, { cert, upd: noop, checkpoints: TRIAL_CHECKPOINTS });
  assert.deepEqual(fieldsIn(html).sort(), Object.keys(cert.checkPoints).map((k) => `checkPoints.${k}`).sort());
  const textInputs = [...html.matchAll(/<input(?![^>]*type="checkbox")[^>]*>/g)].map((m) => m[0]);
  assert.ok(textInputs.length >= 6);
  for (const i of textInputs) assert.match(i, /inputMode="decimal"|inputmode="decimal"/i);
  const modeHtml = M.render(M.Phone.TcPhoneModeFields, { cert, upd: noop, base: "khakhraMode.speed2", frqFields: TC_FRQ_FIELDS, timingFields: TC_TIMING_FIELDS });
  assert.equal((modeHtml.match(/inputMode="decimal"/gi) || []).length, 10);
});

test("a certificate filled on the phone has the SAME shape as one filled on the desktop", () => {
  const base = mkTrialCert();
  const all = [];
  for (const [s] of TC_SPEEDS) all.push(...fieldsIn(M.render(M.Phone.TcPhoneModeFields, { cert: base, upd: noop, base: `khakhraMode.${s}`, frqFields: TC_FRQ_FIELDS, timingFields: TC_TIMING_FIELDS })));
  all.push(...fieldsIn(M.render(M.Phone.TcPhoneModeFields, { cert: base, upd: noop, base: "bakhriMode", frqFields: TC_FRQ_FIELDS, timingFields: TC_TIMING_FIELDS })));
  all.push(...fieldsIn(M.render(M.Phone.TcPhoneCheckPoints, { cert: base, upd: noop, checkpoints: TRIAL_CHECKPOINTS })));
  all.push("electricalLoad.rPhase", "electricalLoad.yPhase", "electricalLoad.bPhase");
  // Desktop paths, written the way the desktop table builds them.
  const desk = [
    ...TC_SPEEDS.flatMap(([s]) => [...TC_FRQ_FIELDS.map(([f]) => `khakhraMode.${s}.${f}`), ...TC_TIMING_FIELDS.map(([p, sf]) => `khakhraMode.${s}.${p}.${sf}`)]),
    ...TC_FRQ_FIELDS.map(([f]) => `bakhriMode.${f}`), ...TC_TIMING_FIELDS.map(([p, sf]) => `bakhriMode.${p}.${sf}`),
    ...TRIAL_CHECKPOINTS.flatMap((cp) => (cp.type === "range" ? ["checkPoints.thicknessWeightFrom", "checkPoints.thicknessWeightTo"] : [`checkPoints.${cp.key}`])),
    "electricalLoad.rPhase", "electricalLoad.yPhase", "electricalLoad.bPhase",
  ];
  const val = (p) => (typeof M.Steps.tcGetPath(base, p) === "boolean" ? true : "12.5");
  const fill = (paths) => paths.reduce((c, p) => upd(c, p, val(p)), { ...base });
  const phoneCert = fill(all), deskCert = fill(desk);
  assert.equal(JSON.stringify(phoneCert), JSON.stringify(deskCert), "byte-identical certificate");
  assert.deepEqual(leaves(phoneCert), leaves(base), "no new key, no missing key, same order");
});

test("step lists, dots and cylinder groups", () => {
  const S = M.Steps;
  assert.deepEqual(S.TC_PHONE_STEPS_STD.map((x) => x[0]), ["details", "speed1", "speed2", "speed3", "bhakhri", "checks", "electrical", "sign"]);
  assert.deepEqual(S.TC_PHONE_STEPS_SRM.map((x) => x[0]), ["details", "speed1", "speed2", "speed3", "bhakhri", "checks", "electrical", "inspection", "sign"]);
  assert.equal(S.tcDotState({ done: 0, total: 10 }), "empty");
  assert.equal(S.tcDotState({ done: 3, total: 10 }), "part");
  assert.equal(S.tcDotState({ done: 10, total: 10 }), "done");
  assert.deepEqual(S.tcCylinderGroups(TC_TIMING_FIELDS).map((g) => [g[0], g[1], g[2].map((x) => x[0])]),
    [["cutter", "CUTTER", ["onTm", "onDly"]], ["cyl2", "CYL-2", ["onTm", "onDly"]], ["cyl3", "CYL-3", ["onTm", "onDly"]]]);
  assert.equal(S.tcClampStep(-1, 8), 0); assert.equal(S.tcClampStep(99, 8), 7);
  const cert = mkTrialCert();
  const f = M.Phone.tcStepFills({ cert, isSrm: false, frqFields: TC_FRQ_FIELDS, timingFields: TC_TIMING_FIELDS, checkpoints: TRIAL_CHECKPOINTS });
  assert.deepEqual(f.speed1, { done: 0, total: 10 });
  const c2 = upd(upd(cert, "khakhraMode.speed2.mainFrq", "40"), "khakhraMode.speed2.cutter.onTm", "2");
  assert.deepEqual(M.Phone.tcStepFills({ cert: c2, isSrm: false, frqFields: TC_FRQ_FIELDS, timingFields: TC_TIMING_FIELDS, checkpoints: TRIAL_CHECKPOINTS }).speed2, { done: 2, total: 10 });
  const srm = M.Phone.tcStepFills({ cert: M.Srm.mkSrmCert("2026-12-14"), isSrm: true });
  assert.deepEqual(srm.speed3, { done: 0, total: 10 });
  assert.equal(srm.details.done, 1);
});

test("desktop keeps the tables; the phone layout is switched only below 640 px", () => {
  const src = readSrc("src/modules/trial-certificate/TrialCertificateModal.jsx");
  assert.match(src, /\{!phone && \(<>\s*<section className=\{TC_CARD\}>\s*<TcSectionHead title="Parameter Set Value — Khakhra Mode" \/>/);
  assert.match(src, /<table className="w-full min-w-\[520px\] border-collapse text-\[12px\]">/, "desktop Khakhra table unchanged");
  assert.equal(M.Steps.TC_PHONE_MAX, 639.98);
  assert.match(M.Phone.TC_PHONE_CSS, /^@media \(max-width:639\.98px\)\{/);
});
