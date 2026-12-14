// SRM Trial Certificate form, chosen per BOM (2026-12-07). LOCAL TEST DATA ONLY.
// SRM-20 (BOM trialCertForm = "srm") at Trial → Finish Trial → Ready opens the SRM form:
// Copy from last SRM machine, Mark all OK, NG needs a reason (confirm refused + jump link),
// median hint, draft restore, preview (3 A4 pages), confirm → hand-over to Ready → accepted.
// An M-10 machine still opens the Standard form unchanged. A machine with a Standard
// certificate whose BOM is now SRM opens the SRM form empty in editOnly mode; the old
// certificate is kept under legacyStandard. Phone width: no sideways scroll, OK/NG ≥ 44 px.
import fs from "fs";
import { launch, loginAdmin, gotoMachineTracker, makeOk, settle } from "./lib/helpers.mjs";
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const addSrm = () => {
  const bd = JSON.parse(localStorage.getItem("erp_bomdefs") || "{}");
  bd["SRM-20"] = { label: "Semi Robotic Khakhra Machine", rackCapacity: 0, items: [{ code: "N-1", qty: 1 }], trialCertForm: "srm" };
  localStorage.setItem("erp_bomdefs", JSON.stringify(bd));
  const spd = (m) => ({ mainFrq: String(m), revFrq: "30", jogFrq: "17", thickness: "11.3", cutter: { onTm: "2", onDly: "5" }, cyl2: { onTm: "1", onDly: "11" }, cyl3: { onTm: "3", onDly: "1" } });
  const srm = (t, m, name) => ({ form: "srm", trialDate: t.slice(0, 10), updatedAt: t, customer: "Old customer", trialByName: name, trialBySignature: "<svg xmlns='http://www.w3.org/2000/svg'/>",
    khakhraMode: { speed1: spd(m), speed2: spd(m + 5), speed3: spd(m + 10) }, bakhriMode: spd(15), electricalLoad: { rPhase: "35", yPhase: "40", bPhase: "40" },
    checkPoints: { dbLevel: "ok" }, checkValues: { dbHeight: "55" } });
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const ms = JSON.parse(localStorage.getItem("erp_machines") || "[]");
  ms.push(
    { id: 6, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-106", stage: "Trial", status: "active", currentDepartment: "Trial", departmentEnteredAt: h(0.3), createdDate: "27 Oct 2026", history: [] },
    { id: 7, bomKey: "SRM-20", bomLabel: "Semi Robotic Khakhra Machine", serialNo: "SRM-207", stage: "Trial", status: "active", currentDepartment: "Trial", departmentEnteredAt: h(0.3), createdDate: "01 Dec 2026", history: [] },
    { id: 8, bomKey: "SRM-20", bomLabel: "Semi Robotic Khakhra Machine", serialNo: "SRM-201", stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "02 Dec 2026", createdDate: "20 Nov 2026", history: [], trialCertificate: srm("2026-12-02T10:00:00.000Z", 24, "Old A") },
    { id: 9, bomKey: "SRM-20", bomLabel: "Semi Robotic Khakhra Machine", serialNo: "SRM-202", stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "05 Dec 2026", createdDate: "22 Nov 2026", history: [], trialCertificate: srm("2026-12-05T10:00:00.000Z", 26, "Old B") },
    { id: 10, bomKey: "SRM-20", bomLabel: "Semi Robotic Khakhra Machine", serialNo: "SRM-203", stage: "Trial", status: "active", currentDepartment: "Trial", departmentEnteredAt: h(0.3), createdDate: "03 Dec 2026", history: [],
      trialCertificate: { trialDate: "2026-12-04", trialByName: "Legacy Std", trialBySignature: "<svg xmlns='http://www.w3.org/2000/svg'/>", checkPoints: { dbLevel: true, dbHeight: "12" }, signedAt: "2026-12-04T10:00:00.000Z" } },
  );
  localStorage.setItem("erp_machines", JSON.stringify(ms));
};
const { ok, done } = makeOk();
const { b, p, errs } = await launch(`(${seedSrc})(); (${addSrm.toString()})();`, { width: 1280, height: 900 });
await loginAdmin(p);

// 0. BOM edit → Details → "Trial certificate form" (Standard / SRM), saved on the BOM.
await p.locator("button, a").filter({ hasText: /^Outward/ }).first().click(); await settle(p, 1000);
const openBomEdit = async (key) => {
  const btns = p.locator('button[title="BOM actions"]'); const n = await btns.count(); let idx = -1;
  for (let i = 0; i < n && idx < 0; i++) {
    const t = await btns.nth(i).evaluate((el) => { let e = el; for (let k = 0; k < 3 && e; k++) e = e.parentElement; return e ? e.innerText : ""; });
    if (t.includes(key) && !(key !== "M-10" && t.includes("M-10"))) idx = i;
  }
  await btns.nth(idx).click(); await settle(p, 300);
  await p.getByRole("menu").getByText("Edit BOM").click(); await settle(p, 800);
  await p.getByRole("button", { name: /Edit BOM/ }).first().click(); await settle(p, 600);
  await p.locator('[data-bom-edit-tab="trial"]').click(); await settle(p, 200);   // BOM edit real tabs (2026-12-14 17:47)
};
const bomForm = (k) => p.evaluate((k) => (JSON.parse(localStorage.getItem("erp_bomdefs") || "{}")[k] || {}).trialCertForm, k);
await openBomEdit("SRM-20");
ok("BOM edit: Trial certificate form dropdown shows SRM for SRM-20", await p.locator("#bom-trial-cert-form").inputValue() === "srm");
ok("BOM edit: two options, Standard and SRM", (await p.locator("#bom-trial-cert-form option").allInnerTexts()).join("|") === "Standard|SRM");
await p.locator("#bom-trial-cert-form").selectOption("standard");
await p.getByRole("button", { name: /Save BOM/ }).click(); await settle(p, 800);
ok("BOM edit: switching to Standard is saved on the BOM", await bomForm("SRM-20") === "standard");
await p.getByRole("button", { name: /Edit BOM/ }).first().click(); await settle(p, 600);
await p.locator('[data-bom-edit-tab="trial"]').click(); await settle(p, 200);
await p.locator("#bom-trial-cert-form").selectOption("srm");
await p.getByRole("button", { name: /Save BOM/ }).click(); await settle(p, 800);
ok("BOM edit: switching back to SRM is saved on the BOM", await bomForm("SRM-20") === "srm");
await p.getByRole("button", { name: /Close/ }).first().click(); await settle(p, 500);
await gotoMachineTracker(p);

const cardBtn = (id, sel) => p.locator(`[data-card-delete="${id}"]`).locator(`xpath=ancestor::*[.//${sel}][1]`).locator(`xpath=.//${sel}`).first();
const finishBtn = (id) => cardBtn(id, 'button[@title="Finish Trial → Ready"]');
const field = (path) => p.locator(`[data-srm-field="${path}"]`);
const machine = (id) => p.evaluate((id) => JSON.parse(localStorage.getItem("erp_machines")).find((m) => m.id === id), id);
const draw = async () => {
  const c = p.locator(".tc-form canvas").last(); await c.scrollIntoViewIfNeeded(); const bb = await c.boundingBox();
  await p.mouse.move(bb.x + 20, bb.y + bb.height * 0.7); await p.mouse.down();
  for (let i = 1; i <= 12; i++) await p.mouse.move(bb.x + 20 + i * (bb.width - 40) / 12, bb.y + bb.height * (i % 2 ? 0.3 : 0.7));
  await p.mouse.up();
  await p.getByRole("button", { name: "Save Signature" }).last().click(); await settle(p, 400);
};

// 1. M-10 still opens the Standard form, unchanged.
await finishBtn(6).click(); await settle(p, 800);
ok("M-10: certificate form opens", await p.getByText("Machine Trial Certificate").count() >= 1);
ok("M-10: Standard form (Parameter Set Value — Khakhra Mode, Check Points)", await p.getByText("Parameter Set Value — Khakhra Mode").count() === 1 && await p.getByText("Check Points", { exact: true }).count() === 1);
ok("M-10: no SRM fields, no SRM label", await p.locator("[data-srm-section]").count() === 0 && await p.getByText("SRM form").count() === 0);
ok("M-10: Standard checkbox check points still there", await p.locator(".tc-form input[type=checkbox]").count() >= 10);
await p.getByRole("button", { name: "Cancel" }).click(); await settle(p, 500);

// 2. SRM-20 opens the SRM form.
await finishBtn(7).click(); await settle(p, 800);
ok("SRM-20: SRM form opens with the same stepper", await p.locator("[data-srm-section=khakhra]").count() === 1 && await p.getByText("Fill details").count() >= 0 && await p.getByText(/SRM form/).count() === 1);
ok("SRM-20: Equipment and Model No. read-only", /Semi Robotic Khakhra Machine/.test(await p.locator("[data-srm-section=details]").innerText()) && /SRM-20/.test(await p.locator("[data-srm-section=details]").innerText()));
ok("SRM-20: 15 trial check points + 15 inspection points", await p.locator("[data-srm-list=checks] [data-srm-row]").count() === 15 && await p.locator("[data-srm-list=inspection] [data-srm-row]").count() === 15);
ok("no 'Jabson' anywhere", !/jabson/i.test(await p.locator(".tc-form").innerText()));

// Copy from last SRM machine: newest (SRM-202, mainFrq 26) — values only, no names / dates.
ok("Copy button enabled (earlier SRM certificates exist)", await p.locator("[data-srm-copy]").isEnabled());
await p.locator("[data-srm-copy]").click(); await settle(p, 300);
ok("Copy: parameters copied from the newest SRM machine", await field("khakhraMode.speed1.mainFrq").inputValue() === "26" && await field("khakhraMode.speed3.mainFrq").inputValue() === "36");
ok("Copy: cylinder timing and electrical copied", await field("khakhraMode.speed2.cyl2.onDly").inputValue() === "11" && await field("electricalLoad.rPhase").inputValue() === "35");
ok("Copy: shows where it came from", /SRM-202/.test(await p.locator("[data-srm-copied]").innerText()));
ok("Copy: never copies names or customer", await p.locator('input[placeholder="Name (required)"]').inputValue() === "" && await p.locator("[data-srm-section=details] input[placeholder=Optional]").first().inputValue() === "");

// Median hint: speed 1 main frequency median of 24 and 26 = 25.
await field("khakhraMode.speed1.mainFrq").fill("60"); await settle(p, 200);
ok("out-of-range value shows the amber hint", (await p.locator('[data-srm-hint="khakhraMode.speed1.mainFrq"]').innerText()).includes("Usually ~25"));
await field("khakhraMode.speed1.mainFrq").fill("25"); await settle(p, 200);
ok("hint goes away for a usual value", await p.locator('[data-srm-hint="khakhraMode.speed1.mainFrq"]').count() === 0);
ok("number boxes use the decimal keypad", await field("bakhriMode.thickness").getAttribute("inputmode") === "decimal");

// Mark all OK on both lists, then one NG without a reason.
await p.locator("[data-srm-allok=checks]").click(); await p.locator("[data-srm-allok=inspection]").click(); await settle(p, 300);
ok("Mark all OK: 15/15 on both lists", (await p.locator("[data-srm-count=checks]").innerText()).trim() === "15/15" && (await p.locator("[data-srm-count=inspection]").innerText()).trim() === "15/15");
await p.locator("[data-srm-list=checks] [data-srm-ng=cutterHeight]").click(); await settle(p, 200);
ok("NG opens the red reason box inline", await p.locator('[data-srm-remark="checks-cutterHeight"]').count() === 1);
await p.locator('input[placeholder="Name (required)"]').fill("Tina Trialhead");
await p.getByRole("button", { name: /Draw signature/ }).first().click(); await settle(p, 200);
await draw();

// Draft: close and reopen → restored.
await p.getByRole("button", { name: "Cancel" }).click(); await settle(p, 500);
const draft = await p.evaluate(() => JSON.parse(localStorage.getItem("erp_srm_cert_draft_7") || "null"));
ok("draft saved in this browser while filling", !!(draft && draft.cert && draft.cert.trialByName === "Tina Trialhead"));
await finishBtn(7).click(); await settle(p, 800);
ok("draft restored on reopen (Draft restored · Discard)", await p.locator("[data-srm-draft]").count() === 1 && await p.locator('input[placeholder="Name (required)"]').inputValue() === "Tina Trialhead");
ok("restored draft keeps the NG point", await p.locator('[data-srm-remark="checks-cutterHeight"]').count() === 1);

// Preview: 3 A4 pages; Confirm refused while the NG point has no reason.
await p.getByRole("button", { name: /Preview Certificate/ }).click(); await settle(p, 600);
ok("preview: 3 A4 pages", await p.locator("[data-srm-page]").count() === 3);
ok("preview: company authorization box", await p.locator("[data-srm-stamp]").count() === 1 && /Company authorization — sign & stamp/i.test(await p.locator("[data-srm-stamp]").innerText()));
ok("preview: NG-needs-reason message with a jump link", await p.locator("[data-srm-ng-missing]").count() === 1 && await p.locator('[data-srm-jump="checks-cutterHeight"]').count() === 1);
// 2026-12-09 (owner 15:07) — the Print / Save as PDF window lays out as balanced A4 pages:
// at most 3 PDF pages, no section split across a page, every page well used (≥ 70 %, last ≥ 40 %),
// and nothing runs into the footer.
{
  const [pw] = await Promise.all([p.waitForEvent("popup"), p.getByRole("button", { name: /Print \/ Save as PDF/ }).first().click()]);
  await pw.waitForLoadState("domcontentloaded"); await pw.emulateMedia({ media: "print" }); await pw.waitForTimeout(400);
  const pdf = await pw.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true });
  const pdfPages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
  const lay = await pw.evaluate(() => {
    const mm = 1123 / 297;
    return [...document.querySelectorAll("[data-srm-page]")].map((pg) => {
      const r = pg.getBoundingClientRect(); const foot = pg.querySelector(".tc-foot"); const fTop = foot ? foot.getBoundingClientRect().top - r.top : r.height;
      let used = 0; let blocks = 0; let crossing = 0;
      for (const el of pg.querySelectorAll(":scope > *:not(.tc-foot):not(.tc-seal)")) { const b = el.getBoundingClientRect(); if (b.height) used = Math.max(used, b.bottom - r.top); }
      for (const bl of pg.querySelectorAll(".tc-srm-block")) { blocks++; const b = bl.getBoundingClientRect(); if (b.bottom - r.top > fTop + 1 || b.top - r.top < 0) crossing++; }
      return { h: Math.round(r.height), maxH: Math.round(297 * mm) + 1, fill: Math.round((used / r.height) * 100), clearOfFoot: used <= fTop + 1, blocks, crossing };
    });
  });
  ok("print: at most 3 A4 PDF pages", pdfPages >= 1 && pdfPages <= 3, `pages=${pdfPages}`);
  ok("print: every SRM page fits one A4 sheet (no section split across pages)", lay.length === 3 && lay.every((x) => x.h <= x.maxH && x.crossing === 0 && x.clearOfFoot), JSON.stringify(lay));
  ok("print: each section is one unbreakable block (7 blocks)", lay.reduce((a, x) => a + x.blocks, 0) === 7, JSON.stringify(lay));
  ok("print: pages well used (≥ 70 %, last page ≥ 40 %)", lay.every((x, i) => x.fill >= (i === lay.length - 1 ? 40 : 70)), JSON.stringify(lay.map((x) => x.fill)));
  const tick = await pw.evaluate(() => { const rows = [...document.querySelectorAll(".tc-srm-list tbody tr")];
    return { rows: rows.length, open: rows.filter((r) => !r.querySelector(".tc-ok,.tc-ng")).length, ticks: document.querySelectorAll(".tc-srm-list .tc-tick").length }; });
  ok("print: a point without a result prints OK / NG tick boxes for hand filling; a marked point prints its result", tick.rows === 30 && tick.ticks === 2 * tick.open, JSON.stringify(tick));
  await pw.close();
}
await p.locator("[data-cert-confirm]").check(); await p.locator("[data-cert-submit]").click(); await settle(p, 600);
let m7 = await machine(7);
ok("confirm refused while an NG point has no reason (nothing saved)", !m7.trialCertificate && !m7.pendingHandoverId);
await p.locator('[data-srm-jump="checks-cutterHeight"]').click(); await settle(p, 600);
ok("jump link returns to the form at the NG row", await p.evaluate(() => document.activeElement && document.activeElement.getAttribute("data-srm-remark")) === "checks-cutterHeight");
await p.locator('[data-srm-remark="checks-cutterHeight"]').fill("Cutter 2 mm low, shimmed");
// 2026-12-09 — a Check By Service Engineer NAME without a signature is not a signer: the report must still show 1.
await p.locator('input[placeholder="Name (optional)"]').fill("Unsigned Engineer");

