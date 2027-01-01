// tests/e2e/scroll-no-blank.mjs — a fast scroll never shows a half-blank page (LOCAL TEST DATA ONLY,
// localStorage-mode build). Owner 2027-01-01 12:16 (Live, phone and desktop): "स्क्रोलिंग में दिक्कत आती है यार,
// ज़्यादा स्क्रॉल कर दिया तो आधा पेज ही पूरा स्क्रॉल हो जाता है, मतलब आधा ब्लैंक हो जाता है".
// Root cause: installScrollReveal (src/utils/worldMotion.js) hid every card below the fold (opacity 0) and showed
// it only after the IntersectionObserver report + a rAF + a stagger (≤320 ms) + a 360 ms fade, so a fling landed
// on a screen of invisible cards.
// NEVER-AGAIN guard: at 390 (phone, touch) and 1366 (laptop), Dashboard, Item Master, Pending Stock and Machine
// Tracker (admin + department staff) are flung with big wheel jumps; after every jump, in the very next frame:
//   * no card inside the screen is drawn at opacity < 0.6 (DOM check, cards = the reveal set + MT / Item rows);
//   * a screenshot has no empty band (rows with no text / border edge) taller than 40 % of the scroll area;
//   * owner 12:47 (samir, Department Staff, desktop + phone): after the last section ("Work to complete … Nothing
//     open here.") the page kept scrolling into a huge EMPTY area. At the end of every page the gap between the
//     last drawn content and the bottom of the scroll area is ≤ 35 % of it (staff AND admin, long AND short pages);
//   * the DOCUMENT never scrolls (second root cause: an absolute .sr-only count deep in the page's scroll box made
//     the document thousands of px tall, so scrolling past the page end moved the whole app off the screen).
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, settle, track } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const MAX_BAND = Number(process.env.SCROLL_BLANK_MAX || 0.4);
const seed = `(() => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
    { id: "u_samir", username: "samir", password: pw("samir123"), fullName: "Samir (Mechanical)", role: "dept_staff", status: "active", departments: ["Mechanical"] },
    { id: "u_elec", username: "elec", password: pw("elec123"), fullName: "Vijay (Electrical)", role: "dept_staff", status: "active", departments: ["Electrical"] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "IT-1", qty: 4 }] } }));
  const ms = [];
  for (let i = 0; i < 40; i++) ms.push({ id: 100 + i, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-" + (100 + i), stage: "Mechanical", status: "active",
    currentDepartment: "Mechanical", departmentEnteredAt: h(2 + i), createdDate: "28 Oct 2026", history: [] });
  localStorage.setItem("erp_machines", JSON.stringify(ms));
  localStorage.setItem("erp_handovers", "[]");
  const items = [];
  for (let i = 0; i < 80; i++) items.push({ id: 10 + i, code: "IT-" + i, name: "Item number " + i, unit: "Nos", stock: i % 7, min: 3, status: i % 7 < 3 ? "critical" : "safe", trend: [1, 2, 3, 4, 5], history: [], isCritical: false });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: items }));
  const pend = [];
  for (let i = 0; i < 40; i++) pend.push({ id: 500 + i, issueId: "ISS-" + (i % 8), bomKey: "M-10", bomLabel: "Kneading Machine 10kg", code: "IT-" + i, name: "Item number " + i,
    category: "Mechanical", unit: "Nos", pendingQty: 5 + i, issueQty: 10 + i, serialNo: "SN-" + (100 + (i % 8)), date: "2026-12-" + String(1 + (i % 28)).padStart(2, "0") });
  localStorage.setItem("erp_pending", JSON.stringify(pend));
  localStorage.setItem("erp_checklist_responses", "[]"); localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]");
})()`;

