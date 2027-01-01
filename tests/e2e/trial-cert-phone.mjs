// Trial Certificate on a phone, step by step (owner 2026-12-14 12:16 / 12:18, layout only).
// LOCAL TEST DATA ONLY. At 390 x 844 a worker opens Finish Trial → Ready, walks the steps
// Details → Speed 1 → Speed 2 → Speed 3 → … → Sign with Next, fills every Speed 1 / 2 / 3 box
// (decimal keypad, ≥ 44 px, 16 px text), never scrolls sideways, signs, previews and confirms.
// The saved certificate has exactly the desktop shape and the typed values.
import fs from "fs";
import { launch, loginAdmin, gotoMachineTracker, makeOk, settle } from "./lib/helpers.mjs";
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
await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 800);

const finish = p.locator('button[title="Finish Trial → Ready"]').first();
let openedOnPhone = true;
try { await finish.scrollIntoViewIfNeeded({ timeout: 3000 }); await finish.click({ timeout: 4000 }); }
catch { openedOnPhone = false; await p.setViewportSize({ width: 1280, height: 900 }); await settle(p, 500); await finish.click(); await p.setViewportSize({ width: 390, height: 844 }); }
await settle(p, 800);
ok("form opens (on the phone: " + openedOnPhone + ")", await p.getByText("Machine Trial Certificate").count() >= 1);

const title = () => p.locator("[data-tc-step-title]").innerText();
const fit = () => p.evaluate(() => {
  const f = document.querySelector(".tc-form"); const body = f && f.querySelector(".overflow-y-auto");
  const r = (f.querySelector(":scope > div") || f).getBoundingClientRect();
  return { page: document.documentElement.scrollWidth <= window.innerWidth + 1, body: !!body && body.scrollWidth <= body.clientWidth + 1,
    sheet: r.left >= -1 && r.right <= window.innerWidth + 1 };
});
const nextBtn = p.locator("[data-tc-next]");

ok("phone: step bar with 8 steps, first step Details", await p.locator("[data-tc-step-dot]").count() === 8 && (await title()).trim() === "Details");
ok("phone: no Speed 1 / 2 / 3 table on the phone", await p.getByText("Parameter Set Value — Khakhra Mode").count() === 0);
const f0 = await fit(); ok("phone: Details step — no sideways scroll", f0.page && f0.body && f0.sheet, JSON.stringify(f0));
const navOk = await nextBtn.evaluate((el) => { const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { h: r.height, inView: r.bottom <= window.innerHeight + 1, hit: !!hit && (hit === el || el.contains(hit)) }; });
ok("phone: Next button is big, on screen and tappable", navOk.h >= 44 && navOk.inView && navOk.hit, JSON.stringify(navOk));
// 2027-01-01 (owner 11:35 "ट्रायल वाला ... लेंदी और क्रिटिकल लग रहा है"): ONE footer row — Back · Save (= Preview Certificate & Save) · Next;
// the header ✕ closes (it keeps the draft), so the footer has no second Cancel row.
const footRow = await p.evaluate(() => { const f = document.querySelector("[data-tc-nav]"); const bs = f ? [...f.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().height > 0) : [];
  return { n: bs.length, tops: [...new Set(bs.map((b) => Math.round(b.getBoundingClientRect().top)))].length, h: f ? Math.round(f.getBoundingClientRect().height) : 0 }; });
ok("phone: Back, Save (Preview Certificate & Save) and Next in ONE footer row; ✕ closes", await p.locator("[data-tc-back]").count() === 1
  && await p.getByRole("button", { name: "Preview Certificate & Save" }).isVisible() && footRow.tops === 1 && footRow.n === 3
  && await p.locator(".tc-form header [aria-label=Close]").evaluate((e) => { const r = e.getBoundingClientRect(); return r.width >= 44 && r.height >= 44; }), JSON.stringify(footRow));

