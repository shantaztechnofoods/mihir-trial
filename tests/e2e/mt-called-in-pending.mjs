// tests/e2e/mt-called-in-pending.mjs — owner 2026-12-18 10:59 (LOCAL TEST DATA ONLY):
// "पर्टिकुलर वही मशीन के पेंडिंग जॉब्स होंगे ना, वो ऊपर जो कॉल वाला है वो, तो वो अच्छे से काम कर लो"
// The items behind the Machine Tracker "Called" button must also show on THAT machine's card
// sheet (View pending), marked "Called: <Dept> — <text>", with the same count — and another
// machine's calls must not. At 390 / 1366 / 1920, as Super Admin and as a department head.
import { launch, login, makeOk, settle } from "./lib/helpers.mjs";

const gotoMachineTracker = async (p) => {   // DOM click (the phone sidebar is off-canvas); retried until a card shows
  for (let i = 0; i < 4; i++) {
    await p.evaluate(() => { const b = [...document.querySelectorAll("nav button, nav a, aside button, aside a, button, a")].find((x) => /^Machine Tracker/.test((x.textContent || "").trim())); if (b) b.click(); });
    await settle(p, 1500);
    if (await p.locator("[data-card-pending-view]").first().waitFor({ timeout: 4000 }).then(() => true).catch(() => false)) return;
  }
};
const { ok, done } = makeOk();
const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mh", username: "mhead", password: pw("mhead123"), fullName: "Ramesh (Mechanical head)", role: "Production", status: "active", departments: ["Mechanical"] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [] } }));
  localStorage.setItem("erp_machines", JSON.stringify([
    { id: 1, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-301", stage: "Electrical", status: "active", currentDepartment: "Electrical", departmentEnteredAt: h(5), createdDate: "10 Dec 2026", history: [] },
    { id: 2, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-302", stage: "Assembly", status: "active", currentDepartment: "Assembly", departmentEnteredAt: h(2), createdDate: "12 Dec 2026", history: [] },
    { id: 3, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-303", stage: "Mechanical", status: "active", currentDepartment: "Mechanical", departmentEnteredAt: h(4), createdDate: "11 Dec 2026", history: [] },
  ]));
  localStorage.setItem("erp_handovers", "[]");
  // machineId types mixed on purpose: "1" (string), 3 (number).
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    { id: 11, machineId: "1", description: "Motor mount cracked", assignedDepartment: "Mechanical", raisedInDepartment: "Electrical", kind: "fault", status: "open", raisedAt: h(3), receivedQty: 0, receipts: [] },
    { id: 12, machineId: 1, description: "Panel earth missing", assignedDepartment: "Electrical", raisedInDepartment: "Trial", kind: "fault", status: "open", raisedAt: h(2), receivedQty: 0, receipts: [] },
    { id: 31, machineId: 3, description: "Belt guard rattles", assignedDepartment: "Mechanical", raisedInDepartment: "Trial", kind: "fault", status: "open", raisedAt: h(1), receivedQty: 0, receipts: [] },
    { id: 32, machineId: "3", description: "Touch-up paint on frame", assignedDepartment: "Electrical", raisedInDepartment: "Mechanical", kind: "owed", status: "open", raisedAt: h(1.5), receivedQty: 0, receipts: [] },
    { id: 33, machineId: 3, description: "Old closed call", assignedDepartment: "Mechanical", raisedInDepartment: "Trial", kind: "fault", status: "resolved", raisedAt: h(9), resolvedAt: h(8), receivedQty: 0, receipts: [] },
  ]));
  localStorage.setItem("erp_checklist_responses", "[]"); localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]");
  const s = JSON.parse(localStorage.getItem("erp_settings") || "{}");
  s.departmentHeads = { Mechanical: { userId: "u_mh", name: "Ramesh (Mechanical head)" } };
  localStorage.setItem("erp_settings", JSON.stringify(s));
};