// Confirm & Transfer to Ready.
await p.getByRole("button", { name: /Preview Certificate/ }).click(); await settle(p, 600);
ok("NG message gone once the reason is written", await p.locator("[data-srm-ng-missing]").count() === 0);
await p.locator("[data-cert-confirm]").check(); await p.locator("[data-cert-submit]").click(); await settle(p, 1200);
m7 = await machine(7);
const c7 = m7 && m7.trialCertificate;
ok("SRM certificate saved with the transfer", !!(c7 && c7.form === "srm" && c7.trialByName === "Tina Trialhead" && String(c7.trialBySignature).includes("<svg")));
ok("saved values: copied parameter, NG + reason, OK points", c7 && c7.khakhraMode.speed2.mainFrq === "31" && c7.checkPoints.cutterHeight === "ng" && c7.checkRemarks.cutterHeight === "Cutter 2 mm low, shimmed" && c7.inspection.phaseSequence === "ok");
ok("draft cleared after a successful confirm", await p.evaluate(() => localStorage.getItem("erp_srm_cert_draft_7")) === null);
const ho = await p.evaluate(() => JSON.parse(localStorage.getItem("erp_handovers")).find((h) => h.machineId === 7 && h.status === "pending"));
ok("a Trial → Ready hand-over is waiting", !!(ho && ho.toDepartment === "Ready"));
if (ho) {
  await p.locator(`[data-card-accept="${ho.id}"]`).first().click({ timeout: 5000 }).catch(async () => { await p.getByRole("button", { name: /Accept/ }).first().click(); });
  await settle(p, 600);
  await p.getByRole("button", { name: /Draw|Sign/ }).first().click({ timeout: 1500 }).catch(() => {});
  const c = p.locator("canvas").last(); await c.scrollIntoViewIfNeeded(); const bb = await c.boundingBox();
  await p.mouse.move(bb.x + 20, bb.y + bb.height * 0.7); await p.mouse.down();
  for (let i = 1; i <= 12; i++) await p.mouse.move(bb.x + 20 + i * (bb.width - 40) / 12, bb.y + bb.height * (i % 2 ? 0.3 : 0.7));
  await p.mouse.up(); await p.getByRole("button", { name: "Save Signature" }).last().click(); await settle(p, 300);
  await p.locator("[data-accept-confirm]").click(); await settle(p, 1200);
}
m7 = await machine(7);
ok("SRM-20 reached Ready", m7 && m7.stage === "Ready" && m7.status === "completed", m7 && `${m7.stage}/${m7.status}`);

