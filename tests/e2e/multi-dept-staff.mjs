// tests/e2e/multi-dept-staff.mjs — one Department worker, TWO departments (LOCAL TEST DATA ONLY, localStorage-mode build).
// Owner 2027-01-01 12:15: "विकी गामित 2 काम देखता है ... इलेक्ट्रिकल और ट्रायल दोनों का ... लेफ्ट वाला जो टॉगल ... इलेक्ट्रिकल पे क्लिक करेगा
// इलेक्ट्रिकल का दिखेगा, ट्रायल का क्लिक करेगा ट्रायल का दिखेगा ... वो खुद इलेक्ट्रिकल से ट्रायल के लिए ट्रांसफर करेगा ... फिर खुद एक्सेप्ट कर सकता है।
// प्रोसेस में कोई चेंज नहीं है". 12:18: an EXISTING user (Jayesh, Mechanical) gets Assembly added from User & Role → edit user;
// "वो मर्ज स्क्रीन पे काम नहीं करेगा ... सिलेक्ट करेगा ... कौन से डिपार्टमेंट में ये काम करना है ... प्रोसेस और लॉजिक चेंज नहीं होगा".
// At 1366 (sidebar) and 390 (the More drawer):
//   * Vicky (dept_staff, Electrical + Trial) sees a Department switch with Electrical and Trial; Electrical view shows the
//     Electrical machine only (never the Trial one — no merged screen); he sends it Electrical → Trial with the normal
//     Finish & Transfer; Trial shows "1" waiting; he switches to Trial and accepts it himself with the normal Accept.
//   * the pick survives a refresh (this tab); a one-department worker has no switch; touch targets >= 44 px, text >= 12 px.
//   * Admin edits Jayesh (Mechanical) → adds Assembly → saved; Jayesh then gets the switch (Assembly, Mechanical).
import { launch, login, makeOk, ls, settle } from "./lib/helpers.mjs";

const SHOTS = process.env.SHOTS || "/tmp";
const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_vicky", username: "vicky", password: pw("vicky123"), fullName: "Vicky Gamit", role: "dept_staff", status: "active", departments: ["Electrical", "Trial"] },
    { id: "u_elec", username: "elec", password: pw("elec123"), fullName: "Ravi (Electrical)", role: "dept_staff", status: "active", departments: ["Electrical"] },
    { id: "u_jayesh", username: "jayesh", password: pw("jayesh123"), fullName: "Jayesh", role: "dept_staff", status: "active", departments: ["Mechanical"] },
  ]));
  localStorage.removeItem("erp_roles");
  const dur = { Assembly: { minutes: 480 }, Mechanical: { minutes: 480 }, Electrical: { minutes: 480 }, Trial: { minutes: 240 } };
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, deptDurations: dur, items: [] } }));
  const at = new Date(Date.now() - 2 * 3600e3).toISOString();
  const m = (id, sn, dept) => ({ id, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: sn, stage: dept, status: "active", currentDepartment: dept, departmentEnteredAt: at, createdDate: "30 Dec 2026", history: [] });
  localStorage.setItem("erp_machines", JSON.stringify([m(1, "SN-ELEC-1", "Electrical"), m(2, "SN-TRIAL-2", "Trial"), m(3, "SN-MECH-3", "Mechanical"), m(4, "SN-ASM-4", "Assembly")]));
  for (const k of ["erp_handovers", "erp_pending_handover_items", "erp_checklist_templates", "erp_outward", "erp_pending", "erp_dept_ratings", "erp_attachments"]) localStorage.setItem(k, "[]");
  for (const u of ["super_admin_001", "u_vicky", "u_elec", "u_jayesh"]) localStorage.setItem("erp_ready_seen_" + u, String(Date.now() + 3600e3));
};

