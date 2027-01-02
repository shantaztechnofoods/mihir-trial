// tests/e2e/admin-phone.mjs — Admin / Super Admin on a phone (LOCAL TEST DATA ONLY, localStorage-mode build).
// Owner 2027-01-01 19:21: "admin super admin ka mobile view to oprate karne me to bahot dikkkat aa rahi he vo bhi sahi karo";
// 19:23: "simple ka matalb kharab nai smje organise or accha hoga jis se oprate karne me bahot aasani ho".
// NEVER-AGAIN guards at 390 (and 360) for the Super Admin and the Admin login, on Dashboard, Machine Tracker,
// Item Master, Pending Stock, Order Pipeline, User Management and the menu:
//   * no sideways scroll; no button / link / box sticks out past the screen edge (outside a scroll row);
//   * every visible button, link, tab and box is at least 44 × 44 (tick boxes excepted);
//   * no visible text smaller than 12 px;
//   * (a box drawn smaller, such as the 28 px stepper chip, passes when its tap area is 44 × 44 — mt-card-guards-3's check);
//   * Machine Tracker admin card: the Jobs row buttons share one row, ≥ 44 px, no label cut off; every card button is
//     still on the card (nothing hidden).
// 2027-01-02 (owner 11:41: "एडमिन डैशबोर्ड के लिए आपको जो करना पड़े वो कर लो, अच्छा रहना चाहिए फोन में") — compact admin phone:
//   * at 390 the Dashboard and Machine Tracker pages are at least 40 % shorter than on main 449309d4 (same seed, same login);
//   * every fold bar (shared/ui/AdminFold.jsx) says what is inside with a count, opens with one tap (its buttons become
//     visible and tappable), closes again; the key buttons inside are all reachable (NOTHING removed);
//   * Machine Tracker's "Rack ↓" chip opens the folded Production Rack View by itself;
//   * laptop (1366) and the other roles (Production head, Department staff) at 390 get no fold bar at all (unchanged).
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, settle, track } from "./lib/helpers.mjs";

