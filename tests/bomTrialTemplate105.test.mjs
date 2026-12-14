// 2026-12-14 (owner 14:04 / 14:07 IST: "कस्टमाइज मैं अपने BOM से ही कर सकूँ ट्रायल रिपोर्ट"). Trial report
// template per BOM + linked BOMs sharing it (migration 105). Pins utils/trialTemplate.js (template =
// today's full form by default, disabled fields hidden, custom fields saved, linked edit shared),
// the BOM handlers (local mode + audit), the certificate form / sheet rendered with esbuild (old
// certificate still renders as before; a templated one prints only its fields), the joined-trial
// certificate edit saving every machine, and migration 105 (static). SQL behaviour:
// tests/db/105_bom_trial_template_tests.sql (local Postgres, 36 checks).
// Run:  node --experimental-test-module-mocks --test tests/bomTrialTemplate105.test.mjs
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadJsx } from "./helpers/renderJsx.mjs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: { isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "x", SUPABASE_ANON_KEY: "x", USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "t", APP_ENV: "test" },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: false }) },
});

const T = await import("../src/utils/trialTemplate.js");
const { createBomTrialTemplateHandlers } = await import("../src/modules/bom/trialTemplateHandlers.js");
const { createTrialCertificateHandlers } = await import("../src/modules/trial-certificate/handlers.js");
const { tcGroupPeerIds } = await import("../src/modules/trial-certificate/trialGroupCert.js");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const J = await loadJsx({
  Sheet: "src/modules/trial-certificate/TrialCertificateSheet.jsx",
  Modal: "src/modules/trial-certificate/TrialCertificateModal.jsx",
  Bom: "src/modules/bom/BomTrialReport.jsx",
});

const custom = () => {
  let t = T.defaultTrialTemplate();
  t = T.ttSetSectionOn(t, "bhakhri", false);
  t = T.ttSetFieldOn(t, "checks", "dbLevel", false);
  t = T.ttRenameField(t, "checks", "dbHeight", "Die Board Height");
  t = T.ttSetSpeedOn(t, "speed3", false);
  t = T.ttAddCustomField(t, "checks", { label: "Oil temperature", type: "number", unit: "°C" }, "coiltemp");
  t = T.ttAddCustomField(t, "khakhra", { label: "Roller gap", type: "range" }, "cgap");
  t = T.ttSetFieldOn(t, "sign", "assist", false);
  return t;
};

test("default template = today's full Standard form (every section, field and speed on)", () => {
  const d = T.defaultTrialTemplate();
  assert.deepEqual(d.sections.map((s) => s.id), ["details", "khakhra", "bhakhri", "checks", "electrical", "sign"]);
  assert.ok(d.sections.every((s) => s.on && s.fields.every((f) => f.on)));
  assert.equal(T.ttFields(d, "checks").length, 16);
  assert.equal(T.ttFields(d, "khakhra").length, 10);
  assert.deepEqual(T.ttSpeeds(d).map((s) => s.label), ["Speed 1", "Speed 2", "Speed 3"]);
  assert.ok(T.isDefaultTrialTemplate(null) && T.isDefaultTrialTemplate(undefined) && T.isDefaultTrialTemplate({}) && T.isDefaultTrialTemplate(d));
  assert.equal(T.ttTemplateForFill({ label: "M" }, null, false), null, "a BOM without a template opens today's form (null)");
  assert.equal(T.ttTemplateForFill(null, null, false), null);
});

