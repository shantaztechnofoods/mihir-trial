// 2026-12-31 (owner 16:56 IST: "ट्रायल डिपार्टमेंट में ... 3 साथ में मैं अटैच कर रहा हूँ ना, तब ... एक जॉइंट हो गई मशीन का एक ही कार्ड
// होना चाहिए, उसको कौन सी इसमें डिटेल चेक करनी है, उसको फिर ट्रांसफर करना"). Trial logins (Production head + dept staff)
// see a joined set as ONE card with ONE "Finish → Ready" (the admin view's JoinedGroupCard); members keep their own
// card body without their own Finish → Ready; no overlapping "Joined with" text at 360 / 390; the certificate's
// Details step lists every joined machine (BOM, serial, settings), one block each. 360 / 390 / 1366.
// Run: E2E_BASE=http://localhost:5183/ node tests/e2e/trial-join-card.mjs   (dist built with VITE_USE_SUPABASE=false)
import { launch, login, settle, makeOk } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const SHOTS = process.env.SONU_SHOTS || "";
const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s))); const h = (n) => new Date(Date.now() - n * 3600e3).toISOString(); localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_trial", username: "trial", password: pw("trial123"), fullName: "Vikram (Trial)", role: "Production", status: "active", departments: ["Trial"] },
    { id: "u_tst", username: "tstaff", password: pw("tstaff123"), fullName: "Trial staff", role: "dept_staff", status: "active", departments: ["Trial"] }]));
  const dur = { Assembly: { minutes: 480 }, Mechanical: { minutes: 480 }, Electrical: { minutes: 480 }, Trial: { minutes: 240 } };
  const bom = (label) => ({ label, rackCapacity: 0, deptDurations: dur, items: [] });
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": bom("KHAKHRA MAKING"), "R-10": bom("KHAKHRA ROASTING"), "X-1": bom("DOUGH BALL CUTTER") }));
  const m = (id, bomKey, label, sn, dept, o = {}) => ({ id, bomKey, bomLabel: label, serialNo: sn, stage: dept, status: "active", currentDepartment: dept, departmentEnteredAt: h(2), createdDate: "15 Dec 2026", history: [], deptDurations: dur, ...o });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(31, "M-10", "KHAKHRA MAKING", "SZKM-J1", "Trial", { trialGroupId: "g3" }),
    m(32, "R-10", "KHAKHRA ROASTING", "SZKR-J1", "Trial", { trialGroupId: "g3" }),
    m(33, "X-1", "DOUGH BALL CUTTER", "SZX-J1", "Trial", { trialGroupId: "g3" }),
    m(34, "X-1", "DOUGH BALL CUTTER", "SZX-S1", "Trial"),
    m(35, "M-10", "KHAKHRA MAKING", "SZKM-P2", "Trial", { trialGroupId: "g4" }),
    m(36, "R-10", "KHAKHRA ROASTING", "SZKR-P2", "Electrical", { trialGroupId: "g4" }),
  ]));
  for (const k of ["erp_handovers", "erp_pending_handover_items", "erp_pending", "erp_outward", "erp_dept_ratings", "erp_attachments", "erp_audit", "erp_checklist_templates"]) localStorage.setItem(k, "[]");
};
const gotoMT = async (p) => {
  const root = p.locator("[data-staff-dashboard], [data-mt-nav]");
  const mt = p.locator("button, a").filter({ hasText: /^Machine Tracker/ });
  await root.or(mt).first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  if (!(await root.count()) && await mt.count()) await mt.first().evaluate((el) => el.click());
  await root.first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  await settle(p, 1800);
};
// text boxes of every line inside a [data-trial-joined] badge must not overlap each other
const overlaps = (p) => p.evaluate(() => {
  const bad = [];
  for (const el of document.querySelectorAll("[data-trial-joined] button")) {
    const r = el.getBoundingClientRect(); if (!r.width) continue;
    const spans = [...el.querySelectorAll("span")].filter((s) => s.children.length === 0).map((s) => [...s.getClientRects()]).flat();
    for (let i = 0; i < spans.length; i++) for (let j = i + 1; j < spans.length; j++) {
      const a = spans[i], b = spans[j];
      const x = Math.min(a.right, b.right) - Math.max(a.left, b.left), y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (x > 2 && y > 2) bad.push(el.innerText.slice(0, 60));
    }
    if (el.scrollHeight > el.clientHeight + 2) bad.push("clipped: " + el.innerText.slice(0, 40));
  }
  return bad;
});

for (const [W, H] of [[360, 780], [390, 844], [1366, 900]]) for (const [u, pass] of [["trial", "trial123"], ["tstaff", "tstaff123"]]) {
  const tag = `${W} ${u}: `;
  const { b, p, errs } = await launch(seed, { width: W, height: H });
  await login(p, u, pass); await gotoMT(p);
  const work = p.locator("[data-staff-section='In your department']");
  const g3 = work.locator('[data-mt-group="g3"]');
  ok(tag + "the joined set of 3 is ONE card", await g3.count() === 1 && await g3.getAttribute("data-mt-group-size") === "3");
  ok(tag + "ONE Finish → Ready for the set", await g3.locator("[data-mt-group-finish]").count() === 1 && /Finish → Ready/.test(await g3.locator("[data-mt-group-finish]").innerText()));
  ok(tag + "members keep their card but no own Finish → Ready", await g3.locator("[data-mt-group-member]").count() === 3 && await g3.locator("[data-staff-finish]").count() === 0);
  ok(tag + "the single machine keeps its own card + Finish → Ready", /Finish → Ready/.test(await work.locator('[data-staff-finish="34"]').first().innerText()));
  ok(tag + "header names every machine and serial", /SZKM-J1[\s\S]*SZKR-J1[\s\S]*SZX-J1/.test(await g3.locator("header").innerText()));
  ok(tag + "a set whose partner is elsewhere stays a normal card with a readable Joined with line", await work.locator('[data-mt-group="g4"]').count() === 0 && await work.locator('[data-trial-joined="35"]').count() === 1);
  const ov = await overlaps(p);
  ok(tag + "no overlapping or cut Joined with text", ov.length === 0, ov.join(" | "));
  ok(tag + "no horizontal scroll", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
  if (SHOTS && u === "tstaff") { await g3.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${SHOTS}/${W}-10-trial-join-card.png` }); await work.locator('[data-trial-joined="35"]').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${SHOTS}/${W}-11-trial-joined-with.png` }); }
  // certificate: one Details block per joined machine
  await g3.locator("[data-mt-group-finish]").click(); await settle(p, 2000);
  const det = p.locator("[data-tc-joined-details]");
  await det.first().waitFor({ timeout: 8000 }).catch(() => {});
  ok(tag + "certificate Details lists every joined machine, one block each", await det.count() === 1 && await det.locator("[data-tc-joined-machine]").count() === 3);
  const txt = await det.innerText().catch(() => "");
  ok(tag + "each block has BOM, serial and trial settings", /M-10 · KHAKHRA MAKING/.test(txt) && /SZKR-J1/.test(txt) && /SZX-J1/.test(txt) && (txt.match(/Trial time/g) || []).length === 3);
  ok(tag + "the joined banner still names all 3", /one certificate for 3 machines/.test(await p.locator("[data-tc-joined-banner]").innerText().catch(() => "")));
  if (SHOTS && u === "tstaff") { await det.scrollIntoViewIfNeeded().catch(() => {}); await p.screenshot({ path: `${SHOTS}/${W}-12-trial-cert-details.png` }); }
  ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
  await b.close();
}
await done({ close: async () => {} });
