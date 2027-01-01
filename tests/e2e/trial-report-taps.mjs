// Easy Trial Report on a phone — TAP COUNT (owner 2026-12-21 18:15 "trial repor feel karne me ... easy to oprate banao";
// 18:18 QR position + slow video). LOCAL TEST DATA ONLY, Google Drive mocked (same seam as trial-video.mjs).
// A worker at 390 x 844 does the whole Trial → Ready job: video → every Speed / Bhakhri / check point / electrical
// box → sign → review → confirm, and the test COUNTS what the worker has to do.
//   Before (main a3a1bde, measured the same way 2026-12-21): 76 screen taps, 51 boxes typed, 17 scrolls to find a box.
//   Now: the keyboard's Next key walks the boxes and the steps, the name is offered from the login, so the worker
//   taps the screen ≤ 22 times and scrolls only down the long check-point list (≤ 4). Every result is still TYPED by the worker (owner:
//   never auto-fill test results) — each box is checked empty before typing.
// Also: draft kept after Cancel (Draft restored · Discard), inline errors next to the name / signature, the review
// list, the progress bar, QR top-right beside the details (no overlap), no sideways scroll, laptop form unchanged.
import fs from "fs";
import { launch, loginAdmin, gotoMachineTracker, makeOk, settle } from "./lib/helpers.mjs";
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const tvSrc = fs.readFileSync(new URL("./trial-video.mjs", import.meta.url), "utf8").match(/const fakeDrive = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const fakeDrive = ", "").replace(/;\s*$/, "");
const addTrialMachines = () => {
  const ms = JSON.parse(localStorage.getItem("erp_machines") || "[]");
  for (const [id, sn] of [[6, "SN-106"], [7, "SN-107"], [8, "SN-108"]]) {
    ms.push({ id, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: sn, stage: "Trial", status: "active", currentDepartment: "Trial",
      departmentEnteredAt: new Date(Date.now() - 20 * 60e3).toISOString(), createdDate: "27 Oct 2026", history: [] });
  }
  localStorage.setItem("erp_machines", JSON.stringify(ms));
};
const SHOTS = process.env.SHOTS_DIR || "";
const { ok, done } = makeOk();
const { b, p, errs } = await launch(`(${seedSrc})(); (${addTrialMachines.toString()})();`, { width: 1280, height: 900 });
await p.context().addInitScript(new Function(`(${tvSrc})();`));
await p.reload({ waitUntil: "networkidle" }); await settle(p, 600);
await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
await loginAdmin(p); await gotoMachineTracker(p);
const myName = await p.evaluate(() => { try { return JSON.parse(localStorage.getItem("erp_users"))[0].fullName; } catch { return ""; } });
await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 800);

const n = { taps: 0, keys: 0, typed: 0, scrolls: 0 };
const inView = (l) => l.evaluate((el) => { const r = el.getBoundingClientRect(); const f = el.closest(".tc-form") && document.querySelector(".tc-form footer");
  const lim = f && !f.contains(el) ? f.getBoundingClientRect().top : innerHeight; return r.top >= 0 && r.bottom <= lim + 1; }).catch(() => true);
