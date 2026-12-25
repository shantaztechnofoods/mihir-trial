// tests/e2e/mt-factory-line.mjs — Machine Tracker world-class P1 (LOCAL TEST DATA ONLY).
// Owner approval 2026-12-24 16:30 IST: "पूरा मशीन ट्रैकर मुझे ए टू जेड बना के दो, इसमें बहुत ज़्यादा इम्प्रोवाइज़ कर दो,
// ऑपरेशन स्मूथ से लेके सब कुछ" (UI only — no counting / workflow / permission rule changed).
// NEVER-AGAIN guards:
//  1. Factory line: for EVERY stage box, the number on the box == the machines in the list its tap opens
//     (single cards + members of joined cards), at 1366 and 390. (Old page: tile numbers and lists disagreed.)
//  2. Page order (admin, owner 2026-12-25 10:37): Issue a BOM → Production Rack View → Factory line + Needs action → machines list.
//  3. Needs action: each kind's ONE button opens the right existing sheet (Release hold → the Release ON HOLD
//     sheet, Accept → the Accept sheet, Send → the Finish sheet, Show jobs → the Pending jobs sheet).
//  4. Worker phone 390×844: the first main button (Accept / Finish) of a Mechanical, Assembly and Trial worker
//     is inside the first screen (top ≤ 700 px) with no scroll. (Old: 868–1107 px.)
//  5. Each card has one status band; red for late / ON HOLD, amber for waiting.
import { launch, login, makeOk, settle } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
export const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
    { id: "u_asm", username: "asm", password: pw("asm123"), fullName: "Suresh (Assembly)", role: "Production", status: "active", departments: ["Assembly"] },
    { id: "u_trial", username: "trial", password: pw("trial123"), fullName: "Mahesh (Trial)", role: "Production", status: "active", departments: ["Trial"] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({
    "HKM-15": { label: "HAND MADE ROTI MAKER", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] },
    "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] },
  }));
  const m = (id, key, sn, dept, extra = {}) => ({ id, bomKey: key, bomLabel: key === "M-10" ? "Kneading Machine 10kg" : "HAND MADE ROTI MAKER", serialNo: sn, stage: dept, status: "active", currentDepartment: dept, departmentEnteredAt: h(2), createdDate: "10 Dec 2026", history: [], ...extra });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, "HKM-15", "HKM15-001", "Mechanical", { departmentEnteredAt: h(240), deptDurations: { Mechanical: { minutes: 1440 } } }),   // late
    m(2, "M-10", "SN-202", "Mechanical", { holdActive: true, holdReason: "Waiting for motor", holdBy: "u_mech", holdAt: h(1) }),     // on hold
    m(3, "M-10", "SN-203", "Electrical", { pendingHandoverId: 31 }),                                                                  // waiting for Mechanical? (sent back)
    m(4, "HKM-15", "HKM15-004", "Trial"),                                                                                              // open job → blocked from Ready
    m(5, "HKM-15", "HKM15-005", "Assembly"),
    m(6, "M-10", "SN-206", "Electrical"),
    m(7, "M-10", "SN-207", "Assembly", { pendingHandoverId: 32 }),                                                                     // → Mechanical, to accept
    m(8, "HKM-15", "HKM15-008", "Mechanical", { pendingHandoverId: 33 }),                                                              // → Electrical
    m(9, "HKM-15", "HKM15-009", "Electrical", { pendingHandoverId: 34 }),                                                              // → Trial
    m(10, "M-10", "SN-210", "Trial", { status: "completed", stage: "Ready", currentDepartment: "Ready", completedDate: h(20) }),       // Ready
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 31, machineId: 3, bomKey: "M-10", serialNo: "SN-203", fromDepartment: "Electrical", toDepartment: "Mechanical", status: "pending", sentAt: h(0.5), acceptTimeoutMinutes: 120 },
    { id: 32, machineId: 7, bomKey: "M-10", serialNo: "SN-207", fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: h(0.3), acceptTimeoutMinutes: 120 },
    { id: 33, machineId: 8, bomKey: "HKM-15", serialNo: "HKM15-008", fromDepartment: "Mechanical", toDepartment: "Electrical", status: "pending", sentAt: h(0.2), acceptTimeoutMinutes: 120 },
    { id: 34, machineId: 9, bomKey: "HKM-15", serialNo: "HKM15-009", fromDepartment: "Electrical", toDepartment: "Trial", status: "pending", sentAt: h(0.4), acceptTimeoutMinutes: 120 },
  ]));
  const j = (id, machineId, o) => ({ id, machineId, assignedDepartment: "Mechanical", raisedInDepartment: "Mechanical", kind: "fault", status: "open", raisedAt: h(3), receivedQty: 0, receipts: [], ...o });
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    j(1, 4, { description: "Belt guard rattles", raisedInDepartment: "Trial" }),
  ]));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "GBX", name: "Gearbox", unit: "Nos", stock: 5, min: 1, status: "ok", trend: [0, 0, 0, 0, 0], history: [], isCritical: false }] }));
  localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]");
  for (const u of ["super_admin_001", "u_mech", "u_asm", "u_trial"]) localStorage.setItem(`erp_ready_seen_${u}`, String(Date.now() + 3600e3));   // the Ready popup was seen
};
const gotoMT = async (p) => { await p.evaluate(() => { const b = [...document.querySelectorAll("button, a")].find((x) => /^Machine Tracker/.test((x.textContent || "").trim())); if (b) b.click(); }); await settle(p, 1500); };
// machines drawn in the list: single cards + members of joined cards
const listCount = (p) => p.evaluate(() => {
  const vis = (e) => e.getBoundingClientRect().height > 0;
  const singles = [...document.querySelectorAll(".mt-list-card")].filter((e) => vis(e) && !e.closest("[data-mt-group]")).length;
  const groups = [...document.querySelectorAll("[data-mt-group]")].filter(vis).reduce((a, g) => a + Number(g.getAttribute("data-mt-group-size") || 0), 0);
  return singles + groups;
});

