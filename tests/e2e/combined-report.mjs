// tests/e2e/combined-report.mjs — ONE report for joined machines (LOCAL TEST DATA ONLY).
// Owner 2027-01-01 09:59: "Combined report for 2–3 joined machines". A joined pair (TM15 + TR15, trialGroupId "g7")
// opens ONE Company and ONE Customer report from a member's report viewer: one letterhead, the machines list, each
// member's part (photo, serial, journey, checklists, critical serials, signatures), the joined Trial Certificate ONCE.
// The customer copy keeps its locks (no worker names, remarks, holds, delays). A single machine has no Combined button
// and its own report is unchanged. Print-to-PDF: prints only the combined sheet, one member part per page start.
// Run: E2E_BASE=http://localhost:5183/ node tests/e2e/combined-report.mjs   (dist built with VITE_USE_SUPABASE=false)
import fs from "fs";
import { launch, loginAdmin, gotoMachineTracker, makeOk, settle } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s))); localStorage.clear();
  const iso = (d) => new Date(Date.now() - d * 86400e3).toISOString();
  const sig = (c) => `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="300" viewBox="0 0 900 300"><path d="M20 250 C 200 20, 400 280, 880 40" stroke="${c}" stroke-width="12" fill="none"/></svg>`;
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  const dur = { Assembly: { minutes: 480 }, Mechanical: { minutes: 480 }, Electrical: { minutes: 480 }, Trial: { minutes: 240 } };
  const photo = "data:image/svg+xml;charset=utf-8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#dfe4ee"/><rect x="90" y="70" width="220" height="150" rx="10" fill="#5b6b8a"/></svg>');
  const bom = (label, o = {}) => ({ label, rackCapacity: 0, deptDurations: dur, items: [], ...o });
  localStorage.setItem("erp_bomdefs", JSON.stringify({ TM15: bom("KHAKHRA MAKING", { photoUrl: photo }), TR15: bom("KHAKHRA ROASTING"), "X-1": bom("DOUGH BALL CUTTER") }));
  const group = { id: "g7", machines: [{ id: 71, bomKey: "TM15", bomLabel: "KHAKHRA MAKING", serialNo: "SZKM-J1" }, { id: 72, bomKey: "TR15", bomLabel: "KHAKHRA ROASTING", serialNo: "SZKR-J1" }] };
  const cert = { trialDate: iso(1).slice(0, 10), updatedAt: iso(1), trialByName: "Kiran Shah", trialBySignature: sig("#123"), checkByName: "Service Eng.", checkBySignature: sig("#321"), checkPoints: {}, khakhraMode: {}, bakhriMode: {}, electricalLoad: {}, note: "JOINT-TRIAL-NOTE ran both together.", trialGroup: group };
  const m = (id, bomKey, label, sn, o = {}) => ({ id, bomKey, bomLabel: label, serialNo: sn, stage: "Ready", status: "completed", currentDepartment: "Ready", createdDate: iso(9), completedDate: iso(1), history: [], deptDurations: dur, ...o });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(71, "TM15", "KHAKHRA MAKING", "SZKM-J1", { trialGroupId: "g7", trialCertificate: cert }),
    m(72, "TR15", "KHAKHRA ROASTING", "SZKR-J1", { trialGroupId: "g7", trialCertificate: cert }),
    m(73, "X-1", "DOUGH BALL CUTTER", "SZX-S1", { trialCertificate: { ...cert, trialGroup: undefined, note: "SINGLE-NOTE" } }),
  ]));
  const team = [{ id: "r1", type: "emp", name: "Ramesh Patel" }];
  const hop = (id, mid, sn, bomKey, from, to, d, extra = {}) => ({ id, machineId: mid, bomKey, serialNo: sn, fromDepartment: from, toDepartment: to, status: "accepted",
    sentAt: iso(d), acceptedAt: new Date(Date.parse(iso(d)) + 30 * 60e3).toISOString(), acceptTimeoutMinutes: 120, expectedDurationMinutes: 480, actualDurationMinutes: 420,
    sentBy: "super_admin_001", workedBy: ["r1"], workedBySnapshot: team, mainEmployeeId: "r1", mainEmployeeSignatureSvg: sig("#000"),
    acceptedBy: "super_admin_001", acceptedByName: "Mahesh Joshi", acceptedInDepartment: to, acceptedSignatureSvg: sig("#222"), ...extra });
  localStorage.setItem("erp_handovers", JSON.stringify([
    hop(701, 71, "SZKM-J1", "TM15", "Assembly", "Mechanical", 8, { overrunNarration: "INTERNAL-DELAY shaft re-machined", overrunMinutes: 60 }),
    hop(702, 71, "SZKM-J1", "TM15", "Trial", "Ready", 1.2),
    hop(703, 72, "SZKR-J1", "TR15", "Assembly", "Mechanical", 7),
    hop(704, 72, "SZKR-J1", "TR15", "Trial", "Ready", 1.2),
  ]));
  localStorage.setItem("erp_checklist_responses", JSON.stringify([
    { id: 951, machineId: 71, handoverId: 701, department: "Assembly", stage: "before_dispatch", templateName: "Assembly dispatch", templateVersion: 1, submittedAt: iso(8), submittedBy: "super_admin_001",
      answers: [{ label: "TM bolts torqued", checked: true }, { label: "TM guard fitted", checked: true, remark: "INTERNAL-REMARK ok" }] },
    { id: 952, machineId: 72, handoverId: 703, department: "Assembly", stage: "before_dispatch", templateName: "Assembly dispatch", templateVersion: 1, submittedAt: iso(7), submittedBy: "super_admin_001",
      answers: [{ label: "TR belt aligned", checked: true }] },
  ]));
  for (const k of ["erp_pending_handover_items", "erp_pending", "erp_outward", "erp_dept_ratings", "erp_attachments", "erp_audit", "erp_checklist_templates"]) localStorage.setItem(k, "[]");
};

