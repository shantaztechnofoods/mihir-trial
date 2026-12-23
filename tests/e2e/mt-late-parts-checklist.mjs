// tests/e2e/mt-late-parts-checklist.mjs — NEVER-AGAIN guards (LOCAL TEST DATA ONLY).
// Owner 2026-12-18 11:04 "ये 4 काम आपको शुरू तो करना है" (one late count) and 11:14
// "इसमें से आपको जो ज़रूरी लगे वो ईआरपी में इम्प्लीमेंट कर दो" (items 7 and 10).
//  1. ONE late count: the Today "late" chip, the Today line, "Late right now" and My work all show the
//     same number (old code: chip = On HOLD list 3, Today line 3, delay card 4 …), and tapping "late"
//     lists exactly the late machines (old code: the held + overdue machines, missing the over-target ones).
//  2. "Parts machines are waiting for": one row per part ("Gearbox — 2 machines waiting · 1 in stock"),
//     admin + head see it, a plain worker does not; collapsed on a phone; tapping a part lists those machines.
//  3. "Fill checklist · 10/12" (10 of 12 points ticked; must fit at 390) inside the card's existing button (no extra row).
// 390 / 1366 / 1920 × admin, head (Mechanical), staff (Mechanical worker).
import { launch, login, makeOk, settle, gotoMachineTracker } from "./lib/helpers.mjs";

const { ok, done } = makeOk();

const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mhead", username: "mhead", password: pw("mhead123"), fullName: "Suresh (Mech head)", role: "Production", status: "active", departments: ["Mechanical"] },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
  ]));
  localStorage.removeItem("erp_roles");
  const s = JSON.parse(localStorage.getItem("erp_settings") || "{}");
  s.departmentHeads = { Mechanical: { userId: "u_mhead", name: "Suresh (Mech head)" } };
  localStorage.setItem("erp_settings", JSON.stringify(s));
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] } }));
  const d = { Mechanical: { minutes: 1440 }, Electrical: { minutes: 1440 } };
  const m = (id, sn, dept, extra = {}) => ({ id, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: sn, stage: dept, status: "active", currentDepartment: dept, departmentEnteredAt: h(1), deptDurations: d, createdDate: "10 Dec 2026", history: [], ...extra });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, "LT-001", "Mechanical", { departmentEnteredAt: h(240) }),                                                          // over target → late
    m(2, "LT-002", "Mechanical", { departmentEnteredAt: h(240), holdActive: true, holdReason: "Waiting for motor", holdBy: "u_mech", holdAt: h(1) }),   // on hold → not late
    m(3, "LT-003", "Electrical", { pendingHandoverId: 31 }),                                                                 // accept overdue (to Mechanical) → late
    m(4, "LT-004", "Mechanical"),                                                                                            // on time
    m(5, "LT-005", "Electrical", { departmentEnteredAt: h(240) }),                                                           // over target in Electrical → late
    m(6, "LT-006", "Ready", { status: "completed", currentDepartment: "Ready" }),
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 31, machineId: 3, bomKey: "M-10", serialNo: "LT-003", fromDepartment: "Electrical", toDepartment: "Mechanical", status: "pending", sentAt: h(6), acceptTimeoutMinutes: 120 },
  ]));
  const j = (id, machineId, o) => ({ id, machineId, assignedDepartment: "Stores", raisedInDepartment: "Stores", kind: "owed", status: "open", raisedAt: h(3), receivedQty: 0, receipts: [], source: "not_issued", ...o });
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    j(1, 1, { description: "Part not issued at BOM Outward: Gearbox", itemCode: "GBX", itemName: "Gearbox", qty: 1 }),
    j(2, 4, { description: "Part not issued at BOM Outward: Gearbox", itemCode: "GBX", itemName: "Gearbox", qty: 1 }),
    j(3, 5, { description: "Part not issued at BOM Outward: Motor", itemCode: "MTR", itemName: "Motor 1 HP", qty: 1 }),
  ]));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [
    { id: 1, code: "GBX", name: "Gearbox", unit: "Nos", stock: 1, min: 1, status: "safe", trend: [0, 0, 0, 0, 0], history: [], isCritical: false },
    { id: 2, code: "MTR", name: "Motor 1 HP", unit: "Nos", stock: 0, min: 1, status: "critical", trend: [0, 0, 0, 0, 0], history: [], isCritical: false },
  ] }));
  localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]");
  localStorage.setItem("erp_checklist_templates", JSON.stringify([{ id: 901, name: "Mechanical checks", department: "Mechanical", stage: "during_work", bomKey: null, active: true, version: 1,
    items: Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, text: `Check point ${i + 1}` })) }]));   // 12 points: the widest common case "· 10/12" must fit at 390
  localStorage.setItem("erp_checklist_responses", JSON.stringify([{ id: 1, machineId: 4, department: "Mechanical", stage: "during_work", templateId: 901, templateVersion: 1, templateName: "Mechanical checks",
    submittedAt: new Date().toISOString(), answers: Array.from({ length: 12 }, (_, i) => (i < 10 ? { checked: true } : { checked: false, remark: "later" })) }]));
};

