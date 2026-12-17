// tests/e2e/mt-card-guards.mjs — "NEVER AGAIN" guards for the Machine Tracker cards (LOCAL TEST DATA ONLY).
// Owner 2026-12-17 11:15 IST: "TO JITNI GALTI DIKH RAHI HE VO SAB THIK KAR DO JLDI OR KABHI BHI ESI GALTI DOBARA NA HO
// VESA KAM KARO THIK HE NA" (Live screenshot, 1920 wide, admin, "HAND MADE ROTI MAKER" card). Each check failed on the old code:
//  1. No text inside any Active Builds / staff card is clipped: an element that clips (overflow hidden / clip, or text-overflow
//     ellipsis) never has more content than room (scrollWidth <= clientWidth + 1), and no text is cut by a clipping parent box.
//     (Old: the 44 px code tile cut "HKM-15" to "ıKM-15" once the 11 px laptop floor applied.)
//  2. Delete is never alone on its own row at 1366 and 1920: its top equals another action button's top. (Old: it wrapped.)
//  3. The late chip reads plain English: contains "Target" and "late", never " / ". (Old: "2 days 23 h / 1 day · Late by …".)
// Also (owner 10:56, items 1 + 4): one name per action and one Jobs row per card.
// Runs at 390, 1366 and 1920 as admin (Super Admin) and staff (Mechanical).
import { launch, login, makeOk, settle } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const gotoMachineTracker = async (p) => { await p.evaluate(() => { const b = [...document.querySelectorAll("button, a")].find((x) => /^Machine Tracker/.test((x.textContent || "").trim())); if (b) b.click(); }); await settle(p, 1500); };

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
    // late: 10 days in Mechanical against a 1-day target
    m(1, "HKM-15", "HAND MADE ROTI MAKER", "HKM15-2612-001", "Mechanical", { departmentEnteredAt: h(240), deptDurations: { Mechanical: { minutes: 1440 } } }),
    m(2, "M-10", "Kneading Machine 10kg", "SN-202", "Mechanical", { holdActive: true, holdReason: "Waiting for motor", holdBy: "u_mech", holdAt: h(1) }),
    m(3, "M-10", "Kneading Machine 10kg", "SN-203", "Electrical", { pendingHandoverId: 31 }),
    m(4, "HKM-15", "HAND MADE ROTI MAKER", "HKM15-2612-004", "Trial"),
    // no jobs, every action on one row (the Live 1920 card where Delete wrapped onto a row of its own)
    m(5, "HKM-15", "HAND MADE ROTI MAKER", "HKM15-2612-005", "Mechanical", { departmentEnteredAt: h(30), deptDurations: { Mechanical: { minutes: 1440 } } }),
    m(6, "M-10", "Kneading Machine 10kg", "SN-206", "Electrical"),
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 31, machineId: 3, bomKey: "M-10", serialNo: "SN-203", fromDepartment: "Electrical", toDepartment: "Mechanical", status: "pending", sentAt: h(0.5), acceptTimeoutMinutes: 120 },
  ]));
  const j = (id, machineId, o) => ({ id, machineId, assignedDepartment: "Mechanical", raisedInDepartment: "Mechanical", kind: "owed", status: "open", raisedAt: h(3), receivedQty: 0, receipts: [], ...o });
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    j(1, 1, { description: "Part not issued at BOM Outward: Gearbox", itemCode: "GBX", itemName: "Gearbox", qty: 2, assignedDepartment: "Stores", raisedInDepartment: "Stores", source: "not_issued" }),
    j(2, 1, { description: "Belt guard rattles", kind: "fault", raisedInDepartment: "Trial" }),
    j(3, 2, { description: "Fit the side cover" }),
  ]));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "GBX", name: "Gearbox", unit: "Nos", stock: 0, min: 1, status: "critical", trend: [0, 0, 0, 0, 0], history: [], isCritical: false }] }));
  localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]");
  // a During-Work checklist adds one more action to the Mechanical cards (a full row, as on Live)
  localStorage.setItem("erp_checklist_templates", JSON.stringify([{ id: 901, name: "Mechanical checks", department: "Mechanical", stage: "during_work", bomKey: null, active: true, version: 1,
    items: [{ id: "a", text: "Belt tension" }, { id: "b", text: "Bolts tight" }] }]));
};

