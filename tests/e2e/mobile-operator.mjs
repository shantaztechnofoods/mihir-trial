// Mobile-friendly operator screens, phase 1 (owner 2026-12-31 09:46: "mobile se bhi operate karenge hamare kai
// operator ... easy to operate mobile friendly"). LOCAL TEST DATA ONLY (VITE_USE_SUPABASE=false build).
// NEVER-AGAIN guards at 360 and 390 (phone), plus 1366 (desktop must stay as it was):
//  a. Store pages (Dashboard, Item Master, Inward, Outward, Pending Stock): no sideways page scroll, and the
//     Inward Log / Outward History / Pending Stock tables do not scroll sideways (rows are cards).
//  b. Store bottom bar has Items + Inward (spare places filled), every tab >= 44 px, labels >= 12 px, Items opens Item Master.
//  c. BOM issue drawer: each line is a card (tick hit area >= 44x44, - / + steppers >= 44x44 that change the Issue
//     box by 1 through the same rules), the sticky footer is <= 40 % of the screen, Issue Stock is tappable
//     (elementFromPoint), and the confirm step keeps Keep editing + Confirm Issue on screen.
//  d. Pending Stock: the machine name gets its own row (not crushed), Give All / View BOM / Give Material >= 44 px.
//  e. Worker and head screens: no sideways scroll.
//  f. 1366: steppers hidden, the BOM column header and the log table headers still show (desktop unchanged).
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, track, settle, waitSignedIn } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const rv = fs.readFileSync(new URL("./role-visibility.mjs", import.meta.url), "utf8");
const seedSrc = rv.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "")
  .replace(`{ id: "u_staff",`, `{ id: "u_head", username: "head", password: pw("head123"), fullName: "Prakash (Head)", role: "Production Head", status: "active", departments: [] },\n    { id: "u_staff",`)
  // an 8-line BOM (lead brief A1.1) and a Required quantity on the pending row (A1.2)
  .replace(`items: [{ code: "BOLT-M8", qty: 8 }, { code: "WIRE-2", qty: 2 }]`, `items: [{ code: "BOLT-M8", qty: 8 }, { code: "WIRE-2", qty: 2 }, { code: "GBX", qty: 1 }, { code: "GREASE", qty: 1 }, { code: "NUT-M8", qty: 4 }, { code: "WASH-8", qty: 4 }, { code: "SCREW-5", qty: 6 }, { code: "PIN-3", qty: 2 }]`)
  .replace(`Hardware: [it("GREASE", "Grease", "Kg", 5, 1, "safe")]`, `Hardware: [it("GREASE", "Grease", "Kg", 5, 1, "safe"), it("NUT-M8", "Nut M8", "Nos", 100, 10, "safe"), it("WASH-8", "Washer 8mm", "Nos", 100, 10, "safe"), it("SCREW-5", "Screw M5", "Nos", 100, 10, "safe"), it("PIN-3", "Pin 3mm", "Nos", 100, 10, "safe")]`)
  .replace(`pendingQty: 4, issueQty: 0,`, `required: 6, pendingQty: 4, issueQty: 0,`);
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));

async function open(user, pass, width, height = 844, phone = true) {
  const ctx = await b.newContext({ viewport: { width, height }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(`(${seedSrc})()`); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").waitFor({ timeout: 15000 });
  await p.locator("#login-username").fill(user); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass);
  await p.getByRole("button", { name: "Sign In" }).click(); await waitSignedIn(p);
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  return { p, ctx, errs };
}
const goto = async (p, label, phone = true) => {
  if (phone) { await p.locator("[data-nav-more]:visible, .nav-menu-btn:visible").first().click(); await settle(p, 500); }
  await p.locator("aside button.sb-item").filter({ hasText: new RegExp(`^\\s*${label}`) }).first().click(); await settle(p, 1200);
};
const noSideScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const tableScrolls = (p) => p.evaluate(() => [...document.querySelectorAll("table.m-stack")].filter((t) => t.offsetParent)
  .map((t) => ({ sw: t.scrollWidth, cw: t.parentElement.clientWidth, wrapSw: t.parentElement.scrollWidth })));
const tappable = (p, sel) => p.evaluate((sel) => {
  const el = typeof sel === "string" ? document.querySelector(sel) : null; if (!el) return "missing";
  el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect();
  if (r.left < 0 || r.right > innerWidth + 1 || r.top < 0 || r.bottom > innerHeight + 1) return `off screen ${Math.round(r.top)}..${Math.round(r.bottom)}`;
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return hit && (el === hit || el.contains(hit)) ? "ok" : `covered by ${hit?.tagName}.${String(hit?.className).slice(0, 40)}`;
}, sel);
const box = (p, sel) => p.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom) }; }, sel);
const big = (bx, n = 44) => bx && bx.w >= n - 0.5 && bx.h >= n - 0.5;

