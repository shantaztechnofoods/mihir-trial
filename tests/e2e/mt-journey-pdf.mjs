// tests/e2e/mt-journey-pdf.mjs — owner 2026-12-18 11:13 (item 1, "machine journey") and 11:22 (item 15,
// internal History PDF, "15 wala hamare lie chahie customer ko vo nai dena he"). NEVER-AGAIN guards at 390, 1366 and 1920,
// option B (2026-12-18): on a phone the line + History PDF live inside the opened History panel, never on the card;
// admin and staff:
//  1. the Active Builds card shows the journey line; its numbers are the seeded hand-over times
//     (Assembly 3 days · Mechanical 5 days 2 h), the live department is timed from departmentEnteredAt;
//     a department with no recorded time gets NO segment (never a guess);
//  2. the bar is one line and under 28 px tall; its tap area and History PDF are >= 44 px on a phone; text >= 12 px;
//  3. hover (title) and tap show the exact dates in IST;
//  4. History PDF: visible for admin, never for staff; it opens without errors, says "Internal — not for customer",
//     lists the steps, the hold reason, the pending job, the checklist and the photo, and Print calls window.print
//     with the internal file name; the records row (Customer report · Edit serials · History · Delete) is unchanged;
//  5. no page errors, no sideways scroll.
import { launch, login, makeOk, settle } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const gotoMachineTracker = async (p) => { await p.evaluate(() => { const b = [...document.querySelectorAll("button, a")].find((x) => /^Machine Tracker/.test((x.textContent || "").trim())); if (b) b.click(); }); await settle(p, 1500); };

const D = 1440;
const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] } }));
  const m = (id, sn, dept, extra = {}) => ({ id, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: sn, stage: dept, status: "active", currentDepartment: dept, departmentEnteredAt: h(3), createdDate: "1 Dec 2026", history: [], ...extra });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, "SN-J01", "Electrical", { history: [{ stage: "Mechanical", date: "4 Dec 2026", note: "Gearbox aligned twice" }] }),
    m(2, "SN-J02", "Mechanical", { departmentEnteredAt: h(30) }),
    m(3, "SN-J03", "Assembly", { departmentEnteredAt: null }),
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 11, machineId: 1, fromDepartment: "Assembly", toDepartment: "Mechanical", status: "accepted", sentAt: h(260), acceptedAt: h(259), actualDurationMinutes: 3 * 1440, mainEmployeeName: "Suresh A", acceptedByName: "Ramesh M", acceptTimeoutMinutes: 120,
      mainEmployeeSignatureSvg: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="20"><path d="M2 10 L78 12" stroke="black"/></svg>' },
    { id: 12, machineId: 1, fromDepartment: "Mechanical", toDepartment: "Electrical", status: "accepted", sentAt: h(4), acceptedAt: h(3), actualDurationMinutes: 5 * 1440 + 120, mainEmployeeName: "Ramesh M", acceptedByName: "Vikas E", acceptTimeoutMinutes: 120 },
    // machine 2: its Assembly time was never recorded → no Assembly segment (never guessed)
    { id: 21, machineId: 2, fromDepartment: "Assembly", toDepartment: "Mechanical", status: "accepted", sentAt: h(31), acceptedAt: h(30), acceptTimeoutMinutes: 120 },
  ]));
  localStorage.setItem("erp_audit", JSON.stringify([
    { id: 901, ts: h(100), type: "machine_hold_set", user: "Super Admin", ref: "M-10", details: { machineId: 1, department: "Mechanical", reason: "Waiting for motor coupling" } },
    { id: 902, ts: h(90), type: "machine_hold_released", user: "Super Admin", ref: "M-10", details: { machineId: 1, reason: "Coupling fitted" } },
  ]));
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    { id: 1, machineId: 1, assignedDepartment: "Mechanical", raisedInDepartment: "Electrical", kind: "fault", status: "open", raisedAt: h(2), receivedQty: 0, receipts: [], description: "Belt guard rattles" },
  ]));
  localStorage.setItem("erp_checklist_responses", JSON.stringify([
    { id: 501, machineId: 1, handoverId: 12, department: "Mechanical", templateName: "Mechanical checks", stage: "before_dispatch", answers: [{ label: "Belt tension", checked: true }, { label: "Bolts tight", checked: false, remark: "two bolts short" }], submittedAt: h(4) },
  ]));
  localStorage.setItem("erp_attachments", JSON.stringify([
    { id: 701, machineId: 1, department: "Mechanical", stage: "Mechanical", kind: "photo", storagePath: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", fileName: "gearbox.png", mimeType: "image/png", caption: "Gearbox fitted", uploadedAt: h(5) },
  ]));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "GBX", name: "Gearbox", unit: "Nos", stock: 5, min: 1, status: "safe", trend: [0, 0, 0, 0, 0], history: [], isCritical: false }] }));
  localStorage.setItem("erp_dept_ratings", "[]");
};