const tap = async (l) => { if (!(await inView(l))) { n.scrolls++; await l.scrollIntoViewIfNeeded(); } await l.click(); n.taps++; await settle(p, 300, 120); };
const title = async () => (await p.locator("[data-tc-step-title]").innerText()).trim();
const active = () => p.evaluate(() => (document.activeElement && document.activeElement.getAttribute("data-tc-field")) || "");
const fit = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const finishBtn = (i) => p.locator('button[title="Finish Trial → Ready"]').nth(i);
const openFinish = async (i) => {
  try { await finishBtn(i).scrollIntoViewIfNeeded({ timeout: 3000 }); await tap(finishBtn(i)); return true; } catch { return false; }
};
const upload = async () => {
  await p.locator("[data-tv-upload]").waitFor({ timeout: 10000 });
  await p.locator('[data-tv-input="camera"]').setInputFiles({ name: "trial.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(300000, 1) });
  n.taps++;   // the "Upload trial video" button opens the camera
  await p.locator("[data-tv-done]").waitFor({ timeout: 20000 });
};

// ── 1. the counted job, machine SN-106 ──────────────────────────────────────────────────────
let opened = await openFinish(0);
if (!opened) { await p.setViewportSize({ width: 1280, height: 900 }); await settle(p, 400); await finishBtn(0).click(); n.taps++; await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 600); }
await p.locator("[data-tc-easy-progress]").waitFor({ timeout: 8000 }).catch(() => {});
const prog0 = Number(await p.locator("[data-tc-easy-progress]").getAttribute("data-tc-easy-progress").catch(() => "-1"));
ok("video step: one progress bar for the whole job, at its start", prog0 > 0 && prog0 < 25, String(prog0));
if (SHOTS) await p.screenshot({ path: `${SHOTS}/trial-report-video-390.png` }).catch(() => {});
await upload();
await tap(p.locator("[data-tv-continue]"));
ok("report opens on Details", await title() === "Details");
const nextBtn = p.locator("[data-tc-next]");
ok("Next button says Next (no 'Next:' label), ≥ 52 px, in the thumb zone", await nextBtn.evaluate((el) => { const r = el.getBoundingClientRect();
  return el.innerText.trim() === "Next" && r.height >= 52 && r.bottom <= innerHeight + 1; }));
await tap(nextBtn);

const vals = {};
for (const step of ["Speed 1", "Speed 2", "Speed 3", "Bhakhri"]) {
  ok(`${step}: shown`, await title() === step, await title());
  const boxes = p.locator(".tc-form input[data-tc-field]:visible");
  const cnt = await boxes.count();
  const empty = await boxes.evaluateAll((els) => els.every((e) => e.value === ""));
  ok(`${step}: every result box starts EMPTY (never auto-filled)`, cnt === 10 && empty, String(cnt));
  // 2027-01-01 (owner 11:35): a step opened by a TAP (Next) never pops the keyboard; the keyboard's own Next carries the cursor on
  if (step === "Speed 1") { ok(`${step}: opened by a tap — no box grabs the keyboard`, await active() === "", await active()); await tap(boxes.first()); }
  else ok(`${step}: typing on with the keyboard's Next — the cursor is already in the first box`, await active() === await boxes.first().getAttribute("data-tc-field"), await active());
  for (let i = 0; i < cnt; i++) {
    const path = await active(); const v = `${step.length}${i}.5`;
    await p.keyboard.type(v); vals[path] = v; n.typed++;
    await p.keyboard.press("Enter"); n.keys++;
  }
  await settle(p, 300, 120);
  if (SHOTS && step === "Speed 1") await p.screenshot({ path: `${SHOTS}/trial-report-speed2-390.png` }).catch(() => {});
}
ok("after the last Bhakhri box, Next brings Check points by itself", await title() === "Check points", await title());
const checksH = await p.evaluate(() => { const c = document.querySelector(".tc-form [data-tc-phone-checks]"); return c ? Math.round(c.getBoundingClientRect().height) : 0; });
console.log(`CHECKS  check-point list height=${checksH}px (${(checksH / 844).toFixed(2)} screens at 390 × 844)`);
ok("Check points: the whole list fits in about one and a half screens (big tiles, ≥ 44 px)", checksH > 0 && checksH <= 1270 && await p.evaluate(() => [...document.querySelectorAll(".tc-form [data-tc-phone-checks] label")].every((l) => l.getBoundingClientRect().height >= 44)), String(checksH));
const cbs = p.locator('.tc-form [data-tc-phone-checks] input[type=checkbox]');
const nums = p.locator('.tc-form [data-tc-phone-checks] input[inputmode=decimal]');
ok("Check points: every tick and number starts empty", await cbs.evaluateAll((els) => els.every((e) => !e.checked)) && await nums.evaluateAll((els) => els.every((e) => e.value === "")));
for (let i = 0; i < await cbs.count(); i++) await tap(p.locator('.tc-form [data-tc-phone-checks] label:has(input[type=checkbox])').nth(i));
await tap(nums.first());
for (let i = 0, c = await nums.count(); i < c; i++) {
  const path = await active(); const v = `${i + 1}`; await p.keyboard.type(v); vals[path] = v; n.typed++;
  await p.keyboard.press("Enter"); n.keys++;
}
await settle(p, 300, 120);
ok("Electrical opens after the last check-point box, cursor in R Phase", await title() === "Electrical" && await active() === "electricalLoad.rPhase", await active());
for (let i = 0; i < 3; i++) { const path = await active(); await p.keyboard.type(`${i + 7}.1`); vals[path] = `${i + 7}.1`; n.typed++; await p.keyboard.press("Enter"); n.keys++; }
await settle(p, 300, 120);
ok("Sign opens after the last electrical box", await title() === "Sign", await title());
ok("Sign: the login's name is offered (and says so)", await p.locator("[data-tc-main-name]").inputValue() === myName && myName !== "" && await p.locator("[data-tc-name-hint]").isVisible(), myName);
await tap(p.getByRole("button", { name: /Draw signature/ }).first());
const c = p.locator(".tc-form canvas").last(); await c.scrollIntoViewIfNeeded(); const bb = await c.boundingBox();
await p.mouse.move(bb.x + 20, bb.y + bb.height * 0.7); await p.mouse.down();
for (let i = 1; i <= 12; i++) await p.mouse.move(bb.x + 20 + i * (bb.width - 40) / 12, bb.y + bb.height * (i % 2 ? 0.3 : 0.7));
await p.mouse.up();
await tap(p.getByRole("button", { name: "Save Signature" }).last());
if (SHOTS) await p.screenshot({ path: `${SHOTS}/trial-report-sign-390.png` }).catch(() => {});
await tap(nextBtn);
ok("review: 'Check before you confirm' lists every step, all full", await p.locator("[data-tc-review-row]").count() === 8
  && await p.locator('[data-tc-review-row][data-state="done"]').count() === 8);
const prog1 = Number(await p.locator("[data-tc-easy-progress]").getAttribute("data-tc-easy-progress"));
ok("review: the progress bar is almost full (full only after Confirm)", prog1 >= 85 && prog1 < 100, String(prog1));
const qr = await p.evaluate(() => { const q = document.querySelector("[data-tc-video-qr]"), h = document.querySelector("[data-tc-headrow] .tc-head"); if (!q || !h) return { ok: false };
  const a = q.getBoundingClientRect(); const hit = [...h.querySelectorAll(".tc-field")].some((f) => { const r = f.getBoundingClientRect(); return !(r.right <= a.left || r.left >= a.right || r.bottom <= a.top || r.top >= a.bottom); });
  return { ok: a.left >= h.getBoundingClientRect().right - 1 && !hit && a.width > 10 }; });
ok("review at 390: QR top-right beside the details, overlapping nothing", qr.ok, JSON.stringify(qr));
const conf = p.locator("[data-cert-submit]");
ok("review: Confirm is full-width and ≥ 56 px", await conf.evaluate((el) => { const r = el.getBoundingClientRect(); return r.height >= 56 && r.width >= innerWidth - 40; }));
ok("no sideways scroll at 390", await fit());
const small = await p.evaluate(() => [...document.querySelectorAll("[data-tc-review] *, [data-tc-easy-progress]")].filter((el) => el.childNodes.length && [...el.childNodes].some((t) => t.nodeType === 3 && t.textContent.trim()))
  .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 12).length);
