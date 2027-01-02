// tests/e2e/mt-premium-icons-photo.mjs — NEVER-AGAIN guards for Machine Tracker premium items 1 + 2
// (owner 2026-12-17 16:26 IST, UI only; LOCAL TEST DATA ONLY). Each check fails on the code before:
//  1. Every department label on the card stepper, the summary tiles that name a department, the staff
//     header + staff card lines and the boarding pass From → To has its own icon (svg[data-stage-icon]
//     = that department) BESIDE the words: the words are still there, the icon is 14-16 px, sits on the
//     text line (centres within 3 px), never overlaps a neighbouring label and is never clipped.
//  2. Where a part is owed / missing — the card "Missing: …" chip, the View pending sheet's Parts side,
//     the Mark jobs done drawer and the Part received sheet — the part's Item Master photo shows as a
//     36-40 px thumbnail (img really loaded) and an item without a photo shows the box placeholder;
//     the chip does not change size while the photo loads (no layout shift).
// Runs at 390, 1366 and 1920 as admin (Super Admin) and staff (Mechanical).
import { launch, login, makeOk, settle } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const gotoMachineTracker = async (p) => { await p.evaluate(() => { const b = [...document.querySelectorAll("button, a")].find((x) => /^Machine Tracker/.test((x.textContent || "").trim())); if (b) b.click(); }); await settle(p, 1500); };
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const seed = (png) => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  for (const k of ["mt-rack", "mt-deck", "dash-overview", "dash-stock", "dash-approvals", "dash-blocking", "dash-active", "dash-movements"]) localStorage.setItem("erp_admin_fold:" + k, "1");   // 2027-01-02 (owner 11:41): this suite checks what is INSIDE the admin phone folds, so they start open (a remembered Show); tests/e2e/admin-phone.mjs guards the folded default
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({
    "HKM-15": { label: "HAND MADE ROTI MAKER", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }, { code: "BLT", qty: 1 }] },
    "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] },
  }));
  const m = (id, key, label, sn, dept, extra = {}) => ({ id, bomKey: key, bomLabel: label, serialNo: sn, stage: dept, status: "active", currentDepartment: dept, departmentEnteredAt: h(3), createdDate: "10 Dec 2026", history: [], ...extra });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, "HKM-15", "HAND MADE ROTI MAKER", "HKM15-2612-001", "Mechanical"),
    m(2, "M-10", "Kneading Machine 10kg", "SN-202", "Electrical"),
    m(3, "M-10", "Kneading Machine 10kg", "SN-203", "Trial"),
    m(4, "HKM-15", "HAND MADE ROTI MAKER", "HKM15-2612-004", "Mechanical"),
    m(5, "M-10", "Kneading Machine 10kg", "SN-205", "Ready", { status: "completed" }),
  ]));
  localStorage.setItem("erp_handovers", "[]");
  const j = (id, machineId, o) => ({ id, machineId, assignedDepartment: "Stores", raisedInDepartment: "Stores", kind: "owed", status: "open", raisedAt: h(3), receivedQty: 0, receipts: [], source: "not_issued", ...o });
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    j(1, 1, { description: "Part not issued at BOM Outward: Gearbox", itemCode: "GBX", itemName: "Gearbox", qty: 2 }),
    j(2, 1, { description: "Part not issued at BOM Outward: Belt", itemCode: "BLT", itemName: "Belt", qty: 1 }),
  ]));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [
    { id: 1, code: "GBX", name: "Gearbox", unit: "Nos", stock: 0, min: 1, status: "critical", trend: [0, 0, 0, 0, 0], history: [], isCritical: false, photo: png },
    { id: 2, code: "BLT", name: "Belt", unit: "Nos", stock: 0, min: 1, status: "critical", trend: [0, 0, 0, 0, 0], history: [], isCritical: false, photo: "" },
  ] }));
  localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]");
};