for (const [W, H] of [[390, 844], [1366, 900], [1920, 1080]]) {
  for (const [user, pass] of [["admin", "admin123"], ["mech", "mech123"]]) {
    const tag = `[${W} ${user}] `;
    const { b, p, errs } = await launch(seed, { width: 1200, height: 1000 });
    await login(p, user, pass); await gotoMachineTracker(p);
    await p.setViewportSize({ width: W, height: H }); await settle(p, 900);
    ok(tag + "no sideways scroll", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

    if (user === "admin") {
      const card = p.locator('.mt-list-card[data-mt-mid="1"]');
      await card.waitFor({ timeout: 15000 }).catch(() => {});
      await card.scrollIntoViewIfNeeded().catch(() => {}); await p.waitForTimeout(150);
      const phone = W < 768;
      // option B (2026-12-18): a phone card never carries the line (card heights = main); History opens it
      const openLine = async (id) => {
        const c = p.locator(`.mt-list-card[data-mt-mid="${id}"]`);
        if (phone && (await c.locator("[data-journey]").count()) === 0) { await c.locator("[data-card-history]").click(); await p.waitForTimeout(400); }
        return c;
      };
      if (phone) {
        ok(tag + "phone: no journey line on any collapsed card", (await p.locator('.mt-list-card [data-journey]').count()) === 0);
        const recRow = await card.evaluate((c) => { const r = [...c.querySelectorAll('.mt-card-actions > [data-card-customer-report], .mt-card-actions > .rcs-card-btn, .mt-card-actions > [data-card-history], .mt-card-actions > [data-card-delete]')]; return { n: r.length, rows: new Set(r.map((e) => Math.round(e.getBoundingClientRect().top))).size }; });
        ok(tag + "Customer report · Edit serials · History · Delete still one row", recRow.n === 4 && recRow.rows === 1, JSON.stringify(recRow));
        await openLine(1);
        ok(tag + "phone: the line sits inside the opened History panel", (await card.locator('[data-journey-place="history"]').count()) === 1 && (await card.locator('[data-journey-place="card"]').count()) === 0);
      } else {
        ok(tag + "laptop: the line sits on the card, not in History", (await card.locator('[data-journey-place="card"]').count()) === 1 && (await card.locator('[data-journey-place="history"]').count()) === 0);
      }
      // 1. numbers = the seeded hand-over times
      const segs = await card.locator("[data-jseg]").evaluateAll((els) => els.map((e) => ({ d: e.getAttribute("data-jseg"), min: Number(e.getAttribute("data-jmin")), live: e.hasAttribute("data-jlive"), t: e.textContent.replace(/\s+/g, " ").trim(), icon: !!e.querySelector("[data-stage-icon]") })));
      ok(tag + "journey bar visible on the card", segs.length >= 2, JSON.stringify(segs));
      ok(tag + "Assembly = the recorded 3 days", segs[0] && segs[0].d === "Assembly" && segs[0].min === 3 * D && /Assembly 3 days$/.test(segs[0].t), JSON.stringify(segs[0]));
      ok(tag + "Mechanical = the recorded 5 days 2 h", segs[1] && segs[1].d === "Mechanical" && segs[1].min === 5 * D + 120 && /Mechanical 5 days 2 h$/.test(segs[1].t), JSON.stringify(segs[1]));
      ok(tag + "Electrical (now) timed from departmentEnteredAt: 0-3 h, live, or absent on a closed day", segs.length === 2 || (segs[2].d === "Electrical" && segs[2].live && segs[2].min > 0 && segs[2].min <= 181 && segs.length === 3), JSON.stringify(segs[2] || null));
      ok(tag + "every segment carries its department icon", segs.every((s) => s.icon));
      const m2 = await (await openLine(2)).locator("[data-jseg]").evaluateAll((els) => els.map((e) => e.getAttribute("data-jseg")));
      ok(tag + "an unrecorded department gets no segment (machine 2: no Assembly)", !m2.includes("Assembly"), JSON.stringify(m2));
      await openLine(3);
      ok(tag + "no data → no bar, a plain note (machine 3)", (await p.locator('.mt-list-card[data-mt-mid="3"] [data-jseg]').count()) === 0 && /No department times recorded yet/.test(await p.locator('.mt-list-card[data-mt-mid="3"] [data-journey]').innerText().catch(() => "")));
      // 2. compact (back on machine 1)
      if (phone) { await openLine(1); await card.scrollIntoViewIfNeeded().catch(() => {}); }
      const geo = await card.evaluate((c) => {
        const s = c.querySelector(".mt-journey-s"), strip = c.querySelector(".mt-journey-strip"), txt = c.querySelector(".mt-journey-txt"), pdf = c.querySelector("[data-card-history-pdf]");
        const rs = strip.getBoundingClientRect(), rt = txt.getBoundingClientRect(), rp = pdf.getBoundingClientRect(), rsum = s.getBoundingClientRect();
        const small = [...c.querySelectorAll("[data-journey] *")].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).map((e) => parseFloat(getComputedStyle(e).fontSize)).filter((f) => f < 12);
        return { barH: Math.round(rt.bottom - rs.top), txtH: Math.round(rt.height), tapH: Math.round(rsum.height), pdfH: Math.round(rp.height), small };
      });
      ok(tag + `bar is one line and under 28 px (${geo.barH} px)`, geo.barH < 28 && geo.txtH <= 17, JSON.stringify(geo));
      ok(tag + `tap area and History PDF >= ${W < 768 ? 44 : 32} px`, geo.tapH >= (W < 768 ? 44 : 32) && geo.pdfH >= (W < 768 ? 44 : 32), JSON.stringify(geo));
      ok(tag + "no journey text under 12 px", geo.small.length === 0, JSON.stringify(geo.small));
      // 3. hover title + tap → exact IST dates
      const title = await card.locator(".mt-journey-s").getAttribute("title");
      ok(tag + "hover shows the exact dates in IST", /Assembly: — → .+ IST/.test(title || "") && /Mechanical: .+ IST → .+ IST · 5 days 2 h/.test(title || ""), title);
      await card.locator(".mt-journey-s").click(); await p.waitForTimeout(200);
      const dates = await card.locator("[data-journey-dates]").innerText().catch(() => "");
      ok(tag + "tap opens the IST dates list", (await card.locator("[data-journey-dates]").isVisible()) && /IST/.test(dates) && /Mechanical/.test(dates), dates);
      await card.locator(".mt-journey-s").click(); await p.waitForTimeout(150);
      // 4. History PDF
      ok(tag + (phone ? "History PDF visible in the opened History (admin)" : "History PDF visible for admin on every card"), (await p.locator("[data-card-history-pdf]").count()) === (phone ? 1 : 3));
      ok(tag + "History button still there", (await card.locator("[data-card-history]").count()) === 1);
      await p.evaluate(() => { window.__prints = []; window.print = () => { window.__prints.push({ title: document.title, cls: document.body.className }); window.dispatchEvent(new Event("afterprint")); }; });
      await card.locator("[data-card-history-pdf]").click();
      const sheet = p.locator("[data-history-pdf-sheet]");
      await sheet.waitFor({ timeout: 15000 }).catch(() => {});
      const txt = await sheet.innerText().catch(() => "");
      ok(tag + "History PDF opens", await sheet.isVisible().catch(() => false));
      ok(tag + "marked Internal — not for customer", /Internal — not for customer/.test(txt));
      ok(tag + "machine, serial, customer facts", /Kneading Machine 10kg/.test(txt) && /SN-J01/.test(txt) && /Customer/.test(txt));
      const steps = await p.locator("[data-history-pdf-step]").evaluateAll((els) => els.map((e) => e.getAttribute("data-history-pdf-step")));
      ok(tag + "every department step listed", steps.join(",") === "Assembly,Mechanical,Electrical", JSON.stringify(steps));
      ok(tag + "who accepted / finished + signature", /Suresh A/.test(txt) && /Vikas E/.test(txt) && (await p.locator("[data-history-pdf-journey] img.mhp-sig").count()) >= 1);
      ok(tag + "entered / left dates in IST + time", /IST/.test(await p.locator('[data-history-pdf-step="Mechanical"]').innerText()) && /5 days 2 h/.test(await p.locator('[data-history-pdf-step="Mechanical"]').innerText()));
      ok(tag + "hold with its reason", /Waiting for motor coupling/.test(await p.locator("[data-history-pdf-holds]").innerText()));
      ok(tag + "pending job / call", /Belt guard rattles/.test(await p.locator("[data-history-pdf-jobs]").innerText()) && /Call/.test(await p.locator("[data-history-pdf-jobs]").innerText()));
      ok(tag + "checklist results", /Bolts tight — two bolts short/.test(await p.locator("[data-history-pdf-checks]").innerText()));
      ok(tag + "photo thumbnail", (await p.locator("[data-history-pdf-photos] img").count()) === 1);
      const pdfSmall = await sheet.evaluate((s) => [...s.querySelectorAll("*")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).map((e) => parseFloat(getComputedStyle(e).fontSize)).filter((f) => f < 12));
      ok(tag + "no PDF text under 12 px", pdfSmall.length === 0, JSON.stringify(pdfSmall.slice(0, 5)));
      if (W < 768) {
        const btns = await p.locator(".mhp-bar button").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
        ok(tag + "PDF bar buttons >= 44 px on a phone", btns.every((x) => x >= 44), JSON.stringify(btns));
      }
      await p.locator("[data-history-pdf-print]").click(); await p.waitForTimeout(200);
      const prints = await p.evaluate(() => window.__prints);
      ok(tag + "Print / Save PDF prints with the internal file name", prints.length === 1 && prints[0].title === "MH-M-10-SN-J01-internal" && /print-mt-history/.test(prints[0].cls), JSON.stringify(prints));
      ok(tag + "print class cleared after printing", !(await p.evaluate(() => document.body.classList.contains("print-mt-history"))));
      await p.locator("[data-history-pdf-back]").click(); await p.waitForTimeout(200);
      ok(tag + "Back closes the PDF", (await p.locator("[data-history-pdf-sheet]").count()) === 0);
    } else {
      await p.waitForTimeout(500);
      ok(tag + "staff: History PDF never shown", (await p.locator("[data-card-history-pdf]").count()) === 0);
      ok(tag + "staff: no History PDF sheet", (await p.locator("[data-history-pdf-sheet]").count()) === 0);
    }
    ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
}
await done({ close: async () => {} });