const sheetCalled = async (p, mid) => {
  await p.keyboard.press("Escape").catch(() => {}); await settle(p, 300);
  const btn = p.locator(`[data-card-pending-view="${mid}"]`).first();
  await btn.scrollIntoViewIfNeeded().catch(() => {});
  await btn.click(); await settle(p, 700);
  const sheet = p.locator(`[data-machine-jobs-sheet="${mid}"]`);
  const sec = sheet.locator("[data-sheet-called]");
  const ids = await sheet.locator("[data-sheet-called-item]").evaluateAll((els) => els.map((e) => e.getAttribute("data-sheet-called-item")));
  const text = (await sec.innerText().catch(() => "")).replace(/\s+/g, " ");
  return { sheet, sec, ids, text, open: await sheet.count() === 1 };
};
const fits = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const smallText = (p) => p.evaluate(() => [...document.querySelectorAll("[data-sheet-called] *")].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).map((e) => e.textContent.trim().slice(0, 30)));
const smallTaps = (p) => p.evaluate(() => [...document.querySelectorAll("[data-sheet-called] button")].filter((b) => { const r = b.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).map((b) => b.textContent.trim()));

for (const [W, H] of [[390, 844], [1366, 900], [1920, 1080]]) {
  // ── Super Admin: raise a call, Called badge, each card's sheet ──
  {
    const tag = `[${W} admin] `;
    const { b, p, errs } = await launch(seed, { width: W, height: H });
    await login(p, "admin", "admin123"); await gotoMachineTracker(p);
    await p.locator('[data-mt-mid="2"]').first().waitFor({ timeout: 15000 }).catch(() => {});
    const badge = async () => Number((await p.locator("[data-called-badge]").first().innerText().catch(() => "0")).trim() || 0);
    ok(tag + "Called badge counts the 4 open items (closed one left out)", await badge() === 4, String(await badge()));

    // raise a call on machine 2 with the existing Report Issue
    const rb = p.locator('.mt-list-card[data-mt-mid="2"]').getByRole("button", { name: /^Report Issue$/ }).first();
    await rb.scrollIntoViewIfNeeded().catch(() => {}); await rb.click(); await settle(p, 600);
    await p.locator("#raise-desc").fill("Wiring loose at panel");
    await p.locator("#raise-dept").selectOption("Electrical");
    await p.locator("[data-raise-send]").click(); await settle(p, 1200);
    ok(tag + "after Report Issue the Called badge is 5", await badge() === 5, String(await badge()));

    const s2 = await sheetCalled(p, 2);
    ok(tag + "machine 2 sheet: Called section with the new call", s2.open && s2.ids.join() !== "" && /Called: Electrical — Wiring loose at panel/.test(s2.text), s2.text);
    ok(tag + "machine 2 sheet: no other machine's call", !/Belt guard|Motor mount|Panel earth|Touch-up/.test(s2.text) && s2.ids.length === 1, s2.ids.join());
    ok(tag + "sheet fits, no sideways scroll", await fits(p));
    ok(tag + "Called section: no text under 12px", (await smallText(p)).length === 0, (await smallText(p)).join(" | "));
    ok(tag + "Called section: buttons at least 44px", (await smallTaps(p)).length === 0, (await smallTaps(p)).join(" | "));

    const s3 = await sheetCalled(p, 3);
    ok(tag + "machine 3 (number id, string-id item): both open calls, closed one not shown", s3.ids.sort().join() === "31,32" && /Called: Mechanical — Belt guard rattles/.test(s3.text) && /Called: Electrical — Touch-up paint on frame/.test(s3.text) && !/Old closed call/.test(s3.text), s3.ids.join());
    ok(tag + "machine 3 sheet keeps its existing body (By department, Issues reported)", await s3.sheet.locator('[data-sheet-side="departments"]').count() === 1 && /Belt guard rattles/.test(await s3.sheet.locator('[data-sheet-dept="Mechanical"]').innerText().catch(() => "")));
    const s1 = await sheetCalled(p, 1);
    ok(tag + "machine 1 (string id items): its 2 calls", s1.ids.sort().join() === "11,12", s1.ids.join());
    ok(tag + "sum of the cards' Called sections = the Called badge", s1.ids.length + s2.ids.length + s3.ids.length === await badge());
    // the existing actions are one tap away
    await p.locator('[data-machine-jobs-sheet="1"] [data-sheet-called-open]').click({ timeout: 5000 }).catch(() => {}); await settle(p, 700);
    ok(tag + "Show all called opens the Departments called panel", await p.locator('[aria-label="Departments called"]').count() === 1 && await p.locator("[data-machine-jobs-sheet]").count() === 0);
    await p.locator("[data-called-close]").click().catch(() => {}); await settle(p, 400);
    await sheetCalled(p, 3);
    await p.locator('[data-machine-jobs-sheet="3"] [data-sheet-called-done]').click({ timeout: 5000 }).catch(() => {}); await settle(p, 700);
    ok(tag + "Mark done in the jobs list opens the existing jobs drawer", await p.locator("[data-jobs-drawer]").count() === 1);
    ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
  // ── Department head (Mechanical, picked in Settings → Department heads) ──
  {
    const tag = `[${W} head] `;
    const { b, p, errs } = await launch(seed, { width: W, height: H });
    await login(p, "mhead", "mhead123"); await gotoMachineTracker(p);
    await p.locator('[data-card-pending-view="3"]').first().waitFor({ timeout: 15000 }).catch(() => {});
    const sec = p.locator('[data-staff-section="Pending jobs for your department"]');
    const listed = (await sec.innerText().catch(() => "")).replace(/\s+/g, " ");
    ok(tag + "Pending jobs for your department lists the Mechanical calls (machine 1 and 3)", /Motor mount cracked/.test(listed) && /Belt guard rattles/.test(listed) && !/Panel earth/.test(listed), listed.slice(0, 200));
    const s3 = await sheetCalled(p, 3);
    ok(tag + "machine 3 sheet: Called section with the Mechanical call only", s3.open && s3.ids.join() === "31" && /Called: Mechanical — Belt guard rattles/.test(s3.text), s3.ids.join() + " " + s3.text);
    ok(tag + "machine 3 sheet: machine 1's call is not there", !/Motor mount/.test(s3.text));
    ok(tag + "no Show all called for a floor login (the Called button is admin-only)", await p.locator("[data-sheet-called-open]").count() === 0);
    ok(tag + "sheet fits, no sideways scroll", await fits(p));
    ok(tag + "Called section: no text under 12px, buttons 44px", (await smallText(p)).length === 0 && (await smallTaps(p)).length === 0);
    ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
    if (W === 1920) await done(b); else await b.close();
  }
}
