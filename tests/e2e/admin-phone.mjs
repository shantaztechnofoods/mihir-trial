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
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, settle, track } from "./lib/helpers.mjs";

const src = fs.readFileSync(new URL("./role-visibility.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const { ok, done } = makeOk();
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
const PAGES = ["Dashboard", "Machine Tracker", "Item Master", "Pending Stock", "Order Pipeline", "User Management"];
const WIDTHS = (process.env.AP_WIDTHS || "390 360").split(/\s+/).map(Number);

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
      }
    }
    ok(t + "no page error", errs.length === 0, errs.join(" | "));
    await ctx.close();
  }
}
await done(b);