ok("review: no text under 12 px", small === 0, String(small));
const tgt = await p.evaluate(() => [...document.querySelectorAll("[data-tc-review-edit]")].every((el) => el.getBoundingClientRect().height >= 44));
ok("review: every Edit is ≥ 44 px", tgt);
if (SHOTS) await p.screenshot({ path: `${SHOTS}/trial-report-review-390.png` }).catch(() => {});
await tap(p.locator("footer label:has([data-cert-confirm])"));
await tap(conf);
await settle(p, 1200);
const m6 = await p.evaluate(() => JSON.parse(localStorage.getItem("erp_machines")).find((m) => m.id === 6));
const cert = m6 && m6.trialCertificate;
const get = (o, path) => path.split(".").reduce((x, k) => (x == null ? x : x[k]), o);
ok("saved: every typed value at its usual path, signature, name, video", !!cert && Object.entries(vals).every(([k, v]) => get(cert, k) === v)
  && Object.keys(vals).length === 50 && cert.trialByName === myName && String(cert.trialBySignature).includes("<svg") && !!(cert.trialVideo && cert.trialVideo.fileId));
ok("saved: all 10 check-point ticks", !!cert && ["dbLevel", "ptfeBeltCentre", "ptfeBeltTension", "metalPartCentre", "conveyorSpeed", "tawaAlignment", "roastingTawaAlignment", "roastingStopCentre", "oilPipeCentre", "nutBoltMarking"].every((k) => cert.checkPoints[k] === true));
ok("draft cleared after a successful confirm", await p.evaluate(() => Object.keys(localStorage).filter((k) => /^erp_tc_cert_draft_6(_|$)/.test(k)).length === 0));
console.log(`COUNT  taps=${n.taps} keys=${n.keys} typed=${n.typed} scrolls=${n.scrolls}   (before: taps=76 typed=51 scrolls=17)`);
ok(`whole job: ≤ 22 screen taps (was 76)`, n.taps <= 22, String(n.taps));
ok("whole job: ≤ 4 scrolls — only down the long check-point list; never to find a number box (was 17)", n.scrolls <= 4, String(n.scrolls));
ok("whole job: the worker typed every one of the 50 results", n.typed === 50, String(n.typed));

