// 2027-01-01 (owner 09:43 + 09:51 IST, migration 119) — Mechanical staff take the machine off the rack themselves.
//   09:43 "मैकेनिकल का जो भी स्टाफ है ना, बराबर, वो रैक से मशीन ले सकना चाहिए ... सोनू असेंबल करके फिर से रैक में डाल सकना चाहिए"
//   09:51 "टेक फ्रॉम रैक रहेगा तब उसका एक पॉपअप दे देना तभी फिर से कंफर्म है ना ... एक्सेप्ट वाला ही"
// End to end at 390 (phone) and 1366 (laptop): Sonu (Assembly) Start assembly → Done — put back on rack → Mechanical
// staff sees "Take from rack" (no "Waiting for your head") → it opens the SAME Accept popup titled "Take from rack
// M-10 (2) and accept into Mechanical" → Cancel changes nothing → Confirm Acceptance (signature) releases + accepts →
// the machine works in Mechanical, rack unit empty. Plus: a login of BOTH Assembly + Mechanical gets the button on the
// crate after picking Mechanical in the left menu (2027-01-01 owner 12:18, one department at a time); with migration 119 missing (tab flag) the old note returns. LOCAL TEST DATA ONLY.
// Run: E2E_BASE=http://localhost:5183/ node tests/e2e/mech-take-from-rack.mjs   (dist built with VITE_USE_SUPABASE=false)
import { launch, login, settle, ls, makeOk } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s))); localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_sonu", username: "sonu", password: pw("sonu123"), fullName: "Sonu (Assembly)", role: "dept_staff", status: "active", departments: ["Assembly"] },
    { id: "u_mst", username: "mstaff", password: pw("mstaff123"), fullName: "Raju (Mechanical)", role: "dept_staff", status: "active", departments: ["Mechanical"] },
    { id: "u_both", username: "both", password: pw("both123"), fullName: "Vijay (Assembly + Mechanical)", role: "dept_staff", status: "active", departments: ["Assembly", "Mechanical"] },
    { id: "u_cfg", username: "asmcfg", password: pw("asmcfg123"), fullName: "Asm head (Department setup)", role: "dept_staff", status: "active", departments: ["Assembly"], overrides: { actions: { machines: { configDept: true } } } }]));
  const it = (id, code, name, stock) => ({ id, code, name, unit: "Nos", stock, min: 0, status: "safe", trend: [stock], history: [], isCritical: false, outwardInputType: "checkbox", checkPoints: [] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it(1, "BLT-1", "Bolt set", 20), it(2, "FRM-10", "Frame 10kg", 5)] }));
  const dur = { Assembly: { minutes: 2880 }, Mechanical: { minutes: 480 }, Electrical: { minutes: 480 }, Trial: { minutes: 240 } };
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, deptDurations: dur, items: [{ code: "BLT-1", qty: 2 }, { code: "FRM-10", qty: 1 }] } }));
  localStorage.setItem("erp_machines", JSON.stringify([
    { id: 72, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-M72", stage: "BOM Issued", status: "active", currentDepartment: "BOM Issued", departmentEnteredAt: new Date().toISOString(), rackSlot: "M-10-1#2", createdDate: "01 Nov 2026", history: [] },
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
const withState = (state, extra = "") => new Function(`localStorage.clear(); sessionStorage.clear(); const s=${JSON.stringify(state)}; for (const k in s) localStorage.setItem(k, s[k]); ${extra}`);
const snap = async (p) => { const s = await p.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]))); delete s.erp_session; return s; };
const h72 = async (p) => (await ls(p, "erp_handovers")).find((h) => String(h.machineId) === "72" && h.toDepartment === "Mechanical");

