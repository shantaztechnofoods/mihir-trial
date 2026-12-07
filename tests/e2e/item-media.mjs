// Item media guard (owner report 2026-12-07: "image / drawing upload, view and PO attach are gone").
// Investigation found them all still present (af60845 / 1c3d657 / eb5e168, restored by b6d0746 after
// the 2b71bbc deletion), only tucked behind "Purchase / Vendor / Media details ▼ Show" (6053f14).
// This suite makes sure they can never silently disappear again. LOCAL TEST DATA ONLY.
//  (a) Edit item → Show → Item Photo upload        (b) Design / Drawing upload (a second, separate file)
//  (c) Item detail shows the photo + "View Design"  (d) PO line: "📎 Design" Attach → saved on the line,
//      and the PO PDF gets an "Attached Design" page with the drawing inline.
import { launch, loginAdmin, ls, makeOk, settle } from "./lib/helpers.mjs";
const { ok, done } = makeOk();
const shots = process.env.SHOT_DIR || "/tmp";

const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  localStorage.setItem("erp_vendors", JSON.stringify([{ id: "v-acme", name: "Acme Tools", status: "preferred", priority: "Preferred", contact: "", phone: "", email: "", gst: "", address: "", city: "", notes: "", archived: false }]));
  const it = (code, name, unit, stock, min) => ({ id: code, code, name, unit, stock, min, max: 0, status: "safe", trend: [stock, stock, stock, stock, stock], history: [], location: "R1",
    lastPurchaseRate: 40, vendor: "Acme Tools", vendorId: "v-acme", vendorLinks: [{ vendorId: "v-acme", vendorName: "Acme Tools", role: "Preferred" }] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it("BEARING-6204", "Bearing 6204", "Nos", 2, 1)] }));
  for (const k of ["erp_pos", "erp_followups", "erp_inward", "erp_pending"]) localStorage.setItem(k, "[]");
};
// Two different small PNGs (photo = blue, drawing = orange) so the test can tell them apart.
const PHOTO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const DRAW  = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==", "base64");
const item = async (p) => (await ls(p, "erp_items")).Mechanical.find((i) => i.code === "BEARING-6204");
const noSideScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

const { b, p, errs } = await launch(seed, { width: 1366, height: 900 });
await loginAdmin(p);
await p.locator("button, a").filter({ hasText: /^Item Master/ }).first().click(); await settle(p, 1200);

// ── (a) + (b) upload photo and drawing from Edit item ──
await p.locator('button[aria-label="Edit item: Bearing 6204"]').first().click(); await settle(p, 600);
const toggle = p.getByRole("button", { name: /Purchase \/ Vendor \/ Media details/ });
ok("Edit item has the 'Purchase / Vendor / Media details' toggle", await toggle.count() === 1);
ok("media section is collapsed by default (▼ Show)", /▼ Show/.test(await toggle.innerText()) && await p.getByText("Item Media (optional)").count() === 0);
await toggle.click(); await settle(p, 300);
ok("Show reveals 'Item Media (optional)'", await p.getByText("Item Media (optional)").count() === 1);
ok("Item Photo and Design / Drawing are two separate uploads",
  await p.getByText("Item Photo", { exact: true }).count() === 1 && await p.getByText("Design / Drawing", { exact: true }).count() === 1);
const photoIn = p.locator('input[type=file][accept="image/*"]');
const drawIn  = p.locator('input[type=file][accept="image/*,application/pdf"]');
ok("photo input takes images, drawing input takes images + PDF", await photoIn.count() === 1 && await drawIn.count() === 1);
await photoIn.setInputFiles({ name: "bearing.png", mimeType: "image/png", buffer: PHOTO }); await settle(p, 800);
await drawIn.setInputFiles({ name: "bearing-drawing.png", mimeType: "image/png", buffer: DRAW }); await settle(p, 800);
ok("drawing file name is shown", await p.getByText("bearing-drawing.png").count() >= 1);
await p.getByText("Item Media (optional)").scrollIntoViewIfNeeded();
await p.screenshot({ path: `${shots}/item-media-upload-1366.png` });
await p.getByRole("button", { name: /Save|Update/ }).last().click(); await settle(p, 1000);
let it = await item(p);
ok("(a) photo saved on the item", typeof it.photo === "string" && it.photo.startsWith("data:image/png"), String(it.photo).slice(0, 30));
ok("(b) drawing saved separately with its file name", typeof it.designFile === "string" && it.designFile.startsWith("data:image/png") && it.designFile !== it.photo && it.designName === "bearing-drawing.png");
ok("saving media does not change stock", it.stock === 2, String(it.stock));
await p.reload({ waitUntil: "networkidle" }); await settle(p, 1000);
it = await item(p);
ok("photo + drawing survive a reload", !!it.photo && !!it.designFile);

