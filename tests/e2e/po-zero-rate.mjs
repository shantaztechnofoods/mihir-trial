// Owner 2026-12-11 10:36 ("हाँ, जीरो रहते वो पक्का पूछा जाए"): a PO with a ₹0 (or blank) rate line
// asks in-page "N lines have rate ₹0: <names>. Save anyway?" [Go back and fix] [Save with ₹0]
// before Save Draft / Submit for Approval. Never window.confirm. The ₹0 PO still saves after "Save with ₹0".
// Checked at 1366 and 390 (buttons on screen and topmost). Unit half: tests/poZeroRate.test.mjs.
// Screenshots go to $SHOT_DIR when set. LOCAL TEST DATA ONLY (localStorage-mode build).
import { mkdirSync } from "node:fs";
import { launch, loginAdmin, ls, makeOk, settle } from "./lib/helpers.mjs";
const { ok, done } = makeOk();
const SHOT = process.env.SHOT_DIR || "";
if (SHOT) mkdirSync(SHOT, { recursive: true });
const shot = async (p, name) => { if (SHOT) await p.screenshot({ path: `${SHOT}/${name}.png` }); };

const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  localStorage.setItem("erp_vendors", JSON.stringify([{ id: "v-acme", name: "Acme Tools", status: "preferred", priority: "Preferred", contact: "", phone: "", email: "", gst: "", address: "", city: "", notes: "", archived: false }]));
  const link = [{ vendorId: "v-acme", vendorName: "Acme Tools", role: "Preferred" }];
  // Two low-stock items with NO known rate: the vendor's "Add All" puts them on the PO at ₹0.
  const it = (code, name, rate, stock, min, status) => ({ id: code, code, name, unit: "Nos", stock, min, max: 0, status, trend: [stock, stock, stock, stock, stock], history: [], location: "R1", lastPurchaseRate: rate, vendor: "Acme Tools", vendorLinks: link });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [
    it("BEARING-6204", "Bearing 6204", 0, 0, 5, "critical"),
    it("BELT-A42", "Belt A-42", 0, 1, 4, "critical"),
    it("BOLT-M8", "Bolt M8", 12, 50, 10, "safe"),
  ] }));
  localStorage.setItem("erp_pos", "[]"); localStorage.setItem("erp_followups", "[]"); localStorage.setItem("erp_inward", "[]"); localStorage.setItem("erp_pending", "[]");
};

const { b, p, errs } = await launch(seed, { width: 1366, height: 800 });
let nativeDialogs = 0; p.on("dialog", async (d) => { nativeDialogs++; await d.dismiss().catch(() => {}); });
await loginAdmin(p);
const pos = async () => (await ls(p, "erp_pos")) || [];
await p.locator("button, a").filter({ hasText: /^Order Pipeline/ }).first().click(); await settle(p, 1200);

const openWithZeroLines = async () => {
  await p.getByRole("button", { name: /^\+ New PO$/ }).click(); await settle(p, 600);
  const dlg = p.getByRole("dialog", { name: "Create purchase order" });
  await dlg.locator("select[aria-labelledby='po-vendor']").selectOption("Acme Tools"); await settle(p, 300);
  await dlg.getByRole("button", { name: /\+ Add All \(2\)/ }).click(); await settle(p, 400);
  return dlg;
};
const ask = p.getByRole("alertdialog");
const inView = async (loc) => loc.evaluate((el) => {
  const r = el.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && (top === el || el.contains(top)) && r.height >= 44;
});

// ── 1366: Submit for Approval with two ₹0 lines asks first ──
let dlg = await openWithZeroLines();
ok("Add All put 2 lines on the PO", /2 items ·/.test(await dlg.innerText()));
await dlg.getByRole("button", { name: /Submit for Approval/ }).click(); await settle(p, 500);
ok("1366: Submit for Approval with ₹0 lines shows the in-page question", await ask.count() === 1 && await ask.isVisible());
const txt = (await ask.innerText().catch(() => "")).replace(/\s+/g, " ");
ok("the question names the lines: '2 lines have rate ₹0: Bearing 6204, Belt A-42. Save anyway?'", txt.includes("2 lines have rate ₹0: Bearing 6204, Belt A-42. Save anyway?"), txt);
const fix = ask.getByRole("button", { name: "Go back and fix" }), save = ask.getByRole("button", { name: "Save with ₹0" });
ok("both buttons: Go back and fix + Save with ₹0", await fix.count() === 1 && await save.count() === 1);
ok("Go back and fix has the focus (safe default)", await fix.evaluate((el) => el === document.activeElement).catch(() => false));
ok("1366: both buttons on screen, topmost, >= 44 px", await inView(fix) && await inView(save));
ok("no PO saved while asking", (await pos()).length === 0);
await shot(p, "zero-rate-1366");

