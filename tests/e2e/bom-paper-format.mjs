// 2027-01-02 (owner 11:32 + 11:41) — BOM paper trial certificate format. LOCAL TEST DATA ONLY.
// 1366 admin: BOM edit → Trial report → "Paper certificate format" on a BOM without one (D-5): Use Khakhra paper format,
//   + Row (Undo takes it back), rename the row, yes/no field type, Cancel changes, copy from another BOM is offered,
//   live preview shows the new row, Save paper format → saved in the BOM's trial template (no migration).
// 1366: M-20 (seeded format) Finish Trial → Ready opens the paper format as the paper's tables; fill, sign, preview (paper
//   sheet), confirm → the certificate keeps its own copy of the format + values. D-5 opens with the admin's new row.
// 390 phone: the JOINED pair M-20 + R-20 fills ONE certificate: one scrolling page, per-row cards, number keypad,
//   boxes ≥ 44 px, no sideways scroll; confirm → both machines carry the same certificate.
// Screenshots: PF_SHOTS=<dir> → 1366-bom-paper-preview-full.png, 1366-paper-filled.png, 390-paper-filled.png, 1366-bom-paper-editor.png, 1366-paper-preview.png
// Run: E2E_BASE=http://localhost:5183/ node tests/e2e/bom-paper-format.mjs   (dist built with VITE_USE_SUPABASE=false)
import { launch, login, settle, makeOk, gotoMachineTracker } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const SHOTS = process.env.PF_SHOTS || "";
const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s))); const h = (n) => new Date(Date.now() - n * 3600e3).toISOString(); localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  const dur = { Assembly: { minutes: 480 }, Mechanical: { minutes: 480 }, Electrical: { minutes: 480 }, Trial: { minutes: 240 } };
  const bom = (label) => ({ label, rackCapacity: 0, deptDurations: dur, items: [] });
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-20": bom("KHAKHRA MAKING 20"), "R-20": bom("KHAKHRA ROASTING 20"), "D-5": bom("DOUGH MIXER 5") }));
  const m = (id, bomKey, label, sn, o = {}) => ({ id, bomKey, bomLabel: label, serialNo: sn, stage: "Trial", status: "active", currentDepartment: "Trial", departmentEnteredAt: h(1), createdDate: "28 Dec 2026", history: [], deptDurations: dur, ...o });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(41, "M-20", "KHAKHRA MAKING 20", "SZKM20102608"),
    m(42, "M-20", "KHAKHRA MAKING 20", "SZKM20-J1", { trialGroupId: "gp" }),
    m(43, "R-20", "KHAKHRA ROASTING 20", "SZKR20-J1", { trialGroupId: "gp" }),
    m(44, "D-5", "DOUGH MIXER 5", "SZD5-1"),
  ]));
  for (const k of ["erp_handovers", "erp_pending_handover_items", "erp_pending", "erp_outward", "erp_dept_ratings", "erp_attachments", "erp_audit", "erp_checklist_templates"]) localStorage.setItem(k, "[]");
};
const { b, p, errs } = await launch(seed, { width: 1366, height: 900 });
await login(p, "admin", "admin123");
const bomdefs = () => p.evaluate(() => JSON.parse(localStorage.getItem("erp_bomdefs") || "{}"));
const machine = (id) => p.evaluate((id) => JSON.parse(localStorage.getItem("erp_machines")).find((x) => x.id === id), id);

