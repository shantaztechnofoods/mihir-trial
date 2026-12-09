// Owner (7 Dec 2026 17:10): "Vendor 1st/2nd/3rd preference disappeared" — old logic is never removed.
// Since 8e3687c (2026-05-28) each item links vendors with a role: Preferred = 1st, Approved = 2nd, Backup = 3rd
// (items.vendor_links). 6053f14 hid the picker behind the collapsed "Purchase / Vendor / Media details" section.
// This suite sets 1st/2nd/3rd on an item through the real Edit Item form and checks that every place uses that order:
//   item popup · "+ New PO" vendor list · Low Stock → Create PO (1st pre-selected, cards 1st→3rd) ·
//   Create Vendor PO wizard (1st only) · Inward pre-fill (1st).  A second item with NO 1st preference
//   (saved: 3rd, then 2nd) must give the 2nd in Inward and Low Stock → Create PO.  Then the item form at 390 px.
// LOCAL TEST DATA ONLY (localStorage-mode build). Screenshots go to $SHOT_DIR when it is set.
import { launch, loginAdmin, ls, makeOk, settle } from "./lib/helpers.mjs";
const { ok, done } = makeOk();
const SHOT = process.env.SHOT_DIR || "";
const shot = async (p, name) => { if (SHOT) await p.screenshot({ path: `${SHOT}/${name}.png` }).catch(() => {}); };

const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  const ven = (id, name, phone) => ({ id, name, status: "active", priority: "Approved", contactPerson: "", phone, email: "", gst: "", address: "", city: "", notes: "", leadDays: 3, archived: false });
  // Vendor Master order (Gamma, Alpha, Beta) is deliberately NOT the preference order.
  localStorage.setItem("erp_vendors", JSON.stringify([ven("v-g", "Gamma Tools", "9000000003"), ven("v-a", "Alpha Steel", "9000000001"), ven("v-b", "Beta Bearings", "9000000002")]));
  const it = (code, name, stock, min, links) => ({ id: code, code, name, unit: "Nos", stock, min, max: 0, status: stock <= 0 ? "critical" : stock <= min ? "warning" : "safe", trend: [stock, stock, stock, stock, stock], history: [], location: "R1", lastPurchaseRate: 50, vendor: "", vendorId: "", vendorLinks: links });
  const pre = (window.__VP_PRESET__ || null);
  // VP-BOLT: no 1st preference; saved order 3rd (Gamma) then 2nd (Beta); item.vendor = first saved link.
  const bolt = { ...it("VP-BOLT", "Vendor Pref Bolt", 1, 10, [{ vendorId: "v-g", vendorName: "Gamma Tools", role: "Backup" }, { vendorId: "v-b", vendorName: "Beta Bearings", role: "Approved" }]), vendor: "Gamma Tools" };
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it("VP-SHAFT", "Vendor Pref Shaft", 2, 10, pre || []), bolt] }));
  for (const k of ["erp_pos", "erp_followups", "erp_inward", "erp_outward", "erp_pending", "erp_machines"]) localStorage.setItem(k, "[]");
};

const { b, p, errs } = await launch(seed, { width: 1366, height: 900 });
await loginAdmin(p);
const nav = async (re) => { await p.locator("button, a").filter({ hasText: re }).first().click(); await settle(p, 1200); };
const theItem = async () => { const all = await ls(p, "erp_items"); for (const arr of Object.values(all)) { const f = arr.find((i) => i.code === "VP-SHAFT"); if (f) return f; } return null; };
const ORDER = ["Alpha Steel", "Beta Bearings", "Gamma Tools"];

