// IDEA-1 (2026-12-11) "Create draft POs for low stock" on the Order Pipeline Low Stock column.
// Preview groups low-stock items by default vendor (qty = the Low Stock card's Recommended, max(2×min − stock, min)), lists items
// without a vendor as Unassigned (never created), asks in-page about ₹0 rates, then saves one DRAFT PO per
// vendor through the existing PO-create path (unique PO numbers, po_created + po_low_stock_drafts audit).
// Nothing is sent or approved. A login without Order Pipeline → Create never sees the button.
// Checked at 1366 and 390. Unit half: tests/lowStockDrafts.test.mjs. LOCAL TEST DATA ONLY (localStorage build).
import { mkdirSync } from "node:fs";
import { launch, login, loginAdmin, ls, makeOk, settle } from "./lib/helpers.mjs";
const { ok, done } = makeOk();
const SHOT = process.env.SHOT_DIR || "";
if (SHOT) mkdirSync(SHOT, { recursive: true });
const shot = async (p, name) => { if (SHOT) await p.screenshot({ path: `${SHOT}/${name}.png` }); };

const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_buyer", username: "buyer", password: pw("buyer123"), fullName: "Purchase Buyer", role: "Purchase Manager", status: "active" },
  ]));
  const v = (id, name) => ({ id, name, status: "preferred", priority: "Preferred", contact: "", phone: "", email: "", gst: "", address: "", city: "", notes: "", archived: false });
  localStorage.setItem("erp_vendors", JSON.stringify([v("v-acme", "Acme Tools"), v("v-bharat", "Bharat Steel")]));
  const L = (id, name, role = "Preferred") => ({ vendorId: id, vendorName: name, role });
  const it = (code, name, stock, min, status, extra = {}) => ({ id: code, code, name, unit: "Nos", stock, min, max: 0, status, trend: [stock, stock, stock, stock, stock], history: [], location: "R1", lastPurchaseRate: 0, vendor: "—", vendorLinks: [], ...extra });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [
    it("BEARING-6204", "Bearing 6204", 2, 10, "warning", { lastPurchaseRate: 50, vendor: "Acme Tools", vendorLinks: [L("v-acme", "Acme Tools")] }),
    it("BELT-A42", "Belt A-42", 0, 4, "critical", { reorderLevel: 6, vendor: "Acme Tools", vendorLinks: [L("v-acme", "Acme Tools")] }),
    it("ROD-12", "Steel Rod 12mm", 1, 5, "warning", { lastPurchaseRate: 80, vendorLinks: [L("v-acme", "Acme Tools", "Backup"), L("v-bharat", "Bharat Steel")] }),
    it("GASKET-KIT", "Gasket Kit", 0, 3, "critical"),
    it("CHAIN-08", "Chain 08B", 0, 9, "critical", { lastPurchaseRate: 30, vendor: "Acme Tools", vendorLinks: [L("v-acme", "Acme Tools")] }),
    it("BOLT-M8", "Bolt M8", 50, 10, "safe", { lastPurchaseRate: 12, vendor: "Acme Tools", vendorLinks: [L("v-acme", "Acme Tools")] }),
  ] }));
  // CHAIN-08 already has an active PO → not in Low Stock → never drafted again.
  localStorage.setItem("erp_pos", JSON.stringify([{ id: "PO-5", vendor: "Acme Tools", vendorId: "v-acme", date: "1 Dec 2026", status: "pending", priority: "high", amount: 270, lineItems: [{ code: "CHAIN-08", name: "Chain 08B", unit: "Nos", qty: 9, rate: 30, amount: 270 }], activityLog: [] }]));
  localStorage.setItem("erp_followups", "[]"); localStorage.setItem("erp_inward", "[]"); localStorage.setItem("erp_pending", "[]");
};

const { b, p, errs } = await launch(seed, { width: 1366, height: 800 });
let nativeDialogs = 0; p.on("dialog", async (d) => { nativeDialogs++; await d.dismiss().catch(() => {}); });
await loginAdmin(p);
const pos = async () => (await ls(p, "erp_pos")) || [];
const goPipeline = async () => { await p.locator("button, a").filter({ hasText: /^Order Pipeline/ }).first().click(); await settle(p, 1200); };
await goPipeline();
const inView = async (loc) => loc.evaluate((el) => {
  const r = el.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && (top === el || el.contains(top)) && r.height >= 44;
});

