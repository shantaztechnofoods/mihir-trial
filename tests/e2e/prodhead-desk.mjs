// 2027-01-01 (owner 18:37 / 18:39 / 18:41 / 18:54) — Production Head desk + who called / completed every job + Dispatched at the top.
//   18:37 "production head me rack view sab me he vesa hi hona chahie or jo bhi jaga missing he kuch info ya kuch bhi vo correct karo"
//   18:39 every job shows who called it and who completed it · 18:41 "dispatch hue machine kaha show honge"
//   18:54 "dispatched k button ki placement upar rakhho jisme me dekh saku ki kitne machine dispatched hua he"
// At 1366 and 390: Admin — "Dispatched (N)" in the top summary line on every tab, its pop-up searches by customer, "Open the
// full Dispatched list" opens the bottom section; the Called "Issue Detail" popup names the person who raised it. Production
// Head — "Operate any department" with department chips (counts = machines), the machine in Mechanical listed, the jobs list
// with "Called by <name> · <dept> · <time>" and "Completed by …", Dispatched search, Jobs (N) opens the machine's sheet with the
// who line; the SAME Production Rack View as Admin (12 crates, same states). No page errors, taps ≥ 44 px, text ≥ 12 px.
// LOCAL TEST DATA ONLY.  Run: E2E_BASE=http://localhost:5183/ node tests/e2e/prodhead-desk.mjs  (dist built with VITE_USE_SUPABASE=false)
import { launch, login, settle, makeOk } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s))); localStorage.clear();
  for (const k of ["mt-rack", "mt-deck", "dash-overview", "dash-stock", "dash-approvals", "dash-blocking", "dash-active", "dash-movements"]) localStorage.setItem(`erp_admin_fold:${k}`, "1");   // 2027-01-02 (owner 11:41): this suite checks what is INSIDE the admin phone folds, so they start open (a remembered Show); tests/e2e/admin-phone.mjs guards the folded default
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_off", username: "office", password: pw("office123"), fullName: "Office Admin", role: "Admin", status: "active" },
    { id: "u_head", username: "head", password: pw("head123"), fullName: "Prakash (Head)", role: "Production Head", status: "active", departments: [] },
    { id: "u_sonu", username: "sonu", password: pw("sonu123"), fullName: "Sonu (Assembly)", role: "dept_staff", status: "active", departments: ["Assembly"] },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
  ]));
  localStorage.removeItem("erp_roles");
  const it = (id, code, name, stock) => ({ id, code, name, unit: "Nos", stock, min: 0, status: "safe", trend: [stock], history: [], isCritical: false, outwardInputType: "checkbox", checkPoints: [] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it(1, "BLT-1", "Bolt set", 20), it(2, "FRM-10", "Frame 10kg", 0)] }));
  const bom = (label) => ({ label, rackCapacity: 2, items: [{ code: "BLT-1", qty: 2 }, { code: "FRM-10", qty: 1 }] });
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": bom("Kneading Machine 10kg"), "R-10": bom("Roller 10kg") }));
  localStorage.setItem("erp_machines", JSON.stringify([
    { id: 4, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-104", stage: "Assembly", status: "active", currentDepartment: "Assembly", departmentEnteredAt: h(8), pendingHandoverId: 22, rackSlot: "M-10-1#1", createdDate: "30 Oct 2026", history: [] },
    { id: 6, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-106", stage: "BOM Issued", status: "active", currentDepartment: "BOM Issued", departmentEnteredAt: h(3), rackSlot: "M-10-1#2", createdDate: "30 Oct 2026", history: [] },
    { id: 7, bomKey: "R-10", bomLabel: "Roller 10kg", serialNo: "SN-107", stage: "Mechanical", status: "active", currentDepartment: "Mechanical", departmentEnteredAt: h(5), createdDate: "30 Oct 2026", history: [] },
    { id: 8, bomKey: "R-10", bomLabel: "Roller 10kg", serialNo: "SN-108", stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "31 Dec 2026", createdDate: "30 Oct 2026", history: [], dispatchedAt: h(20), dispatch: { customer: "Shree Foods", vehicleNo: "GJ01AB1234", gatePassNo: "GP-1" } },
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 22, machineId: 4, bomKey: "M-10", serialNo: "SN-104", fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: h(2), acceptTimeoutMinutes: 120, releaseRequired: true, releasedAt: null },
  ]));
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    { id: 3, machineId: 6, description: "Frame 10kg", itemCode: "FRM-10", itemName: "Frame 10kg", qty: 1, assignedDepartment: "Mechanical", raisedInDepartment: "Stores", kind: "owed", status: "open", raisedAt: h(3), raisedBy: "u_sonu", reason: "short in store", source: "not_issued", receivedQty: 0, receipts: [] },
    { id: 5, machineId: 7, description: "Belt loose", assignedDepartment: "Assembly", raisedInDepartment: "Mechanical", raisedBy: "u_mech", kind: "fault", status: "open", raisedAt: h(1), receivedQty: 0, receipts: [] },
    { id: 9, machineId: 7, description: "Cover paint", assignedDepartment: "Mechanical", raisedInDepartment: "Assembly", raisedBy: "u_sonu", kind: "fault", status: "resolved", raisedAt: h(4), resolvedAt: h(2), resolvedBy: "u_mech", resolvedInDepartment: "Mechanical", receivedQty: 0, receipts: [] },
  ]));
  for (const k of ["erp_checklist_responses", "erp_dept_ratings", "erp_attachments", "erp_pending", "erp_outward", "erp_checklist_templates"]) localStorage.setItem(k, "[]");
};
const gotoMT = async (p) => {
  const mt = p.locator("button, a").filter({ hasText: /^Machine Tracker/ });
  await mt.first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  if (await mt.count()) await mt.first().evaluate((el) => el.click());
  await settle(p, 2500);
};
const slots = async (p) => { await p.locator("[data-mt-rack-section] [data-slot]").first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {}); return rawSlots(p); };
const rawSlots = (p) => p.locator("[data-mt-rack-section] [data-slot]").evaluateAll((els) => els.map((e) => `${e.getAttribute("data-slot")}=${e.getAttribute("data-slot-state")}`).join(" "));
const small = (p, sel) => p.locator(sel).evaluateAll((els) => els.filter((e) => e.offsetParent).map((e) => ({ t: (e.innerText || e.getAttribute("aria-label") || "").trim().slice(0, 30), h: e.getBoundingClientRect().height, f: parseFloat(getComputedStyle(e).fontSize) })).filter((x) => x.h < 44 || x.f < 12));
let lastB = null;
for (const [W, H] of [[1366, 900], [390, 844]]) {
  const tag = `${W}: `;
  // ── Admin ──
  let { b, p, errs } = await launch(seed, { width: W, height: H }); lastB = b;
  await login(p, "admin", "admin123"); await gotoMT(p);
  const adminSlots = await slots(p);
  const navBtn = p.locator('[data-summary-card="dispatched"]');
  await navBtn.waitFor({ state: "attached", timeout: 10000 }).catch(() => {});
  ok(tag + "admin: Dispatched (1) in the top summary line", await navBtn.count() === 1 && await navBtn.getAttribute("data-dispatched-count") === "1" && /Dispatched/.test(await navBtn.innerText()));
  await p.locator('[data-summary-card="pendingAccept"]').first().evaluate((el) => el.click()); await settle(p, 900);
  ok(tag + "admin: still there on the Transfer & Accept tab", await p.locator('[data-summary-card="dispatched"]').count() === 1);
  await p.locator('[data-summary-card="jobs"]').first().evaluate((el) => el.click()); await settle(p, 900);
  ok(tag + "admin: still there on the Pending Jobs tab", await p.locator('[data-summary-card="dispatched"]').count() === 1);
  await p.locator('[data-summary-card="dispatched"]').click(); await settle(p, 1500);
  const dlg = p.locator("[data-dispatched-dialog]");
  ok(tag + "admin: the pop-up lists the dispatched machine (customer, gate pass, vehicle)", await dlg.isVisible() && /Shree Foods/.test(await dlg.innerText()) && /GP-1/.test(await dlg.innerText()) && /GJ01AB1234/.test(await dlg.innerText()));
  await dlg.locator("[data-dsk-dispatch-search]").fill("shree"); await settle(p, 300);
  ok(tag + "admin: search by customer finds it", await dlg.locator("[data-dsk-dispatched]").count() === 1);
  await dlg.locator("[data-dsk-dispatch-search]").fill("zzz"); await settle(p, 300);
  ok(tag + "admin: a search with no match says so", await dlg.locator("[data-dsk-dispatched]").count() === 0 && await dlg.locator("[data-dsk-empty]").count() === 1);
  ok(tag + "admin: pop-up taps ≥ 44 px, text ≥ 12 px", (await small(p, "[data-dispatched-dialog] button, [data-dispatched-dialog] input")).length === 0, JSON.stringify(await small(p, "[data-dispatched-dialog] button, [data-dispatched-dialog] input")));
  await dlg.locator("[data-dsk-open-dispatched]").click(); await settle(p, 1500);
  ok(tag + "admin: Open the full Dispatched list → the bottom section is open with its search", await p.locator("[data-dispatched-dialog]").count() === 0 && await p.locator("[data-dispatched-section] [data-dispatched-search]").isVisible().catch(() => false) && await p.locator("[data-dispatched-row]").count() === 1);
  if (W >= 768) {
    await p.locator("[data-mt-called-btn]").click(); await settle(p, 800);
    await p.locator("[aria-label='Departments called'] button").filter({ hasText: /Belt loose/ }).first().click(); await settle(p, 1500);
    const raised = p.locator("[data-issue-raised-by]").first();
    ok(tag + "admin: Issue Detail names the person who called it", /Raised by:\s*Called by Ramesh \(Mechanical\) · Mechanical/.test(await raised.innerText().catch(() => "")), await raised.innerText().catch(() => "none"));
    ok(tag + "admin: Issue Detail says it is not done yet", /Not done yet/.test(await p.locator("[data-issue-done-by]").first().innerText().catch(() => "")));
  }
  ok(tag + "no page errors (admin)", errs.length === 0, errs.join(" | "));
  await b.close();

  // ── Production Head ──
  ({ b, p, errs } = await launch(seed, { width: W, height: H })); lastB = b;
  await login(p, "head", "head123"); await gotoMT(p);
  const bar = p.locator('[data-dsk="ph"]');
  await bar.waitFor({ state: "attached", timeout: 10000 }).catch(() => {});
  const desk = p.locator("[data-adp]");
  ok(tag + "head: one 48 px bar Operate · Jobs · Dispatched with counts, closed until tapped", await bar.count() === 1 && /Operate/.test(await bar.innerText()) && Math.round((await bar.boundingBox()).height) === 48 && await p.locator("[data-dsk-card]").count() === 0);
  await bar.locator('[data-dsk-tab="dept"]').click(); await settle(p, 500);
  ok(tag + "head: Operate any department, with the how-to line", /Operate any department/.test(await desk.innerText()) && /saved with your name as Production Head/.test(await desk.innerText()));
  const chips = await desk.locator("[data-dsk-dept]").evaluateAll((els) => els.map((e) => `${e.getAttribute("data-dsk-dept")}:${e.getAttribute("data-n")}`).join(" "));
  ok(tag + "head: department chips with counts (Rack 1 · Assembly 0 · Mechanical 1 · … · Ready 0)", chips === "Rack:1 Assembly:0 Mechanical:1 Electrical:0 Trial:0 Ready:0", chips);
  await desk.locator('[data-dsk-dept="Mechanical"]').click(); await settle(p, 400);
  ok(tag + "head: Mechanical lists R-10 · SN-107 working, with Finish & send to Electrical and Jobs (2)", /R-10 · SN-107/.test(await desk.locator("[data-dsk-row]").first().innerText()) && await desk.locator('[data-dsk-act="finish"]').count() === 1 && /Finish & send to Electrical/.test(await desk.locator('[data-dsk-act="finish"]').innerText()) && /Jobs \(1\)/.test(await desk.locator("[data-dsk-jobs]").first().innerText()));
  ok(tag + "head: desk taps ≥ 44 px, text ≥ 12 px", (await small(p, '[data-dsk="ph"] button, [data-dsk-card] button:not(.dsk-name), [data-dsk-card] select, [data-dsk-card] input')).length === 0, JSON.stringify(await small(p, '[data-dsk-card] button:not(.dsk-name)')));
  await desk.locator("[data-dsk-jobs]").first().click(); await settle(p, 1500);
  const sheetWho = p.locator("[data-machine-jobs-sheet] [data-sheet-who]");
  ok(tag + "head: Jobs opens the machine's Pending jobs sheet with who called / completed", await sheetWho.count() >= 2 && /Called by Ramesh \(Mechanical\)/.test((await sheetWho.allInnerTexts()).join(" | ")) && /Completed by Ramesh \(Mechanical\)/.test((await sheetWho.allInnerTexts()).join(" | ")), (await sheetWho.allInnerTexts()).join(" | "));
  await p.keyboard.press("Escape"); await settle(p, 500);
  if (await p.locator("[data-machine-jobs-sheet]").count()) { await p.locator("[data-machine-jobs-sheet] .mjs-x").click(); await settle(p, 500); }
  await desk.locator('[data-dsk-tab="jobs"]').click(); await settle(p, 400);
  ok(tag + "head: Pending jobs tab shows 2 open jobs", await desk.locator('[data-dsk-tab="jobs"]').getAttribute("data-n") === "2" && await desk.locator("[data-dsk-job]").count() === 2);
  await desk.locator('[data-dsk-job-filter="all"]').click(); await settle(p, 300);
  const raised = await desk.locator("[data-dsk-raised]").allInnerTexts(); const doneT = await desk.locator("[data-dsk-done]").allInnerTexts();
  ok(tag + "head: every job row says who called it (name · department · time)", raised.length === 3 && raised.every((t) => /^(Called|Raised) by .+ · .+ · \d{1,2} \w{3} \d{2}:\d{2}$/.test(t)), JSON.stringify(raised));
  ok(tag + "head: and who completed it, or Not done yet", doneT.filter((t) => t === "Not done yet").length === 2 && doneT.some((t) => /^Completed by Ramesh \(Mechanical\) · Mechanical · /.test(t)), JSON.stringify(doneT));
  await desk.locator("[data-dsk-job-search]").fill("sonu"); await settle(p, 300);
  ok(tag + "head: search by the person's name", await desk.locator("[data-dsk-job]").count() === 2);
  await desk.locator('[data-dsk-tab="dispatched"]').click(); await settle(p, 400);
  ok(tag + "head: Dispatched (1) with the customer", await desk.locator('[data-dsk-tab="dispatched"]').getAttribute("data-n") === "1" && /Shree Foods/.test(await desk.locator("[data-dsk-dispatched]").first().innerText()));
  await desk.locator("[data-dsk-dispatch-search]").fill("GP-1"); await settle(p, 300);
  ok(tag + "head: dispatched search by gate pass", await desk.locator("[data-dsk-dispatched]").count() === 1);
  // 19:39 audit (owner: "audit the Production Head UI on phone 390 and laptop 1366") — the mistakes found stay fixed
  ok(tag + "audit: the desk bar words are never cut (Operate / Jobs / Dispatched)", await p.locator("[data-dsk-tab] span").evaluateAll((els) => els.every((e) => e.scrollWidth <= e.clientWidth + 1)));
  ok(tag + "audit: the job's machine link is ≥ 44 px", await desk.locator('[data-dsk-tab="jobs"]').click().then(() => settle(p, 300)).then(() => p.locator("[data-dsk-job-machine]").evaluateAll((els) => els.length > 0 && els.every((e) => e.getBoundingClientRect().height >= 44))));
  const ava = await p.locator("[data-staff-hero] .mtf-ava").evaluate((e) => { const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), br: getComputedStyle(e).borderRadius }; }).catch(() => null);
  ok(tag + "audit: the avatar is a 40 px circle beside the heading", !!ava && ava.w === 40 && ava.h === 40 && /999|50%/.test(ava.br), JSON.stringify(ava));
  if (W < 768) {
    const order = await p.evaluate(() => { const y = (s) => { const e = document.querySelector(s); return e ? e.getBoundingClientRect().top : 1e9; }; return { mwt: y("[data-my-work-today]"), today: y("[data-today-line]"), adp: y("[data-adp]"), rack: y("[data-mt-rack-section]") }; });
    ok(tag + "audit: My work today and Today come first on the phone (above What to do now and the rack)", order.mwt < order.adp && order.today < order.adp && order.mwt < order.rack, JSON.stringify(order));
  }
  const headSlots = await slots(p);
  ok(tag + "head: the SAME Production Rack View as admin (every crate, same state)", headSlots.length > 0 && headSlots === adminSlots, `${headSlots} vs ${adminSlots}`);
  ok(tag + "no page errors (head)", errs.length === 0, errs.join(" | "));
  await b.close();
}
await done(lastB);