// Every visible element with its own text inside the cards: clipped? (runs in the page)
// Cards below the fold skip layout (content-visibility: auto, mtMotion.css), so each card is scrolled into view first.
const clipProbe = (card) => {
  const bad = [];
  const clips = (cs) => /hidden|clip/.test(cs.overflowX) || /hidden|clip/.test(cs.overflow) || cs.textOverflow === "ellipsis";
  {
    for (const el of card.querySelectorAll("*")) {
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!own) continue;
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      if (r.width < 2 || r.height < 2 || cs.visibility === "hidden" || cs.display === "none" || el.closest("[aria-hidden='true'], .sr-only")) continue;
      const label = `${(el.textContent || "").trim().slice(0, 40)} <${el.tagName.toLowerCase()} ${el.className && el.className.baseVal == null ? String(el.className).slice(0, 40) : ""}>`;
      // (a) the element clips its own text
      if (clips(cs) && el.scrollWidth > el.clientWidth + 1) { bad.push(`self-clipped: ${label} (${el.scrollWidth} > ${el.clientWidth})`); continue; }
      // (b) a clipping ancestor (up to and including the card) cuts the text box
      const range = document.createRange(); range.selectNodeContents(el); const tr = range.getBoundingClientRect();
      for (let a = el.parentElement; a; a = a.parentElement) {
        const acs = getComputedStyle(a);
        if (clips(acs)) {
          const ar = a.getBoundingClientRect();
          if (tr.left < ar.left - 1 || tr.right > ar.right + 1) { bad.push(`cut by parent: ${label}`); }
          break;
        }
        if (a === card) break;
      }
    }
  }
  return bad;
};

