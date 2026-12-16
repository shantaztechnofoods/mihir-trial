// MT accessibility + touch pack (2026-12-15, owner 23:37). LOCAL TEST DATA ONLY.
// Admin 1366: Reports chooser traps Tab, Esc closes it, focus returns to the Reports button.
// Staff phone 390: Finish & Transfer sheet traps Tab, Esc closes it and focus returns to the card;
// the header and the sheet backdrop have no blur at 390; the ✕ close has a 44 × 44 hit area.
// Screenshots go to $A11Y_SHOTS when set.
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, track, settle } from "./lib/helpers.mjs";
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const SHOTS = process.env.A11Y_SHOTS || "";
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }); };
const { ok, done } = makeOk();
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));

async function open(user, pass, viewport, mobile = false) {
  const ctx = await b.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
  const p = await ctx.newPage(); const errs = [];
  p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(`(${seedSrc})()`); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").fill(user); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass);
  await p.getByRole("button", { name: "Sign In" }).click(); await p.locator("#login-username").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  await settle(p, 1500);
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  return { p, ctx, errs };
}
const goMT = async (p) => {
  // the sidebar is off-canvas on a phone: click the nav entry by script (as mt-phone-taps-keyboard does)
  const side = p.locator("aside button.sb-item:visible").filter({ hasText: /^Machine Tracker/ }).first();
  if (await side.count() && await side.isVisible().catch(() => false) && (await side.boundingBox())?.x >= 0) await side.click();
  else await p.evaluate(() => { const x = [...document.querySelectorAll("button, a")].find((e) => /^Machine Tracker/.test((e.textContent || "").trim())); if (x) x.click(); });
  await settle(p, 1500);
};
// Tab n times; true when focus never left the top dialog.
const tabStaysIn = (p, n = 30, sel = "[role=dialog][aria-modal=true]") => p.evaluate(async ([n, sel]) => {
  const dlgs = document.querySelectorAll(sel); const dlg = dlgs[dlgs.length - 1]; if (!dlg) return "no dialog";
  return dlg.getAttribute("aria-label") || dlg.getAttribute("aria-labelledby") || "dialog";
}, [n, sel]).then(async (name) => {
  if (name === "no dialog") return { name, inside: false };
  let inside = true;
  for (let i = 0; i < n; i++) {
    await p.keyboard.press(i % 7 === 6 ? "Shift+Tab" : "Tab");
    const inDlg = await p.evaluate((sel) => { const d = document.querySelectorAll(sel); const top = d[d.length - 1]; return !!top && top.contains(document.activeElement); }, sel);
    if (!inDlg) { inside = false; break; }
  }
  return { name, inside };
});

// ── Admin 1366: Reports chooser ──
{
  const { p, ctx, errs } = await open("admin", "admin123", { width: 1366, height: 900 });
  await goMT(p);
  const rep = p.locator(".page-header button").filter({ hasText: /^Reports/ }).first();
  ok("admin 1366: Reports button present", await rep.count() > 0);
  if (await rep.count()) {
    await rep.focus(); await p.keyboard.press("Enter"); await settle(p, 800);
    const t = await tabStaysIn(p);
    ok(`admin 1366: Tab / Shift+Tab stay inside "${t.name}" (30 presses)`, t.inside && t.name === "Reports");
    await shot(p, "1366-reports-focus-trap");
    await p.keyboard.press("Escape"); await settle(p, 600);
    ok("admin 1366: Esc closes the Reports chooser", await p.locator("[data-reports-chooser]").count() === 0);
    const back = await p.evaluate(() => (document.activeElement && document.activeElement.textContent || "").trim().slice(0, 20));
    ok("admin 1366: focus returns to the Reports button", /^Reports/.test(back), back);
  }
  ok("admin 1366: no page error", errs.length === 0, errs.join(" ; "));
  await ctx.close();
}