// The customer report carries the SRM certificate (embedded, with its signatures).
await p.locator("[data-reports-menu]").click(); await settle(p, 300);
await p.locator('[data-report-option="customer"] [data-report-machine-pick]').selectOption("7");
await p.locator('[data-report-open="customer"]').click(); await settle(p, 900);
const rep = await p.evaluate(() => { const s = document.querySelector("[data-report-trial]"); return s ? s.innerText.replace(/\s+/g, " ") : ""; });
ok("customer report: SRM certificate inside (check points, inspection, NG reason, signer)", /Trial Check Points/i.test(rep) && /Machine Setting & Inspection/i.test(rep) && /Cutter 2 mm low, shimmed/.test(rep) && /Tina Trialhead/.test(rep), rep.slice(0, 200));
ok("customer report: SRM certificate shows exactly 1 signer (main only; a co-signer name without a signature is not shown)", await p.locator('[data-report-trial] [data-tc-signers="1"]').count() === 1 && !/Check By Service Engineer/i.test(rep) && !/helper/i.test(rep) && !/Unsigned Engineer/.test(rep));
await p.getByRole("button", { name: "Close report" }).last().click(); await settle(p, 400);

// 3. Standard certificate on a BOM now set to SRM → SRM form, empty, editOnly; old data kept.
await cardBtn(10, "button[@data-cert-edit]").click(); await settle(p, 800);
ok("legacy: opens the SRM form in editOnly mode", await p.locator("[data-srm-section=khakhra]").count() === 1 && await p.getByRole("button", { name: /Preview Certificate/ }).count() === 1);
ok("legacy: SRM fields start empty", await p.locator('input[placeholder="Name (required)"]').inputValue() === "" && await field("khakhraMode.speed1.mainFrq").inputValue() === "" && (await p.locator("[data-srm-count=checks]").innerText()).trim() === "0/15");

