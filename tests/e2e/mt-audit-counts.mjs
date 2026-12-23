// tests/e2e/mt-audit-counts.mjs — Machine Tracker audit 2026-12-23 batch A (LOCAL TEST DATA ONLY).
// Owner 2026-12-23 11:26: "aapke hisab se best decision le lo aap ohkey is me" (MT audit fixes).
// NEVER-AGAIN guards at 390 and 1366 (each FAILS on origin/main fe14364):
//  C1  admin: the On HOLD tile, the My work "On hold" chip and the Today line's "on hold" are ONE number (manual
//      holds); the tile's list holds no accept-overdue machine; that machine is in Late and its card says "Accept overdue".
//  C2  Mechanical worker: header, Today line and the My work chip show ONE late number; the accept-overdue hand-over is
//      "+1 accept overdue" (header, Today line, accept chip) and never inside "late".
//  C3  Production Head picked as head of Mechanical + Electrical: Late / Waiting to accept / On hold rows for Mechanical,
//      each landing on a card in "Departments you head"; his summary never says "0 machines".
//  C4  Trial worker: a Trial machine with an open Mechanical job shows Finish → Ready DISABLED with the reason and
//      "Show job", which opens the machine's Pending jobs sheet.
//  M2  admin: a search with no match says "No machines match '<text>'" and Clear search brings the cards back.
// Also: no sideways scroll, no page error.
import { launchAt, login, makeOk, settle } from "./lib/helpers.mjs";
import { FIXED_WORKING_NOW } from "./lib/clock.mjs";

const { ok, done } = makeOk();
const SIZES = [[390, 844], [1366, 768]];
const launch = (viewport) => launchAt(seed, viewport, FIXED_WORKING_NOW);

const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
    { id: "u_ph", username: "ph", password: pw("ph123"), fullName: "Prakash (Production Head)", role: "Production Head", status: "active", departments: [] },
    { id: "u_trial", username: "trial", password: pw("trial123"), fullName: "Tarun (Trial)", role: "Production", status: "active", departments: ["Trial"] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_settings", JSON.stringify({ departmentHeads: { Mechanical: { userId: "u_ph", name: "Prakash" }, Electrical: { userId: "u_ph", name: "Prakash" } } }));
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 0, items: [] }, "HKM-15": { label: "HAND MADE ROTI MAKER", rackCapacity: 0, items: [] } }));
  const m = (id, key, sn, dept, extra = {}) => ({ id, bomKey: key, bomLabel: key === "M-10" ? "Kneading Machine 10kg" : "HAND MADE ROTI MAKER", serialNo: sn, stage: dept, status: "active", currentDepartment: dept, departmentEnteredAt: h(2), createdDate: "10 Dec 2026", history: [], ...extra });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, "HKM-15", "SN-A01", "Mechanical", { departmentEnteredAt: h(30), deptDurations: { Mechanical: { minutes: 600 } } }),                 // late in Mechanical
    m(2, "M-10", "SN-A02", "Mechanical", { holdActive: true, holdReason: "Waiting for motor", holdBy: "u_mech", holdAt: h(1) }),              // ON HOLD (manual)
    m(3, "M-10", "SN-A03", "Electrical", { pendingHandoverId: 31 }),                                                                         // accept overdue → Mechanical
    m(4, "M-10", "SN-A04", "Electrical", { pendingHandoverId: 32 }),                                                                         // to accept → Mechanical, in time
    m(6, "M-10", "SN-A06", "Electrical"),
    m(10, "HKM-15", "SN-T10", "Trial"),                                                                                                       // Trial, open Mechanical job
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 31, machineId: 3, bomKey: "M-10", serialNo: "SN-A03", fromDepartment: "Electrical", toDepartment: "Mechanical", status: "pending", sentAt: h(5), acceptTimeoutMinutes: 120 },
    { id: 32, machineId: 4, bomKey: "M-10", serialNo: "SN-A04", fromDepartment: "Electrical", toDepartment: "Mechanical", status: "pending", sentAt: h(0.5), acceptTimeoutMinutes: 120 },
  ]));
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    { id: 9, machineId: 10, assignedDepartment: "Mechanical", raisedInDepartment: "Trial", kind: "fault", status: "open", raisedAt: h(3), description: "Belt guard rattles", receivedQty: 0, receipts: [] },
  ]));
  for (const k of ["erp_dept_ratings", "erp_attachments", "erp_checklist_responses", "erp_checklist_templates"]) localStorage.setItem(k, "[]");
  localStorage.setItem("erp_arrival_alert", "0");
};

