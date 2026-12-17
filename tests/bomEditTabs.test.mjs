// BOM edit REAL tabs + easier Checklists + easier Trial report with live preview
// (owner 2026-12-14 17:47: "पर्टिकुलर जिसके डिटेल पे क्लिक किया तो उसके डिटेल का ही ... ट्रायल रिपोर्ट ... इजी").
// UI only: same data saved, same permissions, same RPCs. Browser proof: tests/e2e/settings-bom-organised.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadJsx } from "./helpers/renderJsx.mjs";

const T = await import("../src/utils/trialTemplate.js");
const { trialPreviewModel, trialSectionCount, TT_MAIN_SIGNER } = await import("../src/modules/bom/trialPreviewModel.js");
const { BOM_EDIT_TABS, bomEditTabKey, bomEditTabOk } = await import("../src/modules/bom/BomEditTabs.jsx").catch(() => ({}));
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const J = await loadJsx({
  Tabs: "src/modules/bom/BomEditTabs.jsx",
  Bom: "src/modules/bom/BomTrialReport.jsx",
  Cl: "src/modules/bom/BomChecklistsPanel.jsx",
});
const IDS = ["details", "parts", "time", "checklists", "photo", "trial", "links"];

test("tabs: the 7 sections, in order, with the same names as before", () => {
  const tabs = (BOM_EDIT_TABS || J.Tabs.BOM_EDIT_TABS);
  assert.deepEqual(tabs.map(([id]) => id), IDS);
  assert.deepEqual(tabs.map(([, l]) => l), ["Details", "Parts", "Department times", "Checklists", "Photo", "Trial report", "Linked machines"]);
  assert.equal(J.Bom.BomEditTabs, J.Tabs.BomEditTabs, "BomTrialReport.jsx still exports BomEditTabs");
});

test("tabs: keyboard ← → Home End wrap around; other keys do nothing", () => {
  const key = bomEditTabKey || J.Tabs.bomEditTabKey;
  assert.equal(key("details", "ArrowRight"), "parts");
  assert.equal(key("links", "ArrowRight"), "details");
  assert.equal(key("details", "ArrowLeft"), "links");
  assert.equal(key("trial", "Home"), "details");
  assert.equal(key("parts", "End"), "links");
  assert.equal(key("parts", "a"), null);
  assert.equal((bomEditTabOk || J.Tabs.bomEditTabOk)("nope"), false);
});

test("tabs: render as a real tablist; only the chosen section is shown (CSS for every tab)", () => {
  const h = J.render(J.Tabs.BomEditTabs, { value: "trial", onChange() {} }).replace(/&quot;/g, '"');
  assert.match(h, /role="tablist"/);
  assert.equal((h.match(/role="tab"/g) || []).length, 7);
  assert.match(h, /data-bom-edit-tab="trial" aria-selected="true"/);
  assert.match(h, /data-bom-edit-tab="details" aria-selected="false"/);
  assert.match(h, /aria-controls="org-step-trial"/);
  for (const id of IDS) assert.ok(h.includes(`.org-bom-edit[data-bom-tab="${id}"] [data-org-step]:not([data-org-step="${id}"])`), id);
  assert.match(h, /display:none!important/);
  // without value the bar starts on Details
  assert.match(J.render(J.Tabs.BomEditTabs, {}), /data-bom-edit-tab="details" aria-selected="true"/);
  // an error in another tab is never hidden: it shows with an "Open <tab>" button
  const e = J.render(J.Tabs.BomTabError, { tab: "details", msg: "BOM Key is required", onGo() {} });
  assert.ok(e.includes("Open <!-- -->Details") || e.includes("Open Details"));
  assert.ok(e.includes("BOM Key is required"));
});