const vals = {};
for (const [n, s] of [[1, "speed1"], [2, "speed2"], [3, "speed3"]]) {
  await nextBtn.click(); await settle(p, 300);
  ok(`phone: step ${n + 1} is Speed ${n}`, (await title()).trim() === `Speed ${n}`);
  const boxes = p.locator(`[data-tc-field^="khakhraMode.${s}."]`);
  const cnt = await boxes.count();
  ok(`Speed ${n}: 10 boxes (4 frequency + 3 cylinders × ON TM / ON DLY)`, cnt === 10, String(cnt));
  for (let i = 0; i < cnt; i++) {
    const box = boxes.nth(i); const path = await box.getAttribute("data-tc-field"); const v = `${n}${i}.5`;
    await box.fill(v); vals[path] = v;
  }
  const m = await p.evaluate((s) => [...document.querySelectorAll(`[data-tc-field^="khakhraMode.${s}."]`)].map((i) => ({
    h: i.getBoundingClientRect().height, fs: parseFloat(getComputedStyle(i).fontSize), im: i.inputMode, w: i.getBoundingClientRect().width })), s);
  ok(`Speed ${n}: every box ≥ 44 px tall, 16 px text, decimal keypad, ≥ 120 px wide`, m.every((x) => x.h >= 44 && x.fs >= 16 && x.im === "decimal" && x.w >= 120), JSON.stringify(m[0]));
  const fx = await fit(); ok(`Speed ${n}: no sideways scroll`, fx.page && fx.body && fx.sheet, JSON.stringify(fx));
  ok(`Speed ${n}: its dot turns green (full)`, await p.locator(`[data-tc-step-dot="${s}"]`).getAttribute("data-state") === "done");
  if (process.env.SHOTS_DIR && n === 1) await p.screenshot({ path: `${process.env.SHOTS_DIR}/trial-cert-phone-speed1-390.png` }).catch(() => {});
}
// Back goes back to Speed 2 with the typed values still there.
await p.locator("[data-tc-back]").click(); await settle(p, 300);
ok("Back: Speed 2 again, values kept", (await title()).trim() === "Speed 2" && await p.locator('[data-tc-field="khakhraMode.speed2.mainFrq"]').inputValue() === vals["khakhraMode.speed2.mainFrq"]);
await p.locator('[data-tc-step-dot="speed3"]').click(); await settle(p, 300);
ok("tap a dot: jumps to that step", (await title()).trim() === "Speed 3");

for (const t of ["Bhakhri", "Check points", "Electrical", "Sign"]) {
  await nextBtn.click(); await settle(p, 300);
  const fx = await fit();
  ok(`step ${t}: shown, no sideways scroll`, (await title()).trim() === t && fx.page && fx.body && fx.sheet, JSON.stringify(fx));
}
ok("Sign: co-signers folded under + Add co-signers (optional)", await p.locator("[data-tc-co-open]").isVisible() && !(await p.locator('[data-tc-signer="check"]').isVisible()));
ok("Sign: last step's Next is Preview Certificate →", /Preview Certificate →/.test(await nextBtn.innerText()) && await p.locator("[data-tc-save]").count() === 0);
await p.locator('input[placeholder="Name (required)"]').fill("Phone Worker");
await p.getByRole("button", { name: /Draw signature/ }).first().click(); await settle(p, 200);
const c = p.locator(".tc-form canvas").last(); await c.scrollIntoViewIfNeeded(); const bb = await c.boundingBox();
await p.mouse.move(bb.x + 20, bb.y + bb.height * 0.7); await p.mouse.down();
for (let i = 1; i <= 12; i++) await p.mouse.move(bb.x + 20 + i * (bb.width - 40) / 12, bb.y + bb.height * (i % 2 ? 0.3 : 0.7));
await p.mouse.up();
await p.getByRole("button", { name: "Save Signature" }).last().click(); await settle(p, 300);
await nextBtn.click(); await settle(p, 500);
await p.locator("[data-cert-confirm]").check(); await p.locator("[data-cert-submit]").click(); await settle(p, 1200);

const m6 = await p.evaluate(() => JSON.parse(localStorage.getItem("erp_machines")).find((m) => m.id === 6));
const cert = m6 && m6.trialCertificate;
ok("phone: certificate saved", !!(cert && cert.trialByName === "Phone Worker" && String(cert.trialBySignature).includes("<svg")));
ok("phone: every Speed 1 / 2 / 3 value saved at its desktop path", !!cert && Object.entries(vals).length === 30
  && Object.entries(vals).every(([path, v]) => path.split(".").reduce((o, k) => (o == null ? o : o[k]), cert) === v));
const shape = (o) => Object.entries(o).map(([k, v]) => (v && typeof v === "object" ? `${k}{${shape(v)}}` : k)).join(",");
const want = "speed1{mainFrq,revFrq,jogFrq,thickness,cutter{onTm,onDly},cyl2{onTm,onDly},cyl3{onTm,onDly}},speed2{mainFrq,revFrq,jogFrq,thickness,cutter{onTm,onDly},cyl2{onTm,onDly},cyl3{onTm,onDly}},speed3{mainFrq,revFrq,jogFrq,thickness,cutter{onTm,onDly},cyl2{onTm,onDly},cyl3{onTm,onDly}}";
ok("phone: khakhraMode has exactly the desktop shape", !!cert && shape(cert.khakhraMode) === want, cert && shape(cert.khakhraMode));
ok("phone: bakhriMode / checkPoints / electricalLoad keep their keys", !!cert && shape(cert.bakhriMode) === "mainFrq,revFrq,jogFrq,thickness,cutter{onTm,onDly},cyl2{onTm,onDly},cyl3{onTm,onDly}"
  && Object.keys(cert.electricalLoad).join(",") === "rPhase,yPhase,bPhase" && Object.keys(cert.checkPoints).length === 17);

ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