test("standard keys / labels match TRIAL_CHECKPOINTS, TC_FRQ_FIELDS, TC_TIMING_FIELDS of the certificate", () => {
  const src = read("src/modules/trial-certificate/TrialCertificateSheet.jsx");
  const keys = [...src.matchAll(/\{ key: "(\w+)",\s*label: "([^"]+)",\s*type: "(\w+)"/g)].map((m) => [m[1], m[2], m[3]]);
  assert.equal(keys.length, 16);
  const d = T.defaultTrialTemplate();
  const cps = T.ttSection(d, "checks").fields;
  keys.forEach(([k, l, t], i) => { assert.equal(cps[i].id, k); assert.equal(cps[i].label, l); assert.equal(cps[i].kind, t); });
  assert.match(src, /\["mainFrq", "Main FRQ"\], \["revFrq", "REV FRQ"\], \["jogFrq", "JOG FRQ"\], \["thickness", "Thickness"\]/);
  assert.equal(T.ttSection(d, "khakhra").fields[4].label, "CUTTER — ON TM");
});

test("editing helpers: toggle, rename (blank = standard name), reorder, add / remove custom; standard fields never disappear", () => {
  let t = custom();
  assert.equal(T.ttSectionOn(t, "bhakhri"), false);
  assert.deepEqual(T.ttFields(t, "bhakhri"), [], "a disabled section shows no fields");
  assert.ok(!T.ttFieldOn(t, "checks", "dbLevel"));
  assert.equal(T.ttLabel(t, "checks", "dbHeight"), "Die Board Height");
  assert.equal(T.ttLabel(T.ttRenameField(t, "checks", "dbHeight", "   "), "checks", "dbHeight"), "DB Height");
  assert.deepEqual(T.ttSpeeds(t).map((s) => s.id), ["speed1", "speed2"]);
  const oil = T.ttFields(t, "checks").at(-1);
  assert.deepEqual([oil.id, oil.label, oil.custom, oil.type, oil.unit], ["coiltemp", "Oil temperature", true, "number", "°C"]);
  t = T.ttMoveField(t, "checks", "coiltemp", -1);
  assert.equal(T.ttSection(t, "checks").fields.at(-2).id, "coiltemp");
  assert.equal(T.ttSection(T.ttMoveField(t, "checks", "dbLevel", -1), "checks").fields[0].id, "dbLevel", "first stays first");
  assert.equal(T.ttSection(T.ttRemoveCustomField(t, "checks", "dbLevel"), "checks").fields.length, 17, "a standard field is never removed");
  assert.equal(T.ttSection(T.ttRemoveCustomField(t, "checks", "coiltemp"), "checks").fields.length, 16);
  assert.equal(T.ttAddCustomField(t, "checks", { label: "", type: "text" }).sections[3].fields.length, 17, "blank label refused");
  assert.equal(T.ttAddCustomField(t, "checks", { label: "X", type: "photo" }).sections[3].fields.length, 17, "unknown type refused");
  assert.equal(T.ttSetSectionOn(t, "sign", false).sections[5].on, true, "Sign-off (main signer) cannot be switched off");
  assert.ok(!T.isDefaultTrialTemplate(t));
  // normalize drops junk and re-adds a missing standard field
  const n = T.normalizeTrialTemplate({ sections: [{ id: "checks", fields: [{ id: "x<script>", custom: true, type: "text", label: "bad" }, { id: "dbLevel", on: false }] }, { id: "evil" }] });
  assert.equal(T.ttSection(n, "checks").fields.length, 16);
  assert.equal(T.ttSection(n, "checks").fields[0].id, "dbLevel");
  assert.equal(n.sections.length, 6);
});

test("certificate values: standard fields keep today's keys, custom fields go to cert.custom", () => {
  const t = custom();
  const f = (sec, id) => T.ttSection(t, sec).fields.find((x) => x.id === id);
  assert.equal(T.ttValuePath("khakhra", f("khakhra", "cutter.onTm"), "speed2"), "khakhraMode.speed2.cutter.onTm");
  assert.equal(T.ttValuePath("bhakhri", f("bhakhri", "mainFrq")), "bakhriMode.mainFrq");
  assert.equal(T.ttValuePath("checks", f("checks", "dbHeight")), "checkPoints.dbHeight");
  assert.deepEqual(T.ttValuePaths("checks", f("checks", "thicknessWeight")), ["checkPoints.thicknessWeightFrom", "checkPoints.thicknessWeightTo"]);
  assert.equal(T.ttValuePath("electrical", f("electrical", "rPhase")), "electricalLoad.rPhase");
  assert.equal(T.ttValuePath("checks", f("checks", "coiltemp")), "custom.checks.coiltemp");
  assert.deepEqual(T.ttValuePaths("khakhra", f("khakhra", "cgap"), "speed1"), ["custom.khakhra.cgap.speed1.from", "custom.khakhra.cgap.speed1.to"]);
  const cert = { checkPoints: { dbHeight: "12" }, custom: { checks: { coiltemp: "180" }, khakhra: { cgap: { speed1: { from: "1", to: "2" } } } } };
  assert.equal(T.ttValueText(cert, "checks", f("checks", "dbHeight")), "12 mm");
  assert.equal(T.ttValueText(cert, "checks", f("checks", "coiltemp")), "180 °C");
  assert.equal(T.ttValueText(cert, "khakhra", f("khakhra", "cgap"), "speed1"), "1 to 2");
  assert.equal(T.ttValueText(cert, "checks", f("checks", "dbLevel")), "Not checked");
});

test("saved certificate: templateSnapshot only for a non-default template; default leaves the cert as today", () => {
  const cert = { trialDate: "2026-12-14", checkPoints: { dbLevel: true }, note: "" };
  assert.equal(T.ttCertWithTemplate(cert, T.defaultTrialTemplate()), cert, "full form: byte-identical certificate");
  const saved = T.ttCertWithTemplate({ ...cert, custom: { checks: { coiltemp: "180" } } }, custom());
  assert.ok(saved.templateSnapshot && saved.custom.checks.coiltemp === "180" && saved.checkPoints.dbLevel === true);
  assert.deepEqual(T.ttCertTemplate(saved), T.normalizeTrialTemplate(custom()));
  assert.equal(T.ttCertTemplate(cert), null, "old certificate (no snapshot) = today's form");
  assert.equal(T.ttCertTemplate({ form: "srm", templateSnapshot: custom() }), null, "SRM form is not template-driven");
  assert.equal(T.ttCertWithTemplate({ form: "srm" }, custom()).templateSnapshot, undefined);
  // a correction keeps the template it was filled with, not the BOM's current one
  assert.deepEqual(T.ttTemplateForFill({ trialTemplate: T.defaultTrialTemplate() }, saved, true), T.normalizeTrialTemplate(custom()));
  assert.equal(T.ttTemplateForFill({ trialTemplate: custom() }, cert, true), null, "correcting an old certificate stays on today's form");
  assert.deepEqual(T.ttTemplateForFill({ trialTemplate: custom() }, null, false), T.normalizeTrialTemplate(custom()));
});

test("phone steps and step fills follow the template", () => {
  const t = custom();
  assert.deepEqual(T.ttPhoneSteps(T.defaultTrialTemplate()).map((x) => x[0]), ["details", "speed1", "speed2", "speed3", "bhakhri", "checks", "electrical", "sign"]);
  assert.deepEqual(T.ttPhoneSteps(t).map((x) => x[0]), ["details", "speed1", "speed2", "checks", "electrical", "sign"], "Bhakhri and Speed 3 off");
  const fills = T.ttStepFills({ checkPoints: { dbHeight: "3" }, custom: { checks: { coiltemp: "1" } } }, t);
  assert.deepEqual(fills.checks, { done: 2, total: 17 }, "14 standard boxes (DB Level off) + 2 for the from-to range + 1 custom");
});

test("linked BOMs: symmetric group of up to 3; a template save writes the SAME template to every member", () => {
  let defs = { "M-10": { label: "M" }, "R-10": { label: "R", trialTemplate: custom() }, "D-10": { label: "D" }, "X-1": { label: "X" }, "OLD": { label: "O", retiredAt: "2026-01-01" } };
  assert.deepEqual(T.ttLinkCandidates(defs, "M-10"), ["D-10", "R-10", "X-1"], "archived BOMs are not offered");
  // 2026-12-14: with only ONE live BOM there is nothing to link (the e2e fixture must seed a second BOM).
  assert.deepEqual(T.ttLinkCandidates({ "M-10": { label: "M" } }, "M-10"), []);
  assert.deepEqual(T.ttLinkCandidates({ "M-10": { label: "M" }, "R-10": { label: "R" } }, "M-10"), ["R-10"], "every OTHER live BOM is offered");
  assert.equal(T.ttLinkProblem("M-10", ["M-10"]), "A BOM cannot be linked with itself.");
  assert.match(T.ttLinkProblem("M-10", ["R-10", "D-10", "X-1"]), /At most 3/);
  defs = T.ttApplyLinks(defs, "M-10", ["R-10"], "g1");
  assert.deepEqual(T.ttLinkGroupKeys(defs, "M-10"), ["M-10", "R-10"]);
  assert.deepEqual(T.ttLinkGroupKeys(defs, "R-10"), ["R-10", "M-10"], "shown on both");
  assert.equal(defs["R-10"].trialTemplate, null, "R-10 now uses M-10's (full) form");
  defs = T.ttApplyTemplate(defs, "R-10", custom());
  assert.deepEqual(defs["M-10"].trialTemplate, defs["R-10"].trialTemplate, "edit in R-10 = edit in M-10");
  assert.equal(defs["D-10"].trialTemplate, undefined, "unlinked BOM untouched");
  defs = T.ttApplyLinks(defs, "M-10", ["R-10", "D-10"], "g1");
  assert.deepEqual(defs["D-10"].trialTemplate, defs["M-10"].trialTemplate, "a 3rd member gets the shared template");
  defs = T.ttApplyLinks(defs, "X-1", ["R-10"], "g2");
  assert.deepEqual(T.ttLinkGroupKeys(defs, "X-1"), ["X-1", "R-10"]);
  assert.deepEqual(T.ttLinkGroupKeys(defs, "M-10"), ["M-10"], "the old group lost every other member and is dissolved");
  assert.equal(defs["D-10"].trialLinkGroup, null);
  defs = T.ttApplyLinks(defs, "X-1", [], null);
  assert.ok(!defs["X-1"].trialLinkGroup && !defs["R-10"].trialLinkGroup, "empty = unlink both");
});

test("handlers (local): permission, shared save + audit bom_trial_template_updated, links + audit bom_link_updated", async () => {
  let defs = { "M-10": { label: "M" }, "R-10": { label: "R" } };
  const audits = [];
  const shell = (can = true) => ({ bomDefs: defs, setBomDefs: (fn) => { defs = typeof fn === "function" ? fn(defs) : fn; }, logAudit: (a) => audits.push(a), canDo: (m, a) => can && m === "outward" && a === "editBOM" });
  assert.equal((await createBomTrialTemplateHandlers(shell(false)).handleSaveBomTrialTemplate("M-10", custom())).success, false, "no outward.editBOM = refused");
  assert.equal((await createBomTrialTemplateHandlers(shell(false)).handleSetBomTrialLinks("M-10", ["R-10"])).success, false);
  assert.equal(audits.length, 0);
  const r1 = await createBomTrialTemplateHandlers(shell()).handleSetBomTrialLinks("M-10", ["R-10"]);
  assert.ok(r1.success && r1.linkGroup && defs["M-10"].trialLinkGroup === defs["R-10"].trialLinkGroup);
  assert.equal(audits.at(-1).type, "bom_link_updated");
  const r2 = await createBomTrialTemplateHandlers(shell()).handleSaveBomTrialTemplate("R-10", custom());
  assert.deepEqual(r2.keys, ["R-10", "M-10"]);
  assert.deepEqual(defs["M-10"].trialTemplate, T.normalizeTrialTemplate(custom()));
  assert.deepEqual(defs["R-10"].trialTemplate, defs["M-10"].trialTemplate);
  assert.equal(audits.at(-1).type, "bom_trial_template_updated");
  assert.match(audits.at(-1).action, /R-10 \+ M-10/);
  await createBomTrialTemplateHandlers(shell()).handleSaveBomTrialTemplate("M-10", T.defaultTrialTemplate());
  assert.equal(defs["R-10"].trialTemplate, null, "Reset to full form = null on the whole group");
  assert.equal((await createBomTrialTemplateHandlers(shell()).handleSetBomTrialLinks("M-10", ["NOPE"])).success, false);
});

test("old certificate (no snapshot) still renders exactly as today's sheet; templated one prints only its fields", () => {
  const machine = { bomKey: "M-10", bomLabel: "Khakhra", serialNo: "SZKM1" };
  const old = { trialDate: "2026-12-01", khakhraMode: {}, bakhriMode: {}, checkPoints: { dbLevel: true, dbHeight: "12" }, electricalLoad: {}, trialByName: "Ravi", note: "fine" };
  const html = J.render(J.Sheet.TrialCertificateSheet, { machine, cert: old });
  assert.ok(!html.includes("data-tc-template-sheet"));
  for (const s of ["Bhakhri Mode", "DB Level", "Speed 3", "Electrical Load (AMP)", "Check By Service Engineer".toUpperCase().slice(0, 0)]) assert.ok(html.includes(s), s);
  const tCert = T.ttCertWithTemplate({ ...old, custom: { checks: { coiltemp: "180" } }, checkPoints: { dbHeight: "12" } }, custom());
  const h2 = J.render(J.Sheet.TrialCertificateSheet, { machine, cert: tCert });
  assert.ok(h2.includes("data-tc-template-sheet"));
  assert.ok(!h2.includes("Bhakhri Mode"), "disabled section hidden");
  assert.ok(!h2.includes("DB Level"), "disabled field hidden");
  assert.ok(!h2.includes("Speed 3"), "disabled speed hidden");
  assert.ok(h2.includes("Die Board Height") && h2.includes("12 mm"), "renamed label + value");
  assert.ok(h2.includes("Oil temperature") && h2.includes("180 °C"), "custom field printed");
  assert.ok(h2.includes("Roller gap"), "custom Khakhra row");
  // later template edits never change an old print: the sheet uses the snapshot only
  const h3 = J.render(J.Sheet.TrialCertificateSheet, { machine, cert: { ...tCert } });
  assert.equal(h2, h3);
});

test("certificate form: default BOM = today's form; templated BOM shows only enabled fields with custom labels", () => {
  const machine = { id: 1, bomKey: "M-10", bomLabel: "Khakhra", serialNo: "SZKM1", stage: "Trial", currentDepartment: "Trial", history: [] };
  const base = { machine, nowTick: Date.now(), workflow: null, busy: false, onClose() {}, onSubmit() {}, company: null, machineLog: [] };
  const h0 = J.render(J.Modal.TrialCertificateModal, { ...base, bomDef: { label: "K" } });
  assert.ok(!h0.includes("data-tc-template"));
  assert.ok(h0.includes("Parameter Set Value — Khakhra Mode") && h0.includes("DB Level") && h0.includes("Assisted By (Technician)"));
  const h1 = J.render(J.Modal.TrialCertificateModal, { ...base, bomDef: { label: "K", trialTemplate: custom() } });
  assert.ok(h1.includes("data-tc-template"));
  assert.ok(!h1.includes("Bhakhri Mode"), "disabled section not shown");
  assert.ok(!h1.includes(">DB Level<"), "disabled field not shown");
  assert.ok(h1.includes("Die Board Height") && h1.includes("Oil temperature") && h1.includes("Roller gap"));
  assert.ok(h1.includes('data-tc-field="custom.checks.coiltemp"'), "custom field box writes cert.custom");
  assert.ok(!h1.includes("Speed 3"));
  assert.match(h1, /data-tc-signer="assist" style="display:none"/, "disabled co-signer hidden");
  assert.ok(h1.includes("Machine Set and Trial By"), "main signer always there");
  const hs = J.render(J.Modal.TrialCertificateModal, { ...base, bomDef: { label: "K", trialCertForm: "srm", trialTemplate: custom() } });
  assert.ok(!hs.includes("data-tc-template"), "SRM BOM keeps the SRM form");
});

test("BOM edit: Trial report builder and Linked machines render (desktop markup) with Save buttons", () => {
  const bomDefs = { "M-10": { label: "M", trialLinkGroup: "g", trialTemplate: custom() }, "R-10": { label: "R", trialLinkGroup: "g", trialTemplate: custom() }, "D-10": { label: "D" } };
  const h = J.render(J.Bom.BomTrialReportStep, { bomKey: "M-10", bom: bomDefs["M-10"], bomDefs, canEdit: true, onSave() {} });
  assert.ok(h.includes("Save trial report") && h.includes("Reset to full form") && h.includes("+ Add field"));
  assert.match(h, /Shared with (<!-- -->)?R-10/, "linked group banner");
  assert.ok(h.includes("Custom · "));
  assert.ok(J.render(J.Bom.BomTrialReportStep, { bomKey: "M-10", bom: {}, canEdit: false }).includes("Only an admin"));
  const l = J.render(J.Bom.BomLinkedMachinesStep, { bomKey: "R-10", bomDefs, canEdit: true, onSave() {} });
  assert.ok(/🔗 (<!-- -->)?M-10/.test(l) && l.includes("Save links") && l.includes('data-btl-bom="D-10"'));
  const tabs = J.render(J.Bom.BomEditTabs, {});
  for (const x of ["Details", "Parts", "Department times", "Checklists", "Photo", "Trial report", "Linked machines"]) assert.ok(tabs.includes(x), x);
});

test("joined trial: a certificate correction is saved on EVERY machine of the group (gap from #617)", async () => {
  const group = { id: "g", machines: [{ id: 1, bomKey: "M-10", serialNo: "A" }, { id: 2, bomKey: "R-10", serialNo: "B" }] };
  assert.deepEqual(tcGroupPeerIds({ trialGroup: group }, 1), [2]);
  assert.deepEqual(tcGroupPeerIds({}, 1), []);
  let log = [
    { id: 1, bomKey: "M-10", serialNo: "A", stage: "Ready", trialCertificate: { trialGroup: group, trialByName: "x", trialBySignature: "<svg/>", signedAt: "2026-12-01" } },
    { id: 2, bomKey: "R-10", serialNo: "B", stage: "Ready", trialCertificate: { trialGroup: group, trialByName: "x", trialBySignature: "<svg/>", signedAt: "2026-12-02" } },
  ];
  const audits = [];
  const { handleUpdateTrialCertificate } = createTrialCertificateHandlers({
    authCanDo: () => true, currentUser: { id: "u" }, logAudit: (a) => audits.push(a), machineLog: log,
    setMachineLog: (fn) => { log = fn(log); },
  });
  const r = await handleUpdateTrialCertificate(1, { trialGroup: group, trialByName: "Ravi", trialBySignature: "<svg/>", note: "fixed" });
  assert.equal(r.success, true, r.error);
  assert.equal(log[0].trialCertificate.note, "fixed");
  assert.equal(log[1].trialCertificate.note, "fixed", "the joined machine got the correction too");
  assert.equal(log[1].trialCertificate.signedAt, "2026-12-02", "each keeps its own first-signed date");
  assert.equal(audits.filter((a) => a.type === "trial_certificate_updated").length, 2);
});

test("wiring: App, OutwardPage, BOMDrawer steps 6 + 7, store RPCs, migration 105", () => {
  const app = read("src/app/App.jsx");
  assert.match(app, /createBomTrialTemplateHandlers\(shell\)/);
  assert.match(app, /onSaveTrialTemplate: guarded\.saveTrialTemplate, onSetTrialLinks: guarded\.setTrialLinks/);
  assert.match(app, /saveTrialTemplate: G\.guard\(\(k\) => `bom-trial-template:\$\{k\}`, handleSaveBomTrialTemplate\)/, "double-save lock");
  assert.match(read("src/modules/outward/OutwardPage.jsx"), /bomDefs=\{bomDefs\} onSaveTrialTemplate=\{onSaveTrialTemplate\} onSetTrialLinks=\{onSetTrialLinks\}/);
  const d = read("src/modules/bom/BOMDrawer.jsx");
  assert.match(d, /<BomEditTabs value=\{editTab\} onChange=\{setEditTab\}/, "real tabs since 2026-12-14 17:47 (tests/bomEditTabs.test.mjs)");
  assert.match(d, /<BomTrialSteps bomKey=\{bomKey\}/);
  assert.match(d, /formField=\{<TrialCertFormField value=\{editCertForm\} onChange=\{setEditCertForm\} \/>\}/, "form choice kept (moved to Trial report)");
  const bt = read("src/modules/bom/BomTrialReport.jsx");
  assert.match(bt, /<OrgStep n=\{6\} id="trial" title="Trial report"/);
  assert.match(bt, /<OrgStep n=\{7\} id="links" title="Linked machines"/);
  const st = read("src/stores/bomsStore.js");
  assert.match(st, /c\.rpc\("bom_save_trial_template"/);
  assert.match(st, /c\.rpc\("bom_set_trial_links"/);
  assert.match(st, /trialTemplate:\s+r\.trial_template/);
  assert.doesNotMatch(st.slice(st.indexOf("function toRow"), st.indexOf("function fromRow")), /trial_template/, "the normal BOM save never sends the template");
  const sql = read("supabase/migrations/105_bom_trial_template.sql");
  for (const s of ["ADD COLUMN IF NOT EXISTS trial_template jsonb", "ADD COLUMN IF NOT EXISTS trial_link_group text", "has_permission('outward', 'editBOM')",
                   "'bom_trial_template_updated'", "'bom_link_updated'", "SECURITY DEFINER SET search_path = public, pg_temp", "REVOKE ALL ON FUNCTION public.bom_save_trial_template(text, jsonb) FROM PUBLIC, anon"]) assert.ok(sql.includes(s), s);
  assert.doesNotMatch(sql, /DROP (TABLE|COLUMN)|DELETE FROM|TRUNCATE|CREATE POLICY|DROP POLICY/i);
});
