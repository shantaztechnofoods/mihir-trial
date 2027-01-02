// 2026-12-11 — owner approved item 10 (11:47 IST; Machine Tracker is LOCKED), audit 01-phone:
//   #1 Report Issue boxes clear the keyboard and the Cancel / Send row; #3 Reports sheet pickers too;
//   #5 no tracker text under 12px; #7 Departments Called ✕ and report ✕ are 44 × 44;
//   #9 "Completed jobs" disclosure is 44px tall; #11 the ON HOLD sheet has a 44 × 44 ✕ in its header.
// Checked at 360, 390 and 430 px. Real Machine Tracker screen, localStorage-mode build. LOCAL TEST DATA ONLY.
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, login, makeOk, settle, track, revealInMore } from "./lib/helpers.mjs";

const seed = () => {
  const ago = (m) => new Date(Date.now() - m * 60e3).toISOString();
  const pwd = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  for (const k of ["mt-rack", "mt-deck", "dash-overview", "dash-stock", "dash-approvals", "dash-blocking", "dash-active", "dash-movements"]) localStorage.setItem("erp_admin_fold:" + k, "1");   // 2027-01-02 (owner 11:41): this suite checks what is INSIDE the admin phone folds, so they start open (a remembered Show); tests/e2e/admin-phone.mjs guards the folded default
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pwd("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "N-1", qty: 4 }] } }));
  const base = { bomKey: "M-10", bomLabel: "Kneading Machine 10kg", status: "active", createdDate: "28 Oct 2026" };
  localStorage.setItem("erp_machines", JSON.stringify([
    { ...base, id: 1, serialNo: "SN-301", stage: "Mechanical", currentDepartment: "Mechanical", departmentEnteredAt: ago(60), history: [] },
    { ...base, id: 2, serialNo: "SN-302", stage: "Electrical", currentDepartment: "Electrical", departmentEnteredAt: ago(200), history: [] },
    { ...base, id: 3, serialNo: "SN-303", stage: "Trial", currentDepartment: "Trial", departmentEnteredAt: ago(30), history: [{ kind: "hold", at: ago(20), note: "Put ON HOLD — waiting for motor" }],
      holdActive: true, holdReason: "Waiting for motor", holdBy: "super_admin_001", holdAt: ago(20) },
  ]));
  localStorage.setItem("erp_handovers", "[]");
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    { id: 61, machineId: 1, description: "Gearbox", itemCode: "GBX", itemName: "Gearbox", qty: 2, assignedDepartment: "Mechanical", raisedInDepartment: "Stores", kind: "owed", status: "open", raisedAt: ago(90), receivedQty: 0, receipts: [] },
  ]));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "GBX", name: "Gearbox", unit: "Nos", stock: 10, min: 1, status: "safe", trend: [10, 10, 10, 10, 10], history: [], isCritical: false }] }));
  for (const k of ["erp_checklist_templates", "erp_checklist_responses", "erp_dept_ratings", "erp_attachments", "erp_outward", "erp_pending"]) localStorage.setItem(k, "[]");
};