// ── 1. Set 1st / 2nd / 3rd in Edit Item ──
await nav(/^Item Master/);
await p.getByRole("button", { name: "Edit item: Vendor Pref Shaft" }).first().click(); await settle(p, 800);
const dlg = p.getByRole("dialog", { name: "Edit inventory item" });
ok("Edit Item opens", await dlg.count() === 1);
const section = dlg.getByRole("button", { name: /Purchase \/ Vendor \/ Media details/ });
ok("Edit Item has the 'Purchase / Vendor / Media details' section", await section.count() === 1);
if (/▼ Show/.test(await section.innerText())) { await section.click(); await settle(p, 300); }   // collapsed since 6053f14 (another PR opens it by default)
ok("vendor preference picker is visible: 'Linked Vendors · 1st / 2nd / 3rd Preference'", await dlg.getByText(/Linked Vendors · 1st \/ 2nd \/ 3rd Preference/).isVisible());
const vbox = dlg.locator("input[placeholder='Click to select vendors from Vendor Master…'], input[placeholder='Add more vendors…']").first();
for (const name of ["Gamma Tools", "Alpha Steel", "Beta Bearings"]) {   // linked in the "wrong" order on purpose
  await vbox.click(); await vbox.fill(name.split(" ")[0]); await settle(p, 300);
  await dlg.getByRole("button", { name: new RegExp(name) }).first().click(); await settle(p, 300);
}
ok("three vendors linked, first one auto = Preferred, others Approved",
  JSON.stringify(await dlg.locator("[data-vendor-pref-row]").evaluateAll((els) => els.map((e) => [e.dataset.vendorPrefRow, e.dataset.vendorPrefRole]))) ===
  JSON.stringify([["Gamma Tools", "Preferred"], ["Alpha Steel", "Approved"], ["Beta Bearings", "Approved"]]));
const opts = await dlg.getByLabel("Preference for Alpha Steel").locator("option").allInnerTexts();
ok("preference select offers 1st / 2nd / 3rd Preference", JSON.stringify(opts) === JSON.stringify(["1st Preference (Preferred)", "2nd Preference (Approved)", "3rd Preference (Backup)"]), JSON.stringify(opts));
await dlg.getByLabel("Preference for Gamma Tools").selectOption("Backup");
await dlg.getByLabel("Preference for Alpha Steel").selectOption("Preferred");
await dlg.getByLabel("Preference for Beta Bearings").selectOption("Approved");
await settle(p, 300);
await dlg.getByText(/Linked Vendors · 1st/).scrollIntoViewIfNeeded();
await shot(p, "1366-item-form-vendor-preference");
await dlg.getByRole("button", { name: /Save Changes/ }).click(); await settle(p, 1200);
const saved = await theItem();
const roleOf = (n) => (saved?.vendorLinks || []).find((l) => l.vendorName === n)?.role;
ok("saved on the item: Alpha = 1st (Preferred), Beta = 2nd (Approved), Gamma = 3rd (Backup)",
  roleOf("Alpha Steel") === "Preferred" && roleOf("Beta Bearings") === "Approved" && roleOf("Gamma Tools") === "Backup", JSON.stringify(saved?.vendorLinks));
ok("item's main vendor = the 1st preference", saved?.vendor === "Alpha Steel" && saved?.vendorId === "v-a", `${saved?.vendor}/${saved?.vendorId}`);
ok("Item Master Vendor column shows the 1st preference", /Alpha Steel/.test(await p.locator("tr").filter({ hasText: "VP-SHAFT" }).first().innerText()));

// ── 2. Item popup lists them 1st → 3rd ──
await p.locator("tr").filter({ hasText: "VP-SHAFT" }).first().locator("td").nth(1).click(); await settle(p, 800);
const ranks = await p.locator("[data-item-vendor-rank]").evaluateAll((els) => els.map((e) => e.dataset.itemVendorRank));
ok("item popup 'Linked Vendors' in order 1st, 2nd, 3rd", JSON.stringify(ranks) === JSON.stringify(["Preferred", "Approved", "Backup"]), JSON.stringify(ranks));
ok("item popup names the rank (1st Preference · Preferred)", await p.getByText("1st Preference · Preferred").count() >= 1);
await p.keyboard.press("Escape"); await settle(p, 400);

// ── 3. + New PO: the picked item's vendors are listed 1st → 3rd ──
await nav(/^Order Pipeline/);
await p.getByRole("button", { name: /^\+ New PO$/ }).click(); await settle(p, 600);
const po = p.getByRole("dialog", { name: "Create purchase order" });
const itemBox = po.locator("input[placeholder='Search items by name or code…']").first();
await itemBox.click(); await itemBox.fill("VP-SHAFT"); await settle(p, 300); await itemBox.press("Enter"); await settle(p, 400);
const vOpts = (await po.locator("select[aria-labelledby='po-vendor'] option").allInnerTexts()).filter((t) => !/Select Vendor/.test(t));
ok("+ New PO vendor list for the item = Alpha (1st), Beta (2nd), Gamma (3rd)",
  vOpts.length === 3 && ORDER.every((n, i) => vOpts[i].includes(n)) && /1st · Preferred/.test(vOpts[0]) && /2nd · Approved/.test(vOpts[1]) && /3rd · Backup/.test(vOpts[2]), JSON.stringify(vOpts));
