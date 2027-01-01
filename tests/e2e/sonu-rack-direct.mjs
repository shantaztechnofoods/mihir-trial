// 2026-12-31 (owner 14:16 / 16:53 / 16:56 IST) — Sonu (Assembly) on a phone (360 / 390) and a laptop (1366):
//   1. (since 2027-01-01 11:05) no first-screen cards: a Go to rack line near the top; the crate says To assemble and
//      carries Start assembly (the crate's Assemble handler); 2. the card then reads "Done — put back on rack <slot>"; the confirm popup keeps the
//      slot; 3. after the return the Sent on row reads "On rack <slot> — assembled" (2027-01-01 12:08; not counted as Sent by me), Mechanical has its own
//      Take from rack (2027-01-01); 4. badges "Rack <slot>" / "Direct — no rack"; the store popup in plain words;
//   5. a Direct Production issue arrives in Assembly's "To accept" (BOM Issued → Assembly hand-over), not workable
//      until accepted; the rack flow is unchanged.
// Run: E2E_BASE=http://localhost:5183/ node tests/e2e/sonu-rack-direct.mjs   (dist built with VITE_USE_SUPABASE=false)
import { launch, login, settle, ls, makeOk } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const SHOTS = process.env.SONU_SHOTS || "";
const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s))); localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_store", username: "store", password: pw("store123"), fullName: "Sunil (Stores)", role: "Store Manager", status: "active" },
    { id: "u_sonu", username: "sonu", password: pw("sonu123"), fullName: "Sonu (Assembly)", role: "dept_staff", status: "active", departments: ["Assembly"] },
    { id: "u_mst", username: "mstaff", password: pw("mstaff123"), fullName: "Raju (Mechanical)", role: "dept_staff", status: "active", departments: ["Mechanical"] }]));
  const it = (id, code, name, stock) => ({ id, code, name, unit: "Nos", stock, min: 0, status: "safe", trend: [stock], history: [], isCritical: false, outwardInputType: "checkbox", checkPoints: [] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it(1, "BLT-1", "Bolt set", 20), it(2, "FRM-10", "Frame 10kg", 5)] }));
  const dur = { Assembly: { minutes: 2880 }, Mechanical: { minutes: 480 }, Electrical: { minutes: 480 }, Trial: { minutes: 240 } };
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, deptDurations: dur, items: [{ code: "BLT-1", qty: 2 }, { code: "FRM-10", qty: 1 }] } }));
  localStorage.setItem("erp_machines", JSON.stringify([
    { id: 72, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-M72", stage: "BOM Issued", status: "active", currentDepartment: "BOM Issued", departmentEnteredAt: new Date().toISOString(), rackSlot: "M-10-1#2", createdDate: "01 Nov 2026", history: [] },
    { id: 73, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-D73", stage: "Assembly", status: "active", currentDepartment: "Assembly", departmentEnteredAt: new Date(Date.now() - 3600e3).toISOString(), createdDate: "01 Nov 2026", history: [] },
  ]));
  for (const k of ["erp_handovers", "erp_pending_handover_items", "erp_checklist_templates", "erp_pending", "erp_outward", "erp_dept_ratings", "erp_attachments", "erp_checklist_responses"]) localStorage.setItem(k, "[]");
  const s = JSON.parse(localStorage.getItem("erp_settings") || "{}");
  s.employeeMembers = [{ id: "a1", name: "Sonu Kumar", active: true, departments: ["Assembly"] }];
  localStorage.setItem("erp_settings", JSON.stringify(s));
};
const draw = async (p, canvas) => {
  const box = await canvas.boundingBox();
  await p.mouse.move(box.x + 30, box.y + 60); await p.mouse.down();
  for (let i = 1; i <= 8; i++) await p.mouse.move(box.x + 30 + i * 25, box.y + 60 + (i % 2 ? -20 : 20));
  await p.mouse.up();
};
const gotoMT = async (p) => {
  const root = p.locator("[data-staff-dashboard], [data-mt-nav]");
  const mt = p.locator("button, a").filter({ hasText: /^Machine Tracker/ });
  await root.or(mt).first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  if (!(await root.count()) && await mt.count()) await mt.first().evaluate((el) => el.click());
  await root.first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  await settle(p, 1500);
};
const withState = (state) => new Function(`localStorage.clear(); const s=${JSON.stringify(state)}; for (const k in s) localStorage.setItem(k, s[k]);`);
const snap = async (p) => { const s = await p.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]))); delete s.erp_session; return s; };
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }); };