// ── 1. BOM editor (1366, admin) ──
await p.locator("button, a").filter({ hasText: /^Outward/ }).first().click(); await settle(p, 1000);
const openBomEdit = async (key) => {
  const btns = p.locator('button[title="BOM actions"]'); const n = await btns.count(); let idx = -1;
  for (let i = 0; i < n && idx < 0; i++) {
    const t = await btns.nth(i).evaluate((el) => { let e = el; for (let k = 0; k < 3 && e; k++) e = e.parentElement; return e ? e.innerText : ""; });
    if (t.includes(key)) idx = i;
  }
  await btns.nth(idx).click(); await settle(p, 300);
  await p.getByRole("menu").getByText("Edit BOM").click(); await settle(p, 800);
  await p.getByRole("button", { name: /Edit BOM/ }).first().click(); await settle(p, 600);
  await p.locator('[data-bom-edit-tab="trial"]').click(); await settle(p, 400);
};
await openBomEdit("D-5");
const pf = p.locator("[data-bpf]");
await pf.waitFor({ timeout: 8000 }).catch(() => {});
ok("BOM D-5: paper format panel shows OFF (standard certificate)", await pf.getAttribute("data-bpf-state") === "none" && /OFF · standard certificate/.test(await pf.locator("[data-bpf-pill]").innerText()));
ok("copy the format from another BOM is offered (M-20 / R-20)", /M-20/.test(await pf.locator("[data-bpf-copy-from]").innerText()) && /R-20/.test(await pf.locator("[data-bpf-copy-from]").innerText()));
await pf.locator("[data-bpf-use-khakhra]").click(); await settle(p, 300);
ok("Use Khakhra paper format → ON, editor + live preview open", /ON · 4 sections · 20 rows/.test(await pf.locator("[data-bpf-pill]").innerText()) && await pf.locator("[data-bpf-editor]").count() === 1 && await pf.locator("[data-bpf-preview]").count() === 1);
ok("unsaved changes shown before saving", await pf.locator("[data-bpf-unsaved]").count() === 1);
const bpar = pf.locator('[data-bpf-section="bpar"]');
const rowsOf = () => bpar.locator("[data-bpf-row]").count();
const before = await rowsOf();
await bpar.locator("[data-bpf-add-row]").click(); await settle(p, 200);
ok("+ Row adds a row to the Bhakhri section", await rowsOf() === before + 1);
await pf.locator("[data-bpf-undo]").click(); await settle(p, 200);
ok("Undo takes the row back", await rowsOf() === before);
await bpar.locator("[data-bpf-add-row]").click(); await settle(p, 200);
await bpar.locator("[data-bpf-row-name]").last().fill("Oil Temp"); await settle(p, 200);
ok("live preview shows the new row at once", /Oil Temp/.test(await pf.locator('[data-bpf-pv-sec="bpar"]').innerText()));
ok("field type offers Numbers / Text / Yes / No", (await bpar.locator("[data-bpf-type] option").allInnerTexts()).join("|") === "Numbers|Text|Yes / No");
// a section to throw away, then Cancel? No — Cancel would drop everything; prove Remove asks first instead.
await pf.locator("[data-bpf-add-single]").click(); await settle(p, 200);
const nSec = await pf.locator("[data-bpf-section]").count();
await pf.locator("[data-bpf-section]").last().locator("[data-bpf-remove-section]").click(); await settle(p, 200);
ok("Remove section asks 'Are you sure?' naming it", /Are you sure\? Remove/.test(await pf.locator("[data-bpf-ask]").innerText()));
await pf.locator("[data-bpf-ask-yes]").click(); await settle(p, 200);
ok("section removed after yes", await pf.locator("[data-bpf-section]").count() === nSec - 1);
if (SHOTS) { await pf.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${SHOTS}/1366-bom-paper-editor.png`, fullPage: false }); }
// Owner 12:30: Preview = exactly the printed certificate after the edits, BEFORE saving.
await pf.locator("[data-bpf-preview-btn]").click();
await p.locator("[data-bpf-full-sheet] [data-tc-paper-sheet]").waitFor({ timeout: 8000 }).catch(() => {});
{
  const t = await p.locator("[data-bpf-full-sheet]").innerText().catch(() => "");
  ok("Preview shows the real certificate sheet with the unsaved 'Oil Temp' row", /MACHINE TRIAL CERTIFICATE/.test(t) && /Oil Temp/.test(t) && /CYLINDER TIMING/.test(t));
  const top = await p.evaluate(() => { const r = document.querySelector("[data-bpf-full-close]").getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!el && !!el.closest("[data-bpf-full-close]"); });
  ok("Preview sits on top (its Close button is the topmost element)", top);
  ok("Preview did not save anything", !JSON.stringify(((await bomdefs())["D-5"] || {}).trialTemplate || {}).includes("Oil Temp"));
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/1366-bom-paper-preview-full.png` });
  await p.keyboard.press("Escape"); await settle(p, 300);
  ok("Esc closes the Preview and keeps the editor open", await p.locator("[data-bpf-full]").count() === 0 && await pf.locator("[data-bpf-editor]").count() === 1);
}
await pf.locator("[data-bpf-save]").click(); await settle(p, 800);
const d5 = (await bomdefs())["D-5"];
ok("Save paper format → stored in the BOM's trial template (paper)", !!(d5 && d5.trialTemplate && d5.trialTemplate.paper && JSON.stringify(d5.trialTemplate.paper).includes("Oil Temp")));
ok("Standard template still there (sections[])", Array.isArray(d5.trialTemplate.sections));
// Cancel changes: add a row, cancel → back to the saved format
await bpar.locator("[data-bpf-add-row]").click(); await settle(p, 200);
await pf.locator("[data-bpf-cancel]").click(); await settle(p, 200);
ok("Cancel changes → back to the saved format", await rowsOf() === before + 1 && await pf.locator("[data-bpf-unsaved]").count() === 0);
await p.getByRole("button", { name: /Close/ }).first().click(); await settle(p, 500);

