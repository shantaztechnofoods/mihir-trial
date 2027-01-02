// tests/e2e/mt-my-work-today.mjs — "My work today" per role on Machine Tracker (LOCAL TEST DATA ONLY).
// Owner approval 2026-12-17 16:34 IST: "3 नंबर का भी बराबर है ... हर रोल का अपना काम वाला अपना पेज, ठीक है? वो भी चालू कर दो".
// NEVER-AGAIN guards (each FAILS on the old code e9ee0a0: there was no panel):
//  1. Admin / Super Admin: a compact panel is the first block of the page (above search), with
//     Awaiting accept (can be pulled back) / On hold / Late / Pending jobs / Racks to fill. Each count
//     equals the cards it opens, and each tap lands that card under the page header.
//  2. Mechanical worker: Waiting for you to accept / On the rack for you / In your department now — late /
//     Checklists to fill / Pending jobs for your department. Counts = the cards in his sections; each tap
//     lands on the exact card (the late one first); nothing from another department, no admin rows.
//  3. Production Head (head of Mechanical + Electrical): rows grouped per department inside his existing
//     "My work today" panel (one panel, never two titles); each tap lands on the card.
//  4. A user with nothing to do sees "Nothing waiting for you right now ✓" (muted), never an empty box.
//  5. A store login (department Stores): "Parts owed to machines".
//  At 390 / 1366 / 1920: no overlap inside the panel, targets ≥ 44 px, no text under 12px (owner rule; 11px phone
//  title failed mt-speed-phone-text at 12e9a8a), no sideways scroll, no page error.
// SHOT_DIR=<dir> also saves one screenshot per role and size.
import { launchAt, login, makeOk, settle } from "./lib/helpers.mjs";
import { FIXED_WORKING_NOW } from "./lib/clock.mjs";
// 2026-12-23 (CI red on main 3a4a1ca, Wed 23 Dec): machine 5 is seeded "30 h in Mechanical, 24 h target" = late. Timers
// pause on the Tuesday weekly off, so on a Wednesday those 30 h held only ~6-10 working hours and the "late (2)" check
// read 1 (row and cards still agreed). Every section now runs on the pinned Thursday working clock (FIXED_WORKING_NOW),
// so the seed is relative to a fixed instant and the assertions stay exactly as strict.
const launch = (seedFn, viewport) => launchAt(seedFn, viewport, FIXED_WORKING_NOW);

const { ok, done } = makeOk();
const SHOT = process.env.SHOT_DIR || "";
const SIZES = [[390, 844], [1366, 768], [1920, 963]];
// 2026-12-21 (CI, owner 19:10 "stabilise the flaky e2e suites"): one run of all six sections took 293-420 s on a CI runner,
// at the 420 s per-suite limit (exit 124 on 2 of the last 60 pushes). The sections now run as two CI suites:
// this file = part 1 (sections 1-2: admin, Mechanical worker); mt-my-work-today-2.mjs = part 2 (sections 3-6),
// via MWT_PART=2. Same checks, same waits; run BOTH files for the whole guard (the CI full run does).
const PART = Number(process.env.MWT_PART || 1);