// Longest run of "empty" rows in the scroll area of a PNG: a row is empty when no two neighbouring pixels differ
// by more than 48 in luminance (text, borders and buttons always make such an edge; the soft background does not).
const emptyBand = (p, png, top, bottom) => p.evaluate(async ([b64, top, bottom]) => {
  const img = await createImageBitmap(await (await fetch("data:image/png;base64," + b64)).blob());
  const c = new OffscreenCanvas(img.width, img.height); const g = c.getContext("2d"); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, img.width, img.height).data; const W = img.width;
  let run = 0, best = 0;
  for (let y = Math.max(0, top); y < Math.min(img.height, bottom); y++) {
    let edge = false, prev = -1;
    for (let x = 0; x < W; x += 1) { const i = (y * W + x) * 4; const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; if (prev >= 0 && Math.abs(l - prev) > 48) { edge = true; break; } prev = l; }
    run = edge ? 0 : run + 1; if (run > best) best = run;
  }
  return best / Math.max(1, bottom - top);
}, [png.toString("base64"), top, bottom]);

// Cards inside the screen drawn (nearly) invisible right now.
const hiddenCards = (p) => p.evaluate(() => {
  const H = innerHeight; const bad = [];
  document.querySelectorAll(".section-card, .kpi-tile, .hero-tile, .wu-card, .wu-tile, .rack-crate, .wu-sent, .mt-list-card, tr.wu-imrow, .wu-reveal").forEach((e) => {
    const r = e.getBoundingClientRect(); if (r.height < 8 || r.bottom < 60 || r.top > H - 60) return;
    let o = 1; for (let n = e; n && n.nodeType === 1; n = n.parentElement) o *= parseFloat(getComputedStyle(n).opacity);
    if (o < 0.6) bad.push(String(e.className).slice(0, 40) + " @" + Math.round(r.top) + " o=" + o.toFixed(2));
  });
  return bad;
});
const nextFrame = (p) => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

