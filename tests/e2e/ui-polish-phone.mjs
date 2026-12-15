// UI polish guard (2026-12-07). LOCAL TEST DATA ONLY. Layout only — no logic is exercised.
//  (0) Add / Edit item: "Purchase / Vendor / Media details" is OPEN by default (owner could not find the
//      photo / drawing upload while it was collapsed); ▲ Hide still folds it.
//  (1) 390 px: the item media "Remove" buttons stay inside their cards (they spilled out of a 2-column grid).
//  (2) 390 px: the PO lines ✕ (remove line) is on screen without swiping, topmost, >= 44 px. Desktop: unchanged.
//  (3) A ticked "Attach" (design) chip in the PO lines has >= 4.5:1 text contrast in light AND dark.
import { launch, login, makeOk, settle } from "./lib/helpers.mjs";
const { ok, done } = makeOk();
const shots = process.env.SHOT_DIR || "/tmp";
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const seedFor = (theme) => `(() => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_theme_mode", ${JSON.stringify(theme)});
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  localStorage.setItem("erp_vendors", JSON.stringify([{ id: "v-acme", name: "Acme Tools", status: "preferred", priority: "Preferred", contact: "", phone: "", email: "", gst: "", address: "", city: "", notes: "", archived: false }]));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: "BEARING-6204", code: "BEARING-6204", name: "Bearing 6204", unit: "Nos", stock: 2, min: 1, max: 0,
    status: "safe", trend: [2, 2, 2, 2, 2], history: [], location: "R1", lastPurchaseRate: 40, vendor: "Acme Tools", vendorId: "v-acme",
    vendorLinks: [{ vendorId: "v-acme", vendorName: "Acme Tools", role: "Preferred" }],
    photo: ${JSON.stringify(PNG)}, designFile: ${JSON.stringify(PNG)}, designName: "bearing-drawing.png" }] }));
  for (const k of ["erp_pos", "erp_followups", "erp_inward", "erp_pending"]) localStorage.setItem(k, "[]");
})()`;

// WCAG contrast of the element's text against its composited background (walks up to the first opaque layer).
const contrast = (el) => {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return [0, 0, 0, 0]; const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1]; };
  const layers = []; for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] >= 1) break; }
  let bg = [255, 255, 255]; for (const l of layers.reverse()) bg = bg.map((v, i) => v * (1 - l[3]) + l[i] * l[3]);
  const f = parse(getComputedStyle(el).color); const fg = f.slice(0, 3).map((v, i) => v * f[3] + bg[i] * (1 - f[3]));
  const L = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [a, b] = [L(fg), L(bg)].sort((x, y) => y - x); return +((a + 0.05) / (b + 0.05)).toFixed(2);
};
// The ✕ as the user first sees the lines: every sideways scroller at 0, only vertical scrolling.
const xState = (el) => {
  let box = el.parentElement; while (box && getComputedStyle(box).overflowX === "visible") box = box.parentElement;
  for (let n = el.parentElement; n; n = n.parentElement) n.scrollLeft = 0;
  el.closest("tr").scrollIntoView({ block: "center", inline: "nearest" });
  for (let n = el.parentElement; n; n = n.parentElement) n.scrollLeft = 0;
  const r = el.getBoundingClientRect(); const c = box.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { inBox: r.left >= c.left - 1 && r.right <= c.right + 1, inViewport: r.left >= 0 && r.right <= innerWidth + 1, top: !!hit && (hit === el || el.contains(hit)),
           w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left) };
};
const noSideScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

