// Store desk — Work to complete + department dashboard (owner 2027-01-01 09:54: "वर्क कंप्लीट लिस्ट दे दो ना उसको, और
// उसको हर डिपार्टमेंट का उसके डैशबोर्ड को होना चाहिए ... सीरियल्स का ऑप्शन देंगे, ऐड पेंडिंग और जो काम बाकी वो दिखेंगे").
// LOCAL TEST DATA ONLY (VITE_USE_SUPABASE=false build). Store Manager login with Machine Tracker ON and accept / finish /
// stage OFF (as on Live). At 390 (phone first) and 1366:
//  a. Work to complete: For Stores lists the owed parts + the no-code Stores job with who raised them; Issue now goes to
//     To give's confirm step (nothing issued); Gearbox reads Waiting for stock; Give / Close on the no-code job;
//     I raised lists the job the store raised.
//  b. six tiles Rack · Assembly · Mechanical · Electrical · Trial · Ready with counts; tap Mechanical → its machines with
//     where / now / open jobs (who raised, for whom); Electrical shows the hold reason; Rack shows the rack machine.
//  c. Serials opens the existing serial sheet; the store corrects a PART serial (owner 10:34), audit "by Stores"; no main-serial edit.
//  d. Add pending for the store (DB 121 store_raise_pending_item — no Change stage, no RLS change): opens Report an issue
//     raised from Stores, saves a job for Mechanical (1366) / Stores (390), shows in I raised; an unscoped store role too;
//     no button on the held machine.
//  e. no production button; no sideways scroll; every new control >= 44 px; text >= 12 px; layout shift of the
//     store desk <= 0.02; no page errors.
// SHOT_DIR=dir saves screenshots; VIDEO_DIR=dir records the 390 run.
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, track, settle, waitSignedIn } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const rv = fs.readFileSync(new URL("./role-visibility.mjs", import.meta.url), "utf8");
const seedSrc = rv.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
const SHOT = process.env.SHOT_DIR || "";
const VIDEO = process.env.VIDEO_DIR || "";

