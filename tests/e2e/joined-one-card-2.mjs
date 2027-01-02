// tests/e2e/joined-one-card-2.mjs — a joined set is ONE card with the photos SIDE BY SIDE (LOCAL TEST DATA ONLY).
// Owner 2027-01-02 10:57 IST: "एक मर्ज होके एक मशीन बन गई है तो ठीक है, तो उसके फोटो होंगे, उसके बाजू बाजू में ऐसे रख देना। देखिए
// उसकी डिटेल एक ही कार्ड से मिल जानी चाहिए, 2 और 3 अलग अलग कार्ड स्क्रॉल करने पड़ रहे हैं". Display only. Builds on joined-one-card.mjs.
//   1. Trial login, In your department: the joined pair is ONE card; both photos side by side at the top (same row, 3D photo
//      buttons, time ring); member photos rest; every member button stays (Report Issue, Put on hold, Jobs) + ONE Finish → Ready;
//      the single Trial machine stays its own card with its own photo.
//   2. Admin board, Ready: ONE card, both photos side by side, each member keeps Dispatch / Customer report / History / Edit
//      serials; no 3D button on board cards; the single Ready machine stays separate.
//   3. Ready login, Ready machines: ONE card, photos side by side, each member keeps its own row; single stays separate.
//   4. Laptop 1366: the members stand side by side inside the card (Trial login + admin Ready).
//   5. (owner 2027-01-02 14:35) phone: ONE row per member (photo, model + S/N, chip), all closed; a tap opens ONE member.
//   Every case: taps >= 44 px on the photo buttons, header text >= 12 px, no horizontal scroll, no layout shift after
//   images load (card height stable), no page errors. 360 / 390 / 1366.
// Run: E2E_BASE=http://localhost:5183/ node tests/e2e/joined-one-card-2.mjs   (dist built with VITE_USE_SUPABASE=false)
import { launch, login, settle, makeOk } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s))); const h = (n) => new Date(Date.now() - n * 3600e3).toISOString(); localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_tst", username: "tstaff", password: pw("tstaff123"), fullName: "Trial staff", role: "dept_staff", status: "active", departments: ["Trial"] },
    { id: "u_ready", username: "ready", password: pw("ready123"), fullName: "Vijay (Ready)", role: "Production", status: "active", departments: ["Ready"] }]));
  localStorage.removeItem("erp_roles");
  const dur = { Assembly: { minutes: 480 }, Mechanical: { minutes: 480 }, Electrical: { minutes: 480 }, Trial: { minutes: 240 } };
  const svg = (c) => "data:image/svg+xml;utf8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="${c}"/></svg>`);
  const bom = (label, c) => ({ label, rackCapacity: 0, deptDurations: dur, items: [], photoUrl: svg(c) });
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": bom("KHAKHRA MAKING", "#4f46e5"), "R-10": bom("KHAKHRA ROASTING", "#0f766e"), "X-1": bom("DOUGH BALL CUTTER", "#b45309") }));
  const m = (id, bomKey, label, sn, dept, o = {}) => ({ id, bomKey, bomLabel: label, serialNo: sn, stage: dept, status: "active", currentDepartment: dept, departmentEnteredAt: h(2), createdDate: "15 Dec 2026", history: [], deptDurations: dur, ...o });
  const rd = { status: "completed", completedDate: "2026-12-30" };
  localStorage.setItem("erp_machines", JSON.stringify([
    m(41, "M-10", "KHAKHRA MAKING", "SZKM-R1", "Ready", { trialGroupId: "g5", ...rd }),
    m(42, "R-10", "KHAKHRA ROASTING", "SZKR-R1", "Ready", { trialGroupId: "g5", ...rd }),
    m(43, "X-1", "DOUGH BALL CUTTER", "SZX-R1", "Ready", rd),
    m(51, "M-10", "KHAKHRA MAKING", "SZKM-T1", "Trial", { trialGroupId: "g7" }),
    m(52, "R-10", "KHAKHRA ROASTING", "SZKR-T1", "Trial", { trialGroupId: "g7" }),
    m(53, "X-1", "DOUGH BALL CUTTER", "SZX-T1", "Trial"),
  ]));
  for (const k of ["erp_handovers", "erp_pending_handover_items", "erp_pending", "erp_outward", "erp_dept_ratings", "erp_attachments", "erp_audit", "erp_checklist_templates", "erp_checklist_responses"]) localStorage.setItem(k, "[]");
  localStorage.setItem("erp_arrival_alert", "0");
};
const gotoMT = async (p) => {
  const root = p.locator("[data-staff-dashboard], [data-mt-nav]");
  const mt = p.locator("button, a").filter({ hasText: /^Machine Tracker/ });
  await root.or(mt).first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  if (!(await root.count()) && await mt.count()) await mt.first().evaluate((el) => el.click());
  await root.first().waitFor({ state: "attached", timeout: 15000 }).catch(() => {});
  await settle(p, 1800);
};
const smallText = (p, sel) => p.evaluate((sel) => [...document.querySelectorAll(`${sel} *`)].filter((el) => {
  const t = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()); if (!t || !el.getClientRects().length) return false;
  return parseFloat(getComputedStyle(el).fontSize) < 12;
}).map((el) => el.textContent.trim().slice(0, 30)), sel);
const noHScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2);
// photos of the group header: count, all on one row (same top), left to right, each inside the card, visible
const photoRow = (g) => g.locator("[data-mt-group-photo]").evaluateAll((els) => {
  const r = els.map((e) => e.getBoundingClientRect()); const card = els[0] && els[0].closest("[data-mt-group]").getBoundingClientRect();
  return { n: els.length, sameRow: r.every((x) => Math.abs(x.top - r[0].top) < 2), leftToRight: r.every((x, i) => i === 0 || x.left >= r[i - 1].right - 1),
    inside: !!card && r.every((x) => x.left >= card.left - 1 && x.right <= card.right + 1), withImg: els.every((e) => !!e.querySelector("img[data-bom-photo]")) };
});
const visibleIn = (loc, sel) => loc.locator(sel).evaluateAll((els) => els.filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden").length);
// no layout shift: card height the same before and after a wait (images decode, late renders)
const stableHeight = async (p, g) => { const a = (await g.boundingBox())?.height; await p.waitForTimeout(900); const b = (await g.boundingBox())?.height; return { a, b, ok: !!a && Math.abs(a - b) < 1 }; };
// 2027-01-02 (owner 14:35): on a phone a member's full card sits behind its row — open it (no-op on a laptop, all open)
const openMember = async (g, id) => {
  const row = g.locator(`[data-mt-group-row="${id}"]`);
  if (await row.count() && (await row.getAttribute("aria-expanded")) !== "true") { await row.click(); await g.page().waitForTimeout(250); }
};
const panelShown = (g, id) => g.locator(`[data-mt-group-panel="${id}"]`).evaluate((e) => !!e.getClientRects().length);
const membersSideBySide = (g) => g.locator("[data-mt-group-member]").evaluateAll((els) => {
  const r = els.map((e) => e.getBoundingClientRect()); return r.length === 2 && Math.abs(r[0].top - r[1].top) < 2 && r[1].left >= r[0].right - 1;
});

for (const [W, H] of [[360, 780], [390, 844], [1366, 900]]) {
  // 1. Trial login, In your department
  {
    const tag = `${W} Trial login: `;
    const { b, p, errs } = await launch(seed, { width: W, height: H });
    await login(p, "tstaff", "tstaff123"); await gotoMT(p);
    const sec = p.locator("[data-staff-section='In your department']");
    const g = sec.locator('[data-mt-group="g7"]');
    ok(tag + "the joined pair is ONE card", await g.count() === 1 && await g.getAttribute("data-mt-group-size") === "2");
    const cards = await sec.evaluate((s) => { const out = new Set(); for (const id of [51, 52]) for (const el of s.querySelectorAll(`[data-mt-mid="${id}"]`)) out.add(el.closest("[data-mt-group]") || el); return out.size; });
    ok(tag + "both members live inside that one card (1 card, not 2)", cards === 1, String(cards));
    await g.scrollIntoViewIfNeeded().catch(() => {});
    const pr = await photoRow(g);
    ok(tag + "both photos side by side at the top (one row, inside the card)", pr.n === 2 && pr.sameRow && pr.leftToRight && pr.inside && pr.withImg, JSON.stringify(pr));
    ok(tag + "each photo names model and S/N", /M-10[\s\S]*SZKM-T1/.test(await g.locator('[data-mt-group-photo="51"]').innerText()) && /R-10[\s\S]*SZKR-T1/.test(await g.locator('[data-mt-group-photo="52"]').innerText()));
    ok(tag + "top photos are the 3D photo buttons (44 px+) with the time ring", await visibleIn(g.locator(".mjg-photos"), "[data-m3d-open]") === 2
      && (await g.locator(".mjg-photos [data-m3d-open]").evaluateAll((els) => els.every((e) => { const r = e.getBoundingClientRect(); return r.width >= 44 && r.height >= 44; })))
      && await g.locator(".mjg-photos [data-time-ring]").count() === 2);
    ok(tag + "member photos rest (the same photo is at the top)", await visibleIn(g.locator(".mjg-members"), "[data-m3d-open]") === 0);
    if (W < 1024) {
      // 2027-01-02 (owner 14:35): compact — ONE row per member, all closed; a row opens ONE member's full card at a time
      const h0 = (await g.boundingBox())?.height;
      const rows = g.locator("[data-mt-group-row]");
      ok(tag + "compact: one row per member, all closed by default", await rows.count() === 2
        && !(await panelShown(g, 51)) && !(await panelShown(g, 52)) && (await rows.evaluateAll((els) => els.every((e) => e.getAttribute("aria-expanded") === "false"))));
      ok(tag + "compact: each row shows model + S/N and a status chip, 44 px+ tall", /M-10 · S\/N SZKM-T1/.test(await rows.nth(0).innerText()) && /R-10 · S\/N SZKR-T1/.test(await rows.nth(1).innerText())
        && await g.locator("[data-mt-group-row] [data-mt-group-chip]").count() === 2
        && (await rows.evaluateAll((els) => els.every((e) => e.getBoundingClientRect().height >= 44))));
      ok(tag + "compact: no member button shows while closed", await visibleIn(g.locator(".mjg-members"), "[data-staff-issue]") === 0);
      await rows.nth(0).click(); await p.waitForTimeout(250);
      ok(tag + "compact: tapping M-10 opens M-10 only", await panelShown(g, 51) && !(await panelShown(g, 52)) && (await rows.nth(0).getAttribute("aria-expanded")) === "true");
      await rows.nth(1).click(); await p.waitForTimeout(250);
      ok(tag + "compact: tapping R-10 opens R-10 and closes M-10 (one at a time)", !(await panelShown(g, 51)) && await panelShown(g, 52));
      await rows.nth(1).click(); await p.waitForTimeout(250);
      ok(tag + "compact: tapping R-10 again closes it", !(await panelShown(g, 51)) && !(await panelShown(g, 52)));
      if (W === 390) console.log(`INFO 390 Trial joined card height closed: ${Math.round(h0)} px; page scroll height: ${await p.evaluate(() => Math.max(document.documentElement.scrollHeight, ...[...document.querySelectorAll("main, [class*=overflow-y-auto], [class*=overflow-auto]")].map((e) => e.scrollHeight)))} px`);
      ok(tag + "compact: the closed card is short (under 520 px; was 892 px with every member printed)", !!h0 && h0 < 520, String(h0));
    } else {
      ok(tag + "laptop: no member rows, every member open", await g.locator("[data-mt-group-row]").count() === 0 && await panelShown(g, 51) && await panelShown(g, 52));
    }
    for (const id of [51, 52]) {
      const mem = g.locator(`[data-mt-group-member="${id}"]`);
      await openMember(g, id);
      ok(tag + `member ${id} keeps Report Issue, Put on hold and Jobs`, await visibleIn(mem, `[data-staff-issue="${id}"]`) === 1
        && (await mem.getByRole("button", { name: /Put on hold/ }).count()) === 1 && await visibleIn(mem, `[data-staff-jobs-row="${id}"]`) === 1);
    }
    ok(tag + "ONE Finish → Ready for the set", await g.locator("[data-mt-group-finish]").count() === 1 && await g.locator("[data-staff-finish]").count() === 0);
    ok(tag + "the single Trial machine stays its own card with its own photo", await p.locator('[data-mt-group] [data-mt-mid="53"]').count() === 0
      && await visibleIn(sec.locator('[data-mt-mid="53"]'), "[data-m3d-open]") === 1);
    if (W === 1366) ok(tag + "laptop: the members stand side by side inside the card", await membersSideBySide(g));
    const sh = await stableHeight(p, g); ok(tag + "no layout shift (card height stable)", sh.ok, JSON.stringify(sh));
    ok(tag + "header text 12 px or larger", (await smallText(p, "[data-mt-group='g7'] .mjg-head")).length === 0, JSON.stringify(await smallText(p, "[data-mt-group='g7'] .mjg-head")));
    ok(tag + "no horizontal scroll", await noHScroll(p));
    ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
  // 2. admin board, Ready
  {
    const tag = `${W} admin Ready: `;
    const { b, p, errs } = await launch(seed, { width: W, height: H });
    await login(p, "admin", "admin123"); await gotoMT(p);
    const r = p.locator("[data-mt-nav] button, [data-mt-nav] a").filter({ hasText: /Ready/ });
    if (await r.count()) { await r.first().click().catch(() => {}); await settle(p, 1500); }
    const g = p.locator('[data-mt-group="g5"]');
    ok(tag + "the joined set is ONE card", await g.count() === 1 && await g.getAttribute("data-mt-group-size") === "2");
    await g.scrollIntoViewIfNeeded().catch(() => {});
    const pr = await photoRow(g);
    ok(tag + "both photos side by side at the top", pr.n === 2 && pr.sameRow && pr.leftToRight && pr.inside && pr.withImg, JSON.stringify(pr));
    ok(tag + "member photos rest", await visibleIn(g.locator(".mjg-panel"), "[data-bom-photo]") === 0);
    ok(tag + "no 3D button on board cards (owner rule)", await g.locator("[data-m3d-open]").count() === 0);
    for (const id of [41, 42]) {
      const mem = g.locator(`[data-mt-group-member="${id}"]`);
      await openMember(g, id);
      const btns = (await mem.locator("button").evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()))).join(" | ");
      ok(tag + `member ${id} keeps Dispatch, Customer report, History, Edit serials`, /Dispatch/.test(btns) && await mem.locator("[data-card-customer-report]").count() === 1
        && await mem.locator("[data-card-history]").count() === 1 && await mem.locator("[data-machine-serials-btn]").count() === 1, btns.slice(0, 200));
    }
    ok(tag + "the single Ready machine stays its own card", await p.locator('[data-mt-group] [data-mt-mid="43"]').count() === 0 && await p.locator('[data-mt-mid="43"]').count() >= 1);
    if (W === 1366) ok(tag + "laptop: the members stand side by side inside the card", await membersSideBySide(g));
    const sh = await stableHeight(p, g); ok(tag + "no layout shift (card height stable)", sh.ok, JSON.stringify(sh));
    ok(tag + "header text 12 px or larger", (await smallText(p, '[data-mt-group="g5"] .mjg-head')).length === 0);
    ok(tag + "no horizontal scroll", await noHScroll(p));
    ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
  // 3. Ready login, Ready machines
  {
    const tag = `${W} Ready login: `;
    const { b, p, errs } = await launch(seed, { width: W, height: H });
    await login(p, "ready", "ready123"); await gotoMT(p);
    const list = p.locator("[data-staff-ready-list]");
    const g = list.locator('[data-mt-group="g5"]');
    ok(tag + "the joined set is ONE card in Ready machines", await g.count() === 1 && await g.getAttribute("data-mt-group-size") === "2");
    await g.scrollIntoViewIfNeeded().catch(() => {});
    const pr = await photoRow(g);
    ok(tag + "both photos side by side at the top", pr.n === 2 && pr.sameRow && pr.leftToRight && pr.inside && pr.withImg, JSON.stringify(pr));
    ok(tag + "each member keeps its own row", await g.locator('[data-staff-ready-row="41"]').count() === 1 && await g.locator('[data-staff-ready-row="42"]').count() === 1);
    if (W < 1024) {
      await openMember(g, 42);
      ok(tag + "compact: tapping R-10 shows its Ready row", await visibleIn(g, '[data-staff-ready-row="42"]') === 1 && !(await panelShown(g, 41)));
    }
    ok(tag + "no Finish → Ready on a Ready card", await g.locator("[data-mt-group-finish]").count() === 0);
    ok(tag + "the single Ready machine stays its own card", await list.locator('[data-staff-ready-row="43"]').count() === 1 && await p.locator('[data-mt-group] [data-staff-ready-row="43"]').count() === 0);
    const sh = await stableHeight(p, g); ok(tag + "no layout shift (card height stable)", sh.ok, JSON.stringify(sh));
    ok(tag + "no horizontal scroll", await noHScroll(p));
    ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
}
await done({ close: async () => {} });
