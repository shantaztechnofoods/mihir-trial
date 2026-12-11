// 2026-12-11 — owner approved item 10 (11:47 IST; Machine Tracker is LOCKED):
//   (1) MT speed: the report screens load on demand — opening a report still shows it (no stuck skeleton);
//   (2) on a 360 / 390 px phone no Machine Tracker text is under 12px (meta) and no sentence / form label under 13px (body);
//   (3) Reports keyboard: the machine pickers in the Reports sheet come up above the keyboard and the sheet's action row.
// Real Machine Tracker screen, localStorage-mode build. LOCAL TEST DATA ONLY.
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, login, makeOk, settle, track } from "./lib/helpers.mjs";

const seed = () => {
  const ago = (m) => new Date(Date.now() - m * 60e3).toISOString();
  const pwd = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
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
      const body = /^(P|LI|LABEL)$/.test(el.tagName);
      // typed text: 16px on a touch phone (shared/ui/touch.css) — never under 13px
      if ((body || field) && fs < 12.95) out.body.push(label);
    }
  }
  return out;
}, scope);

// ── desktop 1440: the report screens still open (loaded on demand) ───────────
{
  const p = await page({ width: 1440, height: 900 }, false);
  await p.locator("[data-reports-menu]").first().click(); await settle(p, 600);
  await p.locator('[data-report-open="customer"]').click();
  await p.locator('[data-report-viewer="customer"]').waitFor({ timeout: 10000 });
  await p.locator('[data-report-viewer="customer"] [data-report-loading]').waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  const txt = (await p.locator('[data-report-viewer="customer"] .mt-report-sheet').innerText()).trim();
  ok("(1) Customer report opens with its content (loaded on demand, no stuck skeleton)", txt.length > 80 && await p.locator("[data-report-loading]").count() === 0, `${txt.length} chars`);
  await p.locator('[data-report-doc-back]').click(); await settle(p, 500);
  if (await p.locator('[data-report-open="company"]').count()) {
    await p.locator('[data-report-open="company"]').click();
    await p.locator('[data-report-viewer="company"] [data-report-loading]').waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
    const t2 = (await p.locator('[data-report-viewer="company"] .mt-report-sheet').innerText()).trim();
    ok("(1) Company full report opens with its content", t2.length > 80 && /Company full report/i.test(t2), `${t2.length} chars`);
  } else ok("(1) Company full report not offered to this role (Report Master)", true);
  await p.context().close();
}

// ── phones 390 and 360 ───────────────────────────────────────────────────────
for (const [w, h] of [[390, 844], [360, 780]]) {
  const p = await page({ width: w, height: h }, true);
  // (2) text floor on the tracker page
  const t = await smallText(p, ".mt-premium");
  ok(`(2) ${w}: no Machine Tracker text under 12px (${t.n} text items checked)`, t.n > 20 && t.meta.length === 0, t.meta.slice(0, 12).join(" | "));
  ok(`(2) ${w}: no sentence / form label / typed text under 13px`, t.body.length === 0, t.body.slice(0, 12).join(" | "));
  ok(`(2) ${w}: no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

  // (3) Reports sheet: both machine pickers come up above the keyboard and the action row
  await p.locator("[data-reports-menu]").first().click(); await settle(p, 700);
  ok(`(3) ${w}: Reports sheet is open`, await p.locator("[data-reports-chooser]").count() === 1);
  const ts = await smallText(p, "[data-reports-chooser]");
  ok(`(2) ${w}: Reports sheet text — none under 12px, sentences 13px+`, ts.meta.length === 0 && ts.body.length === 0, [...ts.meta, ...ts.body].slice(0, 8).join(" | "));
  const kb = Math.round(h * 0.42);
  const n = await p.locator("[data-reports-chooser] select.rpt-menu-select").count();
  ok(`(3) ${w}: the sheet has its machine pickers`, n >= 1, `${n}`);
  for (let i = 0; i < n; i++) {
    const el = p.locator("[data-reports-chooser] select.rpt-menu-select").nth(i);
    await p.setViewportSize({ width: w, height: h }); await settle(p, 300);
    await el.focus(); await p.waitForTimeout(80);
    await p.setViewportSize({ width: w, height: h - kb }); await p.waitForTimeout(800);
    const r = await el.evaluate((x) => { const b = x.getBoundingClientRect(); const vv = window.visualViewport; return { top: b.top, bottom: b.bottom, vh: vv ? vv.offsetTop + vv.height : innerHeight, focused: document.activeElement === x }; });
    const sticky = await p.evaluate(() => { const panel = document.querySelector("[data-reports-chooser] > div"); const last = panel && panel.lastElementChild; return last && getComputedStyle(last).position === "sticky" ? last.getBoundingClientRect().top : Infinity; });
    const visBottom = Math.min(r.vh, sticky);
    ok(`(3) ${w}: machine picker ${i + 1} is above the keyboard and the action row`, r.focused && r.top >= 0 && r.bottom <= visBottom + 1, JSON.stringify({ top: Math.round(r.top), bottom: Math.round(r.bottom), visBottom: Math.round(visBottom) }));
  }
  await p.setViewportSize({ width: w, height: h }); await settle(p, 300);
  await p.screenshot({ path: `${process.env.SHOT_DIR || "/tmp"}/mt-reports-keyboard-${w}.png` });
  // (1) on a phone too: a report opens from the sheet with its content
  await p.locator('[data-report-open="customer"]').click();
  await p.locator('[data-report-viewer="customer"] [data-report-loading]').waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  ok(`(1) ${w}: Customer report opens with its content`, (await p.locator('[data-report-viewer="customer"] .mt-report-sheet').innerText()).trim().length > 80);
  await p.context().close();
}

ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