let b0;
for (const theme of ["light", "dark"]) {
  const { b, p, errs } = await launch(seedFor(theme), { width: 1366, height: 900 }); b0 = b;
  await login(p, "admin", "admin123");
  ok(`${theme}: theme applied`, await p.evaluate(() => document.documentElement.getAttribute("data-theme")) === theme);
  const toggle = () => p.getByRole("button", { name: /Purchase \/ Vendor \/ Media details/ });
  await p.locator("button, a").filter({ hasText: /^Item Master/ }).first().click(); await settle(p, 1200);

  // ── (0) Add Item + Edit item: media section open by default, toggle kept ──
  if (theme === "light") {
    await p.getByRole("button", { name: /^\+ Add Item/ }).first().click(); await settle(p, 800);
    ok("Add Item: 'Purchase / Vendor / Media details' toggle is still there", await toggle().count() === 1);
    ok("Add Item: media section is open by default (▲ Hide, 'Item Media (optional)' shown)",
      /▲ Hide/.test(await toggle().innerText()) && await p.getByText("Item Media (optional)").count() === 1);
    await toggle().click(); await settle(p, 300);
    ok("Add Item: ▲ Hide still folds the section", /▼ Show/.test(await toggle().innerText()) && await p.getByText("Item Media (optional)").count() === 0);
    await p.getByRole("button", { name: /^Cancel$/ }).last().click(); await settle(p, 400);
  }
  await p.locator('button[aria-label="Edit item: Bearing 6204"]').first().click(); await settle(p, 600);
  ok(`${theme} 1366: Edit item — media section is open by default`, await p.getByText("Item Media (optional)").count() === 1 && /▲ Hide/.test(await toggle().innerText()));
  if (await p.getByText("Item Media (optional)").count() === 0) { await toggle().click(); await settle(p, 300); }   // so the checks below still report
  const cols1366 = await p.locator("[data-item-media]").evaluate((g) => getComputedStyle(g).gridTemplateColumns.split(" ").length).catch(() => 0);
  ok(`${theme} 1366: item media stays two cards side by side on desktop`, cols1366 === 2, String(cols1366));

  // ── (1) 390: Remove buttons inside their cards ──
  await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 500);
  await p.getByText("Item Media (optional)").scrollIntoViewIfNeeded();
  const removes = await p.evaluate(() => [...document.querySelectorAll("button")].filter((x) => x.innerText.trim() === "Remove" && x.offsetParent).map((x) => {
    const card = x.closest(".rounded-xl").getBoundingClientRect(); const r = x.getBoundingClientRect();
    return { inside: r.left >= card.left - 0.5 && r.right <= card.right + 0.5, onScreen: r.right <= innerWidth + 0.5, r: Math.round(r.right), card: Math.round(card.right) };
  }));
  ok(`${theme} 390: both media Remove buttons are shown`, removes.length === 2, JSON.stringify(removes));
  ok(`${theme} 390: media Remove buttons stay inside their cards and on screen`, removes.length === 2 && removes.every((r) => r.inside && r.onScreen), JSON.stringify(removes));
  ok(`${theme} 390: Edit item — no sideways scroll`, await noSideScroll(p));
  await p.getByText("Item Media (optional)").evaluate((e) => e.scrollIntoView({ block: "start" }));
  await p.screenshot({ path: `${shots}/ui-polish-item-media-${theme}-390.png` });
  await p.getByRole("button", { name: /^Cancel$/ }).last().click(); await settle(p, 400);
  await p.setViewportSize({ width: 1366, height: 900 }); await settle(p, 300);

  // ── (2) + (3) PO lines ──
  await p.locator("button, a").filter({ hasText: /^Order Pipeline/ }).first().click(); await settle(p, 1200);
  await p.getByRole("button", { name: /^\+ New PO$/ }).click(); await settle(p, 600);
  const dlg = p.getByRole("dialog", { name: "Create purchase order" });
  await dlg.locator("select[aria-labelledby='po-vendor']").selectOption("Acme Tools"); await settle(p, 300);
  const box = dlg.locator("input[placeholder='Search items by name or code…']").first();
  await box.click(); await box.fill("BEARING-6204"); await settle(p, 300); await box.press("Enter"); await settle(p, 300);
  await dlg.locator("input[aria-label='Quantity']").fill("10");
  await dlg.locator("input[aria-label='Rate (₹)']").fill("45");
  await dlg.getByRole("button", { name: /^\+ Add$/ }).click(); await settle(p, 400);
  const attach = dlg.locator("tbody").getByRole("button", { name: /Attach/ });
  await attach.click(); await settle(p, 300);
  ok(`${theme}: Attach is ticked`, /Will attach/.test(await attach.getAttribute("title") || ""));
  const x = dlg.locator('button[aria-label="Remove this item line"]');
  const d = await x.evaluate(xState);
  ok(`${theme} 1366: PO ✕ is on screen and tappable (desktop unchanged)`, d.inBox && d.inViewport && d.top, JSON.stringify(d));
  ok(`${theme} 1366: PO ✕ keeps its desktop size (20px)`, d.w === 20 && d.h === 20, JSON.stringify(d));
  const c1366 = await attach.evaluate(contrast);
  ok(`${theme} 1366: ticked Attach text contrast >= 4.5:1`, c1366 >= 4.5, String(c1366));
  await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 500);
  // CI flake (2026-12-15, dark 390 once: top=false with the box already in place): the resize re-lays out the
  // popup and a transition can still sit over the ✕ for a frame. Wait until it settles (max 2 s); still must be topmost.
  let m = await x.evaluate(xState);
  for (let k = 0; k < 8 && !m.top; k++) { await p.waitForTimeout(250); m = await x.evaluate(xState); }
  ok(`${theme} 390: PO ✕ is on screen without swiping (inside the lines box)`, m.inBox && m.inViewport, JSON.stringify(m));
  ok(`${theme} 390: PO ✕ is topmost at its centre (tappable)`, m.top, JSON.stringify(m));
  ok(`${theme} 390: PO ✕ is at least 44x44`, m.w >= 44 && m.h >= 44, JSON.stringify(m));
  ok(`${theme} 390: New PO — no sideways page scroll`, await noSideScroll(p));
  const c390 = await attach.evaluate(contrast);
  ok(`${theme} 390: ticked Attach text contrast >= 4.5:1`, c390 >= 4.5, String(c390));
  await p.screenshot({ path: `${shots}/ui-polish-po-lines-${theme}-390.png` });
  // the ✕ still removes the line (no logic change)
  await x.click(); await settle(p, 400);
  ok(`${theme} 390: tapping ✕ removes the line`, await dlg.locator("tbody tr").count() === 0);
  ok(`${theme}: no page errors`, errs.length === 0, errs.join(" | "));
  if (theme === "light") await b.close();
}
await done(b0);