for (const [W, H] of [[390, 844], [1366, 900], [1920, 1080]]) {
  for (const [user, pass] of [["admin", "admin123"], ["mech", "mech123"]]) {
    const tag = `[${W} ${user}] `;
    const { b, p, errs } = await launch(seed, { width: 1200, height: 1000 });
    await login(p, user, pass); await gotoMachineTracker(p);
    await p.setViewportSize({ width: W, height: H }); await settle(p, 900);
    const sel = user === "admin" ? ".mt-list-card" : "[data-staff-dashboard] .wu-card";
    await p.locator(sel).first().waitFor({ timeout: 15000 }).catch(() => {});
    const nCards = await p.locator(sel).count();
    ok(tag + "cards render", nCards >= 1, `cards=${nCards}`);

    // every card drawn (scrolled into view, so content-visibility lays it out), then measured
    const cardInfo = [];
    for (let i = 0; i < nCards; i++) {
      const c = p.locator(sel).nth(i);
      await c.scrollIntoViewIfNeeded().catch(() => {}); await p.waitForTimeout(120);
      cardInfo.push(await c.evaluate((card, probeSrc) => {
        const probe = eval(`(${probeSrc})`);
        const del = card.querySelector("[data-card-delete]");
        const btns = [...card.querySelectorAll(".mt-card-actions button")].filter((x) => x.getClientRects().length);
        const t = del ? Math.round(del.getBoundingClientRect().top) : null;
        return { mid: card.getAttribute("data-mt-mid"), bad: probe(card), hasDel: !!del,
          delShares: !!del && btns.some((x) => x !== del && Math.abs(Math.round(x.getBoundingClientRect().top) - t) <= 2),
          delLast: !del || btns[btns.length - 1] === del, textLen: (card.innerText || "").trim().length };
      }, clipProbe.toString()));
    }
    ok(tag + "every card was drawn and measured", cardInfo.length === nCards && cardInfo.every((c) => c.textLen > 10), JSON.stringify(cardInfo.map((c) => c.textLen)));
    // 1. no clipped text
    const bad = cardInfo.flatMap((c) => c.bad.map((x) => `#${c.mid} ${x}`));
    ok(tag + "no text inside a card is clipped", bad.length === 0, bad.slice(0, 4).join(" | "));
    ok(tag + "no sideways scroll", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

    if (user === "admin") {
      const card = (id) => p.locator(`.mt-list-card[data-mt-mid="${id}"]`);
      const show = async (id) => { await card(id).scrollIntoViewIfNeeded().catch(() => {}); await p.waitForTimeout(150); };
      await show(1);
      // the code tile shows the whole code
      const key = p.locator('.mt-list-card[data-mt-mid="1"] .mt-card-key').first();
      if (await key.count()) ok(tag + "code tile shows HKM-15 in full", await key.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.innerText.trim() === "HKM-15"), await key.innerText().catch(() => ""));
      // 2. Delete never alone on its row (laptop), and last in DOM = visual order
      if (W >= 1366) {
        const rows = cardInfo.filter((c) => c.hasDel);
        ok(tag + "Delete shares its row with another action on every card", rows.length >= 1 && rows.every((r) => r.delShares), JSON.stringify(rows.map((r) => [r.mid, r.delShares])));
        ok(tag + "Delete is the last button in the DOM (= what you see)", cardInfo.every((c) => c.delLast));
      }
      // 3. the late chip reads plain English
      const chip = p.locator('.mt-list-card[data-mt-mid="1"] .mt-card-timer').first();
      const ct = (await chip.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
      ok(tag + "late chip says Target … late, no ' / '", /Target/.test(ct) && /\blate\b/.test(ct) && !ct.includes(" / ") && /^Took /.test(ct), ct);
      // one name per action (owner 10:56, item 1)
      ok(tag + "Finish → Electrical", /^Finish → Electrical$/.test((await card(1).locator('button[title^="Finish "]').innerText().catch(() => "")).trim()));
      ok(tag + "Put on hold", (await card(1).locator("[data-card-hold]").innerText().catch(() => "")).trim() === "Put on hold");
      await show(2);
      ok(tag + "Release hold", (await card(2).locator("[data-card-release-hold]").innerText().catch(() => "")).trim() === "Release hold");
      ok(tag + "ON HOLD status badge unchanged", /^ON HOLD · Waiting for motor/.test((await card(2).locator("[data-card-hold-badge]").innerText().catch(() => "")).trim()));
      await show(3);
      ok(tag + "Accept into Mechanical", (await card(3).locator("[data-card-accept]").innerText().catch(() => "")).trim() === "Accept into Mechanical");
      // one Jobs row (item 4)
      ok(tag + "one Jobs row per card", await p.evaluate(() => [...document.querySelectorAll(".mt-list-card")].every((c) => c.querySelectorAll("[data-card-jobs-row]").length === 1)));
      await show(1);
      ok(tag + "Jobs row: Mark jobs done · 2 + View pending (2)", /Mark jobs done · 2/.test(await card(1).locator("[data-card-jobs]").innerText().catch(() => "")) && /View pending \(2\)/.test(await card(1).locator("[data-card-pending-view]").innerText().catch(() => "")));
      await show(4);
      ok(tag + "zero state muted but visible: View pending (0)", await card(4).locator("[data-card-pending-view]").isVisible() && /View pending \(0\)/.test(await card(4).locator("[data-card-pending-view]").innerText()));
      if (W === 390) {
        await show(1);
        const chipHit = await p.evaluate(() => { const el = document.querySelector('.mt-list-card[data-mt-mid="1"] [data-stage-jobs]'); if (!el) return null;
          const r = el.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          const at = (y) => { const e = document.elementFromPoint(cx, y); return !!e && (e === el || el.contains(e)); };
          return at(cy - 21) && at(cy + 21); });
        if (chipHit !== null) ok(tag + "stepper 'N pending' chip has a 44 px tap area", chipHit);
      }
    } else {
      ok(tag + "staff: Release hold on the held card", (await p.locator('[data-staff-release-hold="2"]').innerText().catch(() => "")).trim() === "Release hold");
      ok(tag + "staff: Accept into Mechanical", /Accept into Mechanical/.test(await p.locator('[data-staff-accept="31"]').innerText().catch(() => "")));
      ok(tag + "staff: Jobs row with Mark jobs done · 2 and View pending (2)", /Mark jobs done · 2/.test(await p.locator('[data-staff-jobs-row="1"] [data-staff-jobs]').innerText().catch(() => "")) && /View pending \(2\)/.test(await p.locator('[data-staff-jobs-row="1"] [data-card-pending-view]').innerText().catch(() => "")));
    }
    ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
}
await done({ close: async () => {} });