const src = fs.readFileSync(new URL("./role-visibility.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const { ok, done } = makeOk();
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
const PAGES = ["Dashboard", "Machine Tracker", "Item Master", "Pending Stock", "Order Pipeline", "User Management"];
const WIDTHS = (process.env.AP_WIDTHS || "390 360").split(/\s+/).map(Number);
// Page height (main scroller) at 390 before the compact admin phone view: main 449309d4, this seed, the app opened at
// phone width (reloaded after the resize, as a real phone opens it: the Production line panel is then folded by its
// own phone default), measured 2027-01-02. Target (owner): at least 40 % shorter.
const BEFORE = { "Super Admin": { Dashboard: 3496, "Machine Tracker": 5290 }, Admin: { Dashboard: 3496, "Machine Tracker": 5290 } };
// Buttons that live inside the folded sections: every one must be visible once its bar is tapped (nothing removed).
const INSIDE = {
  Dashboard: [/^Order →$/, /^Review →$/, /^Update →$/, /^View All →$/, /^Open Pipeline →$/, /^View Pending →$/, /^View Tracker →$/, /^Full Ledger →$/, /^Open Machine Tracker →$/],
  "Machine Tracker": [/Fill Rack$/, /^M-10 \(1\): /, /^Pending Acceptance/, /^On HOLD/, /^Active Builds\s+\d/, /^Pending Jobs\s+\d/],
};
const pageHeight = (p) => p.evaluate(() => (document.querySelector("main .overflow-y-auto") || document.scrollingElement).scrollHeight);
const visibleNames = (p) => p.evaluate(() => [...document.querySelectorAll("main button, main [role=button], main a[href]")].filter((e) => {
  const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
  for (let a = e; a; a = a.parentElement) { const cs = getComputedStyle(a); if (cs.display === "none" || cs.visibility === "hidden") return false; }
  return true; }).map((e) => (e.getAttribute("aria-label") || e.innerText || "").trim().replace(/\s+/g, " ")));
const bars = (p) => p.evaluate(() => [...document.querySelectorAll("[data-apc-bar]")].map((b) => ({ id: b.getAttribute("data-apc-bar"), open: b.getAttribute("aria-expanded") === "true",
  text: (b.innerText || "").replace(/\s+/g, " ").trim(), h: Math.round(b.getBoundingClientRect().height), count: !!b.querySelector(".apc-count") })));
const foldButtons = (p, id) => p.evaluate((id) => { const f = document.querySelector(`[data-apc-fold="${id}"]`); if (!f) return -1;
  return [...f.querySelectorAll("button")].filter((e) => !e.hasAttribute("data-apc-bar") && e.getBoundingClientRect().height > 1 && getComputedStyle(e).visibility !== "hidden").length; }, id);

// Everything the finger or eye meets on the open page (the closed phone menu, off to the left, is not on the page).
const measure = (p) => p.evaluate(async () => {
  const vis = (e) => { const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return null; const cs = getComputedStyle(e); if (cs.visibility === "hidden" || +cs.opacity === 0) return null; if (r.right <= 0 || r.left >= innerWidth) return null; return r; };
  const inRow = (e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o !== "visible") return true; } return false; };
  const name = (e) => (e.getAttribute("aria-label") || e.textContent || e.placeholder || e.tagName).trim().replace(/\s+/g, " ").slice(0, 30);
  const small = [], off = [], tiny = [];
  for (const e of document.querySelectorAll("main button, main a[href], main [role=button], main input:not([type=hidden]), main select, main summary, main [role=tab]")) {
    const r = vis(e); if (!r || e.closest("[aria-hidden=true]") || e.type === "checkbox" || e.type === "radio") continue;
    if (r.height < 43.5 || r.width < 43.5) small.push(e);
    if ((r.right > innerWidth + 1 || r.left < -1) && !inRow(e)) off.push(`${name(e)} ${Math.round(r.left)}..${Math.round(r.right)}`);
  }
  // a box drawn smaller than 44 px still passes when its tap area is 44 × 44 (same check as mt-card-guards-3:
  // the element itself is hit 21.5 px above / below / left / right of its centre).
  const smallOut = [];
  for (const e of small) {
    e.scrollIntoView({ block: "center", inline: "nearest" }); await new Promise((r) => requestAnimationFrame(() => r()));
    const r = e.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const at = (x, y) => { const h = document.elementFromPoint(x, y); return !!h && (h === e || e.contains(h)); };
    const okV = r.height >= 43.5 || (at(cx, cy - 21.5) && at(cx, cy + 21.5));
    const okH = r.width >= 43.5 || (at(cx - 21.5, cy) && at(cx + 21.5, cy));
    if (!okV || !okH) smallOut.push(`${name(e)} ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  (document.querySelector("main .overflow-y-auto") || document.scrollingElement).scrollTop = 0;
  const w = document.createTreeWalker(document.querySelector("main") || document.body, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const n = w.currentNode; if (!n.textContent.trim()) continue; const el = n.parentElement; if (!vis(el) || el.closest("[aria-hidden=true], svg, canvas")) continue;
    const f = parseFloat(getComputedStyle(el).fontSize); if (f < 11.95) tiny.push(`${f}px "${n.textContent.trim().slice(0, 20)}"`); }
  return { sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth, small: smallOut, off, tiny };
});

for (const [user, pass, who] of [["admin", "admin123", "Super Admin"], ["office", "office123", "Admin"]]) {
  for (const W of WIDTHS) {
    const ctx = await b.newContext({ viewport: { width: 1200, height: 900 } });
    const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
    await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(`(${seedSrc})()`); await p.reload({ waitUntil: "networkidle" });
    await p.locator("#login-username").fill(user); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass);
    await p.getByRole("button", { name: "Sign In" }).click();
    await p.locator("#login-username").waitFor({ state: "detached", timeout: 15000 }).catch(() => {}); await settle(p, 1500);
    await p.setViewportSize({ width: W, height: 800 }); await settle(p, 800);
    await p.reload({ waitUntil: "networkidle" }); await settle(p, 1500);   // open the app AT phone width, as a phone does (the session survives)
    await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
    const t = `${who} ${W}: `;
    for (const label of PAGES) {
      await p.locator("[data-nav-more]").click(); await settle(p, 500, 120);
      if (label === PAGES[0]) {
        const menuSmall = await p.evaluate(() => [...document.querySelectorAll("aside button, aside a[href]")].map((e) => [e, e.getBoundingClientRect()])
          .filter(([, r]) => r.height > 0 && r.right > 0 && (r.height < 43.5)).map(([e, r]) => `${e.textContent.trim().slice(0, 24)} ${Math.round(r.width)}x${Math.round(r.height)}`));
        ok(t + "menu — every item is at least 44 px tall", menuSmall.length === 0, menuSmall.join(" | "));
      }
      await p.locator("aside button.sb-item").filter({ hasText: new RegExp(`^\\s*${label}`) }).first().click(); await settle(p, 1800);
      if (INSIDE[label]) {
        const bs = await bars(p);
        ok(t + `${label} — long sections fold behind a bar with a count (${bs.map((x) => x.id).join(", ")})`, bs.length >= (label === "Dashboard" ? 6 : 2) && bs.every((x) => !x.open && x.count && x.h >= 52), JSON.stringify(bs));
        if (W === 390) {
          const h = await pageHeight(p), was = BEFORE[who][label];
          ok(t + `${label} — page at least 40 % shorter: ${h} px <= ${Math.floor(was * 0.6)} (was ${was})`, h <= was * 0.6, String(h));
          if (who === "Super Admin") await p.screenshot({ path: `${process.env.SHOT_DIR || "/tmp"}/admin-phone-${label === "Dashboard" ? "dash" : "mt"}-${W}-folded.png` }).catch(() => {});
        }
      }
      const m = await measure(p);
      ok(t + `${label} — no sideways scroll`, m.sideways <= 1, String(m.sideways));
      ok(t + `${label} — nothing sticks out past the screen edge`, m.off.length === 0, m.off.slice(0, 6).join(" | "));
      ok(t + `${label} — every tap target ≥ 44 × 44`, m.small.length === 0, m.small.slice(0, 8).join(" | "));
      ok(t + `${label} — no text under 12 px`, m.tiny.length === 0, m.tiny.slice(0, 8).join(" | "));
      if (label === "Machine Tracker") {
        const cards = await p.evaluate(() => [...document.querySelectorAll(".mt-list-card")].filter((c) => c.getBoundingClientRect().height > 0).map((c) => {
          const jobs = [...c.querySelectorAll(".mt-card-actions > .mt-jobs-row > button")].filter((e) => e.getBoundingClientRect().height > 0);
          const tops = [...new Set(jobs.map((e) => Math.round(e.getBoundingClientRect().top)))];
          return { jobs: jobs.length, jobsRows: tops.length, jobsMinH: jobs.length ? Math.min(...jobs.map((e) => e.getBoundingClientRect().height)) : 44,
            jobsClipped: jobs.some((e) => e.scrollWidth > e.clientWidth + 1),
            buttons: [...c.querySelectorAll("button")].filter((x) => x.getBoundingClientRect().height > 0).length };
        }));
        ok(t + "MT — admin cards are on the board", cards.length >= 3, String(cards.length));
        ok(t + "MT — Jobs row: its buttons share one row, ≥ 44 px, no label cut off", cards.every((c) => c.jobs === 0 || (c.jobs > 2 || c.jobsRows === 1) && c.jobsMinH >= 43.5 && !c.jobsClipped), JSON.stringify(cards));
        ok(t + "MT — every card keeps all its buttons (≥ 8 each: nothing hidden)", cards.every((c) => c.buttons >= 8), JSON.stringify(cards.map((c) => c.buttons)));
        if (W === 390 && who === "Super Admin") { const c = p.locator(".mt-list-card").first(); await c.scrollIntoViewIfNeeded(); await c.screenshot({ path: `${process.env.SHOT_DIR || "/tmp"}/admin-phone-card-${W}.png` }).catch(() => {}); }
        // the "Rack ↓" jump opens the folded Production Rack View by itself
        const jump = p.locator("[data-mt-jump-rack]:visible").first();
        if (await jump.count()) {
          await jump.click({ timeout: 4000 }).catch(() => {}); await settle(p, 900);
          ok(t + "MT — the Rack ↓ chip opens the folded Production Rack View", await p.locator('[data-apc-fold="mt-rack"][data-apc-open="1"]').count() === 1 && await p.locator("[data-mt-rack-section] [data-slot], [data-mt-rack-section] button:not([data-apc-bar])").first().isVisible().catch(() => false));
          await p.locator('[data-apc-bar="mt-rack"]').click().catch(() => {}); await settle(p, 500, 120);   // folded again for the checks below
        }
      }
      if (INSIDE[label]) {
        // one tap per bar opens it (its buttons show), a second tap folds it again; with all open every key button is there
        const ids = (await bars(p)).map((x) => x.id);
        const before = await Promise.all(ids.map((id) => foldButtons(p, id)));
        ok(t + `${label} — a folded section shows no button but its bar`, before.every((n) => n === 0), JSON.stringify(before));
        for (const id of ids) { await p.locator(`[data-apc-bar="${id}"]`).click({ timeout: 4000 }).catch(() => {}); await settle(p, 500, 120); }
        const after = await Promise.all(ids.map((id) => foldButtons(p, id)));
        ok(t + `${label} — one tap on each bar opens it: its buttons are there (${after.join(", ")})`, after.every((n) => n >= 1) && (await bars(p)).every((x) => x.open), JSON.stringify(after));
        const names = await visibleNames(p);
        const lost = INSIDE[label].filter((rx) => !names.some((n) => rx.test(n))).map(String);
        ok(t + `${label} — every key button inside the folds is reachable (${INSIDE[label].length})`, lost.length === 0, lost.join(" | "));
        const m2 = await measure(p);
        ok(t + `${label} (all open) — no sideways scroll, nothing off the edge, taps ≥ 44`, m2.sideways <= 1 && m2.off.length === 0 && m2.small.length === 0, JSON.stringify([m2.sideways, m2.off.slice(0, 3), m2.small.slice(0, 4)]));
        if (W === 390 && who === "Super Admin") await p.screenshot({ path: `${process.env.SHOT_DIR || "/tmp"}/admin-phone-${label === "Dashboard" ? "dash" : "mt"}-${W}-open.png` }).catch(() => {});
        for (const id of ids) { await p.locator(`[data-apc-bar="${id}"]`).click({ timeout: 4000 }).catch(() => {}); await settle(p, 400, 100); }
        ok(t + `${label} — a second tap folds each section again`, (await bars(p)).every((x) => !x.open));
      }
    }
    ok(t + "no page error", errs.length === 0, errs.join(" | "));
    await ctx.close();
  }
}
// laptop (Super Admin 1366) and the other roles on a phone (Production head, Department staff): no fold bar anywhere
for (const [user, pass, who, W] of [["admin", "admin123", "Super Admin", 1366], ["mech", "mech123", "Production", 390], ["staff", "staff123", "Department Staff", 390]]) {
  const ctx = await b.newContext({ viewport: { width: 1200, height: 900 } });
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(`(${seedSrc})()`); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").fill(user); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass);
  await p.getByRole("button", { name: "Sign In" }).click();
  await p.locator("#login-username").waitFor({ state: "detached", timeout: 15000 }).catch(() => {}); await settle(p, 1500);
  await p.setViewportSize({ width: W, height: 800 }); await settle(p, 800);
  for (const label of ["Dashboard", "Machine Tracker"]) {
    if (W < 768) { await p.locator("[data-nav-more]").click().catch(() => {}); await settle(p, 500, 120); }
    const item = p.locator("aside button.sb-item").filter({ hasText: new RegExp(`^\\s*${label}`) }).first();
    if (!(await item.count())) { if (W < 768) await p.keyboard.press("Escape"); continue; }
    await item.evaluate((e) => e.click()); await settle(p, 1800);
    ok(`${who} ${W}: ${label} — unchanged: no fold bar`, (await p.locator("[data-apc-bar], [data-apc-fold]").count()) === 0);
  }
  ok(`${who} ${W}: no page error`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}
await done(b);
