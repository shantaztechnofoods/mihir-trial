// Dashboard v4 text-fit guard (watcher 2026-12-10). LOCAL TEST DATA ONLY (localStorage mode).
// A long On hold reason (25+ letters) and long department-head names must show in FULL on the
// production line at 1280 / 1366 / 1440 and on a 390 phone: wrapped onto more lines, never cut
// mid-word without "…" (no horizontal clip, no line clamp hit). Times still never break inside
// ("2 days 4 h" stays on one line), and the stage label text stays "Dept · Head".
import { launch, loginAdmin, settle, makeOk } from "./lib/helpers.mjs";

const REASON_A = "Motor awaited from vendor Pune";        // 30 letters
const REASON_B = "Heater element awaited from stores";    // 34 letters
const REASON_R = "Waiting for QC sign off on frame";      // rack machine on hold
const HEADS = { Assembly: "Suresh Chandra Yadav", Mechanical: "Mohammed Abdul Rasheed Qureshi", Electrical: "Vikas", Trial: "Prakash" };

const seed = (REASON_A, REASON_B, REASON_R, HEADS) => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 4, items: [{ code: "N-1", qty: 4 }] } }));
  const m = (id, extra) => ({ id, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: `SN-${300 + id}`, status: "active", createdDate: "01 Dec 2026", history: [], ...extra });
  const d = (dep, hrs, x = {}) => ({ stage: dep, currentDepartment: dep, departmentEnteredAt: h(hrs), ...x });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, { stage: "BOM Issued", holdActive: true, holdReason: REASON_R, holdAt: h(1) }),
    m(2, d("Assembly", 100)),
    m(3, d("Mechanical", 4, { holdActive: true, holdReason: REASON_A, holdAt: h(1) })),
    m(4, d("Electrical", 2)),
    m(5, d("Trial", 3, { holdActive: true, holdReason: REASON_B, holdAt: h(1) })),
  ]));
  for (const k of ["erp_handovers", "erp_pending_handover_items", "erp_checklist_responses", "erp_dept_ratings", "erp_attachments"]) localStorage.setItem(k, "[]");
  const s = JSON.parse(localStorage.getItem("erp_settings") || "{}");
  s.department_workflow = { dept_durations: { Assembly: { minutes: 1440 }, Mechanical: { minutes: 1440 }, Electrical: { minutes: 1440 }, Trial: { minutes: 1440 } }, accept_timeout_minutes: 120 };
  s.departmentHeads = HEADS;
  localStorage.setItem("erp_settings", JSON.stringify(s));
  localStorage.setItem("erp_dash_line_open", "1");
  localStorage.setItem("erp_ready_seen_super_admin_001", String(Date.now()));
};

const { ok, done } = makeOk();
const { b, p, errs } = await launch(`(${seed})(${JSON.stringify(REASON_A)}, ${JSON.stringify(REASON_B)}, ${JSON.stringify(REASON_R)}, ${JSON.stringify(HEADS)});`, { width: 1366, height: 900 });
await loginAdmin(p);
await p.locator("button, a").filter({ hasText: /^Dashboard/ }).first().click(); await settle(p, 1200);
await p.locator("[data-production-line] [data-stage]").first().waitFor();

// Every text box on the line that holds one of the strings: full text, no horizontal clip, no clamp hit.
const fit = (strings) => p.evaluate((strings) => {
  const out = [];
  const boxes = [...document.querySelectorAll("[data-production-line] :is(.dash-line-flag > span, .dash-line-m-chip > span, .dash-line-label, .dash-line-head-name, .dash-line-m-k)")];
  for (const str of strings) {
    const hits = boxes.filter((e) => e.textContent.includes(str));
    if (!hits.length) { out.push(`${str}: not found`); continue; }
    for (const e of hits) {
      const clipX = e.scrollWidth > e.clientWidth + 1, clipY = e.scrollHeight > e.clientHeight + 1;
      if (clipX || clipY) out.push(`${str}: ${e.className} clipped (${e.scrollWidth}/${e.clientWidth} x ${e.scrollHeight}/${e.clientHeight})`);
      if ([...e.querySelectorAll(".dash-nw")].some((n) => /[A-Za-z]{3,}/.test(n.textContent.replace(/\b(left|ago|of|days?|min)\b/g, "")))) out.push(`${str}: free text kept on one line`);
      const tile = e.closest(".dash-line-stage, .dash-line-m"); const r = e.getBoundingClientRect(), t = tile.getBoundingClientRect();
      if (r.right > t.right + 1 || r.left < t.left - 1) out.push(`${str}: runs outside its tile`);
    }
  }
  return out;
}, strings);

for (const w of [1280, 1366, 1440, 390]) {
  await p.setViewportSize({ width: w, height: w === 390 ? 844 : 900 }); await p.waitForTimeout(500);
  const bad = await fit([REASON_A, REASON_B, REASON_R, ...Object.values(HEADS)]);
  ok(`${w}: hold reasons (25+ letters) and long head names show in full — wrapped, not cut`, bad.length === 0, bad.join(" | "));
  const names = await p.locator("[data-production-line] .dash-line-label").evaluateAll((els) => els.map((e) => e.scrollWidth <= e.clientWidth + 1));
  ok(`${w}: no department name is cut`, names.length === 6 && names.every(Boolean));
  const late = await p.locator('[data-production-line] [data-stage="Assembly"] .dash-line-flag .dash-nw').evaluateAll((els) => els.map((e) => [e.textContent, e.getClientRects().length]));
  ok(`${w}: a time ("Late by 3 days 4 h") never breaks inside`, late.length >= 1 && late.every(([t, n]) => /^\d/.test(t) && n === 1), JSON.stringify(late));
  ok(`${w}: no page sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
}
await p.setViewportSize({ width: 1440, height: 900 }); await p.waitForTimeout(400);
ok("stage label text unchanged: 'Mechanical · Mohammed Abdul Rasheed Qureshi'", (await p.locator('[data-stage="Mechanical"] .dash-line-label').innerText()).trim() === `Mechanical · ${HEADS.Mechanical}`);
ok("stage words unchanged: 'On hold – <reason>'", new RegExp(`On hold – ${REASON_A}`).test(await p.locator('[data-stage="Mechanical"]').innerText()));
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