for (const [W, H] of [[360, 780], [390, 844], [1366, 900]]) {
  const tag = `${W}: `;
  // ── Sonu: 2027-01-01 (owner 11:05) no Start assembly cards on the first screen; a Go to rack line near the top,
  //    the crate says "To assemble" and Start assembly is tapped ON the rack crate ──
  let { b, p, errs } = await launch(seed, { width: W, height: H });
  await login(p, "sonu", "sonu123"); await gotoMT(p); await settle(p, 1200);
  await p.evaluate(() => window.scrollTo(0, 0)); await settle(p, 300);
  ok(tag + "no first-screen Ready to assemble cards", await p.locator('[data-snx-rack-card]').count() === 0 && await p.locator("[data-staff-section='Ready to assemble']").count() === 0);
  const jump = p.locator("[data-snx-go-rack]");
  const jb = await jump.boundingBox().catch(() => null);
  ok(tag + 'Go to rack line on the first screen: "1 to assemble on the rack", ≥ 44 px', /1 to assemble on the rack/.test(await jump.innerText().catch(() => "")) && !!jb && jb.y + jb.height <= H && jb.height >= 44, jb ? `y=${Math.round(jb.y)} h=${Math.round(jb.height)}` : "none");
  ok(tag + "no horizontal scroll", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
  ok(tag + "no emoji in the Go to rack line", !/[\u{1F300}-\u{1FAFF}]/u.test(await jump.innerText().catch(() => "")));
  await shot(p, `${W}-01-first-screen`);
  await jump.click(); await settle(p, 900);
  const start = p.locator('[data-snx-start="72"]');
  const todo = p.locator('[data-rack-todo="M-10-1#2"]');
  ok(tag + "the rack crate says To assemble and has Start assembly", await todo.count() === 1 && /To assemble/.test(await todo.innerText()) && /Start assembly/.test(await start.innerText().catch(() => "")));
  const sb = await start.boundingBox().catch(() => null);
  ok(tag + "after Go to rack, Start assembly on the crate is on screen, ≥ 44 px", !!sb && sb.y >= 0 && sb.y + sb.height <= H && sb.height >= 44, sb ? `y=${Math.round(sb.y)} h=${Math.round(sb.height)}` : "none");
  await start.click(); await settle(p, 1500);
  ok(tag + "the crate tap did not open the rack panel instead", await p.locator(".rack-panel").count() === 0);
  let m72 = (await ls(p, "erp_machines")).find((x) => x.id === 72);
  ok(tag + "ONE tap on the crate started assembly (stage Assembly, rack kept)", m72.stage === "Assembly" && m72.rackSlot === "M-10-1#2");
  ok(tag + "the crate no longer says To assemble", await todo.count() === 0);
  // ── the card's finish words ──
  const fin = p.locator('[data-staff-finish="72"]').first();
  ok(tag + 'card button reads "Done — put back on rack M-10 (2)" (not Finish → Mechanical)', /Done — put back on rack M-10 \(2\)/.test(await fin.innerText()) && !/Finish → Mechanical/.test(await fin.innerText()));
  const fin73 = p.locator('[data-staff-finish="73"]').first();
  ok(tag + "a non-rack machine keeps Finish → Mechanical", /Finish → Mechanical/.test(await fin73.innerText()));
  const work = p.locator("[data-staff-section='In your department']");
  ok(tag + "badges: Rack M-10 (2) on SN-M72, Direct — no rack on SN-D73",
    await work.locator('[data-snx-badge="rack"][data-snx-mid="72"]').count() === 1 && /Direct — no rack/.test(await work.locator('[data-snx-badge="direct"][data-snx-mid="73"]').innerText()));
  await fin.scrollIntoViewIfNeeded(); await shot(p, `${W}-02-done-put-back`);
  await fin.click(); await settle(p, 1500);
  const dlg = p.locator("[role=dialog]").last();
  ok(tag + "confirm popup keeps the slot: Return to Rack M-10 (2)", /Return to Rack/.test(await dlg.innerText()) && /M-10 \(2\)/.test(await dlg.innerText()));
  const submit = dlg.locator("button").filter({ hasText: /Return to M-10/ }).last();
  await shot(p, `${W}-03-confirm`);
  await submit.click(); await settle(p, 1800);
  const hs = await ls(p, "erp_handovers");
  ok(tag + "returned to the rack: hand-over Assembly → Mechanical waits on the rack", hs.some((h) => String(h.machineId) === "72" && h.toDepartment === "Mechanical" && h.releaseRequired && !h.releasedAt && h.status === "pending"));
  const sent = p.locator('[data-sent-on="72"]');
  ok(tag + 'Sent on reads "On rack M-10 (2) — assembled"', /On rack M-10 \(2\) — assembled/.test(await sent.innerText()) && !/awaiting accept/.test(await sent.innerText()));
  // 2027-01-01 (owner 12:08, Live): put back on the rack ≠ sent. Not in "Sent by me"; Sonu's rack view shows EVERY slot with its state.
  if (W < 768) ok(tag + "the rack machine does not count as Sent by me (tile 0)", await p.locator('[data-dpx-tile="sent"]').getAttribute("data-n") === "0");
  ok(tag + "Sent on never says → Mechanical · awaiting accept for it", !/→ Mechanical · awaiting accept/.test(await sent.innerText()));
  ok(tag + "Sonu's rack view shows all 12 slots with their state; M-10 (2) Assembled", await p.locator("[data-mt-rack-section] [data-slot]").count() === 12 && await p.locator('[data-slot="M-10-1#2"][data-slot-state="assembled"]').count() === 1 && await p.locator('[data-mt-rack-section] [data-slot-state="empty"]').count() === 11);
  await sent.scrollIntoViewIfNeeded(); await shot(p, `${W}-04-sent-on-rack`);
  ok(tag + "no page errors (Sonu)", errs.length === 0, errs.join(" | "));
  let state = await snap(p); await b.close();

  // ── Mechanical staff: takes it from the rack itself (owner 2027-01-01 09:43; tests/e2e/mech-take-from-rack.mjs) ──
  ({ b, p, errs } = await launch(withState(state), { width: W, height: H }));
  await login(p, "mstaff", "mstaff123"); await gotoMT(p);
  if (W < 768) { await p.locator('[data-dpx-tile="rack"]').click(); await settle(p, 600); }   // owner 2027-01-01 11:35: phone rack view opens from the Rack tile
  ok(tag + "Mechanical sees it on the rack with its own Take from rack", /Take from rack/.test(await p.locator("[data-staff-section='On the rack for you']").innerText().catch(() => "")) && await p.locator("[data-rack-take]").count() === 1);
  ok(tag + "Mechanical has no Accept for the rack machine yet", await p.locator("[data-staff-accept]").count() === 0);
  await b.close();

  // ── Direct Production: arrives in Assembly's To accept (seeded as the store's issue writes it) ──
  const directSeed = () => {
    const ms = JSON.parse(localStorage.getItem("erp_machines")); const now = new Date().toISOString();
    ms.unshift({ id: 81, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-DIR81", stage: "Assembly", status: "active", currentDepartment: "Assembly", departmentEnteredAt: now, rackSlot: null, pendingHandoverId: 810, createdDate: "31 Dec 2026", history: [] });
    localStorage.setItem("erp_machines", JSON.stringify(ms));
    localStorage.setItem("erp_handovers", JSON.stringify([{ id: 810, machineId: 81, bomKey: "M-10", serialNo: "SN-DIR81", fromDepartment: "BOM Issued", toDepartment: "Assembly", status: "pending", sentAt: now, expectedDurationMinutes: 0, actualDurationMinutes: 0, acceptTimeoutMinutes: 120, releaseRequired: false, sentBy: "u_store" }]));
  };
  ({ b, p, errs } = await launch(seed, { width: W, height: H }));
  await p.evaluate(`(${seed.toString()})(); (${directSeed.toString()})();`); await p.reload({ waitUntil: "networkidle" });
  await login(p, "sonu", "sonu123"); await gotoMT(p);
  const acc = p.locator('[data-staff-accept="810"]');
  ok(tag + "direct machine is in To accept (Accept into Assembly)", await acc.count() === 1 && /Accept into Assembly/.test(await acc.innerText()));
  ok(tag + "not workable until accepted: no Finish button for it", await p.locator('[data-staff-finish="81"]').count() === 0);
  ok(tag + "its To accept card says Direct from Stores — no rack", /Direct from Stores — no rack/.test(await p.locator("[data-staff-section='To accept']").innerText()));
  await acc.scrollIntoViewIfNeeded(); await shot(p, `${W}-05-direct-to-accept`);
  if (W === 390) {
    await acc.click(); await settle(p, 1000);
    await p.locator("[data-accept-main]").selectOption("Sonu Kumar").catch(() => {});
    await p.getByRole("button", { name: "Save Signature" }).waitFor({ timeout: 5000 }).catch(() => {});
    await draw(p, p.locator("[data-accept-signature] canvas").first()); await p.getByRole("button", { name: "Save Signature" }).click(); await settle(p, 500);
    await p.getByRole("button", { name: /Confirm Acceptance|Verify & Accept/ }).click(); await settle(p, 1800);
    const h810 = (await ls(p, "erp_handovers")).find((h) => h.id === 810); const m81 = (await ls(p, "erp_machines")).find((m) => m.id === 81);
    ok(tag + "Assembly accepts it (signed) — the machine is now workable in Assembly", h810 && h810.status === "accepted" && m81 && m81.stage === "Assembly" && !m81.pendingHandoverId);
    ok(tag + "after accept it has Finish → Mechanical (no rack: never 'put back on rack')", /Finish → Mechanical/.test(await p.locator('[data-staff-finish="81"]').first().innerText().catch(() => "")));
    await shot(p, `${W}-06-direct-accepted`);
  }
  ok(tag + "no page errors (direct)", errs.length === 0, errs.join(" | "));
  await b.close();
}

// ── Store: Direct Production through the real Outward popup (390) opens the BOM Issued → Assembly hand-over ──
{
  const { b, p, errs } = await launch(seed, { width: 390, height: 844 });
  await login(p, "store", "store123"); await settle(p, 1500);
  const nav = p.locator(".mobile-tabbar button, .mobile-tabbar a, nav button, nav a").filter({ hasText: /Outward/ }).first();
  await nav.evaluate((el) => el.click()).catch(() => {}); await settle(p, 1500);
  await p.getByText("Open BOM →").first().click(); await settle(p, 1200);
  await p.locator("input[placeholder^='e.g. SHT']").fill("SN-DIRECT-1");
  await p.getByRole("button", { name: /Proceed to Issue/ }).click(); await settle(p, 1200);
  await p.getByRole("button", { name: /Issue Stock/ }).first().click(); await settle(p, 1200);
  const confirm = p.getByRole("button", { name: /Confirm Issue/ }); if (await confirm.count()) { await confirm.click(); await settle(p, 1200); }
  const direct = p.locator('button[data-dest="direct"]');
  const pop = await direct.locator("xpath=ancestor::div[contains(@class,'rounded-2xl')][1]").innerText().catch(() => "");
  ok("store popup: Put on rack / Start now (no rack) / Direct Production, no Active Builds or R&D", /Put on rack/.test(pop) && /Start now \(no rack\)/.test(pop) && /Direct Production/.test(pop) && !/Active Builds|R&D/.test(pop));
  await shot(p, "390-07-store-popup");
  await direct.click(); await settle(p, 2000);
  const m = (await ls(p, "erp_machines")).find((x) => x.serialNo === "SN-DIRECT-1");
  const h = (await ls(p, "erp_handovers")).find((x) => m && String(x.machineId) === String(m.id));
  ok("Direct Production machine starts in Assembly with no rack", m && m.stage === "Assembly" && !m.rackSlot);
  ok("the issue opened a pending BOM Issued → Assembly hand-over, linked on the machine", h && h.fromDepartment === "BOM Issued" && h.toDepartment === "Assembly" && h.status === "pending" && !h.releaseRequired && String(m.pendingHandoverId) === String(h.id));
  ok("no page errors (store)", errs.length === 0, errs.join(" | "));
  await b.close();
}
await done({ close: async () => {} });