const openBtn = p.getByRole("button", { name: "Create draft POs for low stock" });
ok("1366: the Low Stock column shows 'Create draft POs for low stock'", await openBtn.count() === 1 && await openBtn.isVisible());
await openBtn.click(); await settle(p, 600);
const dlg = p.getByRole("dialog", { name: "Draft POs for low stock" });
ok("the preview sheet opens", await dlg.count() === 1 && await dlg.isVisible());
const acme = dlg.locator("[data-lsd-vendor='Acme Tools']"), bharat = dlg.locator("[data-lsd-vendor='Bharat Steel']");
ok("one group per default vendor (Acme Tools, Bharat Steel)", await acme.count() === 1 && await bharat.count() === 1 && await dlg.locator("[data-lsd-vendor]").count() === 2);
const qtyOf = async (code) => ((await dlg.locator(`[data-lsd-item='${code}'] [data-lsd-qty]`).innerText().catch(() => "")) || "").trim();
ok("Bearing 6204: Recommended 2×10 − 2 = 18", (await qtyOf("BEARING-6204")) === "18 Nos", await qtyOf("BEARING-6204"));
ok("Belt A-42: Recommended 2×4 − 0 = 8 (reorder level 6 not used)", (await qtyOf("BELT-A42")) === "8 Nos", await qtyOf("BELT-A42"));
ok("Steel Rod goes to its 1st vendor Bharat Steel (9)", await bharat.locator("[data-lsd-item='ROD-12']").count() === 1 && (await qtyOf("ROD-12")) === "9 Nos");
ok("an item that already has an active PO is not in the preview", await dlg.locator("[data-lsd-item='CHAIN-08']").count() === 0);
const un = dlg.locator("[data-lsd-unassigned]");
ok("item with no vendor is listed as Unassigned (not created)", await un.count() === 1 && /Unassigned \(no vendor\) — not created/.test(await un.innerText()) && await un.locator("[data-lsd-unassigned-item='GASKET-KIT']").count() === 1);
const confirm = dlg.locator("[data-lsd-confirm]");
ok("confirm button 'Create draft POs (2)' on screen, >= 44 px", /Create draft POs \(2\)/.test(await confirm.innerText()) && await inView(confirm));
ok("nothing saved while previewing", (await pos()).length === 1);
await shot(p, "low-stock-drafts-1366");

await confirm.click(); await settle(p, 500);
const zero = dlg.locator("[data-lsd-zero]");
ok("a ₹0 rate asks in-page first (same words as the PO wizard)", await zero.count() === 1 && /1 line has rate ₹0: Belt A-42\. Save anyway\?/.test(await zero.innerText()));
ok("still nothing saved while asking", (await pos()).length === 1);
await zero.getByRole("button", { name: "Go back and fix" }).click(); await settle(p, 300);
ok("Go back and fix returns to the preview", await zero.count() === 0 && await confirm.count() === 1);
await confirm.click(); await settle(p, 400);
await dlg.getByRole("button", { name: "Save with ₹0" }).click();
await dlg.locator("[data-lsd-result]").waitFor({ timeout: 10000 }).catch(() => {}); await settle(p, 800);