const { ok, done } = makeOk();
let lastB = null;
const hideBanner = (p) => p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
const logout = async (p) => { await p.evaluate(() => { localStorage.removeItem("erp_session"); sessionStorage.clear(); }); await p.reload({ waitUntil: "networkidle" }); await settle(p, 600); await hideBanner(p); };
// The department on screen = the checked entry of the switch (in the DOM on phone too, inside the closed drawer).
const shownDept = (p) => p.locator("[data-work-dept-switch] [role=radio][aria-checked=true]").first().getAttribute("data-work-dept", { timeout: 5000 }).catch(() => null);
const cardShown = async (p, sn) => (await p.locator("main").getByText(sn, { exact: false }).filter({ visible: true }).count()) > 0;
// Phone: the left menu opens from the page's menu button (staff) or the bottom bar's More (office logins).
const menuBtn = (p) => p.locator('[data-nav-more], button[aria-label="Open navigation"]').filter({ visible: true }).first();
const gotoMT = async (p) => {
  if (await p.locator("main[data-page=machines]").count()) return;
  await p.locator("aside button.sb-item").filter({ hasText: /^\s*Machine Tracker/ }).first().evaluate((el) => el.click()).catch(() => {});
  await settle(p, 1200);
};
const sign = async (p) => {
  const c = p.locator("[data-accept-signature] canvas").last(); await c.scrollIntoViewIfNeeded(); const bb = await c.boundingBox();
  await p.mouse.move(bb.x + 20, bb.y + bb.height * 0.7); await p.mouse.down();
  for (let i = 1; i <= 12; i++) await p.mouse.move(bb.x + 20 + i * (bb.width - 40) / 12, bb.y + bb.height * (i % 2 ? 0.3 : 0.7));
  await p.mouse.up();
  await p.getByRole("button", { name: "Save Signature" }).last().click(); await settle(p, 300);
};

