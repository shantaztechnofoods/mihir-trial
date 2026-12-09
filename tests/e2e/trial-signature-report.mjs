// Trial signatures reach the final reports (2026-11-04).
// Real UI flow, LOCAL TEST DATA ONLY: a machine at Trial gets its Trial
// Certificate filled and signed (Finish & Transfer → certificate → confirm),
// Ready is accepted with a drawn signature, then the Company full report and
// the Customer report must both show the Trial signature as an image with
// the signer's name, department and date — and the Company report must list
// every signature captured on the way (certificate + acceptance).
import fs from "fs";
import { launch, loginAdmin, gotoMachineTracker, makeOk } from "./lib/helpers.mjs";
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const addTrialMachine = () => {
  const ms = JSON.parse(localStorage.getItem("erp_machines") || "[]");
  ms.push({ id: 6, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-106", stage: "Trial", status: "active", currentDepartment: "Trial",
    departmentEnteredAt: new Date(Date.now() - 20 * 60e3).toISOString(), createdDate: "27 Oct 2026", history: [] });
  localStorage.setItem("erp_machines", JSON.stringify(ms));
};
const { ok, done } = makeOk();
const { b, p, errs } = await launch(`(${seedSrc})(); (${addTrialMachine.toString()})();`, { width: 1280, height: 900 });
await loginAdmin(p); await gotoMachineTracker(p);

const draw = async () => {
  const c = p.locator("canvas").last(); await c.scrollIntoViewIfNeeded(); const bb = await c.boundingBox();
  await p.mouse.move(bb.x + 20, bb.y + bb.height * 0.7); await p.mouse.down();
  for (let i = 1; i <= 12; i++) await p.mouse.move(bb.x + 20 + i * (bb.width - 40) / 12, bb.y + bb.height * (i % 2 ? 0.3 : 0.7));
  await p.mouse.up();
  await p.getByRole("button", { name: "Save Signature" }).last().click(); await p.waitForTimeout(200);
};

// 1. Trial → Ready: the certificate, signed by the Trial head.
await p.locator('button[title="Finish Trial → Ready"]').first().click(); await p.waitForTimeout(500);
ok("Trial certificate form opens", await p.getByText("Machine Trial Certificate").count() >= 1);
// 2026-12-09 — the main signer (name + signature) is required: Confirm without the main signature is refused.
ok("sign-off: main + Check By Service Engineer + Assisted By (Technician) blocks", await p.locator("[data-tc-signer]").count() === 3 && /Check By Service Engineer \(optional\)/.test(await p.locator('[data-tc-signer="check"]').innerText()) && /Assisted By \(Technician\) \(optional\)/.test(await p.locator('[data-tc-signer="assist"]').innerText()) && !/Helper/i.test(await p.locator(".tc-form").innerText()));
await p.locator('input[placeholder="Name (required)"]').fill("Tina Trialhead");
await p.getByRole("button", { name: /Preview Certificate/ }).click(); await p.waitForTimeout(300);
ok("preview: main signer missing is shown", /Main signer required: signature/.test(await p.locator("[data-cert-main-missing]").innerText().catch(() => "")));
await p.locator("[data-cert-confirm]").check(); await p.locator("[data-cert-submit]").click(); await p.waitForTimeout(700);
const m6pre = await p.evaluate(() => JSON.parse(localStorage.getItem("erp_machines")).find((m) => m.id === 6));
ok("confirm refused without the main signature (nothing saved, back on the form with the error)", !m6pre.trialCertificate && m6pre.stage === "Trial"
  && await p.locator("[data-tc-main-sign]").count() === 1 && /main signer \(Machine Set and Trial By\)/.test(await p.locator(".tc-form").innerText()));