// Icon beside its words (runs in the page): [{ text, stage, size, dy, inside, clipped }]
const iconProbe = (sel) => [...document.querySelectorAll(sel)].filter((el) => el.getClientRects().length).map((el) => {
  const ic = el.querySelector("svg[data-stage-icon]");
  const text = (el.textContent || "").replace(/\s+/g, " ").trim();
  if (!ic) return { text, stage: null };
  const r = ic.getBoundingClientRect();
  const range = document.createRange(); range.selectNodeContents(el);
  // the text line: the last text node (the department word)
  const tn = [...el.querySelectorAll("*"), el].flatMap((x) => [...x.childNodes]).filter((n) => n.nodeType === 3 && n.textContent.trim()).pop();
  // first line of the word (a wrapped label keeps its icon on the first line)
  const tr = tn ? (() => { const rr = document.createRange(); rr.selectNodeContents(tn); return rr.getClientRects()[0] || rr.getBoundingClientRect(); })() : r;
  let clipped = false;
  for (let a = ic.parentElement; a && a !== document.body; a = a.parentElement) {
    const cs = getComputedStyle(a);
    if (/hidden|clip/.test(cs.overflow) || /hidden|clip/.test(cs.overflowX)) { const ar = a.getBoundingClientRect(); clipped = r.left < ar.left - 1 || r.right > ar.right + 1 || r.top < ar.top - 1 || r.bottom > ar.bottom + 1; break; }
  }
  return { text, stage: ic.getAttribute("data-stage-icon"), w: Math.round(r.width), h: Math.round(r.height),
    dy: Math.abs((r.top + r.bottom) / 2 - (tr.top + tr.bottom) / 2), beside: r.right <= tr.left + 1, clipped,
    box: [r.left, r.top, r.right, r.bottom], tbox: [tr.left, tr.top, tr.right, tr.bottom] };
});
const iconsOk = (list, name) => {
  const bad = list.filter((x) => !x.stage || !x.text.includes(x.stage === "Rack" ? "" : x.stage) || x.w < 14 || x.w > 16 || x.dy > 3 || !x.beside || x.clipped);
  return [list.length > 0 && bad.length === 0, `${name}: ${list.length} labels; bad ${JSON.stringify(bad.slice(0, 2))}`];
};
const overlap = (a, b) => a[0] < b[2] - 0.5 && b[0] < a[2] - 0.5 && a[1] < b[3] - 0.5 && b[1] < a[3] - 0.5;

// Part thumbnail state inside a container
const thumbs = (sel) => [...document.querySelectorAll(`${sel} .part-thumb`)].map((t) => {
  const r = t.getBoundingClientRect(); const img = t.querySelector("img");
  return { kind: t.getAttribute("data-part-thumb"), w: Math.round(r.width), h: Math.round(r.height), loaded: !!img && img.complete && img.naturalWidth > 0, lazy: !!img && img.loading === "lazy", placeholder: !img && !!t.querySelector("svg") };
});
const thumbsOk = (list, min, max) => list.length >= 2 && list.some((t) => t.kind === "photo" && t.loaded && t.lazy) && list.some((t) => t.kind === "none" && t.placeholder) && list.every((t) => t.w >= min && t.w <= max && t.h === t.w);