// ── (c) view: item detail shows the photo and View Design ──
await p.locator("button, a").filter({ hasText: /^Item Master/ }).first().click(); await settle(p, 1000);
await p.getByText("Bearing 6204").first().click(); await settle(p, 600);
const thumb = p.locator('a[title="Open photo"] img');
ok("(c) item detail shows the photo", await thumb.count() === 1 && await thumb.evaluate((i) => i.complete && i.naturalWidth > 0));
ok("(c) item detail links the photo and the drawing", await p.locator('a[title="Open photo"]').getAttribute("href") === it.photo
  && await p.getByRole("link", { name: /View Design/ }).getAttribute("href") === it.designFile);
await p.screenshot({ path: `${shots}/item-media-detail-1366.png` });
await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 400);
ok("item detail: no sideways scroll at 390px", await noSideScroll(p));
await p.screenshot({ path: `${shots}/item-media-detail-390.png` });
// Edit from the item detail (phone path) → the saved photo + drawing are previewed in the form.
await p.getByRole("button", { name: /^✏️\s*Edit$|^Edit$/ }).last().click(); await settle(p, 600);
const toggle390 = p.getByRole("button", { name: /Purchase \/ Vendor \/ Media details/ });
ok("phone: Edit item opens with the media toggle", await toggle390.count() === 1);
await toggle390.click(); await settle(p, 300);
await p.getByText("Item Media (optional)").scrollIntoViewIfNeeded();
ok("edit form previews the saved photo + drawing", await p.locator('img[src^="data:image/png"]').count() >= 2);
ok("edit form: no sideways scroll at 390px", await noSideScroll(p));
await p.screenshot({ path: `${shots}/item-media-upload-390.png` });
await p.getByRole("button", { name: /^Cancel$/ }).last().click(); await settle(p, 400);
await p.setViewportSize({ width: 1366, height: 900 }); await settle(p, 300);

// ── (d) PO: the line carries the drawing; Attach puts it in the PO ──
await p.locator("button, a").filter({ hasText: /^Order Pipeline/ }).first().click(); await settle(p, 1200);
await p.getByRole("button", { name: /^\+ New PO$/ }).click(); await settle(p, 600);
const dlg = p.getByRole("dialog", { name: "Create purchase order" });
await dlg.locator("select[aria-labelledby='po-vendor']").selectOption("Acme Tools"); await settle(p, 300);
const box = dlg.locator("input[placeholder='Search items by name or code…']").first();
await box.click(); await box.fill("BEARING-6204"); await settle(p, 300); await box.press("Enter"); await settle(p, 300);
await dlg.locator("input[aria-label='Quantity']").fill("10");
await dlg.locator("input[aria-label='Rate (₹)']").fill("45");
await dlg.getByRole("button", { name: /^\+ Add$/ }).click(); await settle(p, 400);
ok("PO lines table has the '📎 Design' column", await dlg.locator("th").filter({ hasText: "📎 Design" }).count() === 1);
const attach = dlg.locator("tbody").getByRole("button", { name: /Attach/ });
ok("(d) the line of an item with a drawing offers Attach", await attach.count() === 1);
await attach.click(); await settle(p, 200);
ok("Attach is ticked (Will attach …)", /Will attach: bearing-drawing\.png/.test(await attach.getAttribute("title") || ""));
await attach.scrollIntoViewIfNeeded();
await p.screenshot({ path: `${shots}/item-media-po-attach-1366.png` });
await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 400);
await attach.scrollIntoViewIfNeeded();
ok("PO form: no sideways page scroll at 390px", await noSideScroll(p));
await p.screenshot({ path: `${shots}/item-media-po-attach-390.png` });
await p.setViewportSize({ width: 1366, height: 900 }); await settle(p, 300);
await dlg.getByRole("button", { name: /Submit for Approval/ }).click(); await settle(p, 1000);
const po = ((await ls(p, "erp_pos")) || [])[0];
const li = po?.lineItems?.[0] || {};
ok("(d) saved PO line keeps the drawing and attachDesign=true", li.attachDesign === true && li.designFile === it.designFile && li.designName === "bearing-drawing.png", JSON.stringify({ a: li.attachDesign, n: li.designName }));
ok("creating the PO does not touch stock", (await item(p)).stock === 2);

// The PO PDF side (buildPOHtml adds one "Attached Design" page with the drawing inline) is
// unit-tested in tests/itemMedia.test.mjs.
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
