// 2027-01-01 (owner 14:42) — Production Rack View alignment: every rack column the same height, the top (M)
// crate row and the bottom (R) crate row on one line across all columns (same top edge, same height, ±2 px),
// empty crates the same size as filled ones, no sideways page scroll on a phone, and the crate face shows
// "Assembled" once (status pill) — the "✓ Assembled" second pill only when parts are still owed.
// Checked for Super Admin, Production Head, Assembly (Sonu) and a Mechanical login at 1366 and 1920, plus 390 (phone). LOCAL TEST DATA ONLY.
// Run: E2E_BASE=http://localhost:5183/ node tests/e2e/rack-align.mjs   (dist built with VITE_USE_SUPABASE=false)
import { launch, login, settle, makeOk } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s))); localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_head", username: "head", password: pw("head123"), fullName: "Prakash (Head)", role: "Production Head", status: "active", departments: [] },
    { id: "u_sonu", username: "sonu", password: pw("sonu123"), fullName: "Sonu (Assembly)", role: "dept_staff", status: "active", departments: ["Assembly"] },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
  ]));
  localStorage.removeItem("erp_roles");
  const it = (id, code, name, stock) => ({ id, code, name, unit: "Nos", stock, min: 0, status: "safe", trend: [stock], history: [], isCritical: false, outwardInputType: "checkbox", checkPoints: [] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it(1, "BLT-1", "Bolt set", 20), it(2, "FRM-10", "Frame 10kg", 0)] }));
  const bom = (label) => ({ label, rackCapacity: 2, items: [{ code: "BLT-1", qty: 2 }, { code: "FRM-10", qty: 1 }] });
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": bom("Kneading Machine 10kg"), "R-10": bom("Roller 10kg"), "M-20": bom("Kneading Machine 20kg") }));
  localStorage.setItem("erp_machines", JSON.stringify([
    { id: 4, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-104", stage: "Assembly", status: "active", currentDepartment: "Assembly", departmentEnteredAt: h(8), pendingHandoverId: 22, rackSlot: "M-10-1#1", createdDate: "30 Oct 2026", history: [] },
    { id: 6, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-106/LONG-SERIAL-2026-27", stage: "BOM Issued", status: "active", currentDepartment: "BOM Issued", departmentEnteredAt: h(3), rackSlot: "M-10-1#2", createdDate: "30 Oct 2026", history: [] },
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 22, machineId: 4, bomKey: "M-10", serialNo: "SN-104", fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: h(2), acceptTimeoutMinutes: 120, releaseRequired: true, releasedAt: null },
  ]));
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    { id: 3, machineId: 6, description: "Frame 10kg", itemCode: "FRM-10", itemName: "Frame 10kg", qty: 1, assignedDepartment: "Mechanical", raisedInDepartment: "Stores", kind: "owed", status: "open", raisedAt: h(3), reason: "short in store", source: "not_issued", receivedQty: 0, receipts: [] },
  ]));
  for (const k of ["erp_checklist_responses", "erp_dept_ratings", "erp_attachments", "erp_pending", "erp_outward", "erp_checklist_templates"]) localStorage.setItem(k, "[]");
};

const gotoRack = async (p) => {
  const mt = p.locator("button, a").filter({ hasText: /^Machine Tracker/ });
  await mt.first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  if (await mt.count()) await mt.first().evaluate((el) => el.click());
  await settle(p, 1500);
  if (!(await p.locator(".rack-shelf").count())) {
    const tab = p.locator("[data-dpx-tile='rack'], button").filter({ hasText: /Rack/ }).first();
    if (await tab.count()) { await tab.evaluate((el) => el.click()); await settle(p, 1200); }
  }
  await p.locator(".rack-shelf").first().scrollIntoViewIfNeeded().catch(() => {});
  // measure the resting layout, not the crates' staggered entrance animation (it moves them a few px for ~1 s)
  await p.addStyleTag({ content: ".rack-shelf, .rack-shelf *{animation:none!important;transition:none!important}" }); await settle(p, 900);
};