const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
    { id: "u_ph", username: "ph", password: pw("ph123"), fullName: "Prakash (Production Head)", role: "Production Head", status: "active", departments: [] },
    { id: "u_ready", username: "ready", password: pw("ready123"), fullName: "Vijay (Ready)", role: "Production", status: "active", departments: ["Ready"] },
    { id: "u_store", username: "store", password: pw("store123"), fullName: "Suresh (Stores)", role: "Production", status: "active", departments: ["Stores"] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_settings", JSON.stringify({ departmentHeads: { Mechanical: { userId: "u_ph", name: "Prakash (Production Head)" }, Electrical: { userId: "u_ph", name: "Prakash (Production Head)" } } }));
  localStorage.setItem("erp_bomdefs", JSON.stringify({
    "HKM-15": { label: "HAND MADE ROTI MAKER", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] },
    "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] },
  }));
  const m = (id, key, label, sn, dept, extra = {}) => ({ id, bomKey: key, bomLabel: label, serialNo: sn, stage: dept, status: "active", currentDepartment: dept, departmentEnteredAt: h(3), createdDate: "10 Dec 2026", history: [], ...extra });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, "HKM-15", "HAND MADE ROTI MAKER", "HKM15-2612-001", "Mechanical", { departmentEnteredAt: h(240), deptDurations: { Mechanical: { minutes: 1440 } } }),   // late
    m(2, "M-10", "Kneading Machine 10kg", "SN-202", "Mechanical", { holdActive: true, holdReason: "Waiting for motor", holdBy: "u_mech", holdAt: h(1) }),   // on hold
    m(3, "M-10", "Kneading Machine 10kg", "SN-203", "Electrical", { pendingHandoverId: 31 }),   // to accept into Mechanical
    m(4, "HKM-15", "HAND MADE ROTI MAKER", "HKM15-2612-004", "Trial"),
    m(5, "HKM-15", "HAND MADE ROTI MAKER", "HKM15-2612-005", "Mechanical", { departmentEnteredAt: h(30), deptDurations: { Mechanical: { minutes: 1440 } } }),   // late too
    m(6, "M-10", "Kneading Machine 10kg", "SN-206", "Electrical"),
    m(7, "M-10", "Kneading Machine 10kg", "SN-207", "Assembly", { pendingHandoverId: 32 }),   // assembled, on the rack for Mechanical
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 31, machineId: 3, bomKey: "M-10", serialNo: "SN-203", fromDepartment: "Electrical", toDepartment: "Mechanical", status: "pending", sentAt: h(0.5), acceptTimeoutMinutes: 120 },
    { id: 32, machineId: 7, bomKey: "M-10", serialNo: "SN-207", fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: h(2), acceptTimeoutMinutes: 120, releaseRequired: true },
  ]));
  const j = (id, machineId, o) => ({ id, machineId, assignedDepartment: "Mechanical", raisedInDepartment: "Mechanical", kind: "owed", status: "open", raisedAt: h(3), receivedQty: 0, receipts: [], ...o });
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    j(1, 1, { description: "Part not issued at BOM Outward: Gearbox", itemCode: "GBX", itemName: "Gearbox", qty: 2, assignedDepartment: "Stores", raisedInDepartment: "Stores", source: "not_issued" }),
    j(2, 1, { description: "Belt guard rattles", kind: "fault", raisedInDepartment: "Trial" }),
    j(3, 2, { description: "Fit the side cover" }),
    j(4, 6, { description: "Re-route the panel wiring", assignedDepartment: "Electrical", raisedInDepartment: "Electrical" }),
  ]));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "GBX", name: "Gearbox", unit: "Nos", stock: 5, min: 1, status: "ok", trend: [0, 0, 0, 0, 0], history: [], isCritical: false }] }));
  localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]"); localStorage.setItem("erp_checklist_responses", "[]");
  localStorage.setItem("erp_checklist_templates", JSON.stringify([{ id: 901, name: "Mechanical checks", department: "Mechanical", stage: "during_work", bomKey: null, active: true, version: 1,
    items: [{ id: "a", text: "Belt tension" }, { id: "b", text: "Bolts tight" }] }]));
  localStorage.setItem("erp_arrival_alert", "0");
};

