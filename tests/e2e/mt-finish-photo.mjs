// 2026-12-18 (owner item 4, 11:13 IST: "optional, never mandatory") — optional photo at
// Finish & Transfer. LOCAL TEST DATA ONLY. At 1366 and 390 (phone, touch):
//   * Finish WITHOUT a photo works exactly as before (hand-over created, no attachment);
//   * the photo box shows "Add photo (optional)"; a picked photo shows a thumbnail; Remove works;
//   * Finish WITH a photo saves it as a machine attachment linked to machine, department,
//     stage and hand-over, with uploadedBy / uploadedAt, and the attachment_uploaded audit row;
//   * the NEXT department (Electrical staff) sees "Photo from Mechanical" on its card and in the
//     Accept sheet; tapping it opens the photo larger; Esc closes only the photo;
//   * History (machine detail) lists the photo; no page errors.
//   VITE_USE_SUPABASE=false npx vite build --outDir /tmp/dist-e2e
//   npx vite preview --outDir /tmp/dist-e2e --port 5183 --strictPort &
//   node tests/e2e/mt-finish-photo.mjs
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, settle, stableBox, track } from "./lib/helpers.mjs";
const { ok, done } = makeOk();

const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
    { id: "u_elec", username: "elec", password: pw("elec123"), fullName: "Suresh (Electrical)", role: "Production", status: "active", departments: ["Electrical"] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "N-1", qty: 4 }] } }));
  localStorage.setItem("erp_machines", JSON.stringify([
    { id: 1, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-101", stage: "Mechanical", status: "active", currentDepartment: "Mechanical", departmentEnteredAt: h(2), createdDate: "28 Oct 2026", history: [] },
    { id: 2, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-102", stage: "Mechanical", status: "active", currentDepartment: "Mechanical", departmentEnteredAt: h(2), createdDate: "29 Oct 2026", history: [] },
  ]));
  localStorage.setItem("erp_handovers", "[]"); localStorage.setItem("erp_pending_handover_items", "[]");
  localStorage.setItem("erp_checklist_responses", "[]"); localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]");
};

// A real 48x32 PNG made in the browser (so the image decodes like a camera photo would).
const makePng = (p) => p.evaluate(() => { const c = document.createElement("canvas"); c.width = 48; c.height = 32; const g = c.getContext("2d");
  g.fillStyle = "#1d4ed8"; g.fillRect(0, 0, 48, 32); g.fillStyle = "#f59e0b"; g.fillRect(8, 8, 20, 14); return c.toDataURL("image/png").split(",")[1]; });

const login = async (p, u, pass) => {
  await p.locator("#login-username").waitFor({ timeout: 15000 });
  await p.locator("#login-username").fill(u); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass); await p.locator("#login-password").press("Enter");
  await p.locator("#login-username").waitFor({ state: "detached", timeout: 15000 }); await settle(p, 1500);
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
};
const openMt = async (p, sel) => {
  await p.locator(sel).first().waitFor({ timeout: 8000 }).catch(() => {});
  if (await p.locator(sel).count() === 0) { const mt = p.locator("button:visible, a:visible").filter({ hasText: /^Machine Tracker/ }); if (await mt.count()) { await mt.first().click(); await settle(p, 1500); } }
  await p.locator(sel).first().waitFor({ timeout: 10000 }).catch(() => {});
};
const tap = async (loc, phone) => { await loc.evaluate((el) => el.scrollIntoView({ block: "center" })); if (phone) await loc.tap(); else await loc.click(); };

const VIEWS = [{ name: "1366", viewport: { width: 1366, height: 900 }, phone: false }, { name: "390", viewport: { width: 390, height: 844 }, phone: true }];
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));

