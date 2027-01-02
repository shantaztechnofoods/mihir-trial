// tests/e2e/joined-one-card.mjs — joined machines are ONE card in Trial and Ready (LOCAL TEST DATA ONLY).
// Owner 2027-01-01 13:13 IST: "जब हम जॉइन करते हैं मशीन ... उसका एक ही कार्ड बना दो ... तो कार्ड कम जगह रुकेगा, ऑर्गेनाइज रहेगा। रेडी में
// भी वैसे ही कर दो ... अलग ज्वाइन नहीं किया तो उसको अलग रखना". Display only.
//   1. Admin board, Ready: the joined set that went to Ready together is ONE card "M-10 + R-10"; members keep Dispatch,
//      reports, serials; the repeated member step bars rest (header bar shows); the single Ready machine stays its own card.
//   2. Trial login, To accept: a joined set handed to Trial is ONE card; each member keeps its own "Accept into Trial".
//   360 / 390 / 1366; no horizontal scroll; header text >= 12 px; no page errors.
// Run: E2E_BASE=http://localhost:5183/ node tests/e2e/joined-one-card.mjs   (dist built with VITE_USE_SUPABASE=false)
import { launch, login, settle, makeOk } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s))); const h = (n) => new Date(Date.now() - n * 3600e3).toISOString(); localStorage.clear();
  for (const k of ["mt-rack", "mt-deck", "dash-overview", "dash-stock", "dash-approvals", "dash-blocking", "dash-active", "dash-movements"]) localStorage.setItem("erp_admin_fold:" + k, "1");   // 2027-01-02 (owner 11:41): this suite checks what is INSIDE the admin phone folds, so they start open (a remembered Show); tests/e2e/admin-phone.mjs guards the folded default
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_tst", username: "tstaff", password: pw("tstaff123"), fullName: "Trial staff", role: "dept_staff", status: "active", departments: ["Trial"] }]));
  const dur = { Assembly: { minutes: 480 }, Mechanical: { minutes: 480 }, Electrical: { minutes: 480 }, Trial: { minutes: 240 } };
  const bom = (label) => ({ label, rackCapacity: 0, deptDurations: dur, items: [] });
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": bom("KHAKHRA MAKING"), "R-10": bom("KHAKHRA ROASTING"), "X-1": bom("DOUGH BALL CUTTER") }));
  const m = (id, bomKey, label, sn, dept, o = {}) => ({ id, bomKey, bomLabel: label, serialNo: sn, stage: dept, status: "active", currentDepartment: dept, departmentEnteredAt: h(2), createdDate: "15 Dec 2026", history: [], deptDurations: dur, ...o });
  const rd = { status: "completed", completedDate: "2026-12-30" };
  localStorage.setItem("erp_machines", JSON.stringify([
    m(41, "M-10", "KHAKHRA MAKING", "SZKM-R1", "Ready", { trialGroupId: "g5", ...rd }),
    m(42, "R-10", "KHAKHRA ROASTING", "SZKR-R1", "Ready", { trialGroupId: "g5", ...rd }),
    m(43, "X-1", "DOUGH BALL CUTTER", "SZX-R1", "Ready", rd),
    m(44, "M-10", "KHAKHRA MAKING", "SZKM-A1", "Electrical", { trialGroupId: "g6", pendingHandoverId: "h1" }),
    m(45, "R-10", "KHAKHRA ROASTING", "SZKR-A1", "Electrical", { trialGroupId: "g6", pendingHandoverId: "h2" }),
    m(46, "X-1", "DOUGH BALL CUTTER", "SZX-A1", "Electrical", { pendingHandoverId: "h3" }),
  ]));
  const ho = (id, mid, sn) => ({ id, machineId: mid, serialNo: sn, fromDepartment: "Electrical", toDepartment: "Trial", status: "pending", createdAt: h(0.2), sentAt: h(0.2) });
  localStorage.setItem("erp_handovers", JSON.stringify([ho("h1", 44, "SZKM-A1"), ho("h3", 46, "SZX-A1"), ho("h2", 45, "SZKR-A1")]));
  for (const k of ["erp_pending_handover_items", "erp_pending", "erp_outward", "erp_dept_ratings", "erp_attachments", "erp_audit", "erp_checklist_templates"]) localStorage.setItem(k, "[]");
};
const gotoMT = async (p) => {
  const root = p.locator("[data-staff-dashboard], [data-mt-nav]");
  const mt = p.locator("button, a").filter({ hasText: /^Machine Tracker/ });
  await root.or(mt).first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  if (!(await root.count()) && await mt.count()) await mt.first().evaluate((el) => el.click());
  await root.first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  await settle(p, 1800);
};
const smallText = (p, sel) => p.evaluate((sel) => [...document.querySelectorAll(`${sel} *`)].filter((el) => {
  const t = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()); if (!t || !el.getClientRects().length) return false;
  return parseFloat(getComputedStyle(el).fontSize) < 12;
}).map((el) => el.textContent.trim().slice(0, 30)), sel);
const noHScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2);