// Open Machine Tracker; retry while the Dashboard is still busy loading (the first click can land before the menu is live).
const gotoMT = async (p) => {
  for (let i = 0; i < 4; i++) {
    await p.evaluate(() => { const b = [...document.querySelectorAll("button, a")].find((x) => /^Machine Tracker/.test((x.textContent || "").trim())); if (b) b.click(); });
    await settle(p, 1500);
    if (await p.locator(".mt-premium").count()) return;
    await p.waitForTimeout(800);
  }
};
const closeBanner = (p) => p.locator("[data-arrival-banner] .arrival-banner-close").click({ timeout: 800 }).catch(() => {});
const toTop = (p) => p.evaluate(() => { document.querySelector(".mt-premium")?.scrollTo({ top: 0 }); window.scrollTo(0, 0); });
const rowN = async (p, key, dept) => { const l = p.locator(`[data-mwt-row="${key}"]${dept ? `[data-mwt-dept="${dept}"]` : ""}`); return (await l.count()) ? Number(await l.first().getAttribute("data-n")) : null; };
const has = async (p, key) => (await p.locator(`[data-mwt-row="${key}"]`).count()) > 0;
// After a tap: the element in view, under the sticky page header.
const landed = (p, sel) => p.evaluate((sel) => {
  const el = [...document.querySelectorAll(sel)].find((e) => e.getBoundingClientRect().height > 0); if (!el) return { ok: false, why: "missing " + sel };
  const r = el.getBoundingClientRect(); const hd = [...document.querySelectorAll(".page-header")].map((x) => x.getBoundingClientRect()).find((x) => x.height > 0);
  const hb = hd ? hd.bottom : 0;
  return { ok: r.top >= hb - 2 && r.top < innerHeight - 40, top: Math.round(r.top), headBottom: Math.round(hb), vh: innerHeight };
}, sel);
const tap = async (p, key, dept) => { await p.locator(`[data-mwt-row="${key}"]${dept ? `[data-mwt-dept="${dept}"]` : ""}`).first().click({ timeout: 2500 }).catch(() => {}); await p.waitForTimeout(2000); };
// No two rows overlap, every row ≥ 44 px tall, the panel never runs under the page header, and fits the width.
const layout = (p) => p.evaluate(() => {
  const panel = document.querySelector("[data-my-work-today]"); if (!panel) return { ok: false, why: "no panel" };
  const rows = [...panel.querySelectorAll("[data-mwt-row]")].map((e) => e.getBoundingClientRect());
  const hit = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
  let overlap = 0; rows.forEach((a, i) => rows.forEach((b, k) => { if (k > i && hit(a, b)) overlap++; }));
  const small = rows.filter((r) => r.height < 44 || r.width < 44).length;
  const pr = panel.getBoundingClientRect();
  const clipped = [...panel.querySelectorAll(".mwt-label, .mwt-sub, .mwt-late")].filter((e) => e.scrollWidth > e.clientWidth + 1).length;
  // owner rule (mt-speed-phone-text): no Machine Tracker text under 12px; a sentence (p / li / label) never under 13px
  const tiny = [...panel.querySelectorAll("*")].filter((e) => [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()))
    .filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.display !== "none" && cs.visibility !== "hidden"; })
    .filter((e) => { const f = parseFloat(getComputedStyle(e).fontSize); return f < 11.95 || (/^(P|LI|LABEL)$/.test(e.tagName) && f < 12.95); })
    .map((e) => `${e.className} ${getComputedStyle(e).fontSize} "${e.textContent.trim().slice(0, 20)}"`);
  return { ok: overlap === 0 && small === 0 && pr.right <= innerWidth + 0.5 && pr.left >= -0.5 && clipped === 0 && tiny.length === 0, overlap, small, clipped, tiny, rows: rows.length, right: Math.round(pr.right) };
});
const noSideScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const shot = async (p, name) => { if (SHOT) await p.screenshot({ path: `${SHOT}/${name}.png` }).catch(() => {}); };