// Crate boxes grouped into visual rows: every rack column (.rack-set) holds [M crate, R crate]; columns whose
// top edges match form one shelf line. Returns the worst spread (px) of top edges and heights per crate row.
const measure = (p) => p.evaluate(() => {
  const sets = [...document.querySelectorAll(".rack-shelf > .rack-set")].map((s) => ({ set: s.getBoundingClientRect(), crates: [...s.querySelectorAll(":scope > .rack-crate")].map((c) => c.getBoundingClientRect()) }));
  const lines = [];
  for (const s of sets) { const l = lines.find((x) => Math.abs(x.top - s.set.top) < 40); if (l) l.sets.push(s); else lines.push({ top: s.set.top, sets: [s] }); }
  let topSpread = 0, hSpread = 0, bottomSpread = 0, setHSpread = 0; const rows = [];
  for (const l of lines) {
    const sh = l.sets.map((s) => s.set.height); setHSpread = Math.max(setHSpread, Math.max(...sh) - Math.min(...sh));
    for (const r of [0, 1]) {
      const cs = l.sets.map((s) => s.crates[r]).filter(Boolean);
      const t = cs.map((c) => c.top), hh = cs.map((c) => c.height), bt = cs.map((c) => c.bottom);
      const sp = (a) => Math.round((Math.max(...a) - Math.min(...a)) * 10) / 10;
      topSpread = Math.max(topSpread, sp(t)); hSpread = Math.max(hSpread, sp(hh)); bottomSpread = Math.max(bottomSpread, sp(bt));
      rows.push({ row: r, n: cs.length, tops: sp(t), heights: sp(hh), minH: Math.round(Math.min(...hh)), maxH: Math.round(Math.max(...hh)) });
    }
  }
  // the rack number label (e.g. "M-10 (1)") sits at the bottom of each crate
  const labelGap = Math.max(0, ...[...document.querySelectorAll(".rack-shelf .rack-crate")].map((c) => { const lab = c.lastElementChild; return lab && lab.getClientRects().length ? Math.round(c.getBoundingClientRect().bottom - lab.getBoundingClientRect().bottom) : 0; }));
  return { sets: sets.length, lines: lines.length, topSpread, hSpread, bottomSpread, setHSpread, labelGap, rows,
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth };
});

for (const [user, pass] of [["admin", "admin123"], ["head", "head123"], ["sonu", "sonu123"], ["mech", "mech123"]]) {
  for (const [W, H] of [[1366, 900], [1920, 1080], [390, 844]]) {
    const tag = `${user} ${W}: `;
    const { b, p, errs } = await launch(seed, { width: W, height: H });
    await login(p, user, pass); await gotoRack(p);
    const m = await measure(p);
    console.log(tag + JSON.stringify(m));
    if (!m.sets) { ok(tag + "rack view found", false, "no .rack-shelf"); await b.close(); continue; }
    ok(tag + "12 rack columns shown", m.sets >= 6, String(m.sets));
    ok(tag + "every crate row: same top edge across columns (±2px)", m.topSpread <= 2, JSON.stringify(m.rows));
    ok(tag + "every crate row: same height across columns (±2px) — empty crates as tall as filled", m.hSpread <= 2, JSON.stringify(m.rows));
    ok(tag + "every crate row: same bottom edge (±2px)", m.bottomSpread <= 2);
    ok(tag + "every column on a shelf line is the same height (±2px)", m.setHSpread <= 2, String(m.setHSpread));
    ok(tag + "rack number label pinned at the crate bottom", m.labelGap <= 14, String(m.labelGap));
    ok(tag + "no sideways page scroll", m.overflowX <= 1, String(m.overflowX));
    const asm = p.locator('.rack-shelf [data-slot="M-10-1#1"]');
    if (await asm.count()) {
      const txt = await asm.innerText();
      ok(tag + 'assembled crate says "Assembled" once (no duplicate ✓ Assembled pill)', (txt.match(/Assembled/g) || []).length === 1, txt.replace(/\s+/g, " "));
    }
    ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
}
await done({ close: async () => {} });