test("BOMDrawer: remembers the tab while open, jumps to an error's tab, Save BOM unchanged", () => {
  const d = read("src/modules/bom/BOMDrawer.jsx");
  assert.match(d, /const \[editTab, setEditTab\] = useState\("details"\);/);
  assert.match(d, /<BomEditTabs value=\{editTab\} onChange=\{setEditTab\} jumpTo=\{renameErr \? "details" : editDurErr \? "time" : null\} \/>/);
  assert.match(d, /\["details", renameErr\], \["time", editDurErr\]\]\.map\(\(\[t, m\]\) => \(m && editTab !== t \? <BomTabError/);
  // every section is still rendered (hidden by CSS only), so Save BOM saves exactly what it saved before
  for (const id of ["details", "parts", "time", "checklists", "photo"]) assert.match(d, new RegExp(`<OrgStep n=\\{\\d\\} id="${id}"`));
  assert.match(d, /photoUrl: editPhoto \|\| null, trialCertForm: editCertForm === "srm" \? "srm" : "standard",/);
});

test("preview model: full form = every section, main signer always first in Sign-off", () => {
  const m = trialPreviewModel(null);
  assert.deepEqual(m.sections.map((s) => s.id), ["details", "khakhra", "bhakhri", "checks", "electrical", "sign"]);
  assert.deepEqual(m.hidden, []);
  const sign = m.sections.find((s) => s.id === "sign");
  assert.equal(sign.fields[0].label, TT_MAIN_SIGNER);
  assert.deepEqual(m.sections.find((s) => s.id === "khakhra").speeds, ["Speed 1", "Speed 2", "Speed 3"]);
});

test("preview model: follows every switch, rename and custom field of the template", () => {
  let t = T.defaultTrialTemplate();
  t = T.ttSetSectionOn(t, "bhakhri", false);
  t = T.ttSetFieldOn(t, "checks", "dbLevel", false);
  t = T.ttRenameField(t, "checks", "dbHeight", "Die Board Height");
  t = T.ttSetSpeedOn(t, "speed3", false);
  t = T.ttAddCustomField(t, "electrical", { label: "Earth leakage", type: "number", unit: "mA" }, "cel");
  t = T.ttSetFieldOn(t, "sign", "assist", false);
  const m = trialPreviewModel(t);
  assert.deepEqual(m.hidden, ["Bhakhri Mode"]);
  const checks = m.sections.find((s) => s.id === "checks");
  assert.ok(!checks.fields.some((f) => f.id === "dbLevel"));
  assert.equal(checks.fields.find((f) => f.id === "dbHeight").label, "Die Board Height");
  assert.equal(checks.hiddenFields, 1);
  assert.deepEqual(m.sections.find((s) => s.id === "khakhra").speeds, ["Speed 1", "Speed 2"]);
  assert.deepEqual(m.sections.find((s) => s.id === "electrical").fields.at(-1), { id: "cel", label: "Earth leakage", kind: "num", unit: "mA", custom: true });
  assert.ok(!m.sections.find((s) => s.id === "sign").fields.some((f) => f.id === "assist"));
  assert.equal(trialSectionCount(T.ttSection(t, "checks")), "15 of 16 fields");
});

test("Trial report tab: ON/OFF switch per section, fields under Customise fields, one + Add field button, live preview", () => {
  let t = T.ttSetSectionOn(T.defaultTrialTemplate(), "bhakhri", false);
  const h = J.render(J.Bom.BomTrialReportStep, { bomKey: "M-10", bom: { trialTemplate: t }, bomDefs: {}, canEdit: true, onSave() {} });
  assert.equal((h.match(/role="switch"/g) || []).length, 5, "5 switchable sections (Sign-off is always on)");
  assert.ok(h.includes("Always on"));
  assert.equal((h.match(/data-bte-customise=/g) || []).length, 5, "Customise fields on each section that is ON");
  assert.ok(!h.includes("data-bte-field="), "single fields stay folded until Customise fields");
  assert.ok(h.includes("+ Add field") && h.includes("Reset to full form") && h.includes("Save trial report"));
  assert.ok(h.includes("data-bte-preview") && h.includes("Certificate preview"));
  assert.match(h, /Hidden: (<!-- -->)?Bhakhri Mode/);
  assert.ok(h.includes("Tap to rename"), "labels are renamed by tapping them");
  assert.ok(h.includes("Hidden from the certificate"), "an OFF section says so in plain words");
});

test("Checklists tab: grouped per department and per stage (When accepting / When sending), plain empty state", () => {
  const h = J.render(J.Cl.BomChecklistsPanel, { bomKey: "M-10", templates: [], canEdit: true, onSave() {}, allBomKeys: ["M-10"] });
  assert.ok(h.includes("When accepting") && h.includes("When sending"));
  assert.ok(h.includes("Before receive") && h.includes("Before transfer"), "old list names kept");
  assert.ok(h.includes("data-bcl-dept-head"));
  assert.match(h, /Mechanical(<!-- -->)? · (<!-- -->)?M-10/);
  assert.equal((h.match(/data-bcl-empty/g) || []).length, 2);
  assert.ok(h.includes("tap <b>Add point</b>"));
  assert.equal((h.match(/class="bcl-tab-n"/g) || []).length, 4, "each department tab shows lists made");
  assert.match(h, /0(<!-- -->)?\/(<!-- -->)?2/);
});

// 2026-12-15 (owner item 7): three short steps and ONE Save trial report (was two Save buttons + a long paragraph).
test("Trial report: three numbered steps and exactly one Save trial report button, dirty or not", () => {
  const h = J.render(J.Bom.BomTrialReportStep, { bomKey: "M-10", bom: {}, bomDefs: {}, canEdit: true, onSave() {} });
  assert.equal((h.match(/data-bte-step=/g) || []).length, 3, "three steps");
  for (const s of ["Choose which checks show", "Add a field", "Preview"]) assert.ok(h.includes(s), s);
  assert.equal((h.match(/>Save trial report</g) || []).length, 1, "one Save trial report");
  assert.equal((h.match(/data-bte-save=/g) || []).length, 1);
  assert.ok(!h.includes("this tab has its own Save"), "long paragraph gone");
  const h2 = J.render(J.Bom.BomTrialReportStep, { bomKey: "M-10", bom: { trialTemplate: T.ttSetSectionOn(T.defaultTrialTemplate(), "bhakhri", false) }, bomDefs: {}, canEdit: true, onSave() {} });
  assert.equal((h2.match(/>Save trial report</g) || []).length, 1, "custom template: still one Save");
  const src = read("src/modules/bom/BomTrialReport.jsx");
  assert.equal((src.match(/onClick=\{save\}|save\(\)/g) || []).length >= 1, true);
  assert.ok(!/<button[^>]*disabled=\{busy \|\| !dirty\}[^>]*onClick=\{save\}/.test(src), "Save is never a dead button; with no change it explains");
});

// 2026-12-16 (follow-up to item 7): on a phone the Reset / Save bar moves under the sections; laptop unchanged.
// Polish 2 (2026-12-16, review item 9, owner 2026-12-15 23:37): it is no longer sticky — two sticky save bars
// (this one stacked on the Save BOM footer) covered step 2. The Save BOM footer is the ONE sticky bar on a phone.
// 2026-12-17 (owner 14:04, MT layout batch 3 item 5): the bar now sits inline right after step 3 on a phone too
// (it was after every section, far from "3 Preview … then tap Save trial report"); still not sticky.
test("Trial report: on a phone the Save bar sits inline right after step 3 and is NOT sticky (one sticky bar: Save BOM); the save message lives in the bar", () => {
  const src = read("src/modules/bom/BomTrialReport.jsx");
  const phone = src.match(/@media \(max-width:767\.98px\)\{([\s\S]*?)\n\}/);
  assert.ok(phone, "phone media block");
  assert.match(phone[1], /\.bts-bar\{padding:8px 0\}/, "phone: the bar keeps its padding");
  assert.ok(!/\.bts-bar\{[^}]*order:/.test(src), "phone: the bar is not moved after the sections");
  assert.ok(src.indexOf('data-bte-savebar=""') > src.indexOf('data-bte-steps=""') && src.indexOf('data-bte-savebar=""') < src.indexOf('className="btr-grid"'), "markup: steps, then the Save bar, then the sections");
  assert.ok(!/position:\s*(sticky|fixed)/.test(src.match(/const CSS = `([\s\S]*?)`;/)[1].match(/\.bts-[^{]*\{[^}]*\}/g).join("")), "no .bts-* rule is sticky or fixed, at any width");
  assert.match(src, /className="bte-note bts-msg" role="status"/, "save message inside the bar, so it shows next to Save");
  const css = read("src/index.css");
  assert.match(css, /\.org-edit-footer \{ position: sticky; bottom: 0;/, "Save BOM footer is the sticky bottom bar this offset assumes");
  const h = J.render(J.Bom.BomTrialReportStep, { bomKey: "M-10", bom: {}, bomDefs: {}, canEdit: true, onSave() {} });
  assert.equal((h.match(/>Save trial report</g) || []).length, 1, "still exactly one Save trial report");
});

test("Trial report: Save is announced as enabled with no change (muted look only, it explains instead of saving)", () => {
  const h = J.render(J.Bom.BomTrialReportStep, { bomKey: "M-10", bom: {}, bomDefs: {}, canEdit: true, onSave() {} });
  const btn = h.match(/<button[^>]*data-bte-save=""[^>]*>/)[0];
  assert.ok(!/aria-disabled|\sdisabled=""/.test(btn), btn);
  assert.ok(btn.includes('data-idle="1"'));
});