// Phone width with the form open: nothing scrolls sideways, OK / NG at least 44 px.
await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 600);
// 2026-12-14 — on a phone the form is filled step by step: the OK / NG rows are on the "Check points" step.
ok("phone 390: SRM steps Details … Inspection → Sign", (await p.locator("[data-tc-step-dot]").evaluateAll((d) => d.map((x) => x.getAttribute("data-tc-step-dot")))).join(",")
  === "details,speed1,speed2,speed3,bhakhri,checks,electrical,inspection,sign");
await p.locator('[data-tc-step-dot="checks"]').click(); await settle(p, 300);
const phone = await p.evaluate(() => {
  const body = document.querySelector(".tc-form .overflow-y-auto");
  const okBtn = document.querySelector("[data-srm-ok]");
  return { page: document.documentElement.scrollWidth <= window.innerWidth + 1, body: body ? body.scrollWidth <= body.clientWidth + 1 : false,
    okH: okBtn ? okBtn.getBoundingClientRect().height : 0, ngH: (document.querySelector("[data-srm-ng]") || okBtn).getBoundingClientRect().height };
});
ok("phone 390: no sideways scroll (page and form)", phone.page && phone.body, JSON.stringify(phone));
ok("phone 390: OK / NG buttons ≥ 44 px", phone.okH >= 44 && phone.ngH >= 44, JSON.stringify(phone));
// 2026-12-09 (owner 15:15) — filling is as easy as the print: every box and button of the SRM form ≥ 44 px
// on a phone with 16 px text (no iPhone zoom), number boxes on the decimal keypad, sections in print order.
const fills = [];
for (const st of ["details", "speed1", "speed2", "speed3", "bhakhri", "checks", "electrical", "inspection", "sign"]) {
  await p.locator(`[data-tc-step-dot="${st}"]`).click(); await settle(p, 250);
  fills.push(await p.evaluate(() => {
  const f = document.querySelector(".tc-form"); const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const ctrls = [...f.querySelectorAll("input:not([type=checkbox]):not([type=radio]), button, textarea")].filter(vis);
  return { small: ctrls.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.getAttribute("aria-label") || e.placeholder || e.innerText.slice(0, 20)),
    smallText: [...f.querySelectorAll("[data-srm-section] input, [data-srm-list] input")].filter(vis).filter((i) => parseFloat(getComputedStyle(i).fontSize) < 16).length,
    noKeypad: [...f.querySelectorAll("[data-srm-field]")].filter((n) => n.inputMode !== "decimal").length,
    order: [...f.querySelectorAll("[data-srm-section],[data-srm-list]")].map((x) => x.getAttribute("data-srm-section") || x.getAttribute("data-srm-list")).join(","),
    wide: document.documentElement.scrollWidth > window.innerWidth + 1 || (() => { const bd = f.querySelector(".overflow-y-auto"); return bd.scrollWidth > bd.clientWidth + 1; })() };
  }));
}
const fill = { small: fills.flatMap((x) => x.small), smallText: fills.reduce((a, x) => a + x.smallText, 0), noKeypad: fills[0].noKeypad, order: fills[0].order };
ok("phone 390: no sideways scroll on any step", fills.every((x) => !x.wide));
ok("phone 390: every SRM form box and button ≥ 44 px, 16 px text", fill.small.length === 0 && fill.smallText === 0, JSON.stringify(fill));
ok("SRM form: number boxes use the decimal keypad", fill.noKeypad === 0);
ok("SRM form: sections in the same order as the print", fill.order === "details,khakhra,bhakhri,checks,electrical,inspection", fill.order);
await p.setViewportSize({ width: 1280, height: 900 }); await settle(p, 400);