await p.getByRole("button", { name: /Draw signature/ }).first().click(); await p.waitForTimeout(200);
await draw();
await p.locator('input[placeholder="Name (optional)"]').fill("Sanjay Service");
await p.getByRole("button", { name: /Draw signature/ }).first().click(); await p.waitForTimeout(200);
await draw();
await p.locator('input[placeholder="Technician name (optional)"]').fill("Tarun Tech");
await p.getByRole("button", { name: /Draw signature/ }).first().click(); await p.waitForTimeout(200);
await draw();
await p.getByRole("button", { name: /Preview Certificate/ }).click(); await p.waitForTimeout(300);
await p.locator("[data-cert-confirm]").check(); await p.locator("[data-cert-submit]").click(); await p.waitForTimeout(900);
const m6 = await p.evaluate(() => JSON.parse(localStorage.getItem("erp_machines")).find((m) => m.id === 6));
ok("certificate saved with the Trial signature", !!(m6 && m6.trialCertificate && String(m6.trialCertificate.trialBySignature).includes("<svg")));
ok("certificate JSON keeps Check By in checkBy* and adds Assisted By in helper2*", !!(m6 && m6.trialCertificate.checkByName === "Sanjay Service" && String(m6.trialCertificate.checkBySignature).includes("<svg")
  && m6.trialCertificate.helper2Name === "Tarun Tech" && String(m6.trialCertificate.helper2Signature).includes("<svg")));

// 2. Accept into Ready with a drawn signature.
const ho = await p.evaluate(() => JSON.parse(localStorage.getItem("erp_handovers")).find((h) => h.machineId === 6 && h.status === "pending"));
ok("a Trial → Ready hand-over is waiting", !!ho);
await p.locator(`[data-card-accept="${ho.id}"]`).first().click({ timeout: 5000 }).catch(async () => { await p.getByRole("button", { name: /Accept/ }).first().click(); });
await p.waitForTimeout(500);
await p.getByRole("button", { name: /Draw|Sign/ }).first().click({ timeout: 1500 }).catch(() => {});
await draw();
await p.locator("[data-accept-confirm]").click(); await p.waitForTimeout(1000);
const ho2 = await p.evaluate((id) => JSON.parse(localStorage.getItem("erp_handovers")).find((h) => h.id === id), ho.id);
ok("Ready accepted with a signature", ho2 && ho2.status === "accepted" && String(ho2.acceptedSignatureSvg || "").includes("<svg"));

// 3. Company full report: the signature register lists the Trial signature.
const openFromMenu = async (kind, machineId) => {
  await p.locator("[data-reports-menu]").click(); await p.waitForTimeout(300);
  await p.locator(`[data-report-option="${kind}"] [data-report-machine-pick]`).selectOption(String(machineId));
  await p.locator(`[data-report-open="${kind}"]`).click(); await p.waitForTimeout(700);
};
const close = async () => { await p.getByRole("button", { name: "Close report" }).last().click(); await p.waitForTimeout(300); };
const sigRows = () => p.evaluate(() => [...document.querySelectorAll("[data-report-signatures] [data-report-sig-row]")].map((r) => ({
  text: r.innerText.replace(/\s+/g, " "), img: !!(r.querySelector("img") && r.querySelector("img").naturalWidth > 0) })));
const dateRe = /\b\d{2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}\b/;
await openFromMenu("company", 6);
let rows = await sigRows();
const trial = rows.find((r) => /Tina Trialhead/.test(r.text));
ok("company report: Trial signature listed with an image", trial && trial.img, JSON.stringify(rows));
ok("company report: Trial signature shows department and date", trial && /Trial/.test(trial.text) && dateRe.test(trial.text), trial && trial.text);
ok("company report: service engineer signature listed", rows.some((r) => /Sanjay Service/.test(r.text) && /checked by service engineer/i.test(r.text) && r.img));
ok("company report: assisted by (technician) signature listed", rows.some((r) => /Tarun Tech/.test(r.text) && /assisted by \(technician\)/i.test(r.text) && r.img));
ok("company report: no Helper wording in the register", !rows.some((r) => /helper/i.test(r.text)));
ok("company report: Ready acceptance signature listed", rows.some((r) => /Accept/.test(r.text) && /Ready/.test(r.text) && r.img), JSON.stringify(rows));
ok("company report: signature count in the summary matches the register", (await p.locator("[data-report-sig-count]").innerText()).trim() === String(rows.length));
await close();