// ── 2. draft kept when the worker leaves; inline errors; machine SN-107 ─────────────────────
await openFinish(0);
await upload(); await p.locator("[data-tv-continue]").click(); await settle(p, 400);
await nextBtn.click(); await settle(p, 400);
await p.locator('[data-tc-field="khakhraMode.speed1.mainFrq"]').click();   // 2027-01-01: a tapped step does not grab the keyboard — the worker taps the box
await p.keyboard.type("44.4"); await settle(p, 300);
await p.locator(".tc-form header [aria-label=Close]").click(); await settle(p, 600);   // 2027-01-01: one footer row; the header ✕ closes
ok("✕ closes the form", await p.locator(".tc-form[data-tc-fill]").count() === 0);
await openFinish(0); await p.locator("[data-tv-continue]").waitFor({ timeout: 8000 }).catch(() => {});
if (await p.locator("[data-tv-continue]").isEnabled().catch(() => false)) await p.locator("[data-tv-continue]").click();
await settle(p, 500);
ok("reopen: Draft restored with the typed value", await p.locator("[data-tc-draft]").isVisible() && await p.locator('[data-tc-field="khakhraMode.speed1.mainFrq"]').inputValue() === "44.4");
await p.locator("[data-tc-draft-discard]").click(); await settle(p, 400);
ok("Discard: empty again, back on Details, name offered again", await p.locator('[data-tc-field="khakhraMode.speed1.mainFrq"]').inputValue() === "" && await title() === "Details"
  && await p.locator("[data-tc-main-name]").inputValue() === myName);
await p.locator('[data-tc-step-dot="sign"]').click(); await settle(p, 300);
await p.locator("[data-tc-main-name]").fill("");
await nextBtn.click(); await settle(p, 500);
ok("review: Sign row says what is missing", (await p.locator('[data-tc-review-row="sign"]').innerText()).includes("Missing"));
await p.locator("[data-cert-confirm]").check(); await settle(p, 200);
await p.locator("[data-cert-submit]").click(); await settle(p, 800);
ok("Confirm without a signer: back on Sign, the error sits under each empty box", await title() === "Sign"
  && await p.locator('[data-tc-err="name"]').isVisible() && await p.locator('[data-tc-err="signature"]').isVisible());
await p.locator("[data-tc-main-name]").fill("Ravi");
ok("typing the name clears its own error", await p.locator('[data-tc-err="name"]').count() === 0 || !(await p.locator('[data-tc-err="name"]').isVisible()));
await p.locator(".tc-form header [aria-label=Close]").click(); await settle(p, 500);

// ── 3. laptop: the form is unchanged (no phone helpers, no name filled in) ──────────────────
await p.setViewportSize({ width: 1366, height: 900 }); await settle(p, 700);
const fin2 = p.locator('button[title="Finish Trial → Ready"]').last();
await fin2.scrollIntoViewIfNeeded().catch(() => {}); await fin2.click(); await settle(p, 800);
if (await p.locator("[data-tv-upload]").count()) { await upload(); await p.locator("[data-tv-continue]").click(); await settle(p, 500); }
ok("laptop: tables as before, no phone progress / review helpers", await p.getByText("Parameter Set Value — Khakhra Mode").count() === 1
  && await p.locator("[data-tc-easy-progress]").count() === 0 && await p.locator("[data-tc-step-dot]").count() === 0);
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