for (const [W, H] of [[360, 780], [390, 844], [1366, 900]]) {
  // 1. admin board, Ready
  {
    const tag = `${W} admin Ready: `;
    const { b, p, errs } = await launch(seed, { width: W, height: H });
    await login(p, "admin", "admin123"); await gotoMT(p);
    const r = p.locator("[data-mt-nav] button, [data-mt-nav] a").filter({ hasText: /Ready/ });
    if (await r.count()) { await r.first().click().catch(() => {}); await settle(p, 1500); }
    const g = p.locator('[data-mt-group="g5"]');
    ok(tag + "the joined set is ONE card", await g.count() === 1 && await g.getAttribute("data-mt-group-size") === "2");
    ok(tag + "title M-10 + R-10 and both serials", ((await g.locator("[data-mt-group-title]").textContent()) || "").trim() === "M-10 + R-10" && /SZKM-R1[\s\S]*SZKR-R1/.test(await g.locator("header").innerText()));
    ok(tag + "the single Ready machine stays its own card", await p.locator('[data-mt-group] [data-mt-mid="43"]').count() === 0 && await p.locator('[data-mt-mid="43"]').count() >= 1);
    ok(tag + "header step bar shows; repeated member step bars rest", await g.locator("[data-mt-group-stepper]").count() === 1
      && await g.locator(".mjg-member .mt-card-stages").evaluateAll((els) => els.length > 0 && els.every((e) => getComputedStyle(e).display === "none")));
    // 2027-01-02 (owner 14:35): on a phone each member's full card opens from its row (one at a time) — open each, then look
    const disp = [];
    for (const mem of await g.locator(".mjg-member").all()) {
      const row = mem.locator("[data-mt-group-row]");
      if (await row.count() && (await row.getAttribute("aria-expanded")) !== "true") { await row.click(); await p.waitForTimeout(250); }
      disp.push(await mem.evaluate((e) => [...e.querySelectorAll("button")].some((x) => /Dispatch/.test(x.textContent) && x.getClientRects().length)));
    }
    ok(tag + "each member keeps its own Dispatch button", disp.length === 2 && disp.every(Boolean), JSON.stringify(disp));
    ok(tag + "header text 12 px or larger", (await smallText(p, '[data-mt-group="g5"] .mjg-head')).length === 0);
    ok(tag + "no horizontal scroll", await noHScroll(p));
    ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
  // 2. Trial login, To accept
  {
    const tag = `${W} Trial To accept: `;
    const { b, p, errs } = await launch(seed, { width: W, height: H });
    await login(p, "tstaff", "tstaff123"); await gotoMT(p);
    const sec = p.locator("[data-staff-section='To accept']");
    const g = sec.locator('[data-mt-group^="g6"]');
    ok(tag + "the joined set handed to Trial is ONE card", await g.count() === 1 && await g.getAttribute("data-mt-group-size") === "2");
    ok(tag + "title M-10 + R-10", ((await g.locator("[data-mt-group-title]").textContent().catch(() => "")) || "").trim() === "M-10 + R-10");
    ok(tag + "each member keeps its own Accept into Trial", await g.locator('[data-staff-accept="h1"]').count() === 1 && await g.locator('[data-staff-accept="h2"]').count() === 1);
    ok(tag + "the single machine stays its own card with Accept", await sec.locator('[data-staff-accept="h3"]').count() === 1 && await p.locator('[data-mt-group] [data-staff-accept="h3"]').count() === 0);
    ok(tag + "no Finish → Ready on an accept card", await g.locator("[data-mt-group-finish]").count() === 0);
    { const row = g.locator('.mjg-member:has([data-staff-accept="h2"]) [data-mt-group-row]');   // 2027-01-02 (owner 14:35): phone — open its row first
      if (await row.count()) { await row.click(); await p.waitForTimeout(250); } }
    await g.locator('[data-staff-accept="h2"]').scrollIntoViewIfNeeded().catch(() => {});
    const bb = await g.locator('[data-staff-accept="h2"]').boundingBox().catch(() => null);
    ok(tag + "member Accept is 44 px or taller", !!bb && bb.height >= 44, JSON.stringify(bb));
    ok(tag + "header text 12 px or larger", (await smallText(p, "[data-staff-section='To accept'] [data-mt-group] .mjg-head")).length === 0);
    ok(tag + "no horizontal scroll", await noHScroll(p));
    ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
}
await done({ close: async () => {} });
