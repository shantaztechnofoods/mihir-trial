// A11y floor guard (2026-12-17, owner 16:40: "ये ऐसी गलती हो ही ना, उतना स्ट्रांग कोडिंग हमारा होना चाहिए").
// LOCAL TEST DATA ONLY. Never-again guard for the 17 Dec UI / a11y hunt (items 7, 8, 10, 12).
//
// Visits EVERY page the sidebar lists except Machine Tracker (locked; its own suites guard it), for
// admin (Super Admin), the store keeper (Store Manager) and department staff, at 390, 1366 and 1920,
// and fails on:
//   1. a visible button / link / input / select under 44 px on a phone (390);
//   2. any visible text under 12 px in the app shell (page, sidebar, header, bottom bar);
//   3. a page toast host that is not inside an aria-live region (the always-present
//      [data-page-toast-live] region on the toast pages + a real toast on Vendors), and a phone toast
//      that covers the bottom bar;
//   4. a sortable table header (aria-sort / pointer cursor / ▲▼) that is not a keyboard button,
//      plus a real Tab + Enter sort on Audit Trail;
//   5. a nav button whose accessible name does not start with its visible words (WCAG 2.5.3),
//      e.g. the phone bar's "More" named "All pages";
//   6. (speed) the login card's text is not an LCP candidate, or the Dashboard's festive snow is the LCP.
// Every check failed on main e9ee0a0 (see the PR): this suite is the reason those mistakes cannot return.
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, settle, track } from "./lib/helpers.mjs";