// ── 1. Admin ────────────────────────────────────────────────────────────────
if (PART === 1) for (const [W, H] of SIZES) {
  const t = `[${W} admin] `;
  const { b, p, errs } = await launch(seed, { width: W, height: H });
  await login(p, "admin", "admin123"); await gotoMT(p);
  await p.waitForSelector("[data-my-work-today]", { timeout: 6000 }).catch(() => {});
  await p.waitForSelector("[data-mt-rack-section]", { timeout: 6000 }).catch(() => {});
  await shot(p, `${W}-admin`);
  ok(t + "the panel shows, for the admin", await p.locator('[data-my-work-today="admin"]').count() === 1);
  // 2026-12-25 10:37 (owner): the original order is back — the panel is the first block again.
  const order = await p.evaluate(() => ["[data-my-work-today]", "[data-mt-search]", "[data-mt-today]"].map((s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top) : null; }));
  ok(t + "the panel is the first block: above search and the Today row (which keep their order)", order.every((y) => y != null) && order[0] < order[1] && order[1] < order[2], JSON.stringify(order));
  ok(t + "Awaiting accept says it can be pulled back (in its name; never the words \"Pull back\" on this jump button)",
     /can be pulled back/.test(await p.locator('[data-mwt-row="awaiting"]').getAttribute("aria-label", { timeout: 2000 }).catch(() => ""))
     && await p.locator("[data-my-work-today] button", { hasText: /Pull back/ }).count() === 0);
  if (W < 768) ok(t + "phone: the panel is one chip line, at most 60 px (it never pushes the cards down)", await p.locator("[data-my-work-today]").evaluate((e) => e.getBoundingClientRect().height <= 60).catch(() => false),
     String(await p.locator("[data-my-work-today]").evaluate((e) => Math.round(e.getBoundingClientRect().height)).catch(() => null)));
  ok(t + "layout: no overlap, ≥ 44 px rows, nothing clipped", (await layout(p)).ok, JSON.stringify(await layout(p)));
  // Each list row: the count = the cards in the list it opens; the first card lands under the header.
  for (const [key, label] of [["awaiting", "Awaiting accept"], ["held", "On hold"], ["late", "Late"]]) {
    const n = await rowN(p, key);
    ok(t + `${label} row shows with a count`, n > 0, String(n));
    await toTop(p); await tap(p, key);
    const cards = await p.locator(".mt-list-card").count();
    ok(t + `${label} (${n}) = the cards it opens (${cards})`, cards === n);
    const l = await landed(p, ".mt-list-card");
    ok(t + `${label}: the tap lands the first card under the header`, l.ok, JSON.stringify(l));
    if (key === "held") ok(t + "On hold opens only held cards (ON HOLD on each)", await p.locator(".mt-list-card").evaluateAll((els) => els.every((e) => /ON HOLD/i.test(e.innerText))));
  }
  await p.locator("[data-view-clear]").click({ timeout: 2500 }).catch(() => {}); await settle(p, 600);
  const nj = await rowN(p, "jobs");
  await toTop(p); await tap(p, "jobs");
  const totalOpen = await p.locator("[data-jobs-total-open]").innerText({ timeout: 3000 }).catch(() => "");
  ok(t + `Pending jobs (${nj}) = the Pending Jobs board's open count (${totalOpen})`, nj > 0 && totalOpen.startsWith(`${nj} open`));
  ok(t + "Pending jobs: the tap lands on the first job row", (await landed(p, "[data-jobs-board] [data-job-row]")).ok, JSON.stringify(await landed(p, "[data-jobs-board] [data-job-row]")));
  await p.locator("[data-view-clear]").click({ timeout: 2500 }).catch(() => {}); await settle(p, 900);
  const nr = await rowN(p, "racks");
  await toTop(p); await tap(p, "racks");
  const fills = await p.locator(".rack-shelf [data-rack-fill]:not([disabled])").count();
  ok(t + `Racks to fill (${nr}) = the enabled Fill Rack buttons (${fills})`, nr > 0 && nr === fills);
  ok(t + "Racks to fill: the tap lands on a Fill Rack slot", (await landed(p, ".rack-shelf [data-rack-fill]")).ok, JSON.stringify(await landed(p, ".rack-shelf [data-rack-fill]")));
  ok(t + "no sideways scroll", await noSideScroll(p));
  ok(t + "no page errors", errs.length === 0, errs.join(" | "));
  await b.close();
}