const all = await pos();
const drafts = all.filter((x) => x.id !== "PO-5");
ok("two new POs saved, both DRAFT", drafts.length === 2 && drafts.every((x) => x.status === "draft"), JSON.stringify(all.map((x) => [x.id, x.status])));
ok("unique, new PO numbers", new Set(all.map((x) => x.id)).size === all.length, all.map((x) => x.id).join(","));
const dAcme = drafts.find((x) => x.vendor === "Acme Tools"), dBh = drafts.find((x) => x.vendor === "Bharat Steel");
ok("Acme draft has Bearing 18 + Belt 8", dAcme && JSON.stringify(dAcme.lineItems.map((l) => [l.code, l.qty]).sort()) === JSON.stringify([["BEARING-6204", 18], ["BELT-A42", 8]]));
ok("Bharat draft has Steel Rod 9 @ ₹80", dBh && dBh.lineItems.length === 1 && dBh.lineItems[0].code === "ROD-12" && dBh.lineItems[0].qty === 9 && Number(dBh.lineItems[0].rate) === 80);
ok("Unassigned item never ordered", !all.some((x) => (x.lineItems || []).some((l) => l.code === "GASKET-KIT")));
ok("no extra PO for the item that already had one", all.filter((x) => (x.lineItems || []).some((l) => l.code === "CHAIN-08")).length === 1);
const audit = JSON.stringify((await ls(p, "erp_audit")) || []);
ok("audit: po_created per draft + one po_low_stock_drafts", (audit.match(/"po_created"/g) || []).length >= 2 && audit.includes("po_low_stock_drafts"));
ok("result names the drafts", /2 draft POs created/.test(await dlg.innerText()));
await dlg.getByRole("button", { name: "Done" }).click(); await settle(p, 500);
ok("Done closes the sheet", await dlg.count() === 0);
ok("Low Stock keeps the unassigned item (Gasket Kit)", /Gasket Kit/.test(await p.locator("main").innerText().catch(() => "")));
await shot(p, "low-stock-drafts-after-1366");

// ── 390: sheet fits a phone ──
await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 600);
const btn390 = p.getByRole("button", { name: "Create draft POs for low stock" });
ok("390: the button is still there (Gasket Kit is low)", await btn390.count() === 1);
await btn390.click(); await settle(p, 600);
ok("390: the sheet opens; Close and Cancel on screen and >= 44 px", await dlg.count() === 1 && await inView(dlg.getByRole("button", { name: "Close" })) && await inView(dlg.getByRole("button", { name: "Cancel" })));
ok("390: 0 vendor groups, the unassigned item listed, confirm disabled", await dlg.locator("[data-lsd-vendor]").count() === 0 && await dlg.locator("[data-lsd-unassigned-item='GASKET-KIT']").count() === 1 && await dlg.locator("[data-lsd-confirm]").isDisabled());
ok("390: no sideways page scroll", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await shot(p, "low-stock-drafts-390");
await p.keyboard.press("Escape"); await settle(p, 400);
ok("Esc closes the sheet without saving", await dlg.count() === 0 && (await pos()).length === 3);

// ── A login without Order Pipeline → Create never sees the button ──
await p.setViewportSize({ width: 1366, height: 800 });
await p.evaluate(() => {
  const roles = JSON.parse(localStorage.getItem("erp_roles") || "{}");
  const base = roles["Purchase Manager"];
  roles["Pipeline Viewer"] = { ...base, label: "Pipeline Viewer", actions: { ...base.actions, pipeline: { ...base.actions.pipeline, create: false } } };
  localStorage.setItem("erp_roles", JSON.stringify(roles));
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  const users = JSON.parse(localStorage.getItem("erp_users") || "[]");
  users.push({ id: "u_view", username: "viewer", password: pw("viewer123"), fullName: "Pipeline Viewer", role: "Pipeline Viewer", status: "active" });
  localStorage.setItem("erp_users", JSON.stringify(users));
  localStorage.removeItem("erp_session"); sessionStorage.clear();
});
await p.reload({ waitUntil: "networkidle" }); await settle(p, 800);
await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
await login(p, "viewer", "viewer123"); await goPipeline();
ok("viewer (no pipeline create) sees Order Pipeline with Low Stock", /Low Stock/.test(await p.locator("main").innerText().catch(() => "")));
ok("viewer does NOT see 'Create draft POs for low stock'", await p.getByRole("button", { name: "Create draft POs for low stock" }).count() === 0);
await p.evaluate(() => { localStorage.removeItem("erp_session"); sessionStorage.clear(); });
await p.reload({ waitUntil: "networkidle" }); await settle(p, 800);
await login(p, "buyer", "buyer123"); await goPipeline();
ok("Purchase Manager (pipeline create) sees the button", await p.getByRole("button", { name: "Create draft POs for low stock" }).count() === 1);

ok("never a browser confirm()/alert() popup", nativeDialogs === 0);
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