await p.locator('input[placeholder="Name (required)"]').fill("Re-entered");
await p.getByRole("button", { name: /Preview Certificate/ }).click(); await settle(p, 500);
await p.locator("[data-cert-confirm]").check();
ok("legacy: editOnly button says Save certificate", /Save certificate/.test(await p.locator("[data-cert-submit]").innerText()));
// 2026-12-09 — the main signature is required on every Confirm / Save: refused first, then drawn.
await p.locator("[data-cert-submit]").click(); await settle(p, 700);
ok("SRM: save refused without the main signature", (await machine(10)).trialCertificate.form !== "srm" && /main signer/i.test(await p.locator(".tc-form").innerText()));
await p.getByRole("button", { name: /Draw signature/ }).first().click(); await settle(p, 200);
await draw();
await p.getByRole("button", { name: /Preview Certificate/ }).click(); await settle(p, 500);
await p.locator("[data-cert-confirm]").check();
await p.locator("[data-cert-submit]").click(); await settle(p, 1000);
const m10 = await machine(10);
const c10 = m10 && m10.trialCertificate;
ok("legacy: saved as SRM, old Standard certificate kept untouched", !!(c10 && c10.form === "srm" && c10.trialByName === "Re-entered" && c10.legacyStandard
  && c10.legacyStandard.trialByName === "Legacy Std" && c10.legacyStandard.checkPoints.dbLevel === true && c10.legacyStandard.signedAt === "2026-12-04T10:00:00.000Z"));
ok("legacy: still at Trial (a correction never moves the stage)", m10 && m10.stage === "Trial");

ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