const num = (t) => { const x = String(t || "").match(/\d+/); return x ? Number(x[0]) : null; };

for (const [W, H] of [[390, 844], [1366, 900], [1920, 1080]]) {
  for (const [user, pass] of [["admin", "admin123"], ["mhead", "mhead123"], ["mech", "mech123"]]) {
    const tag = `[${W} ${user}] `;
    const { b, p, errs } = await launch(seed, { width: 1200, height: 1000 });
    await login(p, user, pass); await gotoMachineTracker(p);
    await p.setViewportSize({ width: W, height: H }); await settle(p, 1500);
    await p.waitForTimeout(800);
    if (user === "admin") await p.locator('[data-mt-today-chip="late"]').waitFor({ timeout: 15000 }).catch(() => {});
    else await p.locator("[data-staff-dashboard]").first().waitFor({ timeout: 15000 }).catch(() => {});

    // ── 1. one late count ──
    const counts = await p.evaluate(() => {
      const chip = document.querySelector('[data-mt-today-chip="late"]');
      const parts = [...document.querySelectorAll('[data-today-part="late"]')].map((e) => Number(e.getAttribute("data-n")));
      const sum = document.querySelector("[data-mywork-summary]");
      const sumLate = sum ? ((sum.textContent || "").match(/(\d+) late/) || [])[1] : undefined;
      const delay = document.querySelector("[data-delay-late-now]");
      return { chip: chip ? Number((chip.textContent.match(/\d+/) || [])[0]) : null, parts, sumLate: sumLate == null ? null : Number(sumLate),
        delay: delay ? Number(((delay.textContent || "").match(/Late right now:\s*(\d+)/) || [])[1]) : null,
        holdChip: !!document.querySelector('[data-mt-today-chip="hold"]') };
    });
    // 2026-12-23 (owner 11:26, MT audit C2): a department login's late = over target inside Mechanical (1, LT-001);
    // the accept-overdue hand-over (LT-003) is shown apart as "+1 accept overdue". The admin's Late still has both (3).
    const want = user === "admin" ? 3 : 1;
    const seen = [counts.chip, ...counts.parts, counts.sumLate, counts.delay].filter((x) => x != null);
    ok(tag + `every visible late count is ${want} (${JSON.stringify(counts)})`, seen.length > 0 && seen.every((x) => x === want));
    if (user !== "admin") {
      // the Today line, or (a head / phone: the Today line sits inside My work) the My work summary
      const over = await p.evaluate(() => [...[...document.querySelectorAll('[data-today-part="acceptOverdue"]')].map((e) => Number(e.getAttribute("data-n"))),
        ...[...document.querySelectorAll("[data-mywork-summary]")].map((e) => (/\+(\d+) accept overdue/.exec(e.textContent || "") || [])[1]).filter(Boolean).map(Number)]);
      ok(tag + `"+1 accept overdue" apart from late (${JSON.stringify(over)})`, over.length > 0 && over.every((x) => x === 1));
    }
    if (user === "admin") {
      ok(tag + "the late chip counts late machines, not the On HOLD list", counts.chip === 3 && !counts.holdChip);
      ok(tag + "'Late right now' (delay card) agrees", counts.delay === 3 || counts.delay === null);
      await p.locator('[data-mt-today-chip="late"]').click(); await settle(p, 900);
      const ids = (await p.locator(".mt-list-card").evaluateAll((els) => els.map((e) => e.getAttribute("data-mt-mid")))).sort();
      ok(tag + "tapping 'late' lists exactly the late machines (1, 3, 5)", JSON.stringify(ids) === JSON.stringify(["1", "3", "5"]), JSON.stringify(ids));
      const chipH = await p.locator('[data-mt-today-chip="late"]').evaluate((e) => e.getBoundingClientRect().height);
      ok(tag + "late chip >= 44 px", chipH >= 44, String(chipH));
    } else {
      ok(tag + "My work says 1 late (hold and accept overdue not counted as late)", counts.sumLate === 1 || counts.sumLate === null, String(counts.sumLate));
    }

    // ── 2. parts machines are waiting for ──
    const panel = p.locator("[data-parts-blocking]");
    if (user === "mech") {
      ok(tag + "a plain worker does not see the parts panel", await panel.count() === 0);
    } else {
      ok(tag + "parts panel is shown", await panel.count() === 1);
      const exp = await p.locator("[data-parts-blocking-toggle]").getAttribute("aria-expanded");
      ok(tag + (W < 768 ? "collapsed by default on a phone" : "open by default on a laptop"), exp === (W < 768 ? "false" : "true"), exp);
      if (exp === "false") { await p.locator("[data-parts-blocking-toggle]").click(); await p.waitForTimeout(300); }
      const row = p.locator('[data-parts-blocking-row="GBX"]');
      const txt = (await row.innerText()).replace(/\s+/g, " ");
      ok(tag + "'Gearbox — 2 machines waiting · 1 in stock'", /Gearbox/.test(txt) && /2 machines waiting · 1 in stock/.test(txt), txt);
      const first = await p.locator("[data-parts-blocking-row]").first().getAttribute("data-parts-blocking-row");
      ok(tag + "the part blocking most machines is first", first === "GBX", first);
      const geo = await p.evaluate(() => {
        const els = [...document.querySelectorAll("[data-parts-blocking] button")];
        const small = [...document.querySelectorAll("[data-parts-blocking] *")].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12);
        return { minH: Math.min(...els.map((e) => e.getBoundingClientRect().height)), small: small.length };
      });
      ok(tag + "panel taps >= 44 px and no text under 12 px", geo.minH >= 44 && geo.small === 0, JSON.stringify(geo));
      await row.click(); await settle(p, 900);
      if (user === "admin") {
        const ids = (await p.locator(".mt-list-card").evaluateAll((els) => els.map((e) => e.getAttribute("data-mt-mid")))).sort();
        ok(tag + "tapping the part lists exactly its machines (1, 4)", JSON.stringify(ids) === JSON.stringify(["1", "4"]), JSON.stringify(ids));
        ok(tag + "header says what is shown", /Waiting for a part/.test(await p.locator("[data-view-header]").innerText()));
      } else {
        ok(tag + "tapping the part marks it picked", (await row.getAttribute("aria-pressed")) === "true");
      }
    }

    // ── 3. checklist progress ──
    if (user === "admin") { await p.locator("[data-view-clear]").click().catch(() => {}); await settle(p, 700); }
    const prog = p.locator('[data-checklist-progress="10/12"]').first();
    await prog.scrollIntoViewIfNeeded().catch(() => {});
    ok(tag + "card shows checklist progress '· 10/12' for the current department", await prog.count() === 1 && /· 10\/12/.test(await prog.innerText()));
    const inBtn = await prog.evaluate((e) => { const bt = e.closest("button"); const fs = parseFloat(getComputedStyle(e).fontSize); return { inBtn: !!bt, fs, h: bt ? bt.getBoundingClientRect().height : 0, fits: bt ? bt.scrollWidth <= bt.clientWidth + 1 : false }; }).catch(() => ({}));
    ok(tag + "it sits inside the existing Fill checklist button (no extra row), >= 12 px, not clipped", inBtn.inBtn && inBtn.fs >= 12 && inBtn.fits, JSON.stringify(inBtn));
    if (W < 768) ok(tag + "button still >= 44 px on a phone", inBtn.h >= 44, String(inBtn.h));
    ok(tag + "no 'Checklist' progress on cards with no response yet", await p.locator("[data-checklist-progress]").count() === 1);

    ok(tag + "no sideways scroll", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    ok(tag + "no 'Something went wrong'", !(await p.locator("body").innerText()).includes("Something went wrong"));
    ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
}
await done({ close: async () => {} });