for (const [W, H] of [[390, 844], [1366, 900]]) {
  const tag = `${W}: `;
  // ── 1. Sonu: Start assembly → Done — put back on rack ──
  let { b, p, errs } = await launch(seed, { width: W, height: H });
  await login(p, "sonu", "sonu123"); await gotoMT(p);
  await p.locator('[data-snx-start="72"]').click(); await settle(p, 1500);
  const fin = p.locator('[data-staff-finish="72"]').first();
  ok(tag + "Sonu: Done — put back on rack M-10 (2)", /Done — put back on rack M-10 \(2\)/.test(await fin.innerText().catch(() => "")));
  await fin.click(); await settle(p, 1500);
  await p.locator("[role=dialog]").last().locator("button").filter({ hasText: /Return to M-10/ }).last().click(); await settle(p, 1800);
  let h = await h72(p);
  ok(tag + "Sonu: back on the rack, waiting for Mechanical (pending, not released)", !!h && h.status === "pending" && h.releaseRequired && !h.releasedAt);
  ok(tag + "no page errors (Sonu)", errs.length === 0, errs.join(" | "));
  const state = await snap(p); await b.close();

  // ── 2. Mechanical staff: Take from rack ──
  ({ b, p, errs } = await launch(withState(state), { width: W, height: H }));
  await login(p, "mstaff", "mstaff123"); await gotoMT(p);
  const sec = p.locator("[data-staff-section='On the rack for you']");
  const take = p.locator('[data-mt-rack-section] [data-rack-take="M-10-1#2"]');
  if (W < 768) {
    // owner 11:35: phone — Rack is the 4th tile next to On hold / Working / Sent by me; no second list below the tiles
    const tiles = await p.locator("[data-dpx-tiles] .dpx-row [data-dpx-tile]").evaluateAll((els) => els.map((e) => e.getAttribute("data-dpx-tile")));
    ok(tag + "tiles: On hold · Working · Sent by me · Rack (4th)", JSON.stringify(tiles) === JSON.stringify(["hold", "work", "sent", "rack"]), JSON.stringify(tiles));
    ok(tag + "Rack tile counts the assembled machine waiting: 1", await p.locator('[data-dpx-tile="rack"]').getAttribute("data-n") === "1");
    await p.locator('[data-dpx-tile="rack"]').click(); await settle(p, 600);
  }
  ok(tag + "Mechanical sees the SAME Production Rack View (12 crates, legend): M-10 (2) Assembled, M-10 (1) Empty", await sec.isVisible() && await p.locator("[data-mt-rack-section] [data-slot]").count() >= 12 && await p.locator('[data-slot="M-10-1#2"][data-slot-state="assembled"]').count() === 1 && await p.locator('[data-slot="M-10-1#1"][data-slot-state="empty"]').count() === 1 && /Assembled/.test(await p.locator(".mt-rack-legend").innerText()));
  ok(tag + "only the assembled crate for Mechanical has Take from rack; no Fill Rack for Mechanical", await p.locator("[data-mt-rack-section] [data-rack-take]").count() === 1 && await p.locator("[data-mt-rack-section] [data-rack-send]").count() === 0 && !(await p.locator("[data-mt-rack-section] [data-rack-fill]").first().isVisible().catch(() => false)));
  ok(tag + 'a big "Take from rack" button, no "Waiting for your head" note', await take.count() === 1 && /^Take from rack$/.test((await take.innerText()).trim()) && await p.locator("text=Waiting for your head to take it").count() === 0);
  await take.scrollIntoViewIfNeeded();
  const tb = await take.boundingBox();
  ok(tag + "button ≥ 44 px tall, font ≥ 12 px, no emoji", !!tb && tb.height >= 44 && await take.evaluate((el) => parseFloat(getComputedStyle(el).fontSize) >= 12) && !/[\u{1F300}-\u{1FAFF}]/u.test(await take.innerText()), tb ? `h=${Math.round(tb.height)}` : "none");
  ok(tag + "no horizontal scroll", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
  // tap → the Accept popup, nothing written yet
  await take.click(); await settle(p, 1000);
  const title = p.locator("#mt-accept-title");
  ok(tag + 'popup: "Take from rack M-10 (2) and accept into Mechanical"', /Take from rack M-10 \(2\) and accept into Mechanical/.test(await title.innerText().catch(() => "")));
  ok(tag + "it is the normal Accept popup (signature + Confirm Acceptance)", await p.locator("[data-accept-signature]").count() === 1 && await p.locator("[data-accept-confirm]").count() === 1);
  h = await h72(p);
  ok(tag + "opening the popup writes nothing (still on the rack)", !h.releasedAt && h.status === "pending");
  // Cancel → nothing changes
  await p.locator("[role=dialog]").last().getByRole("button", { name: "Cancel" }).click(); await settle(p, 800);
  h = await h72(p);
  ok(tag + "Cancel changes nothing: not released, button still there", !h.releasedAt && h.status === "pending" && await take.count() === 1);
  // Take again → sign → Confirm Acceptance
  await take.click(); await settle(p, 1000);
  await p.getByRole("button", { name: "Save Signature" }).waitFor({ timeout: 5000 }).catch(() => {});
  await draw(p, p.locator("[data-accept-signature] canvas").first()); await p.getByRole("button", { name: "Save Signature" }).click(); await settle(p, 500);
  await p.getByRole("button", { name: /Confirm Acceptance|Verify & Accept/ }).click();
  const cancelLocked = await p.locator("[role=dialog]").last().getByRole("button", { name: "Cancel" }).isDisabled().catch(() => true);
  ok(tag + "from Confirm until the accept ends the sheet is locked (Cancel disabled)", cancelLocked);
  await settle(p, 2500);
  h = await h72(p);
  const m72 = (await ls(p, "erp_machines")).find((m) => m.id === 72);
  ok(tag + "Confirm: released from the rack by Mechanical, then accepted", !!h.releasedAt && h.releasedBy === "u_mst" && h.status === "accepted");
  ok(tag + "machine now in Mechanical, rack unit empty, not waiting on anything", m72 && m72.stage === "Mechanical" && !m72.rackSlot && !m72.pendingHandoverId);
  if (W < 768 && await p.locator("[data-dpx-all]").count()) { await p.locator("[data-dpx-all]").click(); await settle(p, 500); }
  ok(tag + "popup closed; machine In your department", await p.locator("#mt-accept-title").count() === 0 && await p.locator("[data-staff-section='In your department']").locator('[data-staff-finish="72"]').count() >= 1);
  ok(tag + "no Take from rack left on the rack view", await p.locator("[data-rack-take]").count() === 0);
  const audit = (await ls(p, "erp_audit")) || [];
  ok(tag + "audit: handover_released (Taken from rack by Mechanical) written", audit.some((a) => a.type === "handover_released" && /Taken from rack by Mechanical/.test(a.action || "")));
  ok(tag + "no page errors (Mechanical)", errs.length === 0, errs.join(" | "));
  await b.close();

  // ── 3. Migration 119 missing (tab flag): the old note, no button ──
  ({ b, p, errs } = await launch(withState(state), { width: W, height: H }));
  await p.evaluate(() => sessionStorage.setItem("mt_take_rpc_off", "1"));
  await login(p, "mstaff", "mstaff123"); await gotoMT(p);
  if (W < 768) { await p.locator('[data-dpx-tile="rack"]').click(); await settle(p, 600); }
  ok(tag + "without migration 119: no Take button, the crate says the head sends it", await p.locator("[data-rack-take]").count() === 0 && await p.locator('[data-rack-head-note="M-10-1#2"]').count() === 1);
  ok(tag + "no page errors (fallback)", errs.length === 0, errs.join(" | "));
  await b.close();

  // ── 4. A login of Assembly + Mechanical also gets it on the rack crate (Rack View) ──
  if (W === 1366) {
    ({ b, p, errs } = await launch(withState(state), { width: W, height: H }));
    await login(p, "both", "both123"); await gotoMT(p);
    // 2027-01-01 (owner 12:18 / 16:30, PR multi-dept-staff): a two-department worker never works on a merged screen —
    // he opens on Assembly (first in line order; Assembly's screen has no Take, exactly as for Sonu) and picks
    // Mechanical in the left menu's Department switch; Mechanical's normal screen then has Take from rack.
    ok(tag + "two-department login opens on Assembly: no Take on the crate there", await p.locator('[data-work-dept-switch] [data-work-dept="Assembly"][aria-checked="true"]').count() === 1 && await p.locator('[data-rack-take="M-10-1#2"]').count() === 0);
    await p.locator('[data-work-dept-switch] [data-work-dept="Mechanical"]').click(); await settle(p, 1500);
    const crate = p.locator('[data-rack-take="M-10-1#2"]');
    ok(tag + "crate: Take from rack on the assembled unit (no Send to Mechanical)", await crate.count() === 1 && await p.locator('[data-rack-send="M-10-1#2"]').count() === 0);
    if (await crate.count()) {
      await crate.click(); await settle(p, 1000);
      ok(tag + "crate opens the same Accept popup", /Take from rack M-10 \(2\) and accept into Mechanical/.test(await p.locator("#mt-accept-title").innerText().catch(() => "")));
      ok(tag + "crate popup writes nothing until confirmed", !(await h72(p)).releasedAt);
    }
    ok(tag + "no page errors (crate)", errs.length === 0, errs.join(" | "));
    await b.close();
    // Department setup (configDept) + accept, but NOT in Mechanical: no Take on the crate (it could not accept)
    ({ b, p, errs } = await launch(withState(state), { width: W, height: H }));
    await login(p, "asmcfg", "asmcfg123"); await gotoMT(p);
    ok(tag + "configDept login outside Mechanical: no Take from rack on the crate", await p.locator("[data-rack-take]").count() === 0);
    ok(tag + "no page errors (configDept)", errs.length === 0, errs.join(" | "));
    await b.close();
  }
}
await done({ close: async () => {} });