// ── 2. M-20 Finish Trial → Ready at 1366: the paper format as the paper's tables ──
await gotoMachineTracker(p);
const finishOf = (id) => p.locator(`[data-card-delete="${id}"]`).locator('xpath=ancestor::*[.//button[@title="Finish Trial → Ready"]][1]').locator('xpath=.//button[@title="Finish Trial → Ready"]').first();
const draw = async () => {
  await p.getByRole("button", { name: /Draw signature/ }).first().click(); await settle(p, 200);
  const c = p.locator(".tc-form canvas").last(); await c.scrollIntoViewIfNeeded(); const bb = await c.boundingBox();
  await p.mouse.move(bb.x + 20, bb.y + bb.height * 0.7); await p.mouse.down();
  for (let i = 1; i <= 12; i++) await p.mouse.move(bb.x + 20 + i * (bb.width - 40) / 12, bb.y + bb.height * (i % 2 ? 0.3 : 0.7));
  await p.mouse.up();
  await p.getByRole("button", { name: "Save Signature" }).last().click(); await settle(p, 400);
};
const cell = (k) => p.locator(`[data-tcp-cell="${k}"]`);
await finishOf(41).click(); await settle(p, 1200);
await p.locator("[data-tcp-fields]").waitFor({ timeout: 8000 }).catch(() => {});
ok("M-20: certificate opens in the paper format (laptop table)", await p.locator('[data-tcp-fields][data-tcp-layout="table"]').count() === 1 && /Paper format/.test(await p.locator(".tc-form header").first().innerText()));
ok("M-20: title + subtitle + 6 header fields like the paper", /MACHINE TRIAL CERTIFICATE/.test(await p.locator("[data-tcp-header]").innerText()) && /Trial Location/.test(await p.locator("[data-tcp-header]").innerText()));
ok("M-20: 4 sections (Khakhra, cylinder timing, Bhakhri, Bhakhri cylinder)", await p.locator("[data-tcp-section]").count() === 4);
ok("M-20: standard tables not shown", await p.getByText("Parameter Set Value — Khakhra Mode").count() === 0);
ok("number boxes use the number keypad", await cell("kpar~main~sp1").getAttribute("inputmode") === "decimal");
const vals = { "kpar~main~sp1": "35", "kpar~main~sp2": "45", "kpar~main~sp3": "55", "kpar~rev~sp1": "30", "kpar~jog~sp1": "20", "kpar~thick~sp2": "12.85", "kcyl~s1cut~on": "2", "kcyl~s1cut~dly": "3", "bpar~main~set": "20", "bcyl~c3~on": "14" };
for (const [k, v] of Object.entries(vals)) await cell(k).fill(v);
await p.locator('[data-tcp-head="customer"]').fill("ABC Foods"); await p.locator('[data-tcp-head="location"]').fill("Factory");
await p.locator('input[placeholder="Name (required)"]').fill("Ravi Trial");
await draw();
if (SHOTS) { await p.locator("[data-tcp-header]").evaluate((el) => el.scrollIntoView({ block: "start" })); await settle(p, 200); await p.screenshot({ path: `${SHOTS}/1366-paper-filled.png` }); }
await p.getByRole("button", { name: /Preview Certificate/ }).first().click(); await settle(p, 800);
ok("preview = the paper sheet with the typed values", await p.locator("[data-tc-paper-sheet]").count() === 1 && /12\.85/.test(await p.locator("[data-tc-paper-sheet]").innerText()) && /ABC Foods/.test(await p.locator("[data-tc-paper-sheet]").innerText()));
if (SHOTS) await p.screenshot({ path: `${SHOTS}/1366-paper-preview.png` });
await p.locator("[data-cert-confirm]").check(); await p.locator("[data-cert-submit]").click(); await settle(p, 1500);
const c41 = (await machine(41)).trialCertificate || {};
ok("saved certificate keeps its own copy of the format + values", !!c41.paperFormat && c41.paper && c41.paper.cells["kpar~thick~sp2"] === "12.85" && c41.paper.head.customer === "ABC Foods" && c41.trialByName === "Ravi Trial");