for (const W of [360, 390]) {
  // ── Store ──
  const { p, ctx, errs } = await open("store", "store123", W);
  for (const page of ["Dashboard", "Item Master", "Inward", "Outward", "Pending Stock"]) {
    await goto(p, page);
    ok(`${W}: store ${page} — no sideways scroll`, await noSideScroll(p));
    if (["Inward", "Outward", "Pending Stock"].includes(page)) {
      const t = await tableScrolls(p);
      ok(`${W}: store ${page} — table rows are cards, nothing scrolls sideways`, t.length > 0 && t.every((x) => x.sw <= x.cw + 1 && x.wrapSw <= x.cw + 1), JSON.stringify(t));
    }
  }
  // b. bottom bar
  const tabs = await p.evaluate(() => [...document.querySelectorAll(".mobile-tabbar button")].map((e) => { const r = e.getBoundingClientRect(); const s = e.querySelector("span"); return { t: e.innerText.trim(), h: Math.round(r.height), w: Math.round(r.width), fs: s ? parseFloat(getComputedStyle(s).fontSize) : 0 }; }));
  ok(`${W}: store bottom bar keeps Home + Outward and adds Items + Inward`, ["Home", "Outward", "Items", "Inward", "More"].every((x) => tabs.some((t) => t.t === x)), JSON.stringify(tabs.map((t) => t.t)));
  ok(`${W}: every bottom-bar tab is >= 44 px, label >= 12 px`, tabs.every((t) => t.h >= 44 && t.w >= 44 && t.fs >= 12), JSON.stringify(tabs));
  await p.locator(".mobile-tabbar button", { hasText: /^Items$/ }).click(); await settle(p, 1200);
  ok(`${W}: Items tab opens Item Master in one tap`, await p.locator("h1, h2").filter({ hasText: /^Item Master$/ }).first().isVisible().catch(() => false));
  // c. BOM issue drawer
  await p.locator(".mobile-tabbar button", { hasText: /^Outward$/ }).click(); await settle(p, 1200);
  await p.locator("[data-bom-card]").first().click(); await settle(p, 800);
  await p.locator("[role=dialog] input").first().fill("SN-900");
  await p.locator("button:visible", { hasText: /Proceed to Issue/ }).first().click(); await settle(p, 1500);
  ok(`${W}: BOM drawer — no sideways scroll`, await noSideScroll(p));
  ok(`${W}: BOM line tick hit area >= 44x44`, big(await box(p, ".bom-drawer .bom-chk")), JSON.stringify(await box(p, ".bom-drawer .bom-chk")));
  const steps = await p.evaluate(() => [...document.querySelectorAll(".bom-drawer .bom-step")].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  ok(`${W}: BOM line has - / + steppers, each >= 44x44`, steps.length >= 4 && steps.every(([w, h]) => w >= 44 && h >= 44), JSON.stringify(steps));
  const qty = p.locator('[data-issue-qty="BOLT-M8"] input');
  const before = await qty.inputValue();
  await p.locator('[data-issue-qty="BOLT-M8"] .bom-step').first().click(); await settle(p, 300);
  const less = await qty.inputValue();
  await p.locator('[data-issue-qty="BOLT-M8"] .bom-step').last().click(); await settle(p, 300);
  const back = await qty.inputValue();
  ok(`${W}: - takes 1 off the Issue box and + puts it back (same rules as typing)`, Number(less) === Number(before) - 1 && Number(back) === Number(before), `${before} -> ${less} -> ${back}`);
  const cols = await p.evaluate(() => { const l = document.querySelector(".bom-drawer .bom-line"); const r = (s) => l.querySelector(s).getBoundingClientRect(); return { name: r(".bom-name"), qty: r(".bom-qty"), need: r(".bom-need"), have: r(".bom-have") }; });
  ok(`${W}: BOM card — Have / Need / Issue do not overlap`, cols.have.right <= cols.need.left + 1 && cols.need.right <= cols.qty.left + 1 && cols.name.bottom <= cols.qty.top + 1, JSON.stringify(cols));
  ok(`${W}: BOM column header row is replaced by labels on each card`, await p.evaluate(() => getComputedStyle(document.querySelector(".bom-drawer .bom-colhead")).display === "none" && getComputedStyle(document.querySelector(".bom-drawer .bom-have"), "::before").content.includes("Have")));
  // A1.1: with an 8-line BOM at 390x844, once the list is scrolled up (the header scrolls away), at least 4 lines are fully visible above the footer
  const vis = await p.evaluate(() => { const d = document.querySelector(".bom-drawer"); const first = d.querySelector(".bom-line"); d.scrollTop = 0; d.scrollTop = first.getBoundingClientRect().top - 8;
    const f = d.querySelector(".bom-summary").getBoundingClientRect().top; return [...d.querySelectorAll(".bom-line")].filter((l) => { const r = l.getBoundingClientRect(); return r.top >= 0 && r.bottom <= f + 1; }).length; });
  ok(`${W}: at least 4 BOM lines fully visible above the sticky footer once the list is scrolled`, vis >= 4, `visible ${vis}`);
  await p.evaluate(() => { document.querySelector(".bom-drawer").scrollTop = 0; });
  const chips = await p.evaluate(() => { const c = document.querySelector(".bom-drawer .bom-chips"); const tops = [...c.querySelectorAll("button")].map((b) => Math.round(b.getBoundingClientRect().top)); return { rows: new Set(tops).size, scroll: getComputedStyle(c).overflowX }; });
  ok(`${W}: filter chips sit in ONE row that swipes sideways`, chips.rows === 1 && chips.scroll === "auto", JSON.stringify(chips));
  const headRows = await p.evaluate(() => { const c = document.querySelector(".bom-drawer .bom-head-acts"); return new Set([...c.children].map((b) => Math.round(b.getBoundingClientRect().top))).size; });
  ok(`${W}: Units / cost / Pick list / Close sit in ONE row`, headRows === 1, `rows ${headRows}`);
  const foot = await box(p, ".bom-drawer .bom-summary");
  ok(`${W}: sticky footer is <= 40 % of the screen (was 5 rows)`, foot && foot.h <= 844 * 0.4, JSON.stringify(foot));
  ok(`${W}: footer sits at the bottom of the screen`, foot && Math.abs(foot.bottom - 844) <= 2, JSON.stringify(foot));
  ok(`${W}: Issue Stock is >= 48 px and tappable`, (await tappable(p, ".bom-drawer .bom-sum-issue")) === "ok" && (await box(p, ".bom-drawer .bom-sum-issue")).h >= 47.5, await tappable(p, ".bom-drawer .bom-sum-issue"));
  await p.locator(".bom-drawer .bom-sum-issue").click(); await settle(p, 600);
  const confirmBtns = await p.evaluate(() => [...document.querySelectorAll(".bom-drawer .bom-sum-confirm button")].map((e) => { const r = e.getBoundingClientRect(); return { t: e.innerText.trim(), h: Math.round(r.height), bottom: Math.round(r.bottom), right: Math.round(r.right) }; }));
  ok(`${W}: confirm step shows Keep editing + Confirm Issue on screen, >= 48 px`, confirmBtns.length === 2 && confirmBtns.every((x) => x.h >= 47.5 && x.bottom <= 844 && x.right <= W) && /Confirm Issue/.test(confirmBtns[1].t), JSON.stringify(confirmBtns));
  const foot2 = await box(p, ".bom-drawer .bom-summary");
  ok(`${W}: confirm footer still <= 40 % of the screen`, foot2 && foot2.h <= 844 * 0.4, JSON.stringify(foot2));
  await p.locator(".bom-drawer .bom-sum-confirm button", { hasText: /Keep editing/ }).click(); await settle(p, 300);
  await p.locator(".bom-drawer .bom-sum-cancel").click(); await settle(p, 800);
  // d. Pending Stock
  await goto(p, "Pending Stock");
  const ident = await box(p, ".ps-group-head .ps-ident");
  ok(`${W}: Pending Stock machine name gets its own row (not crushed)`, ident && ident.w >= W * 0.55, JSON.stringify(ident));
  const nameLines = await p.evaluate(() => { const e = document.querySelector(".ps-ident span"); const lh = parseFloat(getComputedStyle(e).lineHeight) || 20; return Math.round(e.getBoundingClientRect().height / lh); });
  ok(`${W}: Pending Stock machine name is on one line`, nameLines <= 1, `lines ${nameLines}`);
  const acts = await p.evaluate(() => [...document.querySelectorAll(".ps-group-head .ps-actions button, table.m-stack--pending td:nth-child(7) > button")].map((e) => Math.round(e.getBoundingClientRect().height)));
  const req = await p.evaluate(() => document.querySelector("table.m-stack--pending td:nth-child(3)")?.innerText.trim());
  ok(`${W}: Pending Stock Required shows its number`, /^\d/.test(req || ""), JSON.stringify(req));
  ok(`${W}: Give All / View BOM / Give Material are >= 48 px`, acts.length >= 3 && acts.every((h) => h >= 47.5), JSON.stringify(acts));
  ok(`${W}: store — no page errors`, errs.length === 0, errs.join(" | "));
  await ctx.close();
  // e. Worker + head
  for (const [u, pass] of [["mech", "mech123"], ["staff", "staff123"], ["head", "head123"]]) {
    const o = await open(u, pass, W);
    ok(`${W}: ${u} landing — no sideways scroll`, await noSideScroll(o.p));
    ok(`${W}: ${u} — no page errors`, o.errs.length === 0, o.errs.join(" | "));
    await o.ctx.close();
  }
}

// f. Desktop unchanged
{
  const { p, ctx, errs } = await open("store", "store123", 1366, 900, false);
  await goto(p, "Outward", false);
  await p.locator("[data-bom-card]").first().click(); await settle(p, 800);
  await p.locator("[role=dialog] input").first().fill("SN-901");
  await p.locator("button:visible", { hasText: /Proceed to Issue/ }).first().click(); await settle(p, 1500);
  const d = await p.evaluate(() => ({
    step: [...document.querySelectorAll(".bom-drawer .bom-step")].every((e) => getComputedStyle(e).display === "none"),
    head: getComputedStyle(document.querySelector(".bom-drawer .bom-colhead")).display !== "none",
    before: getComputedStyle(document.querySelector(".bom-drawer .bom-have"), "::before").content,
  }));
  ok("1366: BOM drawer steppers hidden, column header shown, no card labels (desktop unchanged)", d.step && d.head && (d.before === "none" || d.before === "normal"), JSON.stringify(d));
  await p.locator(".bom-drawer .bom-sum-cancel").click(); await settle(p, 800);
  await goto(p, "Inward", false);
  ok("1366: Inward Log header row still shows (desktop unchanged)", await p.evaluate(() => { const t = document.querySelector("table.m-stack thead"); return !!t && t.getBoundingClientRect().height > 20; }));
  ok("1366: no bottom bar on desktop", await p.evaluate(() => { const n = document.querySelector(".mobile-tabbar"); return !n || getComputedStyle(n).display === "none"; }));
  ok("1366: no page errors", errs.length === 0, errs.join(" | "));
  await ctx.close();
}
await done(b);