async function run(vpName, user, page, short = false) {
  const phone = vpName === "390";
  const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
  const ctx = await b.newContext({ viewport: { width: 1200, height: 1000 }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(seed); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").fill(user); await p.locator("#login-password").click(); await p.locator("#login-password").fill(user + "123");
  await p.getByRole("button", { name: "Sign In" }).click();
  await p.locator("#login-username").waitFor({ state: "detached", timeout: 15000 }).catch(() => {}); await settle(p, 1500);
  if (page !== "Dashboard") {
    const nav = p.locator("button, a").filter({ hasText: new RegExp("^" + page) });
    if (await nav.count()) await nav.first().click();
    await settle(p, 2000);
  }
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  await p.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1366, height: 900 });
  await settle(p, 1200);
  // the page's scroll area (the tallest scrolling box, else the document)
  const area = await p.evaluate(() => {
    const s = [...document.querySelectorAll("main, div, section")].filter((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 200)
      .sort((a, b) => b.clientHeight - a.clientHeight)[0];
    const r = s ? s.getBoundingClientRect() : { top: 0, bottom: innerHeight };
    const root = s || document.scrollingElement;
    return { top: Math.max(0, Math.round(r.top)), bottom: Math.min(innerHeight, Math.round(r.bottom)), sh: root.scrollHeight, ch: root.clientHeight };
  });
  // sticky header / phone tab bar stay out of the measured band
  const top = area.top + (phone ? 96 : 80), bottom = area.bottom - (phone ? 90 : 20);
  const tag = `${vpName} ${user} ${page}`;
  if (!short) ok(`${tag}: page is long enough to fling (${area.sh}px)`, area.sh > area.ch + 600, `sh=${area.sh} ch=${area.ch}`);
  await p.mouse.move(phone ? 195 : 800, phone ? 450 : 500);
  let worstBand = 0; const hidden = [], docMoved = [];
  for (let k = 0; k < 7; k++) {   // the last jumps push past the end of the page
    await p.mouse.wheel(0, k % 2 ? 2600 : 1800);
    await nextFrame(p);
    const h = await hiddenCards(p); if (h.length) hidden.push(`jump ${k}: ${h.slice(0, 3).join(" | ")}`);
    const doc = await p.evaluate(() => document.scrollingElement.scrollTop);
    if (doc > 0) docMoved.push(`jump ${k}: document scrolled ${doc}px`);
    const png = await p.screenshot();
    const band = await emptyBand(p, png, top, bottom);
    if (band > worstBand) worstBand = band;
    if (band > MAX_BAND && process.env.SCROLL_SHOTS) await p.screenshot({ path: `/tmp/scroll-blank-${vpName}-${user}-${page.replace(/\W/g, "")}-${k}.png` });
  }
  // End of the page: nothing but empty space may not fill the bottom of the screen.
  await p.evaluate(() => new Promise((r) => setTimeout(r, 500)));
  const end = await p.evaluate(() => {
    const s = [...document.querySelectorAll("main, div, section")].filter((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.clientHeight > innerHeight * 0.5)
      .sort((a, b) => b.clientHeight - a.clientHeight)[0] || document.scrollingElement;
    s.scrollTop = s.scrollHeight; document.scrollingElement.scrollTop = document.scrollingElement.scrollHeight;
    const box = s === document.scrollingElement ? { top: 0, bottom: innerHeight } : s.getBoundingClientRect();
    let last = box.top, lastTxt = "";
    const w = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!n.textContent.trim()) continue; const el = n.parentElement; if (!el || el.closest(".sr-only, [aria-hidden=true]")) continue;
      const cs = getComputedStyle(el); if (cs.visibility === "hidden" || cs.display === "none" || cs.position === "fixed") continue;
      const rg = document.createRange(); rg.selectNodeContents(n); const r = rg.getBoundingClientRect();
      if (r.height > 0 && r.width > 0 && r.bottom <= box.bottom + 2 && r.bottom > last) { last = r.bottom; lastTxt = n.textContent.trim().slice(0, 40); }
    }
    const tabbar = document.querySelector(".mobile-tabbar"); const tb = tabbar && getComputedStyle(tabbar).display !== "none" ? tabbar.getBoundingClientRect().height : 0;
    const visBottom = Math.min(box.bottom, innerHeight - tb);
    return { gap: Math.max(0, visBottom - last) / Math.max(1, visBottom - box.top), lastTxt, doc: document.scrollingElement.scrollTop };
  });
  ok(`${tag}: no empty area after the last content at the end of the page`, end.gap <= 0.35, `gap ${(end.gap * 100).toFixed(0)}% after "${end.lastTxt}"`);
  ok(`${tag}: the document cannot scroll past the page`, end.doc === 0, `document scrollTop ${end.doc}`);
  if (end.gap > 0.35 && process.env.SCROLL_SHOTS) await p.screenshot({ path: `/tmp/scroll-end-${vpName}-${user}-${page.replace(/\W/g, "")}.png` });
  ok(`${tag}: no card inside the screen is invisible right after a fast scroll`, hidden.length === 0, hidden.join(" ; ").slice(0, 400));
  ok(`${tag}: no empty band > ${MAX_BAND * 100}% of the screen mid-fling`, worstBand <= MAX_BAND, `worst ${(worstBand * 100).toFixed(0)}%`);
  ok(`${tag}: the whole app never scrolls off the screen (document scrollTop stays 0)`, docMoved.length === 0, docMoved.join(" ; "));
  ok(`${tag}: no page error`, errs.length === 0, errs.join(" | "));
  await b.close();
}

for (const vp of ["390", "1366"]) {
  for (const [user, page, short] of [["admin", "Dashboard"], ["admin", "Item Master"], ["admin", "Pending Stock"], ["admin", "Machine Tracker"], ["mech", "Machine Tracker"],
    ["samir", "Machine Tracker"], ["elec", "Machine Tracker", true]]) {
    await run(vp, user, page, short);
  }
}
await done({ close: async () => {} });