await p.reload({ waitUntil: "networkidle" }); await settle(p, 1200);
if (await p.locator("#login-username").count()) await loginAdmin(p);

// ── 4. Low Stock → Create PO: 1st pre-selected, vendor cards 1st → 3rd ──
await nav(/^Order Pipeline/);
const card = p.locator("div").filter({ hasText: "VP-SHAFT" }).filter({ has: p.getByRole("button", { name: "+ Create PO" }) }).last();
await card.getByRole("button", { name: "+ Create PO" }).click(); await settle(p, 500);
await p.getByRole("button", { name: /Create PO →/ }).click(); await settle(p, 800);
const po2 = p.getByRole("dialog", { name: "Create purchase order" });
const cards = await po2.locator("[data-po-vendor-card]").evaluateAll((els) => els.map((e) => [e.dataset.poVendorCard, e.dataset.poVendorRank, /SELECTED/.test(e.innerText)]));
ok("Low Stock Create PO: vendor cards Alpha (1st), Beta (2nd), Gamma (3rd)", JSON.stringify(cards.map((c) => c[0])) === JSON.stringify(ORDER) && JSON.stringify(cards.map((c) => c[1])) === JSON.stringify(["Preferred", "Approved", "Backup"]), JSON.stringify(cards));
ok("Low Stock Create PO: the 1st preference is pre-selected", cards[0]?.[2] === true && cards.filter((c) => c[2]).length === 1 && (await po2.locator("select[aria-labelledby='po-vendor-other']").inputValue()) === "Alpha Steel");
ok("vendor cards show the rank badge (1st · Preferred)", /1st · Preferred/.test(await po2.locator("[data-po-vendor-card]").first().innerText()));
await po2.locator("[data-po-vendor-card]").first().scrollIntoViewIfNeeded();
await shot(p, "1366-low-stock-po-vendor-cards");
await p.reload({ waitUntil: "networkidle" }); await settle(p, 1200);
if (await p.locator("#login-username").count()) await loginAdmin(p);

// ── 4b. Low Stock → Create PO for an item with NO 1st preference: the 2nd is pre-selected ──
await nav(/^Order Pipeline/);
const card2 = p.locator("div").filter({ hasText: "VP-BOLT" }).filter({ has: p.getByRole("button", { name: "+ Create PO" }) }).last();
await card2.getByRole("button", { name: "+ Create PO" }).click(); await settle(p, 500);
await p.getByRole("button", { name: /Create PO →/ }).click(); await settle(p, 800);
const po2b = p.getByRole("dialog", { name: "Create purchase order" });
const cards2 = await po2b.locator("[data-po-vendor-card]").evaluateAll((els) => els.map((e) => [e.dataset.poVendorCard, /SELECTED/.test(e.innerText)]));
ok("no 1st preference: Low Stock Create PO cards Beta (2nd) then Gamma (3rd), Beta pre-selected",
  JSON.stringify(cards2) === JSON.stringify([["Beta Bearings", true], ["Gamma Tools", false]]), JSON.stringify(cards2));
await p.reload({ waitUntil: "networkidle" }); await settle(p, 1200);
if (await p.locator("#login-username").count()) await loginAdmin(p);

// ── 5. Create Vendor PO wizard: only the 1st-preference vendor ──
await nav(/^Order Pipeline/);
await p.getByRole("button", { name: /Create Vendor PO/ }).first().click(); await settle(p, 600);
const wiz = p.locator("div.rounded-2xl").filter({ hasText: "Vendors with preferred low-stock items" }).last();
const wizText = await wiz.innerText();
ok("Create Vendor PO lists the 1st preference (Alpha Steel, 1 low-stock item)", /Alpha Steel/.test(wizText) && /1 low-stock item/.test(wizText), wizText.slice(0, 200));
ok("Create Vendor PO does not list the 2nd / 3rd preference", !/Beta Bearings|Gamma Tools/.test(wizText));
await wiz.getByRole("button", { name: /Alpha Steel/ }).click(); await wiz.getByRole("button", { name: /Open PO/ }).click(); await settle(p, 800);
const po3 = p.getByRole("dialog", { name: "Create purchase order" });
ok("wizard PO offers the item under 'Low Stock for Alpha Steel'", await po3.getByText("Low Stock for Alpha Steel").count() === 1 && /VP-SHAFT|Vendor Pref Shaft/.test(await po3.innerText()));
await p.reload({ waitUntil: "networkidle" }); await settle(p, 1200);
if (await p.locator("#login-username").count()) await loginAdmin(p);