await fix.click(); await settle(p, 400);
ok("Go back and fix closes the question and keeps the PO form open", await ask.count() === 0 && await dlg.count() === 1);
ok("still no PO saved after Go back and fix", (await pos()).length === 0);

await dlg.getByRole("button", { name: /Save draft/i }).click(); await settle(p, 400);
ok("Save Draft with ₹0 lines asks too", await ask.count() === 1);
await p.keyboard.press("Escape"); await settle(p, 400);
ok("Esc = Go back and fix (question gone, PO form still open, nothing saved)", await ask.count() === 0 && await dlg.count() === 1 && (await pos()).length === 0);

await dlg.getByRole("button", { name: /Save draft/i }).click(); await settle(p, 400);
await ask.getByRole("button", { name: "Save with ₹0" }).click(); await settle(p, 1000);
let all = await pos();
ok("Save with ₹0 saves the draft with both ₹0 lines", all.length === 1 && all[0].status === "draft" && all[0].lineItems?.length === 2 && all[0].lineItems.every((l) => Number(l.rate) === 0), JSON.stringify(all.map((x) => ({ s: x.status, li: x.lineItems?.map((l) => l.rate) }))));
ok("the PO form closed after saving", await dlg.count() === 0);

// ── A PO without ₹0 lines saves straight away (no question) ──
await p.getByRole("button", { name: /^\+ New PO$/ }).click(); await settle(p, 600);
dlg = p.getByRole("dialog", { name: "Create purchase order" });
await dlg.locator("select[aria-labelledby='po-vendor']").selectOption("Acme Tools"); await settle(p, 300);
const itemBox = dlg.locator("input[placeholder='Search items by name or code…']").first();
await itemBox.click(); await itemBox.fill("BOLT-M8"); await settle(p, 300); await itemBox.press("Enter"); await settle(p, 300);
await dlg.locator("input[aria-label='Quantity']").fill("10");
await dlg.locator("input[aria-label='Rate (₹)']").fill("12");
await dlg.getByRole("button", { name: /^\+ Add$/ }).click(); await settle(p, 400);
await dlg.getByRole("button", { name: /Submit for Approval/ }).click(); await settle(p, 1000);
all = await pos();
ok("a PO with every rate above ₹0 saves with no question", await ask.count() === 0 && all.length === 2 && all.some((x) => x.status === "pending"), JSON.stringify(all.map((x) => x.status)));

// ── 390: same question fits a phone ──
await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 600);
dlg = await openWithZeroLines();
await dlg.getByRole("button", { name: /Submit for Approval/ }).click(); await settle(p, 500);
ok("390: the question shows on a phone", await ask.count() === 1 && await ask.isVisible());
ok("390: both buttons on screen, topmost, >= 44 px", await inView(ask.getByRole("button", { name: "Go back and fix" })) && await inView(ask.getByRole("button", { name: "Save with ₹0" })));
ok("390: no sideways scroll", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await shot(p, "zero-rate-390");
await ask.getByRole("button", { name: "Go back and fix" }).click(); await settle(p, 300);
ok("390: Go back and fix returns to the PO form, nothing saved", await ask.count() === 0 && await dlg.count() === 1 && (await pos()).length === 2);

// ── WP3 (08 #7): the ₹0 rate can be typed in place; Go back and fix puts the cursor there ──
const rateBoxes = dlg.locator("[data-po-lines] input[data-po-line-rate]");
ok("each ₹0 line has its own Rate box in the lines table", await rateBoxes.count() === 2);
ok("Go back and fix put the cursor in the first ₹0 Rate box", await rateBoxes.first().evaluate((el) => el === document.activeElement).catch(() => false));
ok("the Rate box is named for screen readers", (await rateBoxes.first().getAttribute("aria-label")) === "Rate (₹) for Bearing 6204");
await rateBoxes.nth(0).fill("150"); await settle(p, 200);
ok("the box stays while typing (still 2 boxes after a rate is typed)", await rateBoxes.count() === 2);
await rateBoxes.nth(1).fill("40"); await settle(p, 200);
await dlg.getByRole("button", { name: /Submit for Approval/ }).click(); await settle(p, 1000);
all = await pos();
const fixed = all.find((x) => x.status === "pending" && x.lineItems?.some((l) => l.code === "BEARING-6204"));
ok("rates typed in place: Submit saves with no ₹0 question", await ask.count() === 0 && !!fixed, JSON.stringify(all.map((x) => x.status)));
ok("saved lines carry the typed rates and amount = qty × rate", !!fixed && fixed.lineItems.every((l) => (l.code === "BEARING-6204" ? l.rate === 150 : l.rate === 40) && l.amount === l.qty * l.rate), JSON.stringify(fixed?.lineItems?.map((l) => [l.code, l.qty, l.rate, l.amount])));
ok("390: no sideways scroll after typing rates", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

ok("never a browser confirm()/alert() popup", nativeDialogs === 0);
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
