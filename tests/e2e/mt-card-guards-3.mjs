// tests/e2e/mt-card-guards-3.mjs — "NEVER AGAIN" guards, Machine Tracker cards batch 3 (LOCAL TEST DATA ONLY).
// Owner approval 2026-12-17 14:04 IST: "हाँ, तो आपने ABC तीनों काम कर लो जो आपने बताया वो सब". Each check failed on the old code:
//  1. "Called": the red count badge covered the word (390: badge inside the 52 px button; 1366: 2-3 px over "Called") and the
//     phone icon was squashed to 0 px. Now: badge rect never meets the label text rect; icon >= 14 px; badge not covered.
//  2. Pull back on the card next to "Awaiting accept · <Dept>" (admin / super admin only; same dialog; same hold gate).
//  3. Phone admin card too tall (468-728 px). Now: the six seeded cards together <= 2622 px (old 3496, -25 %), the tallest
//     <= 546 px (old 728, -25 %); every card button visible and >= 44 px tall on a phone.
//  4. One name + one style for the checklist action: "Fill checklist (N left)" in green for every role (admin had a blue
//     "During-Work Checks").
//  5. The stepper "N pending" chip: >= 40 px tap area on a laptop, >= 44 px on a phone; its 28 px look unchanged.
//  6. Delete never alone on its row (390 / 768 / 1366 / 1920).
//  7. Zero overlaps between any two buttons on any card or in the page header (390 / 768 / 1366 / 1920).
//  A. An overdue "Accept into X" says "releases hold" on the button itself (phones have no tooltips).
//  B. "Mark jobs done · N" never shows the ✅ (done) icon while N > 0.
// Runs as admin (Super Admin) and staff (Mechanical).
import { launch, login, makeOk, settle } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const gotoMachineTracker = async (p) => { await p.evaluate(() => { const b = [...document.querySelectorAll("button, a")].find((x) => /^Machine Tracker/.test((x.textContent || "").trim())); if (b) b.click(); }); await settle(p, 1500); };