// 4. Customer report: the full certificate (section 3) carries the Trial signature with name and date.
// 2026-11-06 (reports v4) — owner rule: the trial signatures print once, on the certificate inside the report.
await openFromMenu("customer", 6);
const ccert = await p.evaluate(() => { const s = document.querySelector("[data-report-trial]"); const img = s && s.querySelector(".tc-sigimg img");
  return { text: s ? s.innerText.replace(/\s+/g, " ") : "", img: !!(img && img.naturalWidth > 0) }; });
ok("customer report: exactly 3 signers on the certificate (main, Check By Service Engineer, Assisted By (Technician))", await p.locator('[data-report-trial] [data-tc-signers="3"]').count() === 1
  && /Check By Service Engineer/i.test(ccert.text) && /Assisted By \(Technician\)/i.test(ccert.text) && /Tarun Tech/.test(ccert.text) && /Sanjay Service/.test(ccert.text) && !/helper/i.test(ccert.text));
if (process.env.SHOTS_DIR) { await p.locator("[data-report-trial] .tc-sigs").first().scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
  await p.locator("[data-report-trial]").first().screenshot({ path: `${process.env.SHOTS_DIR}/report-3-signatures.png` }).catch(() => {}); }
// 2026-12-09 — phone 390 with 3 signers: no signer box text runs past the certificate sheet.
for (const w of [390, 360]) {
  await p.setViewportSize({ width: w, height: 844 }); await p.waitForTimeout(500);
  const fit = await p.evaluate(() => {
    const sigs = document.querySelector("[data-report-trial] .tc-sigs"); const sheet = sigs && sigs.closest(".tc-sheet");
    if (!sigs || !sheet) return { ok: false, why: "no sheet" };
    const sr = sheet.getBoundingClientRect(); const bad = [];
    for (const el of sigs.querySelectorAll("*")) { const r = el.getBoundingClientRect(); if (r.width && (r.right > sr.right + 1 || r.left < sr.left - 1 || el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0)) bad.push(`${el.className || el.tagName}:${Math.round(r.right - sr.right)}`); }
    return { ok: bad.length === 0, bad, page: document.documentElement.scrollWidth <= window.innerWidth + 1 };
  });
  ok(`phone ${w}: 3 signer boxes + company box stay inside the certificate sheet`, fit.ok, JSON.stringify(fit));
  // the company box never splits a word ("TECHNOFOODS" stays whole): every word sits on one line box.
  const split = await p.evaluate(() => {
    const caps = [...document.querySelectorAll("[data-report-trial] .tc-sigs .tc-sigcap")];
    if (caps.length !== 4) return [`expected 4 captions, got ${caps.length}`];
    const out = [];
    for (const cap of caps) { const walk = document.createTreeWalker(cap, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      for (const m of n.data.matchAll(/\S+/g)) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
        const tops = new Set([...r.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top))); if (tops.size > 1) out.push(m[0]); }
    }
    if (cap.scrollWidth > cap.clientWidth + 1) out.push(`caption overflows: ${cap.textContent}`); }
    return out;
  });
  ok(`phone ${w}: no word is split in any signer or company caption (TECHNOFOODS, ENGINEER, (TECHNICIAN) whole)`, split.length === 0, JSON.stringify(split));
  if (process.env.SHOTS_DIR && w === 390) { await p.locator("[data-report-trial] .tc-sigs").first().scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
    await p.screenshot({ path: `${process.env.SHOTS_DIR}/report-3-signatures-phone-390.png` }).catch(() => {}); }
}
await p.setViewportSize({ width: 1280, height: 900 }); await p.waitForTimeout(400);
ok("customer report: Trial signature shown on the certificate with name and date", ccert.img && /Tina Trialhead/.test(ccert.text) && /Machine Set and Trial By/i.test(ccert.text) && /\b\d{2} [A-Z][a-z]{2} \d{4}\b/.test(ccert.text), ccert.text.slice(-300));
await close();
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