const shots = process.env.REPORT_SHOTS || "";
const { b, p, errs } = await launch(seed, { width: 1280, height: 900 });
await loginAdmin(p); await gotoMachineTracker(p);

const openFromMenu = async (kind, machineId) => {
  await p.locator("[data-reports-menu]").click(); await p.waitForTimeout(300);
  await p.locator(`[data-report-option="${kind}"] [data-report-machine-pick]`).selectOption(String(machineId));
  await p.locator(`[data-report-open="${kind}"]`).click();
  await p.locator(".mr-doc").first().waitFor({ timeout: 15000 }); await settle(p, 800);
};
const closeSingle = async () => { await p.getByRole("button", { name: "Close report" }).last().click(); await p.waitForTimeout(300); };
const pdfPages = async (name) => {
  await p.evaluate(() => document.body.classList.add("print-machine-report"));
  await p.emulateMedia({ media: "print" }); await p.waitForTimeout(300);
  const visible = await p.evaluate(() => [...document.querySelectorAll(".mt-report-modal")].filter((el) => getComputedStyle(el).display !== "none").map((el) => el.hasAttribute("data-combined-viewer") ? "combined" : "single"));
  const buf = await p.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true });
  if (shots) { fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(`${shots}/${name}.pdf`, buf); }
  await p.emulateMedia({ media: "screen" });
  await p.evaluate(() => document.body.classList.remove("print-machine-report"));
  return { pages: (buf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length, visible };
};
const V = '[data-combined-viewer]';
const summary = {};

// ── 1. a single machine: no Combined button, report unchanged ──
await openFromMenu("customer", 73);
ok("single machine: its customer report opens as before", await p.locator('[data-report-kind="customer"]').count() === 1 && await p.locator("[data-report-letterhead]").count() === 1);
ok("single machine: no Combined report button", await p.locator("[data-combined-report-open]").count() === 0);
await closeSingle();