// ── 6. Inward pre-fills the 1st preference ──
await nav(/^Inward/);
const ib = p.locator("[data-inward-item] input").first();
await ib.click(); await ib.fill("VP-SHAFT"); await settle(p, 400); await ib.press("Enter"); await settle(p, 400);
const iv = await p.locator("[data-inward-vendor] input").first().inputValue();
ok("Inward: picking the item pre-fills the 1st preference (Alpha Steel)", iv === "Alpha Steel", iv);
await shot(p, "1366-inward-prefill");
await p.getByRole("button", { name: /^Clear$/ }).first().click().catch(() => {}); await settle(p, 400);
await ib.click(); await ib.fill("VP-BOLT"); await settle(p, 400); await ib.press("Enter"); await settle(p, 400);
const iv2 = await p.locator("[data-inward-vendor] input").first().inputValue();
ok("Inward: an item with no 1st preference pre-fills the 2nd (Beta), not the 3rd saved first (Gamma)", iv2 === "Beta Bearings", iv2);
ok("no page errors at 1366", errs.length === 0, errs.join(" | "));
await b.close();

// ── 7. Phone 390: the form shows the preference picker open ──
const preset = [{ vendorId: "v-g", vendorName: "Gamma Tools", role: "Backup" }, { vendorId: "v-a", vendorName: "Alpha Steel", role: "Preferred" }, { vendorId: "v-b", vendorName: "Beta Bearings", role: "Approved" }];
const seedPhone = new Function(`window.__VP_PRESET__ = ${JSON.stringify(preset)}; (${seed.toString()})();`);
const ph = await launch(seedPhone, { width: 390, height: 844 });
await loginAdmin(ph.p);
const pp = ph.p;
await pp.locator('[aria-label="All pages"]').click(); await settle(pp, 400);
await pp.locator("aside button.sb-item").filter({ hasText: /^\s*Item Master/ }).first().click(); await settle(pp, 1200);
await pp.getByRole("button", { name: "More: Vendor Pref Shaft" }).first().click(); await settle(pp, 800);
const pr = await pp.locator("[data-item-vendor-rank]").evaluateAll((els) => els.map((e) => e.dataset.itemVendorRank));
ok("390: item popup lists 1st, 2nd, 3rd", JSON.stringify(pr) === JSON.stringify(["Preferred", "Approved", "Backup"]), JSON.stringify(pr));
await pp.locator("[data-item-vendor-rank]").first().scrollIntoViewIfNeeded();
await shot(pp, "390-item-popup-vendor-ranks");
await pp.getByRole("button", { name: /Edit/ }).last().click(); await settle(pp, 800);
const pdlg = pp.getByRole("dialog", { name: "Edit inventory item" });
const psec = pdlg.getByRole("button", { name: /Purchase \/ Vendor \/ Media details/ });
if (/▼ Show/.test(await psec.innerText())) { await psec.click(); await settle(pp, 300); }
ok("390: Edit Item shows the preference picker", await pdlg.getByText(/Linked Vendors · 1st \/ 2nd \/ 3rd Preference/).isVisible());
const rows = await pdlg.locator("[data-vendor-pref-row]").evaluateAll((els) => els.map((e) => e.dataset.vendorPrefRole));
ok("390: the saved roles load into the form", JSON.stringify(rows) === JSON.stringify(["Backup", "Preferred", "Approved"]), JSON.stringify(rows));
const sel = pdlg.getByLabel("Preference for Alpha Steel"); await sel.scrollIntoViewIfNeeded();
const box = await sel.boundingBox();
ok("390: preference select is on screen (no overflow)", box && box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
await shot(pp, "390-item-form-vendor-preference");
ok("no page errors at 390", ph.errs.length === 0, ph.errs.join(" | "));
await done(ph.b);