// ── Staff phone 390 ──
{
  const { p, ctx, errs } = await open("mech", "mech123", { width: 390, height: 844 }, true);
  await goMT(p);
  const head = await p.evaluate(() => { const h = document.querySelector(".mt-premium .page-header"); return h ? getComputedStyle(h).backdropFilter : "none(no header)"; });
  ok("staff 390: tracker header has no backdrop blur", /^none/.test(head), head);
  await shot(p, "390-board");
  const fin = p.locator("[data-staff-finish]").first();
  ok("staff 390: a Finish button to test with", await fin.count() > 0);
  if (await fin.count()) {
    const mid = await fin.getAttribute("data-staff-finish");
    await fin.focus(); await p.keyboard.press("Enter"); await settle(p, 1000);
    const back = await p.evaluate(() => { const d = document.querySelectorAll(".mt-premium .modal-backdrop"); const el = d[d.length - 1]; return el ? getComputedStyle(el).backdropFilter : "no backdrop"; });
    ok("staff 390: Finish sheet backdrop has no blur", back === "none", back);
    const t = await tabStaysIn(p);
    ok(`staff 390: Tab stays inside the Finish sheet ("${t.name}")`, t.inside);
    // ✕ hit area: a tap 2px outside the 40px glyph box (inside 44px) still hits the close button
    const hit = await p.evaluate(() => {
      const d = document.querySelectorAll("[role=dialog][aria-modal=true]"); const top = d[d.length - 1];
      const x = top && top.querySelector("[data-modal-close], button[aria-label='Close']"); if (!x) return "no close";
      const r = x.getBoundingClientRect(); const cx = r.left + r.width / 2; const edgeY = r.top + r.height / 2;
      const probeX = r.right + Math.min(1.5, (44 - r.width) / 2 - 0.5);
      const at = document.elementFromPoint(probeX, edgeY);
      return `${Math.round(r.width)}x${Math.round(r.height)} hit=${!!at && (at === x || x.contains(at))} cx=${Math.round(cx)}`;
    });
    ok("staff 390: close ✕ has a ≥44px hit area", /hit=true/.test(hit) || /^4[4-9]x/.test(hit), hit);
    await shot(p, "390-finish-sheet");
    await p.keyboard.press("Escape"); await settle(p, 800);
    ok("staff 390: Esc closes the Finish sheet", await p.locator("[aria-labelledby=mt-finish-title]").count() === 0);
    const focusOk = await p.evaluate((mid) => { const a = document.activeElement; const card = a && a.closest && a.closest(`[data-mt-mid="${mid}"]`); return { onCard: !!card || (a && a.getAttribute && a.getAttribute("data-staff-finish") === mid), tag: a && a.tagName }; }, mid);
    ok("staff 390: focus returns to the machine card (not <body>)", focusOk.onCard, JSON.stringify(focusOk));
    await shot(p, "390-after-close-focus");
  }
  ok("staff 390: no page error", errs.length === 0, errs.join(" ; "));
  await ctx.close();
}
// ── Admin 1280: Trial Certificate (Standard form) ──
{
  const addTrialMachine = () => {
    const ms = JSON.parse(localStorage.getItem("erp_machines") || "[]");
    ms.push({ id: 6, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-106", stage: "Trial", status: "active", currentDepartment: "Trial",
      departmentEnteredAt: new Date(Date.now() - 20 * 60e3).toISOString(), createdDate: "27 Oct 2026", history: [] });
    localStorage.setItem("erp_machines", JSON.stringify(ms));
  };
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(`(${seedSrc})(); (${addTrialMachine.toString()})();`); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").fill("admin"); await p.locator("#login-password").click(); await p.locator("#login-password").fill("admin123");
  await p.getByRole("button", { name: "Sign In" }).click(); await p.locator("#login-username").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  await settle(p, 1500); await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  await goMT(p);
  const finish = p.locator('button[title="Finish Trial → Ready"]').first();
  ok("TC: Finish Trial → Ready present", await finish.count() > 0);
  if (await finish.count()) {
    await finish.scrollIntoViewIfNeeded().catch(() => {}); await finish.click(); await settle(p, 1000);
    const dlg = p.locator('.tc-form [role=dialog][aria-label="Machine Trial Certificate"]');
    ok("TC: the form is a named modal dialog", await dlg.count() === 1);
    const unnamed = await p.evaluate(() => [...document.querySelectorAll(".tc-form input:not([type=hidden])")].filter((i) => i.offsetParent !== null
      && !i.getAttribute("aria-label") && !i.getAttribute("aria-labelledby") && !i.closest("label") && !(i.id && document.querySelector(`label[for="${i.id}"]`))).length);
    ok("TC: every visible input has an accessible name", unnamed === 0, `${unnamed} unnamed`);
    const t = await tabStaysIn(p, 40);
    ok(`TC: Tab / Shift+Tab stay inside the form (40 presses)`, t.inside, t.name);
    const box = p.locator('.tc-form input[aria-label^="Khakhra"]').first();
    if (await box.count()) {
      await box.fill("42"); await p.keyboard.press("Escape"); await settle(p, 400);
      ok("TC: Esc on a changed form asks first (form stays open)", await p.locator("[data-tc-discard-ask]").count() === 1 && await dlg.count() === 1);
      await shot(p, "1280-tc-discard-ask");
      ok("TC: Keep editing has focus", await p.evaluate(() => document.activeElement && document.activeElement.hasAttribute("data-tc-keep-editing")));
      await p.keyboard.press("Escape"); await settle(p, 400);
      ok("TC: Esc again = keep editing; typed value kept", await p.locator("[data-tc-discard-ask]").count() === 0 && (await box.inputValue()) === "42");
      await p.keyboard.press("Escape"); await settle(p, 400);
      await p.locator("[data-tc-discard]").click(); await settle(p, 600);
      ok("TC: Discard closes the form", await p.locator(".tc-form").count() === 0);
    } else ok("TC: Khakhra grid box present", false);
  }
  ok("TC: no page error", errs.length === 0, errs.join(" ; "));
  await ctx.close();
}
await done(b);