for (const [w, h] of [[1366, 900], [390, 844]]) {
  const tag = String(w), phone = w < 768;
  const { b, p, errs } = await launch(seed, { width: 1200, height: 1000 });
  if (lastB) await lastB.close(); lastB = b;
  // A staff login is made at laptop size, then the screen size is set (tests/e2e/lib/helpers.mjs note).
  await login(p, "vicky", "vicky123");
  await p.setViewportSize({ width: w, height: h }); await settle(p, 800);
  await gotoMT(p);
  const openMenu = async () => { if (phone) { await menuBtn(p).click(); await settle(p, 500); } };
  const closeMenu = async () => { if (phone && await p.locator("aside[data-phone-drawer=open]").count()) { await p.keyboard.press("Escape"); await p.locator(".nav-backdrop").click({ force: true }).catch(() => {}); await settle(p, 400); } };
  const pick = async (d) => { await openMenu(); await p.locator(`[data-work-dept-switch] [data-work-dept="${d}"]`).click(); await settle(p, 1200); await closeMenu(); await gotoMT(p); };

  // ── Department switch in the left menu ──
  await openMenu();
  const sw = p.locator("[data-work-dept-switch]");
  ok(`${tag}: left menu shows the Department switch`, await sw.count() === 1 && await sw.isVisible());
  const names = await sw.locator("[role=radio]").evaluateAll((els) => els.map((e) => e.getAttribute("data-work-dept")));
  ok(`${tag}: one entry per department — Electrical, Trial`, names.join(",") === "Electrical,Trial", names.join(","));
  ok(`${tag}: Electrical is picked first`, await sw.locator("[data-work-dept=Electrical]").getAttribute("aria-checked") === "true");
  const boxes = await sw.locator("[role=radio]").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.height, parseFloat(getComputedStyle(e).fontSize)]; }));
  ok(`${tag}: switch buttons >= 44 px tall, text >= 12 px`, boxes.every(([hh, f]) => hh >= 43.5 && f >= 12), JSON.stringify(boxes));
  await p.screenshot({ path: `${SHOTS}/multi-dept-${tag}-1-switch.png` });
  await closeMenu();

  // ── Electrical view: Electrical only, never merged ──
  ok(`${tag}: page shows Electrical work`, await shownDept(p) === "Electrical", String(await shownDept(p)));
  ok(`${tag}: Electrical machine SN-ELEC-1 is shown`, await cardShown(p, "SN-ELEC-1"));
  ok(`${tag}: Trial machine SN-TRIAL-2 is NOT shown in Electrical (no merged screen)`, !(await cardShown(p, "SN-TRIAL-2")));
  ok(`${tag}: Mechanical machine never shown`, !(await cardShown(p, "SN-MECH-3")));

  // ── Electrical → Trial: normal Finish & Transfer ──
  const fin = p.locator('[data-staff-finish="1"]').first();
  ok(`${tag}: Finish & Transfer is there for the Electrical machine`, await fin.count() === 1);
  await fin.scrollIntoViewIfNeeded(); await fin.click(); await settle(p, 800);
  await p.locator("button", { hasText: /^Finish & Transfer → Trial/ }).click(); await settle(p, 1400);
  const hos = (await ls(p, "erp_handovers")) || [];
  const ho = hos.find((x) => x.machineId === 1 && x.status === "pending");
  ok(`${tag}: hand-over Electrical → Trial created (pending)`, ho && ho.fromDepartment === "Electrical" && ho.toDepartment === "Trial", JSON.stringify(ho && [ho.fromDepartment, ho.toDepartment, ho.status]));
  await p.keyboard.press("Escape").catch(() => {}); await settle(p, 400);

  await openMenu();
  ok(`${tag}: Trial entry shows 1 waiting to accept`, /to accept/.test(await sw.locator("[data-work-dept=Trial]").getAttribute("aria-label") || "") && (await sw.locator("[data-work-dept=Trial] .sb-workdept-count").innerText().catch(() => "")) === "1");
  await closeMenu();

  // ── Switch to Trial, accept there himself ──
  await pick("Trial");
  ok(`${tag}: after the switch the page shows Trial work`, await shownDept(p) === "Trial", String(await shownDept(p)));
  ok(`${tag}: Trial machine SN-TRIAL-2 is shown`, await cardShown(p, "SN-TRIAL-2"));
  const acc = p.locator(`[data-staff-accept="${ho && ho.id}"]`).first();
  ok(`${tag}: Accept is there for the machine coming from Electrical`, await acc.count() === 1);
  await p.screenshot({ path: `${SHOTS}/multi-dept-${tag}-2-trial-accept.png` });
  if (await acc.count()) {
    await acc.scrollIntoViewIfNeeded(); await acc.click(); await settle(p, 800);
    const main = p.locator("[data-accept-main]");
    if (await main.count() && !(await main.inputValue())) await main.selectOption({ index: 1 }).catch(() => {});
    await sign(p);
    await p.locator("[data-accept-confirm]").click(); await settle(p, 1400);
  }
  const m1 = ((await ls(p, "erp_machines")) || []).find((x) => x.id === 1);
  const ho2 = ((await ls(p, "erp_handovers")) || []).find((x) => ho && x.id === ho.id);
  ok(`${tag}: accepted into Trial by Vicky (same Accept as every worker)`, ho2 && ho2.status === "accepted" && m1.currentDepartment === "Trial" && !m1.pendingHandoverId, JSON.stringify({ st: ho2 && ho2.status, cd: m1 && m1.currentDepartment }));
  ok(`${tag}: his login still holds both departments`, ((await ls(p, "erp_users")) || []).find((u) => u.id === "u_vicky").departments.join() === "Electrical,Trial");

  // ── The pick is kept for this tab ──
  await p.reload({ waitUntil: "networkidle" }); await settle(p, 1000); await hideBanner(p); await gotoMT(p);
  ok(`${tag}: after refresh he is still on Trial`, await shownDept(p) === "Trial", String(await shownDept(p)));
  if (phone) ok(`${tag}: no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

  // ── One-department worker: no switch, unchanged ──
  await logout(p); await p.setViewportSize({ width: 1200, height: 1000 }); await login(p, "elec", "elec123");
  await p.setViewportSize({ width: w, height: h }); await settle(p, 600);
  await openMenu();
  ok(`${tag}: one-department worker has no Department switch`, await p.locator("[data-work-dept-switch]").count() === 0);
  await closeMenu();
  ok(`${tag}: no page errors`, errs.length === 0, errs.join(" | "));
}

// ── Edit user: Admin adds Assembly to Jayesh (Mechanical); Jayesh then picks the department (1366 + 390) ──
for (const [w, h] of [[1366, 900], [390, 844]]) {
  const tag = `${w} edit`, phone = w < 768;
  const { b, p, errs } = await launch(seed, { width: w, height: h });
  if (lastB) await lastB.close(); lastB = b;
  await login(p, "admin", "admin123");
  if (phone && await p.locator("[data-nav-more]").count()) { await p.locator("[data-nav-more]").click(); await settle(p, 500); }
  await p.locator("aside button, nav button, button, a").filter({ hasText: /^\s*User Management/ }).first().click(); await settle(p, 1000);
  const row = p.locator("tbody tr").filter({ has: p.locator(".um-uname", { hasText: /^jayesh$/ }) });
  await row.getByRole("button", { name: /Edit/ }).first().click();
  await settle(p, 700);
  const f = p.locator("form");
  ok(`${tag}: edit form opens for jayesh`, await p.getByText("Edit jayesh").count() >= 1);
  const asm = f.locator("button.um-chip", { hasText: /^Assembly$/ });
  ok(`${tag}: Mechanical is on, Assembly off`, (await f.locator("button.um-chip", { hasText: /^Mechanical$/ }).getAttribute("aria-pressed")) === "true" && (await asm.getAttribute("aria-pressed")) === "false");
  await asm.click(); await settle(p, 300);
  ok(`${tag}: help says he picks one department at a time in the left menu`, await f.locator("[data-multi-dept-help]").count() === 1);
  await f.locator("button[type=submit]").last().click(); await settle(p, 1200);
  ok(`${tag}: no error on save`, await f.locator(".um-err").count() === 0 || !(await f.isVisible().catch(() => false)));
  const j = ((await ls(p, "erp_users")) || []).find((u) => u.id === "u_jayesh");
  ok(`${tag}: saved: Jayesh = Mechanical + Assembly, still Department Staff`, j && j.role === "dept_staff" && [...j.departments].sort().join() === "Assembly,Mechanical", JSON.stringify(j && j.departments));
  await p.screenshot({ path: `${SHOTS}/multi-dept-${w}-3-edit-saved.png` });

  await logout(p); await p.setViewportSize({ width: 1200, height: 1000 }); await login(p, "jayesh", "jayesh123");
  await p.setViewportSize({ width: w, height: h }); await settle(p, 600); await gotoMT(p);
  if (phone) { await menuBtn(p).click(); await settle(p, 500); }
  const names = await p.locator("[data-work-dept-switch] [role=radio]").evaluateAll((els) => els.map((e) => e.getAttribute("data-work-dept")));
  ok(`${tag}: Jayesh now has the switch: Assembly, Mechanical`, names.join(",") === "Assembly,Mechanical", names.join(","));
  await p.locator("[data-work-dept-switch] [data-work-dept=Mechanical]").click(); await settle(p, 1000);
  if (phone && await p.locator("aside[data-phone-drawer=open]").count()) { await p.locator(".nav-backdrop").click({ force: true }).catch(() => {}); await settle(p, 400); }
  await gotoMT(p);
  ok(`${tag}: Mechanical view shows SN-MECH-3 and not the Assembly machine`, await cardShown(p, "SN-MECH-3") && !(await cardShown(p, "SN-ASM-4")));
  ok(`${tag}: no page errors`, errs.length === 0, errs.join(" | "));
}
await done(lastB);