// D-5 opens with the admin's own row
await finishOf(44).click(); await settle(p, 1200);
await p.locator("[data-tcp-fields]").waitFor({ timeout: 8000 }).catch(() => {});
ok("D-5: opens in ITS saved format with the new 'Oil Temp' row", /Oil Temp/.test(await p.locator('[data-tcp-section="bpar"]').innerText().catch(() => "")));
await p.getByRole("button", { name: "Cancel" }).first().click(); await settle(p, 500);

// ── 3. Phone 390: the joined pair fills ONE certificate ──
await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 800);
let gf = p.locator('[data-mt-group-finish="gp"]').first();
if (!(await gf.count())) gf = finishOf(42);
try { await gf.scrollIntoViewIfNeeded({ timeout: 3000 }); await gf.click({ timeout: 4000 }); }
catch { await p.setViewportSize({ width: 1366, height: 900 }); await settle(p, 500); await (await p.locator('[data-mt-group-finish="gp"]').count() ? p.locator('[data-mt-group-finish="gp"]').first() : finishOf(42)).click(); await p.setViewportSize({ width: 390, height: 844 }); }
await settle(p, 1500);
await p.locator("[data-tcp-fields]").waitFor({ timeout: 8000 }).catch(() => {});
ok("390: joined pair opens the paper format as phone cards (no tables)", await p.locator('[data-tcp-fields][data-tcp-layout="phone"]').count() === 1 && await p.locator("[data-tcp-fields] table").count() === 0);
ok("390: one scrolling page (no step bar), sign-off on the same page", await p.locator("[data-tc-step-title]").count() === 0 && await p.locator("[data-tc-main-name]").isVisible());
ok("390: 9 cylinder-timing cards for Khakhra", await p.locator('[data-tcp-card^="kcyl~"]').count() === 9);
const fit = await p.evaluate(() => {
  const f = document.querySelector(".tc-form [data-tcp-fields]"); const body = f.closest(".overflow-y-auto");
  const small = [...f.querySelectorAll("input")].filter((el) => el.offsetParent && el.getBoundingClientRect().height < 44).length;
  const font = Math.min(...[...f.querySelectorAll("input[inputmode=decimal]")].map((el) => parseFloat(getComputedStyle(el).fontSize)));
  return { side: body.scrollWidth > body.clientWidth + 2 || document.documentElement.scrollWidth > innerWidth + 2, small, font };
});
ok("390: no sideways scroll", !fit.side);
ok("390: every box ≥ 44 px tall, 16 px text (no zoom)", fit.small === 0 && fit.font >= 16, JSON.stringify(fit));
ok("390: joined banner names both machines", /SZKM20-J1/.test(await p.locator(".tc-form").innerText()) && /SZKR20-J1/.test(await p.locator(".tc-form").innerText()));
// Owner 13:46 — fast, error-proof filling: progress line, warn-only hints, show empty + jump, sticky headers, draft on the phone.
ok("390: progress line '0 of 42 filled'", /0 of 42 filled/.test(await p.locator("[data-tcp-progress]").innerText()));
ok("390: section headers stay on screen while scrolling (sticky)", await p.locator("[data-tcp-sticky]").first().evaluate((el) => getComputedStyle(el).position) === "sticky");
await cell("kpar~main~sp1").fill("150");
ok("390: value out of the usual range → amber hint 'Usually 0–100' (never blocks)", /Usually 0–100/.test(await p.locator('[data-tcp-hint="kpar~main~sp1"]').innerText().catch(() => "")));
await cell("kpar~thick~sp1").fill("abc");
ok("390: letters in a number box → 'Numbers only'", /Numbers only/.test(await p.locator('[data-tcp-hint="kpar~thick~sp1"]').innerText().catch(() => "")));
await cell("kpar~thick~sp1").fill("");
await p.locator("[data-tcp-show-empty]").click(); await settle(p, 200);
ok("390: Show empty marks the empty boxes + lists them", await p.locator('[data-tcp-fields][data-tcp-mark="1"]').count() === 1 && Number(await p.locator("[data-tcp-empty-list]").getAttribute("data-tcp-empty-list")) === 41);
await p.locator('[data-tcp-jump="kcyl~s3c3~dly"]').click(); await settle(p, 300);
ok("390: tap an empty box in the list → the cursor jumps there", await p.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-tcp-cell")) === "kcyl~s3c3~dly");
await p.locator("[data-tcp-show-empty]").click(); await settle(p, 200);
// Draft: close the form, open again → the typed values are back (kept on this phone)
await p.getByRole("button", { name: "Cancel" }).last().click(); await settle(p, 600);
if (await p.locator("[data-tc-discard]").count()) await p.locator("[data-tc-keep-editing]").click();
if (await p.locator(".tc-form").count()) await p.getByRole("button", { name: "Cancel" }).last().click(); await settle(p, 600);
{
  let g2 = p.locator('[data-mt-group-finish="gp"]').first(); if (!(await g2.count())) g2 = finishOf(42);
  try { await g2.scrollIntoViewIfNeeded({ timeout: 3000 }); await g2.click({ timeout: 4000 }); }
  catch { await p.setViewportSize({ width: 1366, height: 900 }); await settle(p, 400); await g2.click(); await p.setViewportSize({ width: 390, height: 844 }); }
  await settle(p, 1500); await p.locator("[data-tcp-fields]").waitFor({ timeout: 8000 }).catch(() => {});
}
ok("390: draft kept on the phone — reopened form still has the typed value", await cell("kpar~main~sp1").inputValue() === "150");
const phoneVals = [["kpar~main~sp1", "36"], ["kpar~main~sp2", "46"], ["kpar~main~sp3", "56"], ["kpar~rev~sp1", "30"], ["kpar~rev~sp2", "40"], ["kpar~rev~sp3", "50"],
  ["kpar~jog~sp1", "20"], ["kpar~jog~sp2", "30"], ["kpar~jog~sp3", "50"], ["kpar~thick~sp1", "20"], ["kpar~thick~sp2", "12.85"], ["kpar~thick~sp3", "7.40"],
  ["kcyl~s1cut~on", "2"], ["kcyl~s1cut~dly", "3"], ["kcyl~s1c2~on", "2"], ["kcyl~s1c2~dly", "6"], ["kcyl~s2c2~dly", "8"], ["bpar~thick~set", "16"]];
for (const [k, v] of phoneVals) await cell(k).fill(v);
await p.locator('[data-tcp-head="customer"]').fill("Joint Co");
await p.locator('input[placeholder="Name (required)"]').fill("Phone Trial");
await draw();
if (SHOTS) {
  await p.locator('[data-tcp-section="kpar"]').evaluate((el) => el.scrollIntoView({ block: "start" })); await settle(p, 200); await p.screenshot({ path: `${SHOTS}/390-paper-filled.png` });
  await p.locator('[data-tcp-card="kcyl~s1cut"]').evaluate((el) => el.scrollIntoView({ block: "start" })); await settle(p, 200); await p.screenshot({ path: `${SHOTS}/390-paper-filled-cylinder.png` });
}
await p.getByRole("button", { name: /Preview Certificate/ }).first().click(); await settle(p, 800);
ok("390: preview is the paper sheet", await p.locator("[data-tc-paper-sheet]").count() === 1);
const emptyN = Number(await p.locator("[data-tcp-review-empty]").getAttribute("data-tcp-review-empty").catch(() => "0"));
ok("390: before Confirm — 'N boxes are empty' with tap-to-jump (warn only)", emptyN > 0 && await p.locator("[data-tcp-review-empty] [data-tcp-jump]").count() > 0 && await p.locator("[data-cert-confirm]").isEnabled());
await p.locator('[data-tcp-review-empty] [data-tcp-jump="kcyl~s3c3~dly"]').click(); await settle(p, 500);
ok("390: tap → back to the form with the cursor in that box", await p.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-tcp-cell")) === "kcyl~s3c3~dly");
await cell("kcyl~s3c3~dly").fill("1");
await p.getByRole("button", { name: /Preview Certificate/ }).first().click(); await settle(p, 800);
await p.locator("[data-cert-confirm]").check(); await p.locator("[data-cert-submit]").click(); await settle(p, 1800);
const [c42, c43] = [(await machine(42)).trialCertificate || {}, (await machine(43)).trialCertificate || {}];
ok("joined: BOTH machines carry the ONE certificate (same format + values)", !!c42.paperFormat && !!c43.paperFormat && c42.paper.cells["kcyl~s2c2~dly"] === "8" && c43.paper.cells["kcyl~s2c2~dly"] === "8" && c43.paper.head.customer === "Joint Co");
ok("joined: certificate lists both serials", JSON.stringify(c43.trialGroup || {}).includes("SZKM20-J1") && JSON.stringify(c43.trialGroup || {}).includes("SZKR20-J1"));
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
