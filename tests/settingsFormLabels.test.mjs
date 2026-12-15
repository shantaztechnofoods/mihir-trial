// fix/settings-form-labels (2026-12-15): Settings form fields had no programmatic label.
// SLabel drew its text as a plain <div>, so the Currency select, the report footer, the
// checklist template fields and the WhatsApp fields were announced by screen readers as
// "edit text" / "combo box" with no name, and tapping the label did not focus the field.
// The on/off switches (Toggle: WhatsApp alerts, Modules) were nameless buttons with no state;
// the worker "×" chip and the "Add worker" select had no name either. Display only: no value,
// handler or permission changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadJsx } from "./helpers/renderJsx.mjs";

const { render, UI, EMP } = await loadJsx({
  UI: "src/modules/settings/settingsUi.jsx",
  EMP: "src/modules/settings/EmployeeMembersPanel.jsx",
});
const src = (f) => readFileSync(new URL(`../src/modules/settings/${f}`, import.meta.url), "utf8");

test("SLabel with htmlFor draws a real <label for=…>; without it the old <div> stays", () => {
  const withFor = render(UI.SLabel, { text: "Currency", hint: "Shown throughout the ERP", htmlFor: "st-currency" });
  assert.match(withFor, /<label for="st-currency"[^>]*>Currency<\/label>/);
  assert.match(withFor, /Shown throughout the ERP/);
  const plain = render(UI.SLabel, { text: "Page layout" });
  assert.doesNotMatch(plain, /<label/);
  assert.match(plain, />Page layout<\/div>/);
});

test("Toggle is a named switch that reports on / off", () => {
  const on = render(UI.Toggle, { checked: true, onChange: () => {}, label: "Email Alerts", desc: "x" });
  assert.match(on, /role="switch"/);
  assert.match(on, /aria-checked="true"/);
  assert.match(on, /aria-label="Email Alerts"/);
  assert.match(on, /type="button"/);
  const off = render(UI.Toggle, { checked: false, onChange: () => {}, label: "Email Alerts" });
  assert.match(off, /aria-checked="false"/);
});

test("Department employees row: remove chip and Add-worker select have names", () => {
  const h = render(EMP.DeptEmployeesRow, {
    dept: "Assembly", canConfig: true, onSaveUserDepartments: async () => ({ success: true }),
    assigned: [{ id: "u1", username: "raju", fullName: "Raju Kumar" }],
    notAssigned: [{ id: "u2", username: "sonu" }],
  });
  assert.match(h, /aria-label="Remove Raju Kumar from Assembly"/);
  assert.match(h, /aria-label="Add a worker to Assembly"/);
});

test("every SLabel htmlFor / <label htmlFor> in Settings points at a field id in the same file", () => {
  for (const f of ["SettingsPage.jsx", "ChecklistAdminPanel.jsx", "EmployeeMembersPanel.jsx"]) {
    const s = src(f);
    const fors = [...s.matchAll(/htmlFor="([^"]+)"/g)].map((m) => m[1]);
    for (const id of fors) assert.ok(s.includes(`id="${id}"`), `${f}: label for="${id}" has no field with that id`);
  }
});

test("the fields that had no label now have one", () => {
  const sp = src("SettingsPage.jsx");
  for (const id of ["st-currency", "rc-footer-note", "wa-api-key", "wa-phone-id", "wa-owner-phone", "wa-group-numbers"]) {
    assert.match(sp, new RegExp(`htmlFor="${id}"`), `Settings: label for ${id}`);
    assert.match(sp, new RegExp(`id="${id}"`), `Settings: field ${id}`);
  }
  for (const name of ["Extra line under the company name", "Label under the signature", "Acceptance timeout: hours", "Acceptance timeout: minutes"]) {
    assert.ok(sp.includes(`aria-label="${name}"`), `Settings: aria-label ${name}`);
  }
  for (const unit of ["days", "hours", "minutes"]) assert.ok(sp.includes("aria-label={`${d} time limit: " + unit + "`}"), `department limit ${unit} named`);
  const cl = src("ChecklistAdminPanel.jsx");
  for (const id of ["cl-tpl-dept", "cl-tpl-stage", "cl-tpl-name"]) assert.match(cl, new RegExp(`htmlFor="${id}"[\\s\\S]*id="${id}"`), `Checklist: ${id}`);
  for (const name of ["`Question ${i + 1}`", "`Move question ${i + 1} up`", "`Move question ${i + 1} down`", "`Remove question ${i + 1}`"]) {
    assert.ok(cl.includes(`aria-label={${name}}`), `Checklist: ${name}`);
  }
  assert.match(src("EmployeeMembersPanel.jsx"), /htmlFor="emp-display-name"[\s\S]*id="emp-display-name"/);
});