for (const v of VIEWS) {
  const T = (s) => `${v.name}: ${s}`;
  // ── Part 1: Mechanical staff finishes two machines ──
  const ctxA = await b.newContext({ viewport: v.viewport, hasTouch: v.phone, isMobile: v.phone });
  const a = await ctxA.newPage(); const errs = []; a.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await a.goto(BASE, { waitUntil: "networkidle" }); await a.evaluate(seed); await a.reload({ waitUntil: "networkidle" });
  await login(a, "mech", "mech123"); await openMt(a, '[data-staff-finish="2"]');

  // 1. Finish WITHOUT a photo — exactly as before.
  await tap(a.locator('[data-staff-finish="2"]').first(), v.phone); await a.locator("[data-finish-confirm]").waitFor({ timeout: 8000 });
  await a.locator("[data-finish-photo-add]").waitFor({ timeout: 8000 }).catch(() => {});
  ok(T("Finish sheet shows 'Add photo (optional)'"), (await a.locator("[data-finish-photo-add]").innerText().catch(() => "")).includes("Add photo (optional)"));
  ok(T("Confirm is enabled with no photo"), await a.locator("[data-finish-confirm]").isEnabled());
  { const r = await stableBox(a.locator("[data-finish-photo-add]")); ok(T("photo button is at least 44px tall"), r && r.height >= 44, JSON.stringify(r)); }
  { const fs = await a.locator("[data-finish-photo]").evaluate((el) => Math.min(...[...el.querySelectorAll("*")].filter((x) => x.childNodes.length && [...x.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).map((x) => parseFloat(getComputedStyle(x).fontSize)))); ok(T("photo box text is 12px or more"), fs >= 12, `${fs}px`); }
  await tap(a.locator("[data-finish-confirm]"), v.phone); await a.locator("[data-finish-confirm]").waitFor({ state: "detached", timeout: 8000 }).catch(() => {}); await settle(a, 1200);
  let hs = await a.evaluate(() => JSON.parse(localStorage.getItem("erp_handovers") || "[]"));
  const h2 = hs.find((x) => x.machineId === 2 && x.status === "pending");
  ok(T("Finish without a photo: hand-over Mechanical → Electrical created"), h2 && h2.fromDepartment === "Mechanical" && h2.toDepartment === "Electrical");
  ok(T("Finish without a photo: no attachment saved"), (await a.evaluate(() => JSON.parse(localStorage.getItem("erp_attachments") || "[]"))).length === 0);

  // 2. Pick a photo, see the thumbnail, Remove, pick again, Finish.
  await tap(a.locator('[data-staff-finish="1"]').first(), v.phone); await a.locator("[data-finish-confirm]").waitFor({ timeout: 8000 });
  await a.locator("[data-finish-photo-input]").waitFor({ state: "attached", timeout: 8000 });
  ok(T("photo input opens the camera on a phone (capture) and takes images"), await a.locator("[data-finish-photo-input]").evaluate((el) => el.getAttribute("capture") === "environment" && el.accept === "image/*"));
  const png = Buffer.from(await makePng(a), "base64");
  await a.locator("[data-finish-photo-input]").setInputFiles({ name: "IMG_2001.png", mimeType: "image/png", buffer: png });
  await a.locator("img[data-finish-photo-thumb]").waitFor({ timeout: 8000 }).catch(() => {});
  ok(T("picked photo shows as a thumbnail"), await a.locator("img[data-finish-photo-thumb]").count() === 1 && await a.locator("img[data-finish-photo-thumb]").evaluate((i) => i.complete && i.naturalWidth > 0));
  { const r = await stableBox(a.locator("[data-finish-photo-remove]")); ok(T("Remove is at least 44x44"), r && r.height >= 44 && r.width >= 44, JSON.stringify(r)); }
  await tap(a.locator("[data-finish-photo-remove]"), v.phone); await settle(a, 400);
  ok(T("Remove takes the photo away and brings back 'Add photo (optional)'"), await a.locator("[data-finish-photo-thumb]").count() === 0 && await a.locator("[data-finish-photo-add]").count() === 1);
  await a.locator("[data-finish-photo-input]").setInputFiles({ name: "IMG_2002.png", mimeType: "image/png", buffer: png });
  await a.locator("img[data-finish-photo-thumb]").waitFor({ timeout: 8000 }).catch(() => {});
  { const fit = await a.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1); ok(T("no sideways scroll with the photo in the sheet"), fit); }
  await tap(a.locator("[data-finish-confirm]"), v.phone); await a.locator("[data-finish-confirm]").waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
  await a.waitForFunction(() => JSON.parse(localStorage.getItem("erp_attachments") || "[]").length > 0, null, { timeout: 8000 }).catch(() => {});
  hs = await a.evaluate(() => JSON.parse(localStorage.getItem("erp_handovers") || "[]"));
  const h1 = hs.find((x) => x.machineId === 1 && x.status === "pending");
  const atts = await a.evaluate(() => JSON.parse(localStorage.getItem("erp_attachments") || "[]"));
  const ph = atts[0] || {};
  ok(T("Finish with a photo: hand-over created"), !!h1 && h1.toDepartment === "Electrical");
  ok(T("Finish with a photo: exactly one photo saved"), atts.length === 1, `${atts.length}`);
  ok(T("photo linked to machine, department, stage and hand-over"), ph.machineId === 1 && ph.department === "Mechanical" && ph.stage === "Mechanical" && h1 && ph.fileName === `finish-photo-h${h1.id}.png`, JSON.stringify({ m: ph.machineId, d: ph.department, s: ph.stage, f: ph.fileName }));
  ok(T("photo has uploadedBy, uploadedAt and is an image"), ph.uploadedBy === "u_mech" && !!ph.uploadedAt && ph.kind === "photo" && /^data:image\//.test(ph.storagePath || ""));
  ok(T("photo is not customer-visible and carries the Finish caption"), ph.isCustomerVisible === false && ph.caption === "Finish photo · Mechanical → Electrical");
  { const audit = await a.evaluate(() => JSON.parse(localStorage.getItem("erp_audit") || "[]")); ok(T("audit row attachment_uploaded written"), audit.some((e) => e.type === "attachment_uploaded")); }
  const keep = await a.evaluate(() => ({ m: localStorage.getItem("erp_machines"), h: localStorage.getItem("erp_handovers"), at: localStorage.getItem("erp_attachments") }));
  ok(T("Mechanical: no page errors"), errs.length === 0, errs[0] || "");
  await ctxA.close();

  // ── Part 2: the NEXT department (Electrical) sees it ──
  const ctxB = await b.newContext({ viewport: v.viewport, hasTouch: v.phone, isMobile: v.phone });
  const e = await ctxB.newPage(); const errs2 = []; e.on("pageerror", (x) => errs2.push(String(x).slice(0, 200)));
  await e.goto(BASE, { waitUntil: "networkidle" }); await e.evaluate(seed);
  await e.evaluate((k) => { localStorage.setItem("erp_machines", k.m); localStorage.setItem("erp_handovers", k.h); localStorage.setItem("erp_attachments", k.at); }, keep);
  await e.reload({ waitUntil: "networkidle" });
  await login(e, "elec", "elec123"); await openMt(e, "[data-staff-accept]");
  // The thumb's code loads on demand (lazyFinishPhoto.jsx): wait for it, never a fixed sleep.
  await e.locator(`[data-finish-photo-from="${h1 && h1.id}"] img`).first().waitFor({ timeout: 10000 }).catch(() => {});
  ok(T("Electrical card shows 'Photo from Mechanical' for SN-101 only"), await e.locator(`[data-finish-photo-from="${h1 && h1.id}"]`).count() >= 1 && await e.locator(`[data-finish-photo-from="${h2 && h2.id}"]`).count() === 0
    && /Photo from Mechanical/.test(await e.locator(`[data-finish-photo-from="${h1 && h1.id}"]`).first().innerText().catch(() => "")));
  const accBtn = e.locator(`[data-staff-accept="${h1 && h1.id}"]`).first();
  await tap(accBtn, v.phone); await e.locator("[data-accept-signature]").waitFor({ timeout: 8000 }).catch(() => {});
  const inSheet = e.locator(`[role="dialog"] [data-finish-photo-from="${h1 && h1.id}"]`);
  await inSheet.locator("img").first().waitFor({ timeout: 8000 }).catch(() => {});
  ok(T("Accept sheet shows 'Photo from Mechanical' with a thumbnail"), await inSheet.count() === 1 && /Photo from Mechanical/.test(await inSheet.innerText()) && await inSheet.locator("img").count() === 1);
  { const r = await stableBox(inSheet.locator("button")); ok(T("photo chip is at least 44px tall"), r && r.height >= 44, JSON.stringify(r)); }
  await tap(inSheet.locator("button"), v.phone); await e.locator("[data-finish-photo-viewer] img").waitFor({ timeout: 6000 }).catch(() => {});
  ok(T("tapping the thumbnail opens the photo larger"), await e.locator("[data-finish-photo-viewer] img").count() === 1 && await e.locator("[data-finish-photo-viewer] img").evaluate((i) => i.getBoundingClientRect().width > 150));
  await e.keyboard.press("Escape"); await settle(e, 400);
  ok(T("Esc closes the photo only; the Accept sheet stays open"), await e.locator("[data-finish-photo-viewer]").count() === 0 && await e.locator("[data-accept-signature]").count() === 1);
  ok(T("no page errors on the Electrical side"), errs2.length === 0, errs2[0] || "");
  await ctxB.close();

  // ── Part 3: History (admin, machine detail) ──
  // Admin opens Machine Tracker from the sidebar at desktop width, then the page is resized (helpers rule).
  const ctxC = await b.newContext({ viewport: { width: 1366, height: 900 } });
  const c = await ctxC.newPage(); const errs3 = []; c.on("pageerror", (x) => errs3.push(String(x).slice(0, 200)));
  await c.goto(BASE, { waitUntil: "networkidle" }); await c.evaluate(seed);
  await c.evaluate((k) => { localStorage.setItem("erp_machines", k.m); localStorage.setItem("erp_handovers", k.h); localStorage.setItem("erp_attachments", k.at); }, keep);
  await c.reload({ waitUntil: "networkidle" });
  await login(c, "admin", "admin123"); await openMt(c, '[data-card-history="1"]');
  if (v.phone) { await c.setViewportSize(v.viewport); await settle(c, 1000); }
  const hb = c.locator('[data-card-history="1"]').first(); const opened = await hb.count() > 0;
  if (opened) await tap(hb, false);
  await settle(c, 1200);
  await c.locator('[data-finish-photo-history="1"]').first().waitFor({ timeout: 6000 }).catch(() => {});
  ok(T("History lists 'Photo from Mechanical' for SN-101"), opened && await c.locator('[data-finish-photo-history="1"]').count() >= 1 && /Photo from Mechanical/.test(await c.locator('[data-finish-photo-history="1"]').first().innerText().catch(() => "")), `opened=${opened}`);
  ok(T("admin: no page errors"), errs3.length === 0, errs3[0] || "");
  await ctxC.close();
}
await done(b);