// ── 2. Mechanical worker ────────────────────────────────────────────────────
if (PART === 1) for (const [W, H] of SIZES) {
  const t = `[${W} mech] `;
  const { b, p, errs } = await launch(seed, { width: W, height: H });
  await login(p, "mech", "mech123"); await gotoMT(p); await closeBanner(p);
  await p.waitForSelector("[data-my-work-today]", { timeout: 6000 }).catch(() => {});
  await p.waitForSelector("[data-staff-dashboard] .wu-card", { timeout: 6000 }).catch(() => {});
  await shot(p, `${W}-mech`);
  ok(t + "the panel shows, for a department worker", await p.locator('[data-my-work-today="staff"]').count() === 1);
  ok(t + "layout: no overlap, ≥ 44 px rows, nothing clipped", (await layout(p)).ok, JSON.stringify(await layout(p)));
  if (W < 768) ok(t + "phone: the panel is one chip line, at most 60 px", await p.locator("[data-my-work-today]").evaluate((e) => e.getBoundingClientRect().height <= 60).catch(() => false));
  const sec = (name) => p.locator(`[data-staff-section='${name}'] .wu-card`).count();
  ok(t + "Waiting for you to accept = the To accept cards (1)", await rowN(p, "accept") === 1 && await sec("To accept") === 1);
  ok(t + "On the rack for you = its cards (1)", await rowN(p, "rack") === 1 && await sec("On the rack for you") === 1);
  const nw = await rowN(p, "working");
  ok(t + `In your department now (${nw}) = the In your department cards`, nw === 3 && await sec("In your department") === 3);
  const late = Number(await p.locator('[data-mwt-row="working"]').getAttribute("data-late", { timeout: 2000 }).catch(() => -1));
  const lateCards = await p.locator("[data-staff-section='In your department'] [data-staff-timer][data-timer-level='100']").count();
  ok(t + `"late (${late})" = the cards that say Late by (${lateCards})`, late === 2 && lateCards === 2);
  const nc = await rowN(p, "checklists");
  const ncCards = await p.locator("[data-staff-section='In your department'] [data-next-step='checklist']").count();
  ok(t + `Checklists to fill (${nc}) = the cards whose next step is Fill checklist (${ncCards})`, nc === 2 && ncCards === 2);
  const nj = await rowN(p, "jobs");
  ok(t + `Pending jobs for your department (${nj}) = its job rows`, nj === 2 && await p.locator("[data-staff-job]").count() === 2);
  ok(t + "scope: no admin rows, no rack rows, no other department's job", !(await has(p, "held")) && !(await has(p, "late")) && !(await has(p, "racks")) && !(await has(p, "parts")) && await p.locator("[data-mwt-group]").count() === 1);
  for (const [key, sel] of [["accept", "[data-staff-section='To accept'] [data-mt-mid='3']"], ["rack", "[data-staff-section='On the rack for you'] [data-mt-mid='7']"],
                            ["working", "[data-staff-section='In your department'] [data-mt-mid='1']"], ["checklists", "[data-staff-section='In your department'] [data-mt-mid='1']"],
                            ["jobs", "[data-staff-job='2']"]]) {
    await toTop(p); await tap(p, key);
    const l = await landed(p, sel);
    ok(t + `${key}: the tap lands on the exact card (${sel.replace(/\[data-staff-section='[^']+'\] /, "")})`, l.ok, JSON.stringify(l));
  }
  if (W < 768) {
    await toTop(p); await p.waitForTimeout(300);
    // 2026-12-23 (MT audit M3): each machine once on a phone — the full card is the own machine card
    const own = await p.evaluate(() => { const e = document.querySelector("[data-staff-dashboard] .wu-card"); return e ? Math.round(e.getBoundingClientRect().top) : null; });
    ok(t + "phone: the worker's own machine card is still inside the first screen", own != null && own < 844, String(own));
  }
  ok(t + "no sideways scroll", await noSideScroll(p));
  ok(t + "no page errors", errs.length === 0, errs.join(" | "));
  await b.close();
}