const src = fs.readFileSync(new URL("./role-visibility.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const { ok, done } = makeOk();
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
const SKIP = /^Machine Tracker$/;                 // locked module, guarded by the mt-* suites
const TOAST_PAGES = ["Item Master", "Inward", "Outward", "Pending Stock", "Vendors"];   // the pages with their own toast host
const ROLES = [["admin", "admin123"], ["store", "store123"], ["staff", "staff123"]];
const WIDTHS = [[390, 844], [1366, 768], [1920, 1080]];

// Runs in the page. Returns the problems on the current screen.
const audit = ({ phone, chromeOnly }) => {
  const vis = (el) => {
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
    if (r.bottom <= 0 || r.right <= 0 || r.left >= innerWidth) return false;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === "none" || s.visibility === "hidden" || +s.opacity < 0.05) return false;
    }
    return true;
  };
  const name = (el) => (el.getAttribute("aria-label") || el.innerText || el.title || el.placeholder || el.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
  const shell = document.querySelector(".app-shell") || document.body;
  const out = { taps: [], text: [], sort: [], names: [] };
  // 1. tap targets on a phone (the hunt's scope: page, header and nav controls)
  if (phone) {
    const sel = "main button, main a[href], main [role=button], main input, main select, main textarea, header button, nav button";
    for (const el of shell.querySelectorAll(sel)) {
      if (el.matches("input[type=checkbox], input[type=radio], input[type=hidden], input[type=range], input[type=file], input[type=color]")) continue;
      if (el.closest(".sr-only, [data-mt-premium], .mt-premium")) continue;
      if (!vis(el)) continue;
      const isField = el.matches("input, select, textarea");
      // a field that FILLS its own <label> box (inside its border) is tapped through the label; a 24 px field
      // floating in a 44 px box (User Management search, 17 Dec hunt) still fails
      const lab = isField && el.parentElement && el.parentElement.tagName === "LABEL" && el.parentElement.querySelectorAll("input, select, textarea").length === 1 ? el.parentElement : null;
      const box = lab && el.getBoundingClientRect().height >= lab.getBoundingClientRect().height - 4 ? lab : el;
      const r = box.getBoundingClientRect();
      const small = isField ? r.height < 43.5 : Math.min(r.width, r.height) < 43.5;
      if (small) out.taps.push(`${name(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
  }
  // 2. text under 12 px anywhere in the shell (chromeOnly: the sidebar + bottom bar, for a login on Machine Tracker)
  const textRoots = chromeOnly ? [...document.querySelectorAll(".app-sidebar, .mobile-tabbar")] : [shell];
  for (const el of textRoots.flatMap((r) => [...r.querySelectorAll("*")])) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0)) continue;
    if (el.closest(".sr-only, svg, [data-mt-premium], .mt-premium")) continue;
    if (!vis(el)) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (fs < 11.95) out.text.push(`"${el.innerText.trim().slice(0, 24)}" ${fs}px`);
  }
  // 4. sortable headers must be keyboard buttons with aria-sort
  for (const th of shell.querySelectorAll("th")) {
    if (!vis(th)) continue;
    const sortable = th.hasAttribute("aria-sort") || getComputedStyle(th).cursor === "pointer" || /[▲▼]/.test(th.textContent);
    if (!sortable) continue;
    const btn = th.querySelector("button");
    if (!btn || !th.hasAttribute("aria-sort")) out.sort.push(`"${th.innerText.trim().slice(0, 24)}" ${btn ? "no aria-sort" : "not a button"}`);
  }
  // 5. nav buttons: the accessible name starts with the visible words
  for (const el of shell.querySelectorAll("nav button, aside button, .mobile-tabbar button, header button")) {
    if (!vis(el)) continue;
    const label = (el.getAttribute("aria-label") || "").trim(); if (!label) continue;
    let seen = "";
    const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) seen += " " + c.textContent; else if (c.nodeType === 1 && c.getAttribute("aria-hidden") !== "true" && vis(c)) walk(c); } };
    walk(el);
    seen = seen.replace(/\s+/g, " ").trim();
    if (!seen || /^[\d+\s]+$/.test(seen) || /^[^\p{L}\p{N}]+$/u.test(seen)) continue;   // icon or count only: no visible words
    const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim();
    if (!norm(label).startsWith(norm(seen))) out.names.push(`visible "${seen}" vs name "${label}"`);
  }
  return out;
};

async function open(user, pass, [w, h]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h } });
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" });
  await p.evaluate(`(${seedSrc})()`);
  await p.evaluate(() => {   // a vendor with no phone: its WA button answers with a page toast (item 10)
    const v = JSON.parse(localStorage.getItem("erp_vendors") || "[]");
    v.push({ id: "v-nophone", name: "No Phone Traders", status: "active", priority: "Standard", contact: "", phone: "", email: "", gst: "", address: "", city: "Surat", notes: "", archived: false });
    localStorage.setItem("erp_vendors", JSON.stringify(v));
  });
  await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").fill(user); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass);
  await p.getByRole("button", { name: "Sign In" }).click();
  await p.locator("#login-username").waitFor({ state: "detached", timeout: 30000 }).catch(() => {});
  await p.locator("aside.app-sidebar").first().waitFor({ state: "attached", timeout: 30000 }).catch(() => {});
  await settle(p, 2500);
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });   // the install banner
  return { p, ctx, errs };
}
const pageLabels = (p) => p.evaluate(() => [...document.querySelectorAll("aside button.sb-item")].map((x) => (x.getAttribute("aria-label") || x.innerText).split("\n")[0].trim()).filter(Boolean));
async function goto(p, label, phone) {
  if (phone) { await p.locator(".nav-menu-btn:visible").first().click(); await p.waitForTimeout(350); }
  await p.locator("aside button.sb-item").filter({ hasText: new RegExp(`^\\s*${label.replace(/[.*+?^${}()|[\]\\&]/g, "\\$&")}`) }).first().click();
  await settle(p, 1500);
  if (phone) await p.keyboard.press("Escape").catch(() => {});   // drawer closed for the measure
  await p.waitForTimeout(250);
}

const ONLY_LCP = process.env.A11Y_ONLY_LCP === "1";   // debug: just the speed checks at the end
for (const [user, pass] of ONLY_LCP ? [] : ROLES) {
  for (const vp of WIDTHS) {
    const phone = vp[0] < 768; const tag = `${vp[0]} ${user}`;
    const { p, ctx, errs } = await open(user, pass, vp);
    const labels = (await pageLabels(p)).filter((l) => !SKIP.test(l));
    ok(`${tag}: signed in and has pages to check`, labels.length > 0 || user === "staff", labels.join(", "));
    // the shell itself (sidebar / bottom bar) — names and text, also for a login with no page list
    const shellRes = await p.evaluate(audit, { phone, chromeOnly: true });
    ok(`${tag} shell: nav names start with the visible words`, shellRes.names.length === 0, shellRes.names.slice(0, 6).join(" | "));
    ok(`${tag} shell: no sidebar / bottom-bar text under 12 px`, shellRes.text.length === 0, [...new Set(shellRes.text)].slice(0, 8).join(" | "));
    for (const label of labels) {
      await goto(p, label, phone);
      const r = await p.evaluate(audit, { phone });
      if (phone) ok(`${tag} ${label}: every control is at least 44 px on a phone`, r.taps.length === 0, r.taps.slice(0, 8).join(" | "));
      ok(`${tag} ${label}: no text under 12 px`, r.text.length === 0, [...new Set(r.text)].slice(0, 8).join(" | "));
      ok(`${tag} ${label}: sortable headers are keyboard buttons with aria-sort`, r.sort.length === 0, r.sort.join(" | "));
      ok(`${tag} ${label}: nav names start with the visible words`, r.names.length === 0, r.names.slice(0, 6).join(" | "));
      if (TOAST_PAGES.includes(label)) {
        const live = await p.evaluate(() => { const el = document.querySelector("main [data-page-toast-live]"); return !!el && /polite|assertive/.test(el.getAttribute("aria-live") || ""); });
        ok(`${tag} ${label}: the page toast lives in an aria-live region`, live);
      }
      if ((label === "Audit Trail" || label === "Item Master") && !phone) {
        // Same look as main (watcher on #701): a sort header's words look exactly like a plain header's
        // (Audit Trail: "Timestamp" next to "Description", normal case, weight 500) — the button inside
        // the <th> inherits case, weight, size and spacing from the <th>.
        const look = await p.evaluate(() => {
          const st = (el) => { const c = getComputedStyle(el); return [c.textTransform, c.fontWeight, c.fontSize, c.letterSpacing].join(" "); };
          const ths = [...document.querySelectorAll("main thead th")].filter((t) => t.getBoundingClientRect().width > 0);
          const sortBtns = ths.map((t) => t.querySelector("button")).filter(Boolean);
          const plain = ths.find((t) => !t.querySelector("button") && t.textContent.trim());
          return { th: ths.filter((t) => t.querySelector("button")).map(st), btn: sortBtns.map(st), plain: plain ? st(plain) : null, plainText: plain ? plain.textContent.trim() : "" };
        });
        const same = look.btn.length > 0 && look.btn.every((x, i) => x === look.th[i]) && (!look.plain || look.btn.every((x) => x === look.plain));
        ok(`${tag} ${label}: sort header words look exactly like the other headers (case, weight, size, spacing)`, same, JSON.stringify(look));
        if (label === "Audit Trail") ok(`${tag} Audit Trail: headers stay normal case and weight 500, as on main`, look.btn.length === 5 && look.btn.every((x) => /^none 500 /.test(x)), JSON.stringify(look.btn));
      }
      if (label === "Outward" && phone) {
        // the 44 px BOM ⋮ must not push the BOM name onto a second line (watcher on #701); no ellipsis either
        const t = await p.evaluate(() => {
          const c = document.querySelector("[data-bom-card]"); if (!c) return null;
          const el = [...c.querySelectorAll("div")].find((d) => !d.children.length && d.textContent.trim() === "Kneading Machine 10kg");
          if (!el) return null; const cs = getComputedStyle(el);
          return { lines: Math.round(el.getBoundingClientRect().height / parseFloat(cs.lineHeight)), ellipsis: cs.textOverflow === "ellipsis" };
        });
        ok(`${tag} Outward: the BOM name stays on one line next to the 44 px ⋮ (no ellipsis)`, !!t && t.lines === 1 && !t.ellipsis, JSON.stringify(t));
      }
      if (label === "Audit Trail" && user === "admin") {
        const before = await p.locator("th", { hasText: /^User/ }).first().getAttribute("aria-sort").catch(() => null);
        await p.locator("th button", { hasText: /^User/ }).first().focus({ timeout: 1500 }).catch(() => {});
        const focused = await p.evaluate(() => !!document.activeElement?.closest("th"));
        await p.keyboard.press("Enter"); await settle(p, 600);
        const after = await p.locator("th", { hasText: /^User/ }).first().getAttribute("aria-sort").catch(() => null);
        ok(`${tag} Audit Trail: Tab + Enter on the User header sorts it`, focused && before === "none" && after === "descending", `focused=${focused} ${before} → ${after}`);
      }
      if (label === "Vendors" && user === "admin") {
        // the WA button of the vendor with no phone (the last card) answers with a page toast
        await p.evaluate(() => {
          const t = [...document.querySelectorAll("main *")].find((x) => x.childElementCount === 0 && x.textContent.trim() === "No Phone Traders");
          let card = t; while (card && !([...card.querySelectorAll("button")].some((x) => /^\s*WA\s*$/.test(x.textContent)))) card = card.parentElement;
          const wa = card && [...card.querySelectorAll("button")].find((x) => /^\s*WA\s*$/.test(x.textContent));
          if (wa) { wa.scrollIntoView({ block: "center" }); wa.click(); }
        });
        await p.waitForTimeout(500);
        const t = await p.evaluate(() => {
          const el = [...document.querySelectorAll("main .fixed, main [data-page-toast]")].find((x) => /phone|number|WhatsApp/i.test(x.innerText) && x.getBoundingClientRect().height > 0);
          if (!el) return null;
          const r = el.getBoundingClientRect(); const bar = document.querySelector(".mobile-tabbar"); const br = bar && bar.getBoundingClientRect();
          return { live: !!el.closest("[aria-live]"), bottom: r.bottom, barTop: br && br.height ? br.top : null, vw: innerWidth, left: r.left, right: r.right };
        });
        ok(`${tag} Vendors: a real toast appeared`, !!t, JSON.stringify(t));
        ok(`${tag} Vendors: the toast is announced (inside aria-live)`, !!t && t.live);
        if (phone) ok(`${tag} Vendors: the toast never covers the bottom bar`, !!t && (t.barTop == null || t.bottom <= t.barTop + 0.5), JSON.stringify(t));
        ok(`${tag} Vendors: the toast stays on screen`, !!t && t.left >= 0 && t.right <= t.vw + 0.5, JSON.stringify(t));
      }
    }
    ok(`${tag}: no page errors`, errs.length === 0, errs.slice(0, 3).join(" | "));
    await ctx.close();
  }
}
// ── item 9 (speed): the login's LCP is the login card, and the Dashboard's festive snow is never the LCP ──
const snowTiles = () => [...document.querySelectorAll(".fx-snow")].map((el) => {
  const bs = getComputedStyle(el).backgroundSize; const want = el.classList.contains("fx-snow--far") ? "180px" : "260px";
  const parts = bs.split(",").map((x) => x.trim());
  return { cls: el.className, bs: parts[0] + (parts.length > 1 ? ` ×${parts.length}` : ""), ok: parts.length > 0 && parts.every((x) => x === `${want} ${want}`) };
});
const lcpInit = () => { window.__lcp = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp.push({ size: e.size, url: String(e.url || "").slice(0, 20), cls: e.element ? String(e.element.className || "") : "", inCard: !!(e.element && e.element.closest && e.element.closest(".lg-card")) }); }).observe({ type: "largest-contentful-paint", buffered: true }); };
{
  // The login boot copy alone (index.html, before any app JavaScript): its card text must be an LCP
  // candidate. On e9ee0a0 the card faded in from opacity 0, Chrome skipped it, and the 9 px build badge won.
  const ctx = await b.newContext({ viewport: { width: 412, height: 823 } }); const p = await ctx.newPage();
  await p.route(/\/assets\/index-[^/]*\.js$/, (r) => r.abort());
  await p.addInitScript(lcpInit);
  await p.goto(BASE, { waitUntil: "load" }); await p.waitForTimeout(1500);
  const l = await p.evaluate(() => window.__lcp);
  const boot = await p.locator("#login-boot").count();
  ok("login boot copy: the login card's text is the Largest Contentful Paint", boot === 0 || (l.length > 0 && l[l.length - 1].inCard), JSON.stringify(l));
  await ctx.close();
}
for (const vp of [[390, 844], [1366, 768]]) {   // the login page's snow (festival on)
  const ctx = await b.newContext({ viewport: { width: vp[0], height: vp[1] } }); const p = await ctx.newPage();
  await p.goto(`${BASE}?festive-date=2026-12-17`, { waitUntil: "networkidle" });
  await p.locator(".fx--login .fx-snow").first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  const tiles = await p.evaluate(snowTiles);
  ok(`${vp[0]} login (festival on): every snow layer repeats in a square tile (180 / 260 px)`, tiles.length > 0 && tiles.every((t) => t.ok), JSON.stringify(tiles));
  await ctx.close();
}
{
  const { p, ctx } = await open("admin", "admin123", [1366, 768]);
  await p.addInitScript(lcpInit);
  await p.goto(`${BASE}?festive-date=2026-12-17`, { waitUntil: "networkidle" }); await settle(p, 4000); await p.waitForTimeout(3500);
  const r = await p.evaluate(() => ({ lcp: window.__lcp, snow: document.querySelectorAll(".fx-snow").length }));
  const last = r.lcp[r.lcp.length - 1] || {};
  // watcher round 2 on #701: one background-size value ("180px") computes to "180px auto", and on a gradient
  // "auto" is the whole layer height — the dots stopped repeating every 180 / 260 px and the drift loop jumped.
  // Every snow layer's tile must be square (two equal px values), here and on the login page below.
  const tiles = await p.evaluate(snowTiles);
  ok("1366 Dashboard (festival on): every snow layer repeats in a square tile (180 / 260 px)", tiles.length > 0 && tiles.every((t) => t.ok), JSON.stringify(tiles));
  ok("1366 Dashboard (festival on): the snow layer is still there", r.snow > 0, `snow layers ${r.snow}`);
  ok("1366 Dashboard (festival on): the snow is never the Largest Contentful Paint", r.lcp.length > 0 && !/fx-snow/.test(last.cls) && !r.lcp.some((e) => /fx-snow/.test(e.cls)), JSON.stringify(r.lcp));
  await ctx.close();
}
await done(b);