for (const kind of ["company", "customer"]) {
  const tag = `${kind}: `;
  await openFromMenu(kind, 72);   // opened from the 2nd member on purpose
  const btn = p.locator(`[data-combined-report-open="${kind}"]`);
  ok(tag + "a joined machine's report shows ONE Combined report button", await btn.count() === 1);
  ok(tag + "the member's own report is still the single report", await p.locator("[data-combined-report]").count() === 0 && await p.locator("[data-report-letterhead]").count() === 1);
  await btn.click();
  await p.locator(`${V} [data-combined-report="${kind}"]`).waitFor({ timeout: 15000 }); await settle(p, 800);
  const doc = await p.locator(`${V} .mr-doc`).innerText();
  ok(tag + "the combined sheet opens for 2 machines", await p.locator(`${V} [data-combined-size="2"]`).count() === 1);
  ok(tag + "ONE letterhead with the real logo (no repeated header)", await p.locator(`${V} [data-report-letterhead]`).count() === 1 && await p.locator(`${V} [data-report-letterhead] img.r4-logo`).count() === 1);
  ok(tag + "title names both machines, in id order", ((await p.locator(`${V} [data-combined-header] .r4-title`).textContent()) || "").trim() === "TM15 + TR15");
  ok(tag + "machines list: both members with serials", await p.locator(`${V} [data-combined-member]`).count() === 2 && /SZKM-J1/.test(doc) && /SZKR-J1/.test(doc));
  ok(tag + "one part per member, in order", JSON.stringify(await p.locator(`${V} [data-combined-part]:not([data-combined-cert])`).evaluateAll((els) => els.map((e) => e.getAttribute("data-combined-part")))) === '["71","72"]');
  ok(tag + "each part has its journey and its checklists", await p.locator(`${V} [data-combined-part] [data-report-journey]`).count() === 2 && /TM bolts torqued/.test(doc) && /TR belt aligned/.test(doc));
  ok(tag + "BOM photo of the member that has one", await p.locator(`${V} [data-report-photo]`).count() >= 1);
  ok(tag + "the joined Trial Certificate prints ONCE", await p.locator(`${V} [data-report-trial]`).count() === 1 && await p.locator(`${V} [data-combined-cert] [data-report-trial]`).count() === 1 && (doc.match(/JOINT-TRIAL-NOTE/g) || []).length === 1);
  ok(tag + "signatures printed for both members", await p.locator(`${V} [data-combined-part] [data-report-sigbox]`).count() >= 2);
  ok(tag + "one closing footnote", await p.locator(`${V} [data-report-generated]`).count() === 1);
  if (kind === "customer") {
    const leak = doc.match(/Ramesh Patel|INTERNAL-REMARK|INTERNAL-DELAY|re-machined|\bRating\b|ON HOLD|Over by|Internal report/i);
    ok(tag + "customer locks kept: no worker team, remarks, delays, holds or 'Internal report'", !leak, leak ? leak[0] : "");
  } else {
    ok(tag + "company copy keeps the internal facts (delay note)", /INTERNAL-DELAY/.test(doc) && /Internal report/.test(doc));
  }
  const { pages, visible } = await pdfPages(`combined-${kind}`);
  summary[kind] = pages;
  ok(tag + "print shows only the combined sheet (the single report under it is hidden)", JSON.stringify(visible) === '["combined"]', JSON.stringify(visible));
  ok(tag + `PDF: ${pages} A4 pages — cover + at least one page per member`, pages >= 3, String(pages));
  // Esc closes only the combined sheet; the member's own report stays
  await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  ok(tag + "Esc closes only the combined sheet", await p.locator(V).count() === 0 && await p.locator("[data-report-viewer]").count() === 1);
  await closeSingle();
}
console.log(`PAGES  combined company ${summary.company} · combined customer ${summary.customer}`);
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
