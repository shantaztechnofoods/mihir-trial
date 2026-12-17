// tests/e2e/bom-trial-phone.mjs — BOM → Edit BOM → Trial report, phone + laptop (LOCAL TEST DATA ONLY).
// Owner approval 2026-12-17 14:04 IST (MT layout batch 3, item 5). NEVER-AGAIN guards at 390 and 1366:
//  a. ONE sticky save bar (the drawer's Save BOM footer); "Save trial report" is never sticky.
//  b. "Save trial report" sits inline right after step 3 (above the sections). (Old, 390: after every section.)
//  c. "Reset to full form" is one line.
//  d. One close control in the header while editing: "✕ Close" only (leaving edit mode = footer "Discard changes").
//     (Old: "✕ Cancel" and "✕ Close" side by side.)
//  e. The cost button says "N price(s) missing", not a bare red "N missing" next to the green "N ready".
// Same seed as settings-bom-organised (go-live-workflows seed + R-10).
import fs from "fs";
import { launch, loginAdmin, gotoMachineTracker, makeOk } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const seedOne = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const seed = eval("(() => { (" + seedOne + ")(); const d = JSON.parse(localStorage.getItem(\"erp_bomdefs\") || \"{}\"); "
  + "d[\"R-10\"] = { label: \"Roti Machine 10\", rackCapacity: 2, items: [{ code: \"N-1\", qty: 1 }] }; localStorage.setItem(\"erp_bomdefs\", JSON.stringify(d)); })");

let last = null;
for (const [W, H] of [[390, 844], [1366, 768]]) {
  const { b, p, errs } = await launch(seed, { width: 1200, height: 1000 }); last = b;
  await loginAdmin(p); await gotoMachineTracker(p);
  await p.locator("button, a").filter({ hasText: /^Outward/ }).first().click(); await p.waitForTimeout(1000);
  await p.locator('button[title="BOM actions"]').first().click(); await p.waitForTimeout(200);
  await p.getByRole("menu").getByText("Edit BOM").click(); await p.waitForTimeout(800);
  await p.getByRole("button", { name: /Edit BOM/ }).first().click(); await p.waitForTimeout(500);
  await p.setViewportSize({ width: W, height: H }); await p.waitForTimeout(400);
  await p.locator('[data-bom-edit-tab="trial"]').click(); await p.waitForTimeout(400);

  const info = await p.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const dr = document.querySelector(".bom-drawer");
    const stickySave = [...dr.querySelectorAll("*")].filter((e) => vis(e) && ["sticky", "fixed"].includes(getComputedStyle(e).position) && /Save/.test(e.textContent || ""))
      .map((e) => (e.textContent || "").trim().slice(0, 40));
    const R = (sel) => { const e = dr.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) }; };
    const reset = dr.querySelector("[data-bte-reset]");
    const lh = reset ? parseFloat(getComputedStyle(reset).lineHeight) || 18 : 18;
    const range = document.createRange(); if (reset) range.selectNodeContents(reset);
    const resetLines = reset ? range.getClientRects().length : 0;
    const head = dr.firstElementChild && dr.querySelector(".flex-shrink-0");
    const closers = [...(head || dr).querySelectorAll("button")].filter((e) => vis(e) && /^✕/.test((e.textContent || "").trim())).map((e) => e.textContent.trim());
    const cost = dr.querySelector("button[data-bom-cost]");
    return { stickySave, bar: R("[data-bte-savebar]"), step3: R('[data-bte-step="3"]'), sec1: R("[data-bte-section]"), resetLines, resetH: R("[data-bte-reset]"), lh,
      closers, discard: [...dr.querySelectorAll("button")].some((e) => vis(e) && /^Discard changes$/i.test(e.textContent.trim())),
      cost: cost ? cost.textContent.trim() : null, costColor: cost ? getComputedStyle(cost).color : null };
  });
  ok(`${W}: one sticky save bar (Save BOM), Save trial report never sticky`, info.stickySave.length === 1 && /Save BOM/.test(info.stickySave[0]) && !info.stickySave.some((t) => /trial report/i.test(t)), JSON.stringify(info.stickySave));
  ok(`${W}: "Save trial report" sits inline right after step 3, above the sections`, info.bar && info.step3 && info.sec1 && info.bar.top >= info.step3.bottom - 1 && info.bar.top - info.step3.bottom < 48 && info.bar.bottom <= info.sec1.top + 1, JSON.stringify(info));
  ok(`${W}: "Reset to full form" is one line`, info.resetLines === 1, JSON.stringify({ lines: info.resetLines, h: info.resetH }));
  ok(`${W}: one close control in the header while editing ("✕ Close")`, info.closers.length === 1 && info.closers[0] === "✕ Close", JSON.stringify(info.closers));
  ok(`${W}: leaving edit mode is still one tap away ("Discard changes")`, info.discard);
  ok(`${W}: cost button says "N price(s) missing"`, /\d+ prices? missing$/.test(info.cost || "") , info.cost);
  ok(`${W}: cost button is not alarm red next to the green "ready"`, info.costColor !== "rgb(185, 28, 28)", info.costColor);
  // Save trial report still works from its new place
  await p.locator("[data-bte-save]").click(); await p.waitForTimeout(300);
  ok(`${W}: tapping Save trial report with no change explains (same behaviour)`, await p.locator(".bts-msg").innerText().then((t) => /No changes to save yet/.test(t)).catch(() => false));
  await p.locator("[data-bte-save]").scrollIntoViewIfNeeded();
  const sb = await p.locator("[data-bte-save]").boundingBox(); const ft = await p.locator(".org-edit-footer").boundingBox();
  ok(`${W}: Save trial report is not under the Save BOM footer`, sb && ft && (sb.y + sb.height <= ft.y + 1 || sb.y >= ft.y + ft.height), JSON.stringify([sb, ft]));
  ok(`${W}: no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  ok(`${W}: no page errors`, errs.length === 0, errs.join(" | "));
  if (W !== 1366) await b.close();
}
await done(last);