const gotoMT = async (p) => {
  for (let i = 0; i < 4; i++) {
    await p.evaluate(() => { const b = [...document.querySelectorAll("button, a")].find((x) => /^Machine Tracker/.test((x.textContent || "").trim())); if (b) b.click(); });
    await settle(p, 1500);
    if (await p.locator(".mt-premium").count()) return;
    await p.waitForTimeout(800);
  }
};
const closeBanner = (p) => p.locator("[data-arrival-banner] .arrival-banner-close").click({ timeout: 800 }).catch(() => {});
const num = (s) => { const m = /\d+/.exec(String(s || "")); return m ? Number(m[0]) : null; };
const attrN = async (p, sel, attr = "data-n") => { const l = p.locator(sel); return (await l.count()) ? Number(await l.first().getAttribute(attr)) : null; };
const visibleText = (p, sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.innerText.replace(/\s+/g, " ").trim()), sel);
const visibleN = (p, sel, attr = "data-n") => p.evaluate(([sel, attr]) => [...document.querySelectorAll(sel)].filter((e) => e.getBoundingClientRect().height > 0).map((e) => Number(e.getAttribute(attr))), [sel, attr]);
const noSideScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const listIds = (p) => p.locator(".mt-list-card").evaluateAll((els) => els.map((e) => e.getAttribute("data-mt-mid")).sort());

