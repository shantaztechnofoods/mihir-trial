// tests/e2e/mt-layout-batch3.mjs — Machine Tracker page layout, batch 3 (LOCAL TEST DATA ONLY).
// Owner approval 2026-12-17 14:04 IST: "हाँ, तो आपने ABC तीनों काम कर लो जो आपने बताया वो सब".
// NEVER-AGAIN guards (each failed on the old code, c20b672):
//  1. Admin reaches the machines fast: a "Machines (N) ↓" and a "Rack ↓" chip are visible on first load at
//     390 / 1366 / 1920; a tap puts the first Active Builds card / the rack inside the viewport, under the
//     sticky header. (Old: no chip; the first card was 2.35 / 1.54 / 1.24 screens down.) Sections keep order.
//  2. Worker sees his machine first: at 390 the worker's own machine card ("Your machines") is inside the
//     first screen, and its Machines chip brings the first full card into view. At 1366 / 1920 the first
//     full card is inside the first screen.
//  3. Phone first load: the "N machines need attention" banner never covers the page header title.
//     (Old: pinned at top 12 px, over "Machine Tracker".)
//  3b. With a dialog open (Accept, Hold, Finish, and a top-aligned dialog) a toast never covers the dialog's
//     title, close ✕, signature pad or primary button. (Old: top 16 px, over a top-aligned dialog's title.)
//  4. Rack: "Create the X BOM first" shows at most once per rack model; every empty slot keeps Fill Rack (quiet slots keep
//     the line's height, hidden, so the M and R rows stay aligned).
//     (Old: under every empty slot, 10 times in this seed.)
// Seed: the mt-card-guards seed (admin = Super Admin, mech = Mechanical worker).
import fs from "fs";
import { launch, login, makeOk, settle } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const src = fs.readFileSync(new URL("./mt-card-guards.mjs", import.meta.url), "utf8");
const seed0 = eval("(" + src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "") + ")");
// 2027-01-02 (owner 11:41): this suite checks the page order INSIDE the admin phone folds — they start open (a remembered Show)
const seed = new Function(`(${seed0.toString()})(); for (const k of ["mt-rack", "mt-deck"]) localStorage.setItem("erp_admin_fold:" + k, "1");`);
const gotoMT = async (p) => { await p.evaluate(() => { const b = [...document.querySelectorAll("button, a")].find((x) => /^Machine Tracker/.test((x.textContent || "").trim())); if (b) b.click(); }); await settle(p, 1500); };
const SIZES = [[390, 844], [1366, 768], [1920, 963]];

// Is `sel`'s first match visible on screen and not covered (the element at its centre is it or inside it)?
const onScreen = (p, sel) => p.evaluate((sel) => {
  const el = document.querySelector(sel); if (!el) return { ok: false, why: "missing" };
  const r = el.getBoundingClientRect(); const head = document.querySelector(".page-header")?.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2; const hit = document.elementFromPoint(x, y);
  return { ok: r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && !!hit && (hit === el || el.contains(hit)), top: Math.round(r.top), headBottom: head ? Math.round(head.bottom) : 0, hit: hit ? hit.tagName + "." + String(hit.className).slice(0, 30) : null };
}, sel);
// Top of `sel` relative to the viewport, and the header bottom (after the smooth scroll has finished).
const topOf = (p, sel) => p.evaluate((sel) => {
  const el = [...document.querySelectorAll(sel)].find((e) => e.getBoundingClientRect().height > 0); if (!el) return null;
  const head = [...document.querySelectorAll(".page-header")].map((h) => h.getBoundingClientRect()).find((r) => r.height > 0);
  return { top: Math.round(el.getBoundingClientRect().top), headBottom: head ? Math.round(head.bottom) : 0, vh: innerHeight };
}, sel);
const inView = (t) => !!t && t.top >= t.headBottom - 2 && t.top < t.vh - 40;
const intersects = (a, b) => a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