// The seed of tests/e2e/mt-card-guards.mjs (machines 1-6, unchanged, so the phone heights compare with the audit),
// plus 7: waiting for accept AND on hold (Pull back disabled), 8: waiting for accept, overdue (Accept releases hold).
const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({
    "HKM-15": { label: "HAND MADE ROTI MAKER", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] },
    "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] },
  }));
  const m = (id, key, label, sn, dept, extra = {}) => ({ id, bomKey: key, bomLabel: label, serialNo: sn, stage: dept, status: "active", currentDepartment: dept, departmentEnteredAt: h(3), createdDate: "10 Dec 2026", history: [], ...extra });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, "HKM-15", "HAND MADE ROTI MAKER", "HKM15-2612-001", "Mechanical", { departmentEnteredAt: h(240), deptDurations: { Mechanical: { minutes: 1440 } } }),
    m(2, "M-10", "Kneading Machine 10kg", "SN-202", "Mechanical", { holdActive: true, holdReason: "Waiting for motor", holdBy: "u_mech", holdAt: h(1) }),
    m(3, "M-10", "Kneading Machine 10kg", "SN-203", "Electrical", { pendingHandoverId: 31 }),
    m(4, "HKM-15", "HAND MADE ROTI MAKER", "HKM15-2612-004", "Trial"),
    m(5, "HKM-15", "HAND MADE ROTI MAKER", "HKM15-2612-005", "Mechanical", { departmentEnteredAt: h(30), deptDurations: { Mechanical: { minutes: 1440 } } }),
    m(6, "M-10", "Kneading Machine 10kg", "SN-206", "Electrical"),
    m(7, "M-10", "Kneading Machine 10kg", "SN-207", "Electrical", { pendingHandoverId: 32, holdActive: true, holdReason: "Waiting for cable", holdBy: "super_admin_001", holdAt: h(0.2) }),
    m(8, "HKM-15", "HAND MADE ROTI MAKER", "HKM15-2612-008", "Electrical", { pendingHandoverId: 33 }),
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 31, machineId: 3, bomKey: "M-10", serialNo: "SN-203", fromDepartment: "Electrical", toDepartment: "Mechanical", status: "pending", sentAt: h(0.5), acceptTimeoutMinutes: 120 },
    { id: 32, machineId: 7, bomKey: "M-10", serialNo: "SN-207", fromDepartment: "Electrical", toDepartment: "Mechanical", status: "pending", sentAt: h(0.5), acceptTimeoutMinutes: 120 },
    { id: 33, machineId: 8, bomKey: "HKM-15", serialNo: "HKM15-2612-008", fromDepartment: "Electrical", toDepartment: "Mechanical", status: "pending", sentAt: h(6), acceptTimeoutMinutes: 120 },
  ]));
  const j = (id, machineId, o) => ({ id, machineId, assignedDepartment: "Mechanical", raisedInDepartment: "Mechanical", kind: "owed", status: "open", raisedAt: h(3), receivedQty: 0, receipts: [], ...o });
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    j(1, 1, { description: "Part not issued at BOM Outward: Gearbox", itemCode: "GBX", itemName: "Gearbox", qty: 2, assignedDepartment: "Stores", raisedInDepartment: "Stores", source: "not_issued" }),
    j(2, 1, { description: "Belt guard rattles", kind: "fault", raisedInDepartment: "Trial" }),
    j(3, 2, { description: "Fit the side cover" }),
  ]));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "GBX", name: "Gearbox", unit: "Nos", stock: 0, min: 1, status: "critical", trend: [0, 0, 0, 0, 0], history: [], isCritical: false }] }));
  localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]");
  localStorage.setItem("erp_checklist_templates", JSON.stringify([{ id: 901, name: "Mechanical checks", department: "Mechanical", stage: "during_work", bomKey: null, active: true, version: 1,
    items: [{ id: "a", text: "Belt tension" }, { id: "b", text: "Bolts tight" }] }]));
};

// In the page: every visible button (and the Called badge) inside one root, as rects; pairs that overlap by more than 1 px.
const overlapProbe = (root) => {
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 1 && r.height > 1 && cs.visibility !== "hidden" && cs.display !== "none"; };
  const els = [...root.querySelectorAll("button, a[href], [data-called-badge]")].filter(vis);
  const name = (e) => (e.getAttribute("aria-label") || e.innerText || e.getAttribute("data-called-badge") || e.tagName).trim().replace(/\s+/g, " ").slice(0, 28);
  const bad = [];
  for (let i = 0; i < els.length; i++) for (let k = i + 1; k < els.length; k++) {
    const a = els[i], c = els[k];
    if (a.contains(c) || c.contains(a)) continue;
    const ra = a.getBoundingClientRect(), rc = c.getBoundingClientRect();
    const x = Math.min(ra.right, rc.right) - Math.max(ra.left, rc.left), y = Math.min(ra.bottom, rc.bottom) - Math.max(ra.top, rc.top);
    if (x > 1 && y > 1) bad.push(`${name(a)} × ${name(c)}`);
  }
  return bad;
};

const OLD_PHONE_SUM = 3496, OLD_PHONE_MAX = 728;   // audit 2026-12-17 (main c20b672), machines 1-6 of this seed, 390 px, admin