// ── 3. Production Head (head of Mechanical + Electrical) ───────────────────
if (PART === 2) for (const [W, H] of SIZES) {
  const t = `[${W} prodHead] `;
  const { b, p, errs } = await launch(seed, { width: W, height: H });
  await login(p, "ph", "ph123"); await gotoMT(p); await closeBanner(p);
  await p.waitForSelector("[data-my-work-today]", { timeout: 8000 }).catch(() => {});
  await shot(p, `${W}-prodhead`);
  ok(t + "the rows sit inside his existing My work today panel (one panel, one title)",
     await p.locator("[data-mywork] [data-my-work-today].is-embedded").count() === 1 && await p.locator("[data-my-work-today]").count() === 1
     && await p.getByRole("heading", { name: "My work today" }).count() === 1);
  ok(t + "no \"Nothing needs your department right now\" under rows that list work", await p.getByText("Nothing needs your department right now.").count() === 0);
  const groups = await p.locator("[data-mwt-group]").evaluateAll((els) => els.map((e) => e.getAttribute("data-mwt-group")));
  // 2027-01-01 (owner 18:39, migration 124): the Production Head now has the rack BOM permission (Fill Rack like Admin), so his
  // "Racks to fill" row (no department) comes first; then his departments in line order.
  ok(t + "grouped per department, in line order (racks to fill first)", groups.join(",") === ",Mechanical,Electrical", groups.join(","));
  // 2027-01-02 (owner 13:32): no "Awaiting release from rack" cards at the head's top (he sends from the Rack View) — the row counts the assembled rack crates.
  ok(t + "Mechanical: Assembled — send from rack (1) = the assembled rack crate (no top cards)", await rowN(p, "release", "Mechanical") === 1 && await p.locator("[data-staff-section='Awaiting release from rack'] .wu-card").count() === 0 && await p.locator("[data-mt-rack-section]").count() === 1);
  ok(t + "Mechanical: Pending jobs (2), Electrical: Pending jobs (1) = the job rows", await rowN(p, "jobs", "Mechanical") === 2 && await rowN(p, "jobs", "Electrical") === 1 && await p.locator("[data-staff-job]").count() === 3);
  // 2027-01-01 (owner 18:39, migration 124): he may now accept / fill racks for any department — the rows stay scoped to his
  // head departments (no accept / working rows for them here), and the racks row shows (BOM permission).
  ok(t + "scope: no accept / working rows, a racks row (the head may Fill Rack since 124)", !(await has(p, "accept")) && !(await has(p, "working")) && await has(p, "racks"));
  ok(t + "layout: no overlap, ≥ 44 px rows, nothing clipped", (await layout(p)).ok, JSON.stringify(await layout(p)));
  await toTop(p); await tap(p, "jobs", "Electrical");
  ok(t + "Electrical jobs: the tap lands on the Electrical job", (await landed(p, "[data-staff-job='4']")).ok, JSON.stringify(await landed(p, "[data-staff-job='4']")));
  await toTop(p); await tap(p, "release", "Mechanical");
  ok(t + "send from rack: the tap lands on the Rack View (SN-207 has no rack slot; a machine on a crate lands on its crate — prodhead-tidy)", (await landed(p, "[data-mt-rack-section]")).ok);
  ok(t + "no sideways scroll", await noSideScroll(p));
  ok(t + "no page errors", errs.length === 0, errs.join(" | "));
  await b.close();
}

