// 2027-01-02 (owner 13:32) — Production Head top area tidy + self-explanatory "Ready to dispatch" sheet.
//   "प्रोडक्शन हेड को ऊपर क्यों दिखाई दे रहा है कि मशीन ट्रैकर में ऑल सेंड टू मैकेनिकल वाला, वो रैक से कर ही सकता है, तो ऊपर क्यों दे रखा है
//    हमने सेंड टू मैकेनिकल ब्लू वाले आइकन सब ... सब अच्छे से ऑर्गेनाइज करके दो"
// At 1366 and 390:
//   Production Head — NO "Send to Mechanical" in the top area (no "Awaiting release from rack" cards, no [data-staff-release]);
//   the Production Rack View crate still has "→ Send to Mechanical" ([data-rack-send]) and it still works (Are you sure? → Yes
//   releases the hand-over); My work today "Assembled — send from rack" lands on the rack crate; What to do now, Operate /
//   Jobs / Dispatched stay. Tapping the Ready machine (TR15) opens "Ready to dispatch" with the one-line explanation, BOM,
//   serial, trial (certificate), joined partner, ONE Dispatch (opens the existing Dispatch sheet, which now says what it is)
//   and View report (the machine report when the Report Master allows the role; else View trial certificate). The row's own Dispatch button is unchanged.
//   Admin — unchanged: the rack crate's Send to Mechanical is there.
// LOCAL TEST DATA ONLY.  Run: E2E_BASE=http://localhost:5183/ node tests/e2e/prodhead-tidy.mjs  (dist built with VITE_USE_SUPABASE=false)
//   PHT_SHOTS=/dir  also saves screenshots.
import { launch, login, settle, makeOk } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const SHOTS = process.env.PHT_SHOTS || "";
const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s))); localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_head", username: "head", password: pw("head123"), fullName: "Prakash (Head)", role: "Production Head", status: "active", departments: [] },
  ]));
  localStorage.removeItem("erp_roles");
  const it = (id, code, name, stock) => ({ id, code, name, unit: "Nos", stock, min: 0, status: "safe", trend: [stock], history: [], isCritical: false, outwardInputType: "checkbox", checkPoints: [] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it(1, "BLT-1", "Bolt set", 20)] }));
  const bom = (label) => ({ label, rackCapacity: 2, items: [{ code: "BLT-1", qty: 2 }] });
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": bom("Kneading Machine 10kg"), "TR": bom("Tray Rack"), "TC": bom("Tray Conveyor") }));
  localStorage.setItem("erp_machines", JSON.stringify([
    { id: 4, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-104", stage: "Assembly", status: "active", currentDepartment: "Assembly", departmentEnteredAt: h(8), pendingHandoverId: 22, rackSlot: "M-10-1#1", createdDate: "30 Oct 2026", history: [] },
    { id: 7, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-107", stage: "Mechanical", status: "active", currentDepartment: "Mechanical", departmentEnteredAt: h(5), createdDate: "30 Oct 2026", history: [] },
    { id: 15, bomKey: "TR", bomLabel: "Tray Rack", serialNo: "TR15", stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "01 Jan 2027", createdDate: "20 Dec 2026", history: [], trialGroupId: "g1",
      trialCertificate: { trialDate: "2027-01-01", trialByName: "Mahesh (Trial)" } },
    { id: 16, bomKey: "TC", bomLabel: "Tray Conveyor", serialNo: "TC16", stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "01 Jan 2027", createdDate: "20 Dec 2026", history: [], trialGroupId: "g1" },
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 22, machineId: 4, bomKey: "M-10", serialNo: "SN-104", fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: h(2), acceptTimeoutMinutes: 120, releaseRequired: true, releasedAt: null },
  ]));
  for (const k of ["erp_pending_handover_items", "erp_checklist_responses", "erp_dept_ratings", "erp_attachments", "erp_pending", "erp_outward", "erp_checklist_templates"]) localStorage.setItem(k, "[]");
};
const gotoMT = async (p) => {
  const mt = p.locator("button, a").filter({ hasText: /^Machine Tracker/ });
  await mt.first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  if (await mt.count()) await mt.first().evaluate((el) => el.click());
  await settle(p, 2500);
  await p.locator("[data-mt-rack-section] [data-slot]").first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
};
const ls = (p, k) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), k);
// Top area = everything above the Production Rack View.
const topSend = (p) => p.evaluate(() => {
  const rack = document.querySelector("[data-mt-rack-section]"); const rackTop = rack ? rack.getBoundingClientRect().top : Infinity;
  return [...document.querySelectorAll("button")].filter((b) => b.offsetParent && b.getBoundingClientRect().top < rackTop && /Send to Mechanical/.test(b.innerText)).length;
});
const small = (p, sel) => p.locator(sel).evaluateAll((els) => els.filter((e) => e.offsetParent).map((e) => ({ t: (e.innerText || e.getAttribute("aria-label") || "").trim().slice(0, 30), h: e.getBoundingClientRect().height, f: parseFloat(getComputedStyle(e).fontSize) })).filter((x) => x.h < 44 || x.f < 12));
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }); };
let lastB = null;
for (const [W, H] of [[1366, 900], [390, 844]]) {
  const t = `${W}: `;
  // ── Production Head ──
  let { b, p, errs } = await launch(seed, { width: W, height: H }); lastB = b;
  await login(p, "head", "head123"); await gotoMT(p);
  ok(t + "head: no Send to Mechanical above the Rack View", await topSend(p) === 0, String(await topSend(p)));
  ok(t + "head: no \"Awaiting release from rack\" cards / data-staff-release", await p.locator("[data-staff-section='Awaiting release from rack']").count() === 0 && await p.locator("[data-staff-release]").count() === 0);
  ok(t + "head: the rack crate still offers → Send to Mechanical", await p.locator("[data-mt-rack-section] [data-rack-send]").count() === 1);
  ok(t + "head: top keeps What to do now + Operate / Jobs / Dispatched", await p.locator("[data-dsk-tab]").count() >= 3);
  await shot(p, `after-head-${W}-top`);
  // My work today → the rack crate
  const row = p.locator("[data-mwt-row='release']").first();
  ok(t + "head: My work today still counts Assembled — send from rack (1)", await row.count() === 1 && /Assembled — send from rack/.test(await row.innerText()));
  await row.click(); await settle(p, 1500); await p.waitForTimeout(900);
  const landed = await p.evaluate(() => { const el = document.querySelector('[data-mt-rack-section] [data-slot][data-mt-mid="4"]'); if (!el) return null; const r = el.getBoundingClientRect(); return r.top >= 0 && r.top < window.innerHeight; });
  ok(t + "head: the row tap lands on the rack crate of SN-104", landed === true, String(landed));
  // Ready to dispatch → the explanatory sheet
  const open = p.locator("[data-ready-info-open='15']");
  ok(t + "head: TR15 in Ready to dispatch opens details (≥ 44 px)", await open.count() === 1 && (await open.boundingBox()).height >= 44);
  await open.scrollIntoViewIfNeeded(); await open.click(); await settle(p, 800);
  const sh = p.locator("[data-ready-info-sheet='15']");
  const txt = (await sh.innerText().catch(() => "")) || "";
  ok(t + "sheet: title Ready to dispatch + TR · TR15", /Ready to dispatch/.test(await sh.locator("[data-ready-info-title]").innerText()) && /TR · TR15/.test(txt));
  ok(t + "sheet: one line says what this is", /This machine passed Trial and is in store, ready to dispatch\./.test(txt));
  ok(t + "sheet: BOM, serial, trial certificate, joined partner", /Tray Rack/.test(txt) && await sh.locator("[data-ready-info-row='serial']").innerText().then((s) => /TR15/.test(s))
     && /certificate on file/.test(await sh.locator("[data-ready-info-row='trial']").innerText()) && /Mahesh/.test(txt) && /TC · TC16/.test(await sh.locator("[data-ready-info-row='joined']").innerText()));
  // The Report Master lets only Admin open the machine reports by default (no permission widened): the head's "report" is the trial certificate.
  ok(t + "sheet: ONE Dispatch + View trial certificate + Close", await sh.locator("[data-ready-info-dispatch]").count() === 1 && /^View (report|trial certificate)$/.test((await sh.locator("[data-ready-info-report]").innerText()).trim()) && await sh.locator("[data-ready-info-close]").count() === 1);
  ok(t + "sheet: taps ≥ 44 px, text ≥ 12 px", (await small(p, "[data-ready-info-sheet] button")).length === 0, JSON.stringify(await small(p, "[data-ready-info-sheet] button")));
  ok(t + "sheet: inside the screen (no sideways cut)", await sh.locator("[role=dialog], [aria-labelledby]").first().evaluate((d) => { const r = d.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth + 1; }));
  await shot(p, `after-head-${W}-ready-sheet`);
  await sh.locator("[data-ready-info-report]").click(); await settle(p, 1500);
  const cert = p.locator("[aria-label='Machine Trial Certificate']");
  ok(t + "View trial certificate opens the machine's certificate", await cert.count() === 1 && await p.locator("[data-ready-info-sheet]").count() === 0);
  await shot(p, `after-head-${W}-certificate`);
  await cert.locator("button[aria-label='Close']").first().click(); await settle(p, 600);
  await p.locator("[data-ready-info-open='15']").scrollIntoViewIfNeeded().catch(() => {});
  await p.locator("[data-ready-info-open='15']").click(); await settle(p, 800);
  await p.locator("[data-ready-info-dispatch='15']").click(); await settle(p, 1200);
  ok(t + "Dispatch opens the existing Dispatch sheet, which says what it is", await p.locator("[data-dispatch-sheet='15']").count() === 1 && await p.locator("[data-ready-info-sheet]").count() === 0
     && /passed Trial and is in store/.test(await p.locator("[data-dispatch-explain]").innerText().catch(() => "")));
  await shot(p, `after-head-${W}-dispatch-sheet`);
  await p.locator("[data-dispatch-sheet] button[aria-label='Close']").click(); await settle(p, 600);
  ok(t + "the row's own Dispatch button is unchanged (opens the Dispatch sheet)", await (async () => { await p.locator("[data-dispatch-btn='15']").click(); await settle(p, 1000); const n = await p.locator("[data-dispatch-sheet='15']").count(); await p.locator("[data-dispatch-sheet] button[aria-label='Close']").click().catch(() => {}); await settle(p, 500); return n === 1; })());
  // The rack send still works for the head
  await p.locator("[data-mt-rack-section] [data-rack-send]").first().scrollIntoViewIfNeeded(); await p.locator("[data-mt-rack-section] [data-rack-send]").first().click(); await settle(p, 800);
  ok(t + "head: rack Send asks Are you sure?", await p.locator("[data-rack-send-ask]").count() === 1);
  await p.locator("[data-rack-send-yes]").click(); await settle(p, 1500);
  ok(t + "head: hand-over 22 released from the rack", (await ls(p, "erp_handovers")).find((x) => x.id === 22)?.releasedAt != null);
  ok(t + "head: no page errors", errs.length === 0, errs.join(" | "));
  await b.close();
  // ── Admin: unchanged ──
  ({ b, p, errs } = await launch(seed, { width: W, height: H })); lastB = b;
  await login(p, "admin", "admin123"); await gotoMT(p);
  ok(t + "admin: rack crate Send to Mechanical unchanged", await p.locator("[data-mt-rack-section] [data-rack-send]").count() === 1);
  ok(t + "admin: no page errors", errs.length === 0, errs.join(" | "));
  await b.close();
}
await done(lastB);