for (const [W, H] of [[390, 844], [768, 1024], [1366, 900], [1920, 1080]]) {
  for (const [user, pass] of [["admin", "admin123"], ["mech", "mech123"]]) {
    const tag = `[${W} ${user}] `;
    const { b, p, errs } = await launch(seed, { width: 1200, height: 1000 });
    await login(p, user, pass); await gotoMachineTracker(p);
    await p.setViewportSize({ width: W, height: H }); await settle(p, 900);
    const sel = user === "admin" ? ".mt-list-card" : "[data-staff-dashboard] .wu-card";
    await p.locator(sel).first().waitFor({ timeout: 15000 }).catch(() => {});
    const nCards = await p.locator(sel).count();
    ok(tag + "cards render", nCards >= 1, `cards=${nCards}`);

    // 7. zero overlaps — page header, then every card (scrolled into view: content-visibility skips off-screen layout)
    await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(150);
    const hdrBad = await p.locator(".mt-premium > .page-header, .page-header").first().evaluate((el, src) => eval(`(${src})`)(el), overlapProbe.toString()).catch((e) => [`probe failed: ${e.message}`]);
    ok(tag + "page header: no two buttons overlap", hdrBad.length === 0, hdrBad.slice(0, 3).join(" | "));
    const cards = [];
    for (let i = 0; i < nCards; i++) {
      const c = p.locator(sel).nth(i);
      await c.scrollIntoViewIfNeeded().catch(() => {}); await p.waitForTimeout(110);
      cards.push(await c.evaluate(async (card, src) => {
        // 2027-01-02 (owner 14:42, department phone compact card): secondary actions sit behind the card's "More" row —
        // open it first, so "no card button is hidden" still proves every action is there (one extra tap) and the
        // overlap / inside-card / 44 px checks run on the opened card too
        const more = card.querySelector(".dpx-more");
        if (more && more.getAttribute("aria-expanded") === "false" && more.getBoundingClientRect().height > 0) { more.click(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }
        const probe = eval(`(${src})`);
        const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 1 && r.height > 1 && cs.visibility !== "hidden" && cs.display !== "none"; };
        const all = [...card.querySelectorAll("button")];
        const shown = all.filter(vis);
        const cr = card.getBoundingClientRect();
        const del = card.querySelector("[data-card-delete]");
        const acts = [...card.querySelectorAll(".mt-card-actions button")].filter(vis);
        const t = del ? del.getBoundingClientRect() : null;
        return {
          mid: card.getAttribute("data-mt-mid"), h: Math.round(cr.height), overlaps: probe(card),
          short: shown.filter((e) => e.getBoundingClientRect().height < 44 && !e.closest(".mt-card-stages") && !e.hasAttribute("data-photo-3d") && !/3D/.test(e.innerText || "")).map((e) => `${(e.innerText || "").trim().slice(0, 20)}:${Math.round(e.getBoundingClientRect().height)}`),
          outside: shown.filter((e) => { const r = e.getBoundingClientRect(); return r.left < cr.left - 1 || r.right > cr.right + 1 || r.top < cr.top - 1 || r.bottom > cr.bottom + 1; }).map((e) => (e.innerText || "").trim().slice(0, 20)),
          // a job row of the closed department-phone "Pending jobs" drawer (2027-01-02, owner 14:42) opens from the left menu
          // (tests/e2e/dept-phone-simple.mjs checks its buttons there)
          hidden: card.closest('[data-dpx-jobs=""]') ? 0 : all.filter((e) => !vis(e) && !e.closest("[hidden], .sr-only")).length,
          hasDel: !!del,
          delShares: !!del && acts.some((x) => x !== del && Math.abs(x.getBoundingClientRect().top - t.top) < t.height / 2),
          duringOld: [...card.querySelectorAll("button")].some((e) => /During-Work Checks/.test(e.innerText || "")),
        };
      }, overlapProbe.toString()));
    }
    const ov = cards.flatMap((c) => c.overlaps.map((x) => `#${c.mid} ${x}`));
    ok(tag + "no two buttons overlap on any card", ov.length === 0, ov.slice(0, 4).join(" | "));
    ok(tag + "every card button sits inside its card", cards.every((c) => c.outside.length === 0), JSON.stringify(cards.filter((c) => c.outside.length).map((c) => [c.mid, c.outside])));
    ok(tag + "no card button is hidden", cards.every((c) => c.hidden === 0), JSON.stringify(cards.map((c) => [c.mid, c.hidden])));
    ok(tag + "no sideways scroll", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    // 4. one name: no "During-Work Checks" button on any card, for any role
    ok(tag + "no card button reads 'During-Work Checks' (one name: Fill checklist)", cards.every((c) => !c.duringOld));
    // B. Mark jobs done · N never carries the ✅ icon while N > 0
    const tickOnOpen = await p.evaluate(() => [...document.querySelectorAll("[data-card-jobs], [data-staff-jobs]")].filter((e) => /Mark jobs done · [1-9]/.test(e.innerText || "") && (e.querySelector("svg.lucide-circle-check-big, svg.lucide-check-circle-2, svg.lucide-circle-check") || (e.innerText || "").includes("✅"))).length);
    ok(tag + "Mark jobs done · N shows no ✅ (done) icon while jobs are open", tickOnOpen === 0, `found ${tickOnOpen}`);

    if (user === "admin") {
      const card = (id) => p.locator(`.mt-list-card[data-mt-mid="${id}"]`);
      const show = async (id) => { await card(id).scrollIntoViewIfNeeded().catch(() => {}); await p.waitForTimeout(150); };
      // 1. Called: badge clear of the word, icon visible, badge not covered
      await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(150);
      const called = await p.evaluate(() => {
        const btn = document.querySelector("[data-mt-called-btn]"); if (!btn) return null;
        const lab = [...btn.querySelectorAll("span")].find((x) => x.textContent.trim() === "Called");
        const badge = btn.querySelector("[data-called-badge]") || btn.querySelector("span.absolute"); const svg = btn.querySelector("svg");
        if (!lab || !badge || !svg) return { missing: { lab: !!lab, badge: !!badge, svg: !!svg } };
        const rg = document.createRange(); rg.selectNodeContents(lab); const l = rg.getBoundingClientRect();
        const g = badge.getBoundingClientRect(); const s = svg.getBoundingClientRect();
        const meet = Math.min(l.right, g.right) > Math.max(l.left, g.left) && Math.min(l.bottom, g.bottom) > Math.max(l.top, g.top);
        const top = document.elementFromPoint(g.left + g.width / 2, g.top + g.height / 2);
        return { meet, holds: btn.scrollWidth <= btn.clientWidth + 1, gapX: Math.round(g.left - l.right), svgW: Math.round(s.width), svgH: Math.round(s.height), badgeOnTop: !!top && (top === badge || badge.contains(top)), inView: g.left >= 0 && g.right <= innerWidth && g.top >= 0 };
      });
      ok(tag + "Called: count badge never covers the word 'Called'", !!called && !called.missing && !called.meet, JSON.stringify(called));
      ok(tag + "Called: phone icon stays visible (>= 14 px)", !!called && called.svgW >= 14 && called.svgH >= 14, JSON.stringify(called));
      ok(tag + "Called: badge stays inside the button sideways (no spill)", !!called && called.holds, JSON.stringify(called));
      ok(tag + "Called: badge is on top and on screen", !!called && called.badgeOnTop && called.inView, JSON.stringify(called));

      // 2. Pull back on the card (awaiting accept), same hold gate as the list button
      await show(3);
      const pb = card(3).locator("[data-card-pullback]");
      ok(tag + "Pull back is on the awaiting-accept card", (await pb.count()) === 1 && await pb.isVisible() && /↩ Pull back/.test(await pb.innerText()));
      const sameRow = await card(3).evaluate((c) => { const a = c.querySelector(".mt-await-pill"), b = c.querySelector("[data-card-pullback]"); if (!a || !b) return false; const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return Math.abs((ra.top + ra.bottom) / 2 - (rb.top + rb.bottom) / 2) < 8 && a.parentElement === b.parentElement; });
      ok(tag + "Pull back sits right next to 'Awaiting accept · Mechanical'", sameRow);
      await show(7);
      const pbHeld = card(7).locator("[data-card-pullback]");
      ok(tag + "held machine: card Pull back disabled with the hold message", (await pbHeld.count()) === 1 && await pbHeld.isDisabled() && (await pbHeld.getAttribute("data-hold-blocked")) === "pullback" && /hold/i.test((await pbHeld.getAttribute("title")) || ""));
      ok(tag + "machines not awaiting accept have no card Pull back", (await card(1).locator("[data-card-pullback]").count()) === 0 && (await card(6).locator("[data-card-pullback]").count()) === 0);
      await show(3);
      if (await pb.count()) { await pb.click({ timeout: 5000 }).catch(() => {}); await p.waitForTimeout(400); }
      const dlg = p.locator('[aria-label="Pull back"]');
      ok(tag + "card Pull back opens the existing Pull back dialog", await dlg.isVisible().catch(() => false) && /Pull back from Mechanical/.test(await dlg.innerText().catch(() => "")));
      const confirmHit = await p.evaluate(() => { const b = [...document.querySelectorAll('[aria-label="Pull back"] button')].find((x) => /Pull back machine/.test(x.innerText)); if (!b) return false;
        const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.bottom <= innerHeight && (e === b || b.contains(e)); });
      ok(tag + "Pull back dialog: the confirm button is on screen and tappable", confirmHit);
      if (W === 1366 && await dlg.isVisible().catch(() => false)) {
        await dlg.locator("textarea").fill("Sent to the wrong department");
        await dlg.getByRole("button", { name: /Pull back machine/ }).click(); await settle(p, 900);
        const after = await p.evaluate(() => { const hs = JSON.parse(localStorage.getItem("erp_handovers") || "[]"); const ms = JSON.parse(localStorage.getItem("erp_machines") || "[]"); return { status: (hs.find((x) => x.id === 31) || {}).status, pend: (ms.find((x) => x.id === 3) || {}).pendingHandoverId ?? null, dept: (ms.find((x) => x.id === 3) || {}).currentDepartment }; });
        ok(tag + "confirming returns the machine: hand-over cancelled, machine stays in Electrical", after.status === "cancelled" && !after.pend && after.dept === "Electrical", JSON.stringify(after));
        await show(3);
        ok(tag + "after pull back the card shows no Awaiting accept and no Pull back", (await card(3).locator("[data-card-pullback]").count()) === 0 && (await card(3).locator(".mt-await-pill").count()) === 0);
      } else {
        await p.keyboard.press("Escape"); await p.waitForTimeout(300);
        if (await dlg.isVisible().catch(() => false)) await dlg.getByRole("button", { name: /^Cancel$/ }).click().catch(() => {});
      }

      // 4. the checklist action: one name, one green
      await show(1);
      const ck = card(1).locator("[data-card-checklist]");
      ok(tag + "admin card: 'Fill checklist (2 left)'", (await ck.innerText().catch(() => "")).trim() === "Fill checklist (2 left)");
      const ckBg = await ck.evaluate((e) => getComputedStyle(e).backgroundColor).catch(() => "");
      ok(tag + "admin checklist button is green (#12804A), not blue", /rgb\(18, 128, 74\)/.test(ckBg), ckBg);

      // A. overdue Accept says it releases the hold; a normal Accept does not
      await show(8);
      ok(tag + "overdue Accept shows '· releases hold' on the button", await card(8).locator("[data-card-accept] [data-accept-releases-hold]").isVisible().catch(() => false) && /^Accept into Mechanical/.test((await card(8).locator("[data-card-accept]").innerText().catch(() => "")).trim()));
      await show(3);
      if (W !== 1366) ok(tag + "on-time Accept has no hold note", (await card(3).locator("[data-accept-releases-hold]").count()) === 0 && (await card(3).locator("[data-card-accept]").innerText().catch(() => "")).trim() === "Accept into Mechanical");

      // 5. stepper chip: same 28 px look, bigger tap area
      await show(1);
      await p.evaluate(() => { const el = document.querySelector('.mt-list-card[data-mt-mid="1"] [data-stage-jobs]'); if (el) el.scrollIntoView({ block: "center" }); }); await p.waitForTimeout(150);
      const chip = await p.evaluate((half) => { const el = document.querySelector('.mt-list-card[data-mt-mid="1"] [data-stage-jobs]'); if (!el) return null;
        const r = el.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const at = (y) => { const e = document.elementFromPoint(cx, y); return !!e && (e === el || el.contains(e)); };
        return { h: Math.round(r.height), hit: at(cy - half) && at(cy + half) }; }, W < 768 ? 21.5 : 19.5);
      ok(tag + `stepper 'N pending' chip: tap area >= ${W < 768 ? 44 : 40} px`, !!chip && chip.hit, JSON.stringify(chip));
      ok(tag + "stepper chip keeps its 28 px look", !!chip && chip.h >= 26 && chip.h <= 30, JSON.stringify(chip));

      // 6. Delete never alone on its row
      const dels = cards.filter((c) => c.hasDel);
      ok(tag + "Delete shares its row with another button on every card", dels.length >= 1 && dels.every((c) => c.delShares), JSON.stringify(dels.map((c) => [c.mid, c.delShares])));

      // 3. phone: compact card
      if (W === 390) {
        const six = cards.filter((c) => ["1", "2", "3", "4", "5", "6"].includes(c.mid));
        const sum = six.reduce((a, c) => a + c.h, 0), max = Math.max(...six.map((c) => c.h));
        ok(tag + `phone cards >= 25 % shorter: ${sum} px <= ${Math.floor(OLD_PHONE_SUM * 0.75)} (old ${OLD_PHONE_SUM})`, six.length === 6 && sum <= OLD_PHONE_SUM * 0.75, JSON.stringify(six.map((c) => [c.mid, c.h])));
        ok(tag + `tallest phone card >= 25 % shorter: ${max} px <= ${Math.floor(OLD_PHONE_MAX * 0.75)} (old ${OLD_PHONE_MAX})`, max <= OLD_PHONE_MAX * 0.75);
        ok(tag + "every card button is >= 44 px tall on a phone", cards.every((c) => c.short.length === 0), JSON.stringify(cards.filter((c) => c.short.length).map((c) => [c.mid, c.short])));
        // the record buttons share ONE row (four per row)
        const recRow = await card(1).evaluate((c) => { const r = [...c.querySelectorAll('.mt-card-actions > [data-card-customer-report], .mt-card-actions > .rcs-card-btn, .mt-card-actions > [data-card-history], .mt-card-actions > [data-card-delete]')]; const tops = new Set(r.map((e) => Math.round(e.getBoundingClientRect().top))); return { n: r.length, rows: tops.size }; });
        ok(tag + "Customer report · Edit serials · History · Delete in one compact row", recRow.n === 4 && recRow.rows === 1, JSON.stringify(recRow));
      }
    } else {
      // staff: never a Pull back on the card, the same checklist name and colour
      ok(tag + "staff: no card Pull back", (await p.locator("[data-card-pullback]").count()) === 0);
      const names = await p.locator("[data-staff-during]").allInnerTexts();
      ok(tag + "staff: every checklist button reads 'Fill checklist (N left)' / 'Fill checklist'", names.length >= 2 && names.every((t) => /^Fill checklist( \(\d+ left\))?$/.test(t.trim())), JSON.stringify(names));
      await p.mouse.move(1, 1); await p.waitForTimeout(250);   // 2027-01-01: the rack view moved the layout; read the resting colour, not a hover
      const bgs = await p.locator("[data-staff-during]").evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor));
      ok(tag + "staff: checklist buttons are the same green (#12804A)", bgs.length >= 2 && bgs.every((c) => /rgb\(18, 128, 74\)/.test(c)), JSON.stringify(bgs));
    }
    ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
}
await done({ close: async () => {} });