// ── 4 + 5. Zero state, store login ─────────────────────────────────────────
if (PART === 2) for (const [W, H] of SIZES) {
  {
    const { b, p, errs } = await launch(seed, { width: W, height: H });
    await login(p, "ready", "ready123"); await gotoMT(p); await closeBanner(p);
    await p.waitForSelector("[data-my-work-today]", { timeout: 6000 }).catch(() => {});
    await shot(p, `${W}-zero`);
    const z = await p.locator("[data-mwt-zero]").innerText({ timeout: 3000 }).catch(() => "");
    ok(`[${W} zero] "Nothing waiting for you right now ✓" shows`, z === "Nothing waiting for you right now ✓", z);
    ok(`[${W} zero] text at least 12px (the sentence 13px)`, await p.locator("[data-my-work-today]").evaluate((w) => [...w.querySelectorAll("*")].every((e) => ![...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) || parseFloat(getComputedStyle(e).fontSize) >= (/^(P|LI|LABEL)$/.test(e.tagName) ? 12.95 : 11.95))).catch(() => false));
    ok(`[${W} zero] no rows, no empty boxes`, await p.locator("[data-mwt-row], .mwt-rows").count() === 0);
    const muted = await p.locator("[data-mwt-zero]").evaluate((e) => getComputedStyle(e).fontWeight, null, { timeout: 3000 }).catch(() => "");
    ok(`[${W} zero] muted (normal weight)`, Number(muted) <= 500, muted);
    ok(`[${W} zero] no page errors`, errs.length === 0, errs.join(" | "));
    await b.close();
  }
  {
    const { b, p, errs } = await launch(seed, { width: W, height: H });
    await login(p, "store", "store123"); await gotoMT(p); await closeBanner(p);
    await p.waitForSelector("[data-my-work-today]", { timeout: 6000 }).catch(() => {});
    await shot(p, `${W}-store`);
    ok(`[${W} store] Parts owed to machines (1) = the Stores part job`, await rowN(p, "parts") === 1 && await p.locator("[data-staff-job='1']").count() === 1);
    await toTop(p); await tap(p, "parts");
    ok(`[${W} store] the tap lands on that job`, (await landed(p, "[data-staff-job='1']")).ok);
    ok(`[${W} store] no page errors`, errs.length === 0, errs.join(" | "));
    await b.close();
  }
}
// ── 6. Phone height: every role's block is ONE chip line (≤ 60 px), at 390 and 360 ───────────────────
// (watcher a93a1bd: the Production Head's block was 138 px — a heading + chip line per department — and
// pushed his first card down 148 px). The department is a small label inside each chip instead.
if (PART === 2) for (const [W, H] of [[390, 844], [360, 780]]) {
  for (const [user, pass, what] of [["admin", "admin123", "admin"], ["mech", "mech123", "Mechanical worker"], ["ph", "ph123", "Production Head"], ["ready", "ready123", "zero state"]]) {
    const { b, p, errs } = await launch(seed, { width: W, height: H });
    await login(p, user, pass); await gotoMT(p); await closeBanner(p);
    await p.waitForSelector("[data-my-work-today]", { timeout: 8000 }).catch(() => {});
    const m = await p.evaluate(() => { const e = document.querySelector("[data-my-work-today]"); if (!e) return null;
      const chips = [...e.querySelectorAll("[data-mwt-row]")].map((c) => Math.round(c.getBoundingClientRect().top));
      return { h: Math.round(e.getBoundingClientRect().height), lines: new Set(chips).size, depts: [...e.querySelectorAll(".mwt-chipdept")].filter((x) => x.getBoundingClientRect().width > 0).map((x) => x.textContent) }; });
    ok(`[${W} ${what}] phone: the My work today block is at most 60 px (one chip line)`, !!m && m.h <= 60 && m.lines <= 1, JSON.stringify(m));
    if (user === "ph") ok(`[${W} ${what}] phone: each chip names its department (Mechanical, Electrical)`, !!m && m.depts.includes("Mechanical") && m.depts.includes("Electrical"), JSON.stringify(m && m.depts));
    ok(`[${W} ${what}] no sideways scroll`, await noSideScroll(p));
    ok(`[${W} ${what}] no page errors`, errs.length === 0, errs.join(" | "));
    await b.close();
  }
}
await done({ close: async () => {} });