const extra = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const jobs = JSON.parse(localStorage.getItem("erp_pending_handover_items") || "[]");
  jobs.push({ id: 31, machineId: 1, description: "Part not issued at BOM Outward: Bolt M8", itemCode: "BOLT-M8", itemName: "Bolt M8", qty: 2, kind: "owed", assignedDepartment: "Stores", raisedInDepartment: "Stores", source: "not_issued", status: "open", raisedAt: h(5), receivedQty: 0, receipts: [] });
  jobs.push({ id: 32, machineId: 3, description: "Part not issued at BOM Outward: Gearbox", itemCode: "GBX", itemName: "Gearbox", qty: 5, kind: "owed", assignedDepartment: "Stores", raisedInDepartment: "Stores", source: "not_issued", status: "open", raisedAt: h(4), receivedQty: 0, receipts: [] });
  jobs.push({ id: 33, machineId: 1, description: "Side sheet missing", itemName: "Side sheet 2mm", qty: 1, kind: "fault", assignedDepartment: "Stores", raisedInDepartment: "Mechanical", raisedBy: "u_mech", status: "open", raisedAt: h(3) });
  jobs.push({ id: 34, machineId: 6, description: "Check the heater wiring", kind: "fault", assignedDepartment: "Electrical", raisedInDepartment: "Stores", raisedBy: "u_store", status: "open", raisedAt: h(2) });
  localStorage.setItem("erp_pending_handover_items", JSON.stringify(jobs));
  const ms = JSON.parse(localStorage.getItem("erp_machines") || "[]");
  const m3 = ms.find((x) => x.id === 3); if (m3) { m3.holdActive = true; m3.holdReason = "Motor bracket not fitting"; m3.holdAt = h(1); }
  // 2027-01-01 (owner 12:11): SN-104 is assembled on its rack, its Mechanical hand-over parked (release required)
  const m4 = ms.find((x) => x.id === 4); if (m4) m4.pendingHandoverId = 24;
  const hos = JSON.parse(localStorage.getItem("erp_handovers") || "[]");
  hos.push({ id: 24, machineId: 4, bomKey: "M-10", serialNo: "SN-104", fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: h(1), acceptTimeoutMinutes: 120, releaseRequired: true });
  localStorage.setItem("erp_handovers", JSON.stringify(hos));
  ms.push({ id: 7, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-107", stage: "BOM Issued", status: "active", currentDepartment: "BOM Issued", rackSlot: "M-10-1#2", departmentEnteredAt: h(6), createdDate: "30 Dec 2026", history: [] });
  localStorage.setItem("erp_machines", JSON.stringify(ms));
  const items = JSON.parse(localStorage.getItem("erp_items") || "{}");
  for (const l of Object.values(items)) for (const i of l) if (i.code === "GBX") i.isCritical = true;
  localStorage.setItem("erp_items", JSON.stringify(items));
  const out = JSON.parse(localStorage.getItem("erp_outward") || "[]");
  out.push({ id: "OUT-SN101", date: "29 Oct 2026", ref: "M-10", serialNo: "SN-101", type: "bom", label: "Kneading Machine 10kg", items: [{ code: "GBX", name: "Gearbox", unit: "Nos", issueQty: 1, criticalInput: { type: "serial", serials: ["GBX-0001"] } }] });
  localStorage.setItem("erp_outward", JSON.stringify(out));
};
const giveStoreMT = (unscoped) => {
  const roles = JSON.parse(localStorage.getItem("erp_roles") || "{}");
  const sm = roles["Store Manager"];
  roles["Store Manager"] = { ...sm, pages: [...new Set([...sm.pages, "machines"])], actions: { ...sm.actions, machines: { ...sm.actions.machines, accept: false, finishTransfer: false, updateStage: !!unscoped, release: false, configDept: false } } };
  localStorage.setItem("erp_roles", JSON.stringify(roles));
};

async function open(width, height, unscoped, video) {
  const phone = width < 768;
  const ctx = await b.newContext({ viewport: { width, height }, ...(phone ? { isMobile: true, hasTouch: true } : {}), ...(video ? { recordVideo: { dir: VIDEO, size: { width, height } } } : {}) });
  await ctx.addInitScript(() => {
    window.__ls = [];
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__ls.push({ v: e.value, nodes: (e.sources || []).map((s) => s.node).filter(Boolean) }); }).observe({ type: "layout-shift", buffered: true }); } catch { /* no CLS API */ }
  });
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(`(${seedSrc})()`); await p.evaluate(extra);
  await p.reload({ waitUntil: "networkidle" }); await p.locator("#login-username").waitFor({ timeout: 15000 });
  await p.evaluate(giveStoreMT, unscoped); await p.reload({ waitUntil: "networkidle" }); await p.locator("#login-username").waitFor({ timeout: 15000 });
  await p.locator("#login-username").fill("store"); await p.locator("#login-password").click(); await p.locator("#login-password").fill("store123");
  await p.getByRole("button", { name: "Sign In" }).click(); await waitSignedIn(p);
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  return { p, ctx, errs, phone };
}
const navMT = async (p, phone) => {
  if (phone) { await p.locator("[data-nav-more]:visible, .nav-menu-btn:visible").first().click(); await settle(p, 500); }
  const it = p.locator("aside button.sb-item").filter({ hasText: /^\s*Machine Tracker/ }).first();
  if (!(await it.count())) return false;
  await p.evaluate(() => { window.__ls = []; });
  await it.click(); await settle(p, 1500);
  await p.locator("[data-store-board]").waitFor({ timeout: 10000 }).catch(() => {});
  return true;
};
const shot = async (p, name, sel) => { if (!SHOT) return; if (sel) await p.locator(sel).first().scrollIntoViewIfNeeded().catch(() => {}); await p.screenshot({ path: `${SHOT}/${name}.png` }); };
const visibleButtons = (p, re) => p.evaluate((src) => { const r = new RegExp(src); return [...document.querySelectorAll("main button, main [role=button]")].filter((e) => { const x = e.getBoundingClientRect(); return x.width > 0 && x.height > 0 && r.test((e.innerText || e.getAttribute("aria-label") || "").trim()); }).map((e) => (e.innerText || "").trim().slice(0, 40)); }, re.source);
const smallTargets = (p) => p.evaluate(() => [...document.querySelectorAll("[data-store-work] button, [data-store-board] button")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 44 || r.width < 44); }).map((e) => `${(e.innerText || e.getAttribute("aria-label") || "").trim().slice(0, 30)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));
const smallText = (p) => p.evaluate(() => [...document.querySelectorAll("[data-store-work] *, [data-store-board] *")].filter((e) => { const r = e.getBoundingClientRect(); if (!r.width || !r.height) return false; if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return false; return parseFloat(getComputedStyle(e).fontSize) < 12; }).map((e) => `${e.textContent.trim().slice(0, 30)} ${getComputedStyle(e).fontSize}`));
const deskShift = (p) => p.evaluate(() => (window.__ls || []).filter((e) => e.nodes.some((n) => n.isConnected && (n.closest?.("[data-store-desk]") || n.querySelector?.("[data-store-desk]")))).reduce((s, e) => s + e.v, 0));
const jobsLS = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("erp_pending_handover_items") || "[]"));

// ── Store login as on Live (no accept / finish / stage): everything view-only + its existing Stores actions ──
for (const [W, H] of [[390, 844], [1366, 900]]) {
  const { p, ctx, errs, phone } = await open(W, H, false, phone_video(W));
  ok(`${W}: store login opens Machine Tracker`, await navMT(p, phone));
  ok(`${W}: store desk with Work to complete and the department tiles`, await p.locator("[data-store-desk] [data-store-work]").isVisible() && await p.locator("[data-store-desk] [data-store-board]").isVisible());
  await shot(p, `store-desk-work-${W}`, "[data-store-work]");
  // a. Work to complete
  const forTab = await p.locator('[data-store-work-tab="forMe"]').innerText();
  ok(`${W}: a. For Stores tab counts the 3 Stores jobs`, /For Stores\s*3/.test(forTab), forTab);
  const rows = await p.evaluate(() => [...document.querySelectorAll("[data-store-work-row]")].map((r) => ({ id: r.getAttribute("data-store-work-row"), t: r.innerText.replace(/\s+/g, " ") })));
  ok(`${W}: a. rows say for whom and who raised it from where`, rows.some((r) => r.id === "33" && /For Stores · From Mechanical · Ramesh \(Mechanical\) · .* · S\/N SN-101/.test(r.t)), JSON.stringify(rows));
  ok(`${W}: a. Gearbox (short) reads Waiting for stock`, rows.some((r) => r.id === "32" && /Waiting for stock/.test(r.t)));
  ok(`${W}: a. the no-code Stores job offers Give / Close`, await p.locator('[data-store-work-give="33"]').isVisible());
  await p.locator('[data-store-work-issue="31"]').click(); await settle(p, 500);
  ok(`${W}: a. Issue now goes to To give's confirm step (nothing issued yet)`, await p.locator("[data-store-desk] button", { hasText: /^Confirm issue × 2$/ }).isVisible());
  await p.locator("[data-store-desk] button", { hasText: /^Cancel$/ }).first().click(); await settle(p, 300);
  ok(`${W}: a. still open after Cancel`, (await jobsLS(p)).find((j) => j.id === 31)?.status === "open");
  await p.locator('[data-store-work-give="33"]').click(); await settle(p, 400);
  ok(`${W}: a. Give / Close asks to confirm first`, await p.locator('[data-store-free-confirm="33"]').isVisible());
  await p.locator("[data-store-free-parts] button", { hasText: /^Cancel$/ }).first().click(); await settle(p, 300);
  await p.locator('[data-store-work-tab="iRaised"]').click(); await settle(p, 300);
  const mine = await p.locator('[data-store-work-row="34"]').innerText().catch(() => "");
  ok(`${W}: a. I raised lists the store's own job`, /Check the heater wiring/.test(mine) && /For Electrical · From Stores · Store Keeper/.test(mine.replace(/\s+/g, " ")), mine);
  // b. tiles
  const tiles = await p.evaluate(() => [...document.querySelectorAll("[data-store-board] [data-store-dept]")].map((t) => t.getAttribute("data-store-dept")));
  ok(`${W}: b. six tiles in flow order`, JSON.stringify(tiles) === JSON.stringify(["Rack", "Assembly", "Mechanical", "Electrical", "Trial", "Ready"]), JSON.stringify(tiles));
  const mechTile = (await p.locator('[data-store-dept="Mechanical"]').innerText()).replace(/\s+/g, " ");
  ok(`${W}: b. Mechanical tile: 2 machines, 1 working, 1 to accept, parts pending`, /Mechanical 2/.test(mechTile) && /1 working · 1 to accept/.test(mechTile) && /2 parts pending/.test(mechTile), mechTile);
  ok(`${W}: b. Electrical tile counts the hold`, /1 on hold/.test(await p.locator('[data-store-dept="Electrical"]').innerText()));
  await shot(p, `store-desk-tiles-${W}`, "[data-store-board]");
  await p.locator('[data-store-dept="Mechanical"]').click(); await settle(p, 400);
  const mrows = await p.evaluate(() => [...document.querySelectorAll('[data-store-dept-list="Mechanical"] [data-store-machine]')].map((r) => ({ id: r.getAttribute("data-store-machine"), t: r.innerText.replace(/\s+/g, " ") })));
  ok(`${W}: b. Mechanical lists its 2 machines`, mrows.length === 2, JSON.stringify(mrows.map((r) => r.id)));
  ok(`${W}: b. where + now on SN-101`, mrows.some((r) => r.id === "1" && /Where In Mechanical/.test(r.t) && /Now Mechanical · /.test(r.t)), JSON.stringify(mrows));
  ok(`${W}: b. the sent machine: Sent from Assembly to Mechanical + Waiting to accept`, mrows.some((r) => r.id === "2" && /Sent from Assembly to Mechanical/.test(r.t) && /Waiting to accept/.test(r.t) && /Now Waiting for Mechanical to accept · sent /.test(r.t)));
  ok(`${W}: b. open jobs with for whom + who raised`, mrows.some((r) => r.id === "1" && /Open jobs: 3/.test(r.t) && /Belt guard rattles/.test(r.t) && /For Mechanical · From Trial/.test(r.t)));
  ok(`${W}: b. Issue for the part in stock on the machine row`, await p.locator('[data-store-machine="1"] [data-store-machine-issue="31"]').isVisible());
  await shot(p, `store-desk-mechanical-${W}`, '[data-store-dept-open="Mechanical"]');
  // d. Add pending for the store login (DB 121 store_raise_pending_item; local mode = the local insert)
  ok(`${W}: d. Add pending shows for the store (no Change stage needed)`, await p.locator('[data-store-add-pending="1"]').isVisible() && (await p.locator("[data-store-add-pending-off]").count()) === 0);
  await p.locator('[data-store-add-pending="1"]').click(); await settle(p, 800);
  ok(`${W}: d. the existing Report an issue popup opens`, await p.locator("#mt-raise-title").isVisible().catch(() => false));
  const to = W < 768 ? "Stores" : "Mechanical";
  await p.locator("#raise-desc").fill(`Store job ${W}`); await p.locator("#raise-dept").selectOption(to);
  await p.locator("[data-raise-send]").click(); await settle(p, 1200);
  const sj = (await jobsLS(p)).find((x) => x.description === `Store job ${W}`);
  ok(`${W}: d. store job saved for ${to}, raised from Stores by the store`, !!sj && sj.assignedDepartment === to && sj.raisedInDepartment === "Stores" && String(sj.raisedBy) === "u_store", JSON.stringify(sj && { a: sj.assignedDepartment, r: sj.raisedInDepartment, by: sj.raisedBy }));
  await p.locator('[data-store-dept="Mechanical"]').click(); await settle(p, 300);
  if (!(await p.locator('[data-store-dept-list="Mechanical"]').isVisible().catch(() => false))) { await p.locator('[data-store-dept="Mechanical"]').click(); await settle(p, 300); }
  // c. serials: view + correct PART serials (owner 10:34; local mode = the app's rule, DB 121 on Supabase), never the main serial
  const sbtn = p.locator('[data-store-serials="1"] [data-machine-serials-btn]');
  ok(`${W}: c. Serials button on SN-101`, await sbtn.isVisible().catch(() => false));
  if (await sbtn.isVisible().catch(() => false)) {
    await sbtn.click(); await settle(p, 500);
    const sheet = p.locator('[data-machine-serials-sheet="1"]');
    const oldS = "GBX-0001";
    ok(`${W}: c. serial sheet opens with the serial`, await sheet.isVisible() && new RegExp(oldS).test(await sheet.innerText()));
    ok(`${W}: c. title says Critical serials (no main-serial edit)`, /Critical serials/.test(await sheet.innerText()) && !/Edit serial numbers|Change machine serial/.test(await sheet.innerText()));
    await shot(p, `store-desk-serials-${W}`);
    const pencil = sheet.locator(`[data-serial-fix="${oldS}"]`);
    ok(`${W}: c. the store can correct a part serial (pencil shown)`, await pencil.isVisible().catch(() => false));
    if (await pencil.isVisible().catch(() => false)) {
      await pencil.click(); await settle(p, 400);
      const newS = `GBX-09${W}`;
      await p.locator("#rcs-fix-serial").fill(newS);
      await p.locator("[data-fix-reason-kind]").first().click();
      await p.locator("[data-fix-review]").click(); await settle(p, 300);
      await shot(p, `store-desk-serial-edit-${W}`);
      await p.locator("[data-serial-fix-sheet] button", { hasText: /^Save correction$/ }).click(); await settle(p, 1200);
      const saved = await p.evaluate(() => (JSON.parse(localStorage.getItem("erp_outward") || "[]").find((o) => o.id === "OUT-SN101") || {}).items?.[0]?.criticalInput?.serials || []);
      ok(`${W}: c. corrected serial saved`, JSON.stringify(saved) === JSON.stringify([newS]), JSON.stringify(saved));
      const aud = await p.evaluate(() => JSON.parse(localStorage.getItem("erp_audit") || "[]").filter((a) => a.type === "critical_serial_corrected").map((a) => a.action));
      ok(`${W}: c. audit says corrected by Stores`, aud.some((t) => /^Serial corrected by Stores: GBX GBX-0001 → /.test(t)), JSON.stringify(aud));
    }
    await p.keyboard.press("Escape").catch(() => {}); await settle(p, 300);
    if (await p.locator('[data-machine-serials-sheet="1"]').isVisible().catch(() => false)) await p.locator('[data-machine-serials-sheet="1"] [aria-label="Close"]').click();
    await settle(p, 300);
    ok(`${W}: c. no view-only note (local mode allows it)`, (await p.locator("[data-store-serial-note]").count()) === 0);
  }
  await p.locator('[data-store-dept="Electrical"]').click(); await settle(p, 400);
  ok(`${W}: b. Electrical shows the hold reason`, /ON HOLD · Motor bracket not fitting/.test(await p.locator('[data-store-machine="3"]').innerText().catch(() => "")));
  await p.locator('[data-store-dept="Rack"]').click(); await settle(p, 400);
  ok(`${W}: b. Rack shows the rack machine with its slot`, /On the rack · slot M-10-1#2/.test(await p.locator('[data-store-machine="7"]').innerText().catch(() => "")));
  // f. owner 12:11: an assembled rack machine reads "Assembled" for the store (Live showed EMPTY — DB 121 read policies)
  const slot = await p.evaluate(() => { const el = document.querySelector('[data-mt-rack-section] [data-slot][data-serial="SN-104"]'); return el ? { st: el.getAttribute("data-slot-state"), t: el.innerText.replace(/\s+/g, " ") } : null; });
  ok(`${W}: f. Production Rack View shows SN-104 as Assembled for the store`, !!slot && slot.st === "assembled" && /Assembled/.test(slot.t), JSON.stringify(slot));
  // e.
  const prod = await visibleButtons(p, /^(Accept into|✓ Accept|Finish|Put on hold|Report Issue|Change stage|Send to|Release)/);
  ok(`${W}: e. no production action button`, prod.length === 0, JSON.stringify(prod));
  ok(`${W}: e. every new control >= 44 px`, (await smallTargets(p)).length === 0, JSON.stringify(await smallTargets(p)));
  ok(`${W}: e. text >= 12 px`, (await smallText(p)).length === 0, JSON.stringify(await smallText(p)));
  const cls = await deskShift(p);
  ok(`${W}: e. store desk layout shift <= 0.02`, cls <= 0.02, cls.toFixed(4));
  if (phone) ok(`${W}: e. no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  ok(`${W}: no page errors`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}

// ── Unscoped store role (Change stage ON — the database accepts its insert): Add pending works ──
for (const [W, H, to] of [[1366, 900, "Mechanical"], [390, 844, "Stores"]]) {
  const { p, ctx, errs, phone } = await open(W, H, true, false);
  await navMT(p, phone);
  await p.locator('[data-store-dept="Mechanical"]').click(); await settle(p, 400);
  ok(`${W}: d. Add pending shows on the Mechanical machine`, await p.locator('[data-store-add-pending="1"]').isVisible());
  await p.locator('[data-store-add-pending="1"]').click(); await settle(p, 800);
  ok(`${W}: d. the existing Report an issue popup opens`, await p.locator("#mt-raise-title").isVisible().catch(() => false));
  const opts = await p.locator("#raise-dept option").allInnerTexts();
  ok(`${W}: d. any department or Stores may be called`, ["Assembly", "Mechanical", "Electrical", "Trial", "Stores (part needed)"].every((o) => opts.includes(o)), JSON.stringify(opts));
  await p.locator("#raise-desc").fill(to === "Stores" ? "Cover plate missing" : "Tighten the belt guard"); await p.locator("#raise-dept").selectOption(to);
  await shot(p, `store-desk-add-pending-${W}`);
  await p.locator("[data-raise-send]").click(); await settle(p, 1200);
  const j = (await jobsLS(p)).find((x) => /Cover plate missing|Tighten the belt guard/.test(x.description || ""));
  ok(`${W}: d. job saved for ${to}, raised from Stores by the store login`, !!j && j.assignedDepartment === to && j.raisedInDepartment === "Stores" && String(j.raisedBy) === "u_store", JSON.stringify(j && { a: j.assignedDepartment, r: j.raisedInDepartment, by: j.raisedBy }));
  await p.locator('[data-store-work-tab="iRaised"]').click(); await settle(p, 300);
  ok(`${W}: d. it shows in I raised`, !!j && await p.locator(`[data-store-work-row="${j.id}"]`).isVisible().catch(() => false));
  await p.locator('[data-store-dept="Electrical"]').click(); await settle(p, 400);
  ok(`${W}: d. no Add pending on the held machine, reason shown`, (await p.locator('[data-store-add-pending="3"]').count()) === 0 && /On hold/.test(await p.locator('[data-store-add-pending-off="3"]').innerText().catch(() => "")));
  if (phone) ok(`${W}: e. no sideways scroll (unscoped)`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  ok(`${W}: no page errors (unscoped)`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}
function phone_video(W) { return !!VIDEO && W < 768; }
await done(b);