if (process.argv[1] && process.argv[1].endsWith("mt-factory-line.mjs")) {
  // ── 1 + 2 + 3 + 5: admin at 1366 and 390 ──
  for (const [W, H] of [[1366, 768], [390, 844]]) {
    const { b, p, errs } = await launch(seed, { width: W, height: H });
    await login(p, "admin", "admin123"); await gotoMT(p);
    await p.waitForSelector("[data-mtf-line]", { timeout: 8000 }).catch(() => {});
    await p.waitForSelector("[data-mt-rack-section]", { timeout: 6000 }).catch(() => {});
    const keys = await p.evaluate(() => [...document.querySelectorAll("[data-mtf-stage]")].map((e) => [e.getAttribute("data-mtf-stage"), Number(e.getAttribute("data-mtf-n"))]));
    ok(`${W} admin: Factory line shows 6 stages (On rack, Assembly, Mechanical, Electrical, Trial, Ready)`, keys.length === 6, JSON.stringify(keys));
    let tapped = 0;
    for (const [k, n] of keys) {
      if (!n) continue;
      await p.locator(`[data-mtf-stage="${k}"]`).click(); await settle(p, 1500); await p.waitForTimeout(250);
      const got = await listCount(p);
      ok(`${W} admin: "${k}" box says ${n} and its list shows ${got}`, got === n);
      const pressed = await p.locator(`[data-mtf-stage="${k}"]`).getAttribute("aria-pressed");
      ok(`${W} admin: "${k}" box is marked selected after the tap`, pressed === "true");
      tapped += 1;
    }
    ok(`${W} admin: at least 4 stages were tapped and checked`, tapped >= 4, String(tapped));
    // back to every machine: tap the selected box again
    const last = keys.filter(([, n]) => n).pop();
    if (last) { await p.locator(`[data-mtf-stage="${last[0]}"]`).click(); await settle(p, 1200); }
    // 2. page order
    await p.locator(".mt-premium").evaluate((e) => e.scrollTo({ top: 0 })); await p.waitForTimeout(200);
    // 2026-12-25 10:37 (owner: "BOM मुझे ऊपर से ही बनाना है, रैक मुझे इसके नीचे ही देखना है, वैसे ही करना है"): the ORIGINAL order —
    // Issue a BOM on top, Production Rack View below it; the Factory line + Needs action are one block directly above the list.
    const order = await p.evaluate(() => ["#mt-bom-section", "[data-mt-rack-section]", "[data-mtf-line]", "[data-mtf-needs]", "[data-view-header]"].map((s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top) : null; }));
    ok(`${W} admin: order Issue a BOM → Production Rack → Factory line → Needs action → machines`, order.every((y) => y != null) && order.every((y, i) => i === 0 || y > order[i - 1]), JSON.stringify(order));
    const css = await p.evaluate(() => [...document.querySelectorAll("[data-mtf-flow] > *")].map((e) => getComputedStyle(e).order).filter((o) => o !== "0"));
    ok(`${W} admin: no CSS re-ordering of the page sections`, css.length === 0, JSON.stringify(css));
    // 5. bands
    const bands = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll(".mt-list-card")].map((c) => [c.getAttribute("data-mt-mid"), c.querySelectorAll("[data-mtf-band]").length === 1 ? c.querySelector("[data-mtf-band]").getAttribute("data-mtf-band") : "n" + c.querySelectorAll("[data-mtf-band]").length])));
    ok(`${W} admin: every card has exactly one status band`, Object.values(bands).length > 0 && Object.values(bands).every((v) => ["go", "wait", "stop"].includes(v)), JSON.stringify(bands));
    ok(`${W} admin: late machine (1) and held machine (2) have a red band; waiting machine (7) amber`, bands["1"] === "stop" && bands["2"] === "stop" && bands["7"] === "wait", JSON.stringify(bands));
    // 3. Needs action buttons open the right sheet
    if (await p.locator(".mtf-more").count()) { await p.locator(".mtf-more").evaluate((e) => e.scrollIntoView({ block: "center" })); await p.locator(".mtf-more").click(); await settle(p, 600); }   // "+N more" (centred: the sticky page header must not cover it)
    const kinds = await p.evaluate(() => [...document.querySelectorAll("[data-mtf-row]")].map((r) => r.getAttribute("data-mtf-row")));
    ok(`${W} admin: Needs action lists hold, late, block, accept and ready rows`, ["hold", "late", "block", "accept", "ready"].every((k) => kinds.includes(k)), JSON.stringify(kinds));
    const sheets = [
      ["release", "Release", /Release/i],
      ["finish", "Finish", /Finish|Send|Transfer/i],
      ["accept", "Accept", /Accept/i],
      ["jobs", "jobs", /Called|job|pending/i],   // the machine's Pending jobs sheet is titled "Called for this machine"
    ];
    for (const [act, name, re] of sheets) {
      const btn = p.locator(`[data-mtf-act="${act}"]:not([disabled])`).first();
      if (!(await btn.count())) { ok(`${W} admin: Needs action has an enabled ${name} button`, false); continue; }
      await btn.evaluate((e) => e.scrollIntoView({ block: "center" })); await btn.click(); await settle(p, 1200); await p.waitForTimeout(300);
      const dlg = await p.evaluate(() => { const d = [...document.querySelectorAll(".modal-backdrop, [role=dialog]")].filter((e) => !e.closest("#mt-ghost-host") && e.getBoundingClientRect().height > 0); return d.map((e) => (e.querySelector("h1,h2,h3,[id$='title']") || e).textContent.trim().slice(0, 80)); });
      ok(`${W} admin: Needs action "${name}" opens its sheet`, dlg.length > 0 && dlg.some((t) => re.test(t)), JSON.stringify(dlg));
      await p.keyboard.press("Escape"); await settle(p, 800); await p.waitForTimeout(300);
      if (await p.locator(".modal-backdrop").count()) { await p.keyboard.press("Escape"); await p.waitForTimeout(300); }
    }
    ok(`${W} admin: no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    ok(`${W} admin: no page errors`, errs.length === 0, errs.join(" | "));
    await b.close();
  }
  // ── 4: worker phone, first main button inside the first screen ──
  for (const [u, pass, dept] of [["mech", "mech123", "Mechanical"], ["asm", "asm123", "Assembly"], ["trial", "trial123", "Trial"]]) {
    const { b, p, errs } = await launch(seed, { width: 390, height: 844 });
    await login(p, u, pass); await gotoMT(p);
    await p.waitForSelector(".wu-card", { timeout: 8000 }).catch(() => {});
    await settle(p, 1200);
    const top = await p.evaluate(() => {
      const main = [...document.querySelectorAll(".wu-card button")].filter((x) => x.getBoundingClientRect().height > 0 && !x.disabled && /^(Accept|Finish|Send|Start)/.test((x.textContent || "").trim()));
      const first = main.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
      return first ? { top: Math.round(first.getBoundingClientRect().top), text: first.textContent.trim().slice(0, 40), h: Math.round(first.getBoundingClientRect().height) } : null;
    });
    ok(`390 ${dept} worker: first main button is inside the first screen (top ≤ 700)`, !!top && top.top <= 700 && top.top >= 0, JSON.stringify(top));
    ok(`390 ${dept} worker: that button is at least 44 px tall`, !!top && top.h >= 44, JSON.stringify(top));
    const route = await p.locator("[data-staff-route]").count();
    ok(`390 ${dept} worker: the route counter (one summary) is shown`, route === 1);
    ok(`390 ${dept} worker: no page errors`, errs.length === 0, errs.join(" | "));
    await b.close();
  }
  const { b } = await launch(null, { width: 400, height: 300 });
  await done(b);
}