// ── 1 + 4: admin ───────────────────────────────────────────────────────────
for (const [W, H] of SIZES) {
  const { b, p, errs } = await launch(seed, { width: W, height: H });
  await login(p, "admin", "admin123"); await gotoMT(p);
  await p.waitForSelector("[data-mt-jump-machines]", { timeout: 6000 }).catch(() => {});   // the list count arrives with the data
  await p.waitForSelector("[data-mt-jump-rack]", { timeout: 4000 }).catch(() => {});   // the rack (and its chip) joins on the first idle moment (useIdleReady); 2026-12-17: de-flake, failed on main e9ee0a0 at 1920 under load
  const chip = await onScreen(p, "[data-mt-jump-machines]");
  ok(`${W} admin: "Machines (N) ↓" chip visible and uncovered on first load`, chip.ok, JSON.stringify(chip));
  ok(`${W} admin: chip counts the list (Machines (6))`, (await p.locator("[data-mt-jump-machines]").innerText().catch(() => "")).includes("Machines (6)"));
  const rackChip = await onScreen(p, "[data-mt-jump-rack]");
  ok(`${W} admin: "Rack ↓" chip visible and uncovered on first load`, rackChip.ok, JSON.stringify(rackChip));
  const before = await topOf(p, ".mt-list-card");
  ok(`${W} admin: (context) the first card starts below the first screen`, before && before.top > H * 0.9, JSON.stringify(before));
  await p.locator("[data-mt-jump-machines]").click({ timeout: 4000 }).catch(() => {}); await p.waitForTimeout(1200);
  const after = await topOf(p, ".mt-list-card");
  ok(`${W} admin: tapping Machines puts the first Active Builds card in the viewport, under the header`, inView(after), JSON.stringify(after));
  await p.locator(".mt-premium").evaluate((e) => e.scrollTo({ top: 0 })); await p.waitForTimeout(300);
  await p.locator("[data-mt-jump-rack]").click({ timeout: 4000 }).catch(() => {}); await p.waitForTimeout(1200);
  const rack = await topOf(p, "[data-mt-rack-section]");
  ok(`${W} admin: tapping Rack puts the Production Rack View in the viewport, under the header`, inView(rack), JSON.stringify(rack));
  // sections keep their order (owner rule: never reorder). 2026-12-25 10:37 (owner: "BOM मुझे ऊपर से ही बनाना है, रैक मुझे
  // इसके नीचे ही देखना है, वैसे ही करना है"): the pre-#738 order is back; the Factory line + Needs action sit between rack and list.
  // 2026-12-25 15:04 (owner "decision aap lo" on "every count in ONE place"): the summary boxes are the Factory line band's summary
  // line (data-mt-nav inside the band, below the rack); every other section keeps its place.
  const order = await p.evaluate(() => ["[data-mt-search]", "[data-mt-today]", "#mt-bom-section", "[data-delay-card]", "[data-mt-rack-section]", "[data-mt-nav]", "[data-view-header]"].map((s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top) : null; }));
  ok(`${W} admin: section order unchanged (search, Today, Issue a BOM, delay, rack, Factory line band with the summary boxes, list)`, order.every((y) => y != null) && order.every((y, i) => i === 0 || y > order[i - 1]), JSON.stringify(order));
  const deckAt = await p.evaluate(() => ["[data-mt-rack-section]", "[data-mtf-deck]", "[data-view-header]"].map((s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top) : null; }));
  ok(`${W} admin: Factory line + Needs action block sits below the rack and directly above the machine list`, deckAt.every((y) => y != null) && deckAt[0] < deckAt[1] && deckAt[1] < deckAt[2], JSON.stringify(deckAt));
  // 4. rack reason once per rack model
  const rk = await p.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== "hidden"; };
    const texts = [...document.querySelectorAll(".rack-shelf *")].filter((e) => vis(e) && [...e.childNodes].some((n) => n.nodeType === 3 && /Create the .* BOM first/.test(n.textContent)));
    const slots = document.querySelectorAll(".rack-shelf [data-slot]").length;
    const empty = document.querySelectorAll(".rack-shelf [data-slot][data-slot-state='empty']").length;
    const fills = document.querySelectorAll(".rack-shelf [data-rack-fill]").length;
    return { n: texts.length, models: slots / 2, slots, empty, fills };
  });
  ok(`${W} admin: "Create the X BOM first" shows at most once per rack model`, rk.n > 0 && rk.n <= rk.models, JSON.stringify(rk));
  ok(`${W} admin: every empty slot still has its Fill Rack button`, rk.empty > 0 && rk.fills === rk.empty, JSON.stringify(rk));
  ok(`${W} admin: no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  ok(`${W} admin: no page errors`, errs.length === 0, errs.join(" | "));
  await b.close();
}

// ── 2 + 3: staff (Mechanical worker) ──────────────────────────────────────
for (const [W, H] of SIZES) {
  const { b, p, errs } = await launch(seed, { width: W, height: H });
  await login(p, "mech", "mech123"); await gotoMT(p); await p.waitForTimeout(600);
  if (W < 768) {
    const own = await topOf(p, "[data-staff-dashboard] .wu-card");   // 2026-12-23 (MT audit M3): each machine once — the full card
    ok(`${W} staff: the worker's own machine card is inside the first screen`, own && own.top < H && own.top >= own.headBottom - 2, JSON.stringify(own));
    const chip = await onScreen(p, "[data-mywork] [data-mt-jump-machines]");
    // 2026-12-24 16:30 (owner, MT world-class P1): the worker's first card + main button now sit on the first screen, so the
    // "Your machines" block with this chip moved lower (with My work today) — it stays on the page, never removed.
    ok(`${W} staff: "Machines (N) ↓" chip is still on the page (first card already on the first screen)`, chip.why !== "missing" && Number.isFinite(chip.top), JSON.stringify(chip));
    // 3. the arrival banner never covers the page header title (no tap, no scroll since load)
    const ban = await p.evaluate(() => {
      const a = document.querySelector("[data-arrival-banner]"); const t = document.querySelector(".page-header h1");
      const R = (r) => (r ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right } : null);
      let tr = null; if (t) { const g = document.createRange(); g.selectNodeContents(t); tr = g.getBoundingClientRect(); }
      return { banner: a ? R(a.getBoundingClientRect()) : null, title: R(tr) };
    });
    ok(`${W} staff: the attention banner shows on first load`, !!ban.banner, JSON.stringify(ban));
    ok(`${W} staff: the attention banner does not cover the page header title`, ban.banner && ban.title && !intersects(ban.banner, ban.title), JSON.stringify(ban));
    await p.locator("[data-arrival-banner] .arrival-banner-close").click().catch(() => {}); await p.waitForTimeout(300);
    await p.locator("[data-mywork] [data-mt-jump-machines]").click({ timeout: 4000 }).catch(() => {}); await p.waitForTimeout(1200);
    const full = await topOf(p, "[data-staff-dashboard] .wu-card");
    ok(`${W} staff: tapping Machines puts the first full machine card in the viewport, under the header`, inView(full), JSON.stringify(full));
  } else {
    const full = await topOf(p, "[data-staff-dashboard] .wu-card");
    ok(`${W} staff: the first machine card is inside the first screen`, full && full.top < H, JSON.stringify(full));
    const ban = await p.evaluate(() => { const a = document.querySelector("[data-arrival-banner]"); const hd = [...document.querySelectorAll(".page-header")].find((h) => h.getBoundingClientRect().height > 0); if (!a || !hd) return { none: !a, nohead: !hd };
      const x = a.getBoundingClientRect(), y = hd.getBoundingClientRect(); return { banner: [Math.round(x.top), Math.round(x.bottom)], header: [Math.round(y.top), Math.round(y.bottom)], hit: x.top < y.bottom - 1 }; });
    ok(`${W} staff: the attention banner sits below the page header (never over its title or buttons)`, !ban.nohead && (ban.none || !ban.hit), JSON.stringify(ban));
  }
  ok(`${W} staff: no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  ok(`${W} staff: no page errors`, errs.length === 0, errs.join(" | "));
  await b.close();
}

// ── 3b: a toast never covers a dialog's title, ✕, signature pad or primary button ──
const probeToast = (p) => p.evaluate(() => {   // the App toast host (.toast-container) with one toast, as the app renders it
  const c = document.createElement("div"); c.className = "toast-container"; c.id = "e2e-probe-toast"; c.style.cssText = "position:fixed;z-index:9999";
  c.innerHTML = '<div style="height:60px;width:340px;max-width:100%;background:#111;color:#fff;border-radius:12px">Saved</div>'; document.body.appendChild(c);
});
const toastHits = (p) => p.evaluate(() => {
  const t = document.getElementById("e2e-probe-toast").firstElementChild.getBoundingClientRect();
  const d = [...document.querySelectorAll("[aria-modal='true'], .modal-backdrop")].filter((e) => e.getBoundingClientRect().width > 0).pop();
  if (!d) return { err: "no dialog" };
  const key = [];
  const add = (e, what) => { if (!e) return; const r = e.getBoundingClientRect(); if (r.width > 0 && r.bottom > 0 && r.top < innerHeight) key.push({ what, r }); };
  const lb = d.matches("[aria-labelledby]") ? d : d.querySelector("[aria-labelledby]");
  add(lb && document.getElementById(lb.getAttribute("aria-labelledby")), "title");
  d.querySelectorAll("h1, h2, h3").forEach((e) => add(e, "title"));
  [...d.querySelectorAll("button")].filter((x) => /^[✕×]$/.test(x.textContent.trim()) || /close/i.test(x.getAttribute("aria-label") || "")).forEach((e) => add(e, "close"));
  d.querySelectorAll("canvas, [data-accept-signature]").forEach((e) => add(e, "signature"));
  const btns = [...d.querySelectorAll("button")].filter((x) => { const r = x.getBoundingClientRect(); return r.height > 0 && r.top < innerHeight; });
  add(btns[btns.length - 1], "primary");
  const hit = key.filter(({ r }) => r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top).map((k) => k.what);
  return { toast: [Math.round(t.top), Math.round(t.bottom)], keys: key.length, hit };
});
for (const [W, H] of [[390, 844], [1366, 768]]) {
  const { b, p, errs } = await launch(seed, { width: W, height: H });
  await login(p, "mech", "mech123"); await gotoMT(p);
  await p.locator("[data-arrival-banner] .arrival-banner-close").click().catch(() => {});
  for (const [name, sel] of [["Accept", "[data-staff-accept]"], ["Hold", "[data-staff-hold]"], ["Finish", "[data-staff-finish]"]]) {
    const btn = p.locator(sel).first(); await btn.scrollIntoViewIfNeeded(); await btn.click(); await settle(p, 800);
    await probeToast(p); await p.waitForTimeout(300);
    const h = await toastHits(p);
    ok(`${W} ${name} dialog + toast: the toast covers no title, close ✕, signature pad or primary button`, !h.err && h.keys >= 2 && h.hit.length === 0, JSON.stringify(h));
    await p.evaluate(() => document.getElementById("e2e-probe-toast")?.remove());
    await p.keyboard.press("Escape"); await settle(p, 600);
  }
  // a TOP-aligned dialog (as .modal-backdrop is on a phone): the review finding
  await p.evaluate(() => {
    // (not .modal-backdrop: on a phone that class turns the panel into a bottom sheet; a TOP-aligned dialog is the case under test)
    const d = document.createElement("div"); d.id = "e2e-top-dialog";
    d.style.cssText = "position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.3)";
    d.innerHTML = '<div role="dialog" aria-modal="true" aria-labelledby="e2e-top-title" style="position:absolute;top:12px;left:12px;right:12px;margin:0 auto;max-width:560px;background:#fff;border-radius:16px;padding:16px">'
      + '<div style="display:flex;justify-content:space-between;align-items:center"><h2 id="e2e-top-title" style="font-size:18px;margin:0">Top dialog</h2><button aria-label="Close" style="width:44px;height:44px">✕</button></div>'
      + '<label style="display:block;margin-top:12px">Reason<input style="display:block;width:100%;height:44px"></label>'
      + '<div style="height:240px"></div><button style="height:48px;width:100%">Save</button></div>';
    document.body.appendChild(d);
  });
  await p.waitForTimeout(200); await probeToast(p); await p.waitForTimeout(300);
  const ht = await toastHits(p);
  ok(`${W} top-aligned dialog + toast: the toast covers no title, close ✕ or primary button`, !ht.err && ht.hit.length === 0, JSON.stringify(ht));
  await p.evaluate(() => { document.getElementById("e2e-top-dialog")?.remove(); document.getElementById("e2e-probe-toast")?.remove(); });
  await p.waitForTimeout(200);
  const lane = await p.evaluate(() => parseFloat(document.querySelector("#toast-lane").sheet.cssRules[0].style.getPropertyValue("--toast-lane-top")));   // 2026-12-23 (MT audit M10): the lane hosts' rule, not <html>
  const hb = await p.evaluate(() => { const h = [...document.querySelectorAll(".page-header")].map((x) => x.getBoundingClientRect()).find((r) => r.height > 0); return h ? h.bottom : 0; });
  ok(`${W} dialog closed without a tap: the lane goes back below the page header`, lane >= Math.min(hb, H * 0.4), `${lane} vs header ${hb}`);
  ok(`${W} dialogs: no page errors`, errs.length === 0, errs.join(" | "));
  await b.close();
}
await done({ close: async () => {} });