const { ok, done } = makeOk();
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
const errs = [];
async function page(viewport, mobile) {
  const ctx = await b.newContext({ viewport, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(seed); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").waitFor({ timeout: 15000 });
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  await login(p, "admin", "admin123");
  await p.evaluate(() => { const x = [...document.querySelectorAll("button, a")].find((e) => /^Machine Tracker/.test((e.textContent || "").trim())); if (x) x.click(); });
  await p.locator(".mt-premium").first().waitFor({ timeout: 15000 });
  await settle(p, 1500);
  return p;
}

// Every visible element in `scope` with its own text, with its computed size. Print
// previews (A4 report / certificate) keep their print scale and are skipped.
const smallText = (p, scope) => p.evaluate((scope) => {
  const SKIP = ".mt-report-sheet, .mr-paper, .mr-doc, .r4-doc, .tc-sheet, svg, canvas, #erp-build-badge";
  const out = { meta: [], body: [], n: 0 };
  for (const root of document.querySelectorAll(scope)) {
    for (const el of root.querySelectorAll("*")) {
      if (el.closest(SKIP)) continue;
      const own = [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
      const field = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !/^(checkbox|radio|range|hidden)$/i.test(el.type || "");
      if (!own && !field) continue;
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      if (r.width < 1 || r.height < 1 || cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) continue;
      if (el.closest("[aria-hidden='true']")) continue;
      out.n += 1;
      const fs = parseFloat(cs.fontSize);
      const label = `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 3).join(".") : ""} ${fs}px "${(el.textContent || el.value || "").trim().slice(0, 30)}"`;
      if (fs < 11.95) out.meta.push(label);
      const body = /^(P|LI|LABEL|TEXTAREA|INPUT|SELECT)$/.test(el.tagName);
      if (body && fs < 12.95) out.body.push(label);
    }
  }
  return out;
}, scope);


// Size + "a tap at its centre lands on it".
const tapBox = (loc) => loc.evaluate((x) => { x.scrollIntoView({ block: "nearest" }); const r = x.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { w: Math.round(r.width), h: Math.round(r.height), hit: !!e && (e === x || x.contains(e)) }; });
// Focus a box, shrink the page like the soft keyboard (interactive-widget=resizes-content), measure.
async function kbCheck(p, w, h, loc, panelSel) {
  const kb = Math.round(h * 0.42);
  await p.setViewportSize({ width: w, height: h }); await settle(p, 300);
  await loc.focus(); await p.waitForTimeout(80);
  await p.setViewportSize({ width: w, height: h - kb }); await p.waitForTimeout(800);
  const r = await loc.evaluate((x) => { const b = x.getBoundingClientRect(); const vv = window.visualViewport; return { top: b.top, bottom: b.bottom, vh: vv ? vv.offsetTop + vv.height : innerHeight, focused: document.activeElement === x }; });
  const sticky = await p.evaluate((sel) => { const panel = document.querySelector(sel); const last = panel && panel.lastElementChild; return last && getComputedStyle(last).position === "sticky" ? last.getBoundingClientRect().top : Infinity; }, panelSel);
  const visBottom = Math.min(r.vh, sticky);
  await p.setViewportSize({ width: w, height: h }); await settle(p, 300);
  return { pass: r.focused && r.top >= 0 && Math.min(r.bottom, r.top + 40) <= visBottom + 1, note: JSON.stringify({ top: Math.round(r.top), bottom: Math.round(r.bottom), visBottom: Math.round(visBottom) }) };
}
const tiny = (p) => p.evaluate(() => {
  const SKIP = ".mt-report-sheet, .mr-paper, .mr-doc, .r4-doc, .tc-sheet, svg, canvas, #erp-build-badge, [aria-hidden='true']";
  const bad = [];
  for (const el of document.querySelectorAll(".mt-premium *")) {
    if (el.closest(SKIP) || ![...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) continue;
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    if (r.width < 1 || r.height < 1 || cs.visibility === "hidden") continue;
    if (parseFloat(cs.fontSize) < 11.95) bad.push(`${el.tagName.toLowerCase()} ${cs.fontSize} "${el.textContent.trim().slice(0, 24)}"`);
  }
  return bad;
});

for (const [w, h] of [[360, 780], [390, 844], [430, 932]]) {
  const p = await page({ width: w, height: h }, true);
  // #5
  const t = await tiny(p);
  ok(`#5 ${w}: no tracker text under 12px`, t.length === 0, t.slice(0, 10).join(" | "));
  ok(`${w}: no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

  // #1 Report Issue
  const rep = await revealInMore(p, p.locator("button", { hasText: /^Report Issue$/ }).first());
  await rep.scrollIntoViewIfNeeded(); await rep.click(); await settle(p, 700);
  for (const [sel, label] of [["#raise-dept", "department box"], ["#raise-desc", "issue text"]]) {
    const r = await kbCheck(p, w, h, p.locator(`.modal-backdrop ${sel}`).first(), ".modal-backdrop > div");
    ok(`#1 ${w}: Report Issue ${label} clears the keyboard and the Cancel / Send row`, r.pass, r.note);
  }
  await p.keyboard.press("Escape"); await settle(p, 400);
  if (await p.locator("#raise-dept").count()) { await p.locator(".modal-backdrop [data-modal-close]").first().click(); await settle(p, 400); }

  // #3 Reports sheet
  await p.locator("[data-reports-menu]").first().click(); await settle(p, 700);
  const n = await p.locator("[data-reports-chooser] select.rpt-menu-select").count();
  for (let i = 0; i < n; i++) {
    const r = await kbCheck(p, w, h, p.locator("[data-reports-chooser] select.rpt-menu-select").nth(i), "[data-reports-chooser] > div");
    ok(`#3 ${w}: Reports machine picker ${i + 1} clears the keyboard and the action row`, r.pass, r.note);
  }
  // #7 report ✕
  await p.locator('[data-report-open="customer"]').click(); await settle(p, 900);
  const rx = await tapBox(p.locator('[data-report-viewer="customer"] button[aria-label="Close report"]'));
  ok(`#7 ${w}: report ✕ is at least 44 × 44 and tappable`, rx.w >= 44 && rx.h >= 44 && rx.hit, JSON.stringify(rx));
  await p.locator('[data-report-viewer="customer"] button[aria-label="Close report"]').click(); await settle(p, 400);

  // #7 Departments Called ✕
  const bell = p.locator('button[aria-label^="Departments called:"]').first();
  if (await bell.count()) {
    await bell.click(); await settle(p, 600);
    const cx = await tapBox(p.locator("[data-called-close]"));
    ok(`#7 ${w}: Departments Called ✕ is at least 44 × 44 and tappable`, cx.w >= 44 && cx.h >= 44 && cx.hit, JSON.stringify(cx));
    await p.locator("[data-called-close]").click(); await settle(p, 400);
    ok(`#7 ${w}: the ✕ closes Departments Called`, await p.locator("[data-called-close]").count() === 0);
  } else ok(`#7 ${w}: Departments Called bell present for admin`, false);

  // #9 Completed jobs disclosure
  await p.locator('[data-summary-card="jobs"]').first().click().catch(() => {}); await settle(p, 700);
  const sum = p.locator("[data-jobs-board] > details > summary").first();
  if (await sum.count()) {
    const sb = await tapBox(sum);
    ok(`#9 ${w}: "Completed jobs" is at least 44px tall and tappable`, sb.h >= 44 && sb.hit, JSON.stringify(sb));
  } else ok(`#9 ${w}: Pending Jobs board shows its Completed jobs disclosure`, false);
  // 2026-12-23 (owner 18:22, MT audit fix 1): tapping the box you are on KEEPS its list; Active Builds goes back to the cards.
  // The Pending Jobs tab lists no machine cards, so the card ON HOLD button is not there.
  await p.locator('[data-summary-card="jobs"]').first().click(); await settle(p, 700);
  ok(`${w}: tapping Pending Jobs again keeps the Pending Jobs list`, await p.locator("[data-jobs-board]").count() > 0);
  await p.locator('[data-summary-card="active"]').first().click(); await settle(p, 700);
  ok(`${w}: tapping Active Builds returns to the machine cards`, await p.locator("[data-jobs-board]").count() === 0);

  // #11 ON HOLD sheet ✕
  const holdBtn = await revealInMore(p, p.locator('[data-card-hold="1"]').first());
  await holdBtn.scrollIntoViewIfNeeded().catch(() => {}); await holdBtn.click(); await settle(p, 700);
  const hx = p.locator("[data-hold-modal] [data-modal-close]");
  ok(`#11 ${w}: ON HOLD sheet has a ✕ in its header`, await hx.count() === 1);
  if (await hx.count()) {
    const hb = await tapBox(hx);
    ok(`#11 ${w}: the ✕ is at least 44 × 44 and tappable`, hb.w >= 44 && hb.h >= 44 && hb.hit, JSON.stringify(hb));
    await hx.click(); await settle(p, 500);
    ok(`#11 ${w}: the ✕ closes the sheet; the machine is NOT put on hold`, await p.locator("[data-hold-modal]").count() === 0
      && !(await p.evaluate(() => JSON.parse(localStorage.getItem("erp_machines") || "[]").find((m) => m.id === 1)?.holdActive)));
  }
  await p.screenshot({ path: `${process.env.SHOT_DIR || "/tmp"}/mt-phone-taps-${w}.png` });
  await p.context().close();
}

ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