for (const [W, H] of SIZES) {
  // ── C1 + M2: admin ──
  {
    const t = `[${W} admin] `;
    const { b, p, errs } = await launch({ width: W, height: H });
    await login(p, "admin", "admin123"); await gotoMT(p);
    await p.waitForSelector("[data-summary-card='hold']", { timeout: 8000 }).catch(() => {});
    await p.waitForSelector("[data-my-work-today]", { timeout: 8000 }).catch(() => {});
    const tile = num(await p.locator("[data-summary-card='hold'] .mt-kpi-value").innerText().catch(() => ""));
    const chip = await attrN(p, '[data-mwt-row="held"]');
    const today = await visibleN(p, '[data-today-part="held"]');
    ok(t + `On HOLD tile (${tile}) = My work "On hold" (${chip}) = Today "on hold" (${today}) = 1`, tile === 1 && chip === 1 && today.length > 0 && today.every((n) => n === 1), JSON.stringify({ tile, chip, today }));
    ok(t + "the On HOLD tile no longer says it counts overdue hand-overs", !/overdue/i.test(await p.locator("[data-summary-card='hold']").innerText().catch(() => "overdue")));
    const lateChip = num(await p.locator('[data-mt-today-chip="late"]').innerText().catch(() => ""));
    ok(t + `Late (${lateChip}) = My work Late (${await attrN(p, '[data-mwt-row="late"]')}) = 2 (over target + accept overdue)`, lateChip === 2 && await attrN(p, '[data-mwt-row="late"]') === 2);
    await p.locator("[data-summary-card='hold']").click(); await settle(p, 900);
    ok(t + "the On HOLD list = the held machine only (no accept-overdue machine)", JSON.stringify(await listIds(p)) === '["2"]', JSON.stringify(await listIds(p)));
    await p.locator("[data-summary-card='hold']").click(); await settle(p, 600);
    await p.locator('[data-mt-today-chip="late"]').click(); await settle(p, 900);
    const lateIds = await listIds(p);
    ok(t + "the Late list has the accept-overdue machine (3) and the late one (1)", JSON.stringify(lateIds) === '["1","3"]', JSON.stringify(lateIds));
    const pill = (await p.locator('[data-mt-mid="3"]').first().innerText().catch(() => "")).replace(/\s+/g, " ");
    ok(t + "its card says \"Accept overdue · waiting for Mechanical to accept\", not ON HOLD", /Accept overdue · waiting for Mechanical to accept/.test(pill) && !/ON HOLD/.test(pill), pill.slice(0, 160));
    // M2
    await p.locator("[data-view-clear]").click({ timeout: 2000 }).catch(() => {}); await settle(p, 500);
    await p.locator("[data-mt-search-input]").fill("xyz-none"); await settle(p, 900);
    const empty = (await p.locator("[data-mt-search-empty]").innerText().catch(() => "")).replace(/\s+/g, " ");
    ok(t + "M2: no match says \"No machines match 'xyz-none'\" (not No machines yet / Go to Outward)", /No machines match 'xyz-none'/.test(empty) && await p.getByText("No machines yet").count() === 0 && await p.getByText("Go to Outward").count() === 0, empty);
    const clr = await p.locator("[data-mt-search-clear]").boundingBox().catch(() => null);
    ok(t + "M2: Clear search is at least 44 px tall", !!clr && clr.height >= 44, JSON.stringify(clr));
    await p.locator("[data-mt-search-clear]").click().catch(() => {}); await settle(p, 900);
    ok(t + "M2: Clear search brings the cards back", await p.locator("[data-mt-search-input]").inputValue() === "" && await p.locator(".mt-list-card").count() > 0);
    ok(t + "no sideways scroll", await noSideScroll(p));
    ok(t + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
  // ── C2: Mechanical worker ──
  {
    const t = `[${W} mech] `;
    const { b, p, errs } = await launch({ width: W, height: H });
    await login(p, "mech", "mech123"); await gotoMT(p); await closeBanner(p);
    await p.waitForSelector("[data-my-work-today]", { timeout: 8000 }).catch(() => {});
    await p.waitForSelector("[data-staff-dashboard] .wu-card", { timeout: 8000 }).catch(() => {});
    await settle(p, 800);
    const sums = await visibleText(p, "[data-mywork-summary]");
    const sumLate = sums.map((s) => num((/(\d+) late/.exec(s) || [])[1]));
    const todayLate = await visibleN(p, '[data-today-part="late"]');
    const todayOver = await visibleN(p, '[data-today-part="acceptOverdue"]');
    const chipLate = await attrN(p, '[data-mwt-row="working"]', "data-late");
    const chipOver = await attrN(p, '[data-mwt-row="accept"]', "data-overdue");
    const lates = [...sumLate, ...todayLate, chipLate].filter((x) => x != null);
    ok(t + `one late number everywhere (${JSON.stringify({ sumLate, todayLate, chipLate })}) = 1`, lates.length >= 2 && lates.every((x) => x === 1));
    // phone: the Today line sits inside "Your machines", whose header already says late / accept overdue (both omitted there)
    const overSeen = [...todayOver, ...sums.map((s) => num((/\+(\d+) accept overdue/.exec(s) || [])[1])).filter((x) => x != null)];
    ok(t + `accept overdue apart (Today line / header ${JSON.stringify(overSeen)}, accept chip ${chipOver}) = 1`, overSeen.length > 0 && overSeen.every((x) => x === 1) && chipOver === 1);
    ok(t + "the chip says \"+1 accept overdue\"", (await p.locator("[data-mwt-overdue]").first().innerText().catch(() => "")).trim() === "+1 accept overdue");
    if (W < 768) ok(t + "phone header: \"1 late · +1 accept overdue\"", sums.some((s) => /1 late · \+1 accept overdue/.test(s)), JSON.stringify(sums));
    ok(t + "the To accept card says \"Accept overdue — accept deadline passed\"", /Accept overdue — accept deadline passed/.test(await p.locator("[data-staff-section='To accept'] [data-mt-mid='3']").innerText().catch(() => "")));
    ok(t + "no sideways scroll", await noSideScroll(p));
    ok(t + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
  // ── C3: Production Head, head of Mechanical + Electrical ──
  {
    const t = `[${W} prodHead] `;
    const { b, p, errs } = await launch({ width: W, height: H });
    await login(p, "ph", "ph123"); await gotoMT(p); await closeBanner(p);
    await p.waitForSelector("[data-my-work-today]", { timeout: 8000 }).catch(() => {});
    await settle(p, 800);
    const sum = (await p.locator("[data-mywork-summary]").first().innerText().catch(() => "")).replace(/\s+/g, " ");
    ok(t + "summary names his departments and their machines, never \"0 machines\"", /Mechanical, Electrical · 5 machines · 1 late · \+1 accept overdue · 2 to accept/.test(sum) && !/\b0 machines/.test(sum), sum);
    const rows = { late: await attrN(p, '[data-mwt-row="headLate"][data-mwt-dept="Mechanical"]'), acc: await attrN(p, '[data-mwt-row="headAccept"][data-mwt-dept="Mechanical"]'),
                   over: await attrN(p, '[data-mwt-row="headAccept"][data-mwt-dept="Mechanical"]', "data-overdue"), held: await attrN(p, '[data-mwt-row="headHeld"][data-mwt-dept="Mechanical"]') };
    ok(t + `Mechanical rows: Late 1, Waiting to accept 2 (+1 accept overdue), On hold 1 — ${JSON.stringify(rows)}`, rows.late === 1 && rows.acc === 2 && rows.over === 1 && rows.held === 1);
    const sec = p.locator("[data-staff-section='Departments you head'] .wu-card");
    ok(t + "\"Departments you head\" lists those 4 machines", await sec.count() === 4, String(await sec.count()));
    await p.evaluate(() => document.querySelector(".mt-premium")?.scrollTo({ top: 0 }));
    await p.locator('[data-mwt-row="headLate"]').first().click().catch(() => {}); await p.waitForTimeout(1800);
    const landed = await p.evaluate(() => { const el = document.querySelector("[data-staff-section='Departments you head'] [data-mt-mid=\"1\"]"); if (!el) return null; const r = el.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight - 40; });
    ok(t + "the Late row lands on the late machine's card", landed === true, String(landed));
    ok(t + "no sideways scroll", await noSideScroll(p));
    ok(t + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
  // ── C4: Trial worker ──
  {
    const t = `[${W} trial] `;
    const { b, p, errs } = await launch({ width: W, height: H });
    await login(p, "trial", "trial123"); await gotoMT(p); await closeBanner(p);
    await p.waitForSelector("[data-staff-dashboard] .wu-card", { timeout: 8000 }).catch(() => {});
    await settle(p, 800);
    const fin = p.locator("[data-staff-section='In your department'] [data-mt-mid='10'] [data-next-step='finish']");
    ok(t + "Finish → Ready is still shown, and disabled", await fin.count() === 1 && await fin.isDisabled().catch(() => false) && /Finish → Ready/.test(await fin.innerText().catch(() => "")));
    const note = (await p.locator("[data-staff-section='In your department'] [data-ready-block='10']").innerText().catch(() => "")).replace(/\s+/g, " ");
    ok(t + "the reason names the department and the job", /Waiting for Mechanical: Belt guard rattles/.test(note), note);
    const open = p.locator("[data-staff-section='In your department'] [data-ready-block-open='10']");
    const ob = await open.boundingBox().catch(() => null);
    ok(t + "Show job is at least 44 px tall", !!ob && ob.height >= 44, JSON.stringify(ob));
    await open.click().catch(() => {}); await settle(p, 1200);
    ok(t + "Show job opens the machine's Pending jobs sheet, listing the job", await p.locator("[data-machine-jobs-sheet='10']").count() === 1 && /Belt guard rattles/.test(await p.locator("[data-machine-jobs-sheet='10']").innerText().catch(() => "")));
    ok(t + "no sideways scroll", await noSideScroll(p));
    ok(t + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
}
await done({ close: async () => {} });