for (const [W, H] of [[390, 844], [1366, 900], [1920, 1080]]) {
  for (const [user, pass] of [["admin", "admin123"], ["mech", "mech123"]]) {
    const tag = `[${W} ${user}] `;
    const { b, p, errs } = await launch(`(${seed})(${JSON.stringify(PNG)})`, { width: 1200, height: 1000 });
    await login(p, user, pass); await gotoMachineTracker(p);
    await p.setViewportSize({ width: W, height: H }); await settle(p, 900);

    if (user === "admin") {
      const sel = ".mt-list-card";
      await p.locator(sel).first().waitFor({ timeout: 15000 }).catch(() => {});
      const n = await p.locator(sel).count();
      ok(tag + "cards render", n >= 3, `cards=${n}`);
      // 1a. stepper labels (each card scrolled in: content-visibility skips layout off screen)
      const steps = [];
      let overl = [];
      for (let i = 0; i < n; i++) {
        const c = p.locator(sel).nth(i); await c.scrollIntoViewIfNeeded().catch(() => {}); await p.waitForTimeout(100);
        // 2026-12-21 (owner 18:21, sweep item 6): on a phone the stepper words wait behind the card's own Details toggle
        { const t = c.locator("[data-card-details][aria-expanded='false']"); if (await t.count()) { await t.first().click().catch(() => {}); await p.waitForTimeout(150); } }
        const r = await c.evaluate((card, src) => { const probe = eval(`(${src})`); card.setAttribute("data-probe", "1"); const out = probe("[data-probe] .mt-step-label"); card.removeAttribute("data-probe"); return out; }, iconProbe.toString());
        steps.push(...r.filter((x) => x.text !== "ON HOLD"));
        // neighbouring labels never overlap (icon + word boxes)
        const boxes = r.map((x) => x.stage ? [Math.min(x.box[0], x.tbox[0]), Math.min(x.box[1], x.tbox[1]), Math.max(x.box[2], x.tbox[2]), Math.max(x.box[3], x.tbox[3])] : null).filter(Boolean);
        for (let k = 1; k < boxes.length; k++) if (overlap(boxes[k - 1], boxes[k])) overl.push(`card ${i} labels ${k - 1}/${k}`);
      }
      const [s1, n1] = iconsOk(steps, "stepper");
      ok(tag + "1 · every stepper department label has its icon beside the word", s1, n1);
      ok(tag + "1 · stepper labels never overlap each other", overl.length === 0, overl.slice(0, 3).join(", "));
      ok(tag + "1 · stepper words unchanged (Mechanical / Electrical / Trial / Ready)", ["Mechanical", "Electrical", "Trial", "Ready"].every((w) => steps.some((x) => x.text === w)), [...new Set(steps.map((x) => x.text))].join(","));
      // 1b. tiles that name a department
      await p.locator("[data-mt-nav]").scrollIntoViewIfNeeded().catch(() => {});
      const tiles = await p.evaluate((src) => eval(`(${src})`)("[data-summary-card='onRack'] .mtl-nav-l, [data-summary-card='completed'] .mtl-nav-l"), iconProbe.toString());
      ok(tag + "1 · Ready and Waiting release tiles carry their department icon", tiles.length === 2 && tiles.find((t) => t.stage === "Ready" && /Ready/i.test(t.text)) && tiles.find((t) => t.stage === "Rack" && /Waiting release/i.test(t.text)) && tiles.every((t) => t.w >= 14 && t.w <= 16 && t.dy <= 3 && t.beside && !t.clipped), JSON.stringify(tiles.map((t) => [t.text, t.stage, t.w, t.dy])));
      // 2a. Missing chip: photo + placeholder, words kept, no layout shift
      const chip = p.locator('[data-card-missing="1"]');
      await chip.scrollIntoViewIfNeeded().catch(() => {});
      const h0 = await chip.evaluate((el) => el.getBoundingClientRect().height).catch(() => 0);
      await p.waitForTimeout(600);
      const h1 = await chip.evaluate((el) => el.getBoundingClientRect().height).catch(() => -1);
      const chipThumbs = await p.evaluate(`(${thumbs})('[data-card-missing="1"]')`);
      if (W >= 768) ok(tag + "2 · Missing chip: Gearbox photo loaded + Belt placeholder (36 px)", thumbsOk(chipThumbs, 36, 36), JSON.stringify(chipThumbs));
      // phone: the first part's photo only (the Jobs band stays one row); every photo is in the drawer / sheet below
      else ok(tag + "2 · Missing chip (phone): the first part's photo, loaded, 36 px", chipThumbs.length === 2 && chipThumbs[0].kind === "photo" && chipThumbs[0].loaded && chipThumbs[0].w === 36 && chipThumbs[1].w === 0, JSON.stringify(chipThumbs));
      ok(tag + "2 · Missing chip: the words have room (no word broken mid-letter)", await chip.evaluate((el) => { const t = el.querySelector(".mt-missing-text"); return t.getBoundingClientRect().width >= 52; }));
      ok(tag + "2 · Missing chip keeps its words", /^Missing: Gearbox × 2, Belt × 1/.test((await chip.innerText().catch(() => "")).replace(/\s+/g, " ").trim()));
      ok(tag + "2 · Missing chip does not change height while the photo loads", Math.abs(h0 - h1) < 0.5, `${h0} → ${h1}`);
      ok(tag + "2 · Missing chip fits inside its card", await chip.evaluate((el) => { const r = el.getBoundingClientRect(), c = el.closest(".mt-list-card").getBoundingClientRect(); return r.left >= c.left - 0.5 && r.right <= c.right + 0.5; }));
      // 1c. boarding pass From → To (Finish & Transfer on machine 1)
      const fin = p.locator('.mt-list-card[data-mt-mid="1"] button[title^="Finish "]').first();
      await fin.scrollIntoViewIfNeeded().catch(() => {}); await fin.click().catch(() => {}); await settle(p, 900);
      const bp = await p.evaluate((src) => eval(`(${src})`)("[data-boarding-pass] [data-bp-from], [data-boarding-pass] [data-bp-to]"), iconProbe.toString());
      ok(tag + "1 · boarding pass: Mechanical → Electrical, each with its icon beside the word", bp.length === 2 && bp[0].stage === "Mechanical" && bp[0].text === "Mechanical" && bp[1].stage === "Electrical" && bp[1].text === "Electrical" && bp.every((x) => x.w === 16 && x.dy <= 3 && x.beside && !x.clipped), JSON.stringify(bp.map((x) => [x.text, x.stage, x.w, x.dy, x.beside, x.clipped])));
      await p.keyboard.press("Escape"); await settle(p, 600);
      if (await p.locator("[data-boarding-pass]").count()) { await p.locator("[data-boarding-pass]").first().evaluate((el) => el.closest("[role=dialog], .bp-dialog")?.querySelector("[aria-label='Close'], button")?.click()).catch(() => {}); await settle(p, 600); }
    } else {
      await p.locator("[data-staff-dashboard]").first().waitFor({ timeout: 15000 }).catch(() => {});
      // 2026-12-18 (owner 11:04, staff top-card actions): the taller "Your machines" card can push the header below the fold; measure it in view (clipping, not scroll position).
      await p.locator("[data-staff-hero]").first().evaluate((el) => el.scrollIntoView({ block: "center" })).catch(() => {}); await settle(p, 300);
      const hero = await p.evaluate((src) => eval(`(${src})`)("[data-staff-hero] .wu-hero-dept > span"), iconProbe.toString());
      ok(tag + "1 · staff header: Mechanical with its icon", hero.length === 1 && hero[0].stage === "Mechanical" && hero[0].text === "Mechanical" && hero[0].w === 16 && hero[0].dy <= 3 && hero[0].beside && !hero[0].clipped, JSON.stringify(hero));
      const lines = await p.evaluate((src) => eval(`(${src})`)("[data-staff-dashboard] .wu-card .wu-meta > span.whitespace-nowrap"), iconProbe.toString());
      const [s2, n2] = iconsOk(lines, "staff card lines");
      ok(tag + "1 · staff card header line: 'in Mechanical' with its icon", s2 && lines.some((x) => x.stage === "Mechanical"), n2);
      ok(tag + "1 · staff card words unchanged", await p.evaluate(() => [...document.querySelectorAll("[data-staff-dashboard] .wu-card .wu-meta")].some((el) => /in Mechanical/.test(el.textContent))));
      // boarding pass from the staff card
      await p.locator('[data-staff-finish="1"]').first().scrollIntoViewIfNeeded().catch(() => {});
      await p.locator('[data-staff-finish="1"]').first().click().catch(() => {}); await settle(p, 900);
      const bp = await p.evaluate((src) => eval(`(${src})`)("[data-boarding-pass] [data-bp-from], [data-boarding-pass] [data-bp-to]"), iconProbe.toString());
      ok(tag + "1 · boarding pass: Mechanical → Electrical with icons", bp.length === 2 && bp[0].stage === "Mechanical" && bp[1].stage === "Electrical" && bp.every((x) => x.w === 16 && x.dy <= 3 && x.beside && !x.clipped), JSON.stringify(bp.map((x) => [x.text, x.stage, x.w, x.dy])));
      await p.keyboard.press("Escape"); await settle(p, 600);
    }

    // 2b. View pending sheet → Parts side (admin card / staff Jobs row both carry data-card-pending-view)
    const view = p.locator('[data-card-pending-view="1"]').first();
    await view.scrollIntoViewIfNeeded().catch(() => {}); await view.click().catch(() => {});
    await p.locator("[data-machine-jobs-sheet] [data-sheet-part]").first().waitFor({ timeout: 5000 }).catch(() => {}); await p.waitForTimeout(500);
    const sheetThumbs = await p.evaluate(`(${thumbs})('[data-machine-jobs-sheet] [data-sheet-side="parts"]')`);
    ok(tag + "2 · View pending → Parts: photo + placeholder (40 px)", thumbsOk(sheetThumbs, 40, 40), JSON.stringify(sheetThumbs));
    ok(tag + "2 · View pending → part name stays next to the photo", await p.evaluate(() => { const row = document.querySelector('[data-machine-jobs-sheet] [data-sheet-part="1"]'); if (!row) return false; const t = row.querySelector(".part-thumb").getBoundingClientRect(), n = row.querySelector(".mjs-part-name").getBoundingClientRect(); return t.right <= n.left + 0.5 && /Gearbox/.test(row.textContent); }));
    // 2c. Part received sheet (from the sheet's Part received button)
    const recv = p.locator('[data-machine-jobs-sheet] [data-sheet-receive="1"]').first();
    if (await recv.count()) {
      await recv.scrollIntoViewIfNeeded().catch(() => {}); await recv.click().catch(() => {}); await settle(p, 800);
      const rt = await p.evaluate(`(${thumbs})('[data-job-action-sheet]')`);
      ok(tag + "2 · Part received sheet shows the Gearbox photo (40 px)", rt.length === 1 && rt[0].kind === "photo" && rt[0].loaded && rt[0].w === 40, JSON.stringify(rt));
      ok(tag + "2 · Part received sheet: photo inside the dialog, not over the title", await p.evaluate(() => { const d = document.querySelector("[data-job-action-sheet]"); const t = d.querySelector(".part-thumb").getBoundingClientRect(); const h = d.querySelector("h3").getBoundingClientRect(); const r = d.getBoundingClientRect(); return t.top >= h.bottom - 0.5 && t.left >= r.left && t.right <= r.right; }));
      await p.locator("[data-job-action-sheet] [aria-label='Close'], [data-job-action-sheet] button:has-text('✕')").first().click().catch(() => {}); await settle(p, 500);
    } else ok(tag + "2 · Part received button is offered on the sheet", false);
    await p.keyboard.press("Escape"); await settle(p, 500);
    if (await p.locator("[data-machine-jobs-sheet]").count()) { await p.locator("[data-machine-jobs-sheet] .mjs-x").click().catch(() => {}); await settle(p, 500); }
    // 2d. Mark jobs done drawer rows
    const drawerBtn = user === "admin" ? p.locator('[data-card-jobs="1"]').first() : p.locator('[data-staff-jobs="1"]').first();
    await drawerBtn.scrollIntoViewIfNeeded().catch(() => {}); await drawerBtn.click().catch(() => {});
    await p.locator("[data-check-list] [data-job-row]").first().waitFor({ timeout: 5000 }).catch(() => {}); await p.waitForTimeout(500);
    const dt = await p.evaluate(`(${thumbs})('[data-check-list]')`);
    ok(tag + "2 · Mark jobs done drawer: part rows show photo + placeholder (36 px)", thumbsOk(dt, 36, 36), JSON.stringify(dt));
    ok(tag + "no sideways scroll", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
}
await done({ close: async () => {} });
