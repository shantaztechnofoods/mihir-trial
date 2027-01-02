// Dead / silent buttons (owner 2027-01-02 13:32: "department head ke kafi jagah button ya kuch sahi nai chal raha he
// dekh lo ... किसी को दिक्कत नहीं होनी चाहिए"). LOCAL TEST DATA ONLY (offline build, demo logins).
// Found by a per-role click audit (every visible button, every default role, 390 + 1366). Each fix must DO something:
//   1. Department head (Production, Assembly) and Production Head: "+ Fill Rack" opens the BOM issue for that rack
//      (it was enabled and did nothing: the BOM-issue section was only given to roles with the Outward page).
//   2. Department head at 1366: the route step "0 Rack" / "0 Send" says why (toast) instead of doing nothing.
//   3. Production Head Dashboard: a tile for a page he cannot open carries the reason (title), still visible.
//   4. Admin Vendors: the Archive vendor confirm closes on Escape (Cancel still works), nothing archived.
//   5. Admin Outward at 390: Escape closes the ⋮ BOM menu (it stayed open over the buttons under it).
//   6. Admin AI Assistant: Send with an empty box puts the cursor in the box (it did nothing).
import { launch, login, settle, makeOk, ls } from "./lib/helpers.mjs";

const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_head", username: "head", password: pw("head123"), fullName: "Prakash (Head)", role: "Production Head", status: "active", departments: [] },
    { id: "u_hasm", username: "hasm", password: pw("hasm123"), fullName: "Sonu bhai (Assembly head)", role: "Production", status: "active", departments: ["Assembly"] },
    { id: "u_helec", username: "helec", password: pw("helec123"), fullName: "Vijay (Electrical head)", role: "Production", status: "active", departments: ["Electrical"] },
  ]));
  localStorage.removeItem("erp_roles");
  const it = (code, name, stock) => ({ id: code, code, name, unit: "Nos", stock, min: 1, max: 0, status: "safe", trend: [stock], history: [], location: "R1", lastPurchaseRate: 10, vendor: "Acme Tools", vendorLinks: [] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it("BOLT-M8", "Bolt M8", 100), it("GBX", "Gearbox", 1)], Electrical: [it("WIRE-2", "Wire 2mm", 50)] }));
  localStorage.setItem("erp_vendors", JSON.stringify([{ id: "v-acme", name: "Acme Tools", status: "preferred", priority: "Preferred", contact: "Raj", phone: "9800000000", email: "", gst: "", address: "", city: "Pune", notes: "", archived: false }]));
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "BOLT-M8", qty: 8 }, { code: "WIRE-2", qty: 2 }] } }));
  localStorage.setItem("erp_machines", JSON.stringify([
    { id: 4, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-104", stage: "Assembly", status: "active", currentDepartment: "Assembly", departmentEnteredAt: h(8), rackSlot: "M-10-1#1", createdDate: "29 Oct 2026", history: [] },
    { id: 3, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-103", stage: "Electrical", status: "active", currentDepartment: "Electrical", departmentEnteredAt: h(3), createdDate: "29 Oct 2026", history: [] },
  ]));
  for (const k of ["erp_handovers", "erp_pending_handover_items", "erp_pending", "erp_pos", "erp_checklist_responses", "erp_dept_ratings", "erp_attachments"]) localStorage.setItem(k, "[]");
};

const { ok, done } = makeOk();

// 1. Fill Rack really opens the BOM issue — Assembly head (phone + PC) and Production Head (PC)
for (const [user, pass, who, vp] of [["hasm", "hasm123", "Assembly head", { width: 390, height: 844 }], ["hasm", "hasm123", "Assembly head", { width: 1366, height: 900 }], ["head", "head123", "Production Head", { width: 1366, height: 900 }]]) {
  const { b, p, errs } = await launch(`(${seed})();`, vp);
  await login(p, user, pass);
  if (who === "Production Head") { await p.locator("aside button.sb-item", { hasText: "Machine Tracker" }).first().click({ force: true }); await settle(p, 1500); }
  const tag = `${who} ${vp.width}: `;
  const fill = p.locator('[data-rack-fill="M-10-1#2"]');
  await fill.waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  ok(tag + "Fill Rack is there and enabled (unchanged right: outward.bom)", await fill.count() === 1 && await fill.isEnabled());
  ok(tag + "the BOM-issue section is on the page", await p.locator("#mt-bom-section").count() === 1);
  if (vp.width < 768 && who !== "Production Head") {
    // phone, department login (owner 2027-01-02): its own work first — the card sits after the first machine's main button
    const pos = await p.evaluate(() => { const s = document.querySelector("#mt-bom-section"); const w = document.querySelector("[data-staff-section='In your department']"); return s && w ? [Math.round(s.getBoundingClientRect().top), Math.round(w.getBoundingClientRect().top)] : null; });
    ok(tag + "phone: Issue a BOM card comes after the department's own machines (still on the page)", !!pos && pos[0] > pos[1], JSON.stringify(pos));
  }
  await fill.scrollIntoViewIfNeeded(); await fill.click(); await settle(p, 2000);
  await p.locator("#mt-bom-section [data-bom-loading]").waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
  const sec = p.locator("#mt-bom-section");
  const open = await sec.locator("button[aria-expanded]").first().getAttribute("aria-expanded", { timeout: 3000 }).catch(() => null);
  const text = await sec.innerText().catch(() => "");
  ok(tag + "tapping Fill Rack opens the BOM issue (section open, shows the M-10 BOM)", open === "true" && /M-10|Kneading Machine 10kg/.test(text), `expanded=${open} text=${text.slice(0, 120).replace(/\s+/g, " ")}`);
  ok(tag + "no page error", errs.length === 0, errs.join(" ; "));
  await b.close();
}

// 2. Route step with nothing in it says why (1366, Electrical head: nothing on the rack, nothing sent)
{
  const { b, p, errs } = await launch(`(${seed})();`, { width: 1366, height: 900 });
  await login(p, "helec", "helec123");
  for (const [key, rx] of [["rack", /No machine is on the rack for you right now\./], ["send", /You have not sent any machine on yet\./]]) {
    const step = p.locator(`[data-staff-route-step="${key}"]`);
    await step.waitFor({ timeout: 15000 }).catch(() => {}); await settle(p, 1500);
    const n = (await step.locator(".wu-step-n").innerText().catch(() => "")).trim();
    ok(`route step ${key}: shown with 0`, await step.count() === 1 && n === "0", `n=${n}`);
    await step.click(); await settle(p, 800);
    ok(`route step ${key}: a tap on an empty step says why`, rx.test(await p.locator("body").innerText()));
  }
  // a step WITH machines still scrolls to its list (unchanged)
  await p.locator('[data-staff-route-step="work"]').click(); await settle(p, 900);
  const top = await p.locator("[data-staff-section='In your department']").evaluate((el) => el.getBoundingClientRect().top);
  ok("route step work (1 machine): still jumps to its list", top < 520, `top=${Math.round(top)}`);
  ok("no page error (steps)", errs.length === 0, errs.join(" ; "));
  await b.close();
}

// 3. Production Head Dashboard: view-only tiles say why, and are still visible
{
  const { b, p, errs } = await launch(`(${seed})();`, { width: 1366, height: 900 });
  await login(p, "head", "head123");
  await p.locator("aside button.sb-item", { hasText: "Dashboard" }).first().click(); await settle(p, 1500);
  const t = p.locator('[data-kpi="Total SKUs"]');
  ok("PH dashboard: Total SKUs tile still visible", await t.isVisible());
  ok("PH dashboard: it is aria-disabled and says why", await t.getAttribute("aria-disabled") === "true" && /View only — your role cannot open this page/.test(await t.getAttribute("title") || ""));
  const mt = p.locator('[data-kpi="In Production"]');
  if (await mt.count()) ok("PH dashboard: a tile he CAN open has no view-only reason", !(await mt.getAttribute("title")));
  ok("no page error (dashboard)", errs.length === 0, errs.join(" ; "));
  await b.close();
}

// 4. Vendors: Archive vendor confirm closes on Escape; nothing archived
{
  const { b, p, errs } = await launch(`(${seed})();`, { width: 1366, height: 900 });
  await login(p, "admin", "admin123");
  await p.keyboard.press("Escape"); await settle(p, 400);
  await p.locator("aside button.sb-item", { hasText: "Vendors" }).first().click(); await settle(p, 1500);
  await p.locator('button[title="Archive Acme Tools"]').first().click(); await settle(p, 600);
  const dlg = p.locator(".modal-backdrop.vendor-dim:visible");
  ok("vendor archive confirm opens", await dlg.count() === 1);
  await p.keyboard.press("Escape"); await settle(p, 600);
  ok("Escape closes it", await dlg.count() === 0);
  await p.locator('button[title="Archive Acme Tools"]').first().click(); await settle(p, 600);
  await p.locator(".modal-backdrop.vendor-dim button", { hasText: "Cancel" }).click(); await settle(p, 600);
  ok("Cancel still closes it", await dlg.count() === 0);
  const v = (await ls(p, "erp_vendors")) || [];
  ok("nothing archived", v.length === 1 && !v[0].archived);
  ok("no page error (vendors)", errs.length === 0, errs.join(" ; "));
  // 6. AI Assistant empty Send
  await p.locator("aside button.sb-item", { hasText: "AI Assistant" }).first().click(); await settle(p, 1500);
  await p.locator("button", { hasText: "Send ↗" }).first().click(); await settle(p, 400);
  ok("AI: empty Send puts the cursor in the question box", await p.evaluate(() => document.activeElement?.getAttribute("aria-label")) === "Ask the AI assistant");
  await b.close();
}

// 5. Outward ⋮ BOM menu closes on Escape (phone)
{
  const { b, p, errs } = await launch(`(${seed})();`, { width: 390, height: 844 });
  await login(p, "admin", "admin123");
  await p.keyboard.press("Escape"); await settle(p, 400);
  await p.locator('[data-nav-more]:visible, [aria-label="Open navigation"]:visible').first().click(); await settle(p, 500);
  await p.locator("aside button.sb-item", { hasText: "Outward" }).first().click(); await settle(p, 1500);
  await p.keyboard.press("Escape"); await settle(p, 300);
  await p.locator("button[aria-label='BOM actions']:visible").first().click(); await settle(p, 500);
  ok("Outward: ⋮ BOM menu opens", await p.locator("[role=menu]:visible").count() === 1);
  await p.keyboard.press("Escape"); await settle(p, 500);
  ok("Outward: Escape closes the ⋮ BOM menu", await p.locator("[role=menu]:visible").count() === 0);
  ok("no page error (outward)", errs.length === 0, errs.join(" ; "));
  await done(b);
}
