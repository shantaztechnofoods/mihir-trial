// 2026-12-07 — stress run E fixes (F1–F7), localStorage mode only.
// LOCAL TEST DATA ONLY — never touches Supabase.
//   1. Inward: 3 clicks on "Submit Inward" in ONE task → stock +7 once, one row.
//      Decimal for a Nos item, a huge number, a typed-but-not-picked vendor:
//      inline error, nothing saved. Half-filled form survives a refresh.
//   2. Manual Outward: 3 clicks on "Issue Stock" in one task with the full stock
//      → one row, never more logged than the store had. 0.5 Nos refused.
//   3. BOM issue: a negative issue qty shows an error (not a silent 0); 3 clicks
//      on "Direct Production" in one task → ONE machine, stock issued once.
//   4. Phone Back in New PO / BOM issue: in-page "Discard this entry?", stays in the ERP.
import { launch, loginAdmin, settle, ls, makeOk } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  const it = (code, name, unit, stock, min) => ({ id: code, code, name, unit, stock, min, max: 0, status: "safe", trend: [stock, stock, stock, stock, stock], history: [], location: "R1", lastPurchaseRate: 10, vendor: "", vendorLinks: [] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it("BOLT-M8", "Bolt M8", "Nos", 100, 10), it("N-1", "Nut N1", "Nos", 10, 2)], Hardware: [it("GREASE", "Grease", "Kg", 5, 1)] }));
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "N-1", qty: 4 }, { code: "BOLT-M8", qty: 8 }] } }));
  localStorage.setItem("erp_vendors", JSON.stringify([{ id: 1, name: "Acme Tools", phone: "", status: "active" }]));
  localStorage.setItem("erp_machines", "[]"); localStorage.setItem("erp_outward", "[]"); localStorage.setItem("erp_inward", "[]");
};
const { b, p, errs } = await launch(seed, { width: 1300, height: 900 });
p.on("dialog", (d) => { errs.push(`native dialog: ${d.message().slice(0, 80)}`); d.dismiss().catch(() => {}); });
await loginAdmin(p);
const go = async (name) => { await p.evaluate((n) => { const x = [...document.querySelectorAll("nav button, nav a, aside button, aside a, button, a")].find((e) => new RegExp("^" + n).test((e.textContent || "").trim())); if (x) x.click(); }, name); await settle(p, 1200); };
const stock = async (code) => { const all = (await ls(p, "erp_items")) || {}; for (const a of Object.values(all)) { const f = (a || []).find((i) => i.code === code); if (f) return f.stock; } return null; };
const pick = async (code) => { const i = p.locator('main input[aria-label="Item"]').first(); await i.click(); await i.fill(code); await p.waitForTimeout(250); await i.press("Enter"); await p.waitForTimeout(150); };
const burst = (re, n = 3) => p.evaluate(([src, n]) => { const r = new RegExp(src); const bt = [...document.querySelectorAll("button")].filter((e) => e.offsetParent).find((x) => r.test(x.innerText.trim())); for (let i = 0; i < n; i++) bt && bt.click(); return !!bt; }, [re.source, n]);
const bodyText = () => p.locator("body").innerText();

// ── 1. Inward ────────────────────────────────────────────────────────────────
await go("Inward");
const qtyIn = p.locator('main input[aria-label="Quantity"]');
await pick("BOLT-M8"); await qtyIn.fill("7");
ok("Inward: Submit button found for the burst", await burst(/Submit Inward/));
await settle(p, 1200);
ok("Inward: 3 clicks in one task → stock +7 once", (await stock("BOLT-M8")) === 107, `stock=${await stock("BOLT-M8")}`);
ok("Inward: 3 clicks in one task → one inward row", ((await ls(p, "erp_inward")) || []).length === 1, `rows=${((await ls(p, "erp_inward")) || []).length}`);

await pick("BOLT-M8"); await qtyIn.fill("2.5"); await p.getByRole("button", { name: /Submit Inward/ }).click(); await settle(p, 600);
ok("Inward: 2.5 Nos refused with an inline message", /counted in whole numbers/.test(await bodyText()) && (await stock("BOLT-M8")) === 107);
ok("Inward: the Quantity box is flagged (red + shake)", await p.locator("[data-inward-qty].field-bad").count() === 1);
await qtyIn.fill("99999999999999"); await p.getByRole("button", { name: /Submit Inward/ }).click(); await settle(p, 600);
ok("Inward: 99999999999999 refused (max 1,000,000)", /too large/.test(await bodyText()) && (await stock("BOLT-M8")) === 107);

await p.getByRole("button", { name: "Clear" }).first().click(); await settle(p, 300);
const vend = p.locator('main input[aria-label="Vendor"]');
await vend.click(); await vend.fill("Zeta Unknown"); await p.locator("main h2").first().click(); await settle(p, 300);
await pick("GREASE"); await qtyIn.fill("1"); await p.getByRole("button", { name: /Submit Inward/ }).click(); await settle(p, 600);
ok("Inward: typed-not-picked vendor → 'Pick a vendor from the list or add a new one'", /Pick a vendor from the list or add a new one/.test(await bodyText()));
ok("Inward: …and nothing was saved as vendor '—'", ((await ls(p, "erp_inward")) || []).length === 1 && (await stock("GREASE")) === 5);
await vend.click(); await vend.fill("acme tools"); await p.locator("main h2").first().click(); await settle(p, 300);
await p.getByRole("button", { name: /Submit Inward/ }).click(); await settle(p, 800);
const inw = (await ls(p, "erp_inward")) || [];
ok("Inward: a typed exact vendor name is used (saved as Acme Tools)", inw.length === 2 && inw[0].vendor === "Acme Tools", JSON.stringify(inw[0] && inw[0].vendor));

await pick("GREASE"); await qtyIn.fill("4"); await p.waitForTimeout(300);
await p.reload({ waitUntil: "networkidle" }); await settle(p, 1500);
if (await p.locator("#login-username").count()) await loginAdmin(p);
await go("Inward");
ok("Inward: half-filled form survives a refresh (qty 4 restored + note)",
  (await p.locator('main input[aria-label="Quantity"]').inputValue()) === "4" && await p.locator("[data-inward-draft-restored]").count() === 1);
await p.getByRole("button", { name: "Clear" }).first().click(); await settle(p, 300);

// ── 2. Manual Outward ────────────────────────────────────────────────────────
await go("Outward");
const qOut = p.locator('main input[aria-label="Quantity"]');
const outBefore = ((await ls(p, "erp_outward")) || []).length;
await pick("GREASE"); await qOut.fill("6");
ok("Outward: Issue Stock found for the burst", await p.evaluate(() => { const bt = [...document.querySelectorAll("main button")].filter((e) => e.offsetParent && /Issue Stock$/.test(e.innerText.trim())).pop(); for (let i = 0; i < 3; i++) bt && bt.click(); return !!bt; }));
await settle(p, 1200);
const g = await stock("GREASE");
const outRows = ((await ls(p, "erp_outward")) || []).slice(0, ((await ls(p, "erp_outward")) || []).length - outBefore);
ok("Outward: 3 clicks in one task with the full stock (6 Kg) → one row", outRows.length === 1, `rows=${outRows.length}`);
ok("Outward: never more logged than the store had", g === 0 && outRows.reduce((s, r) => s + (r.items || []).reduce((a, i) => a + (Number(i.issueQty) || 0), 0), 0) === 6, `stock=${g}`);
await pick("N-1"); await qOut.fill("0.5"); await p.getByRole("button", { name: /Issue Stock/ }).last().click(); await settle(p, 600);
ok("Outward: 0.5 Nos refused inline, stock unchanged", /counted in whole numbers/.test(await bodyText()) && (await stock("N-1")) === 10);
await p.getByRole("button", { name: "Clear" }).last().click(); await settle(p, 300);

// ── 3. BOM issue → Direct Production ─────────────────────────────────────────
const openIssue = async (serial) => {
  await p.getByText("Open BOM").first().click(); await settle(p, 800);
  await p.locator("input:visible").first().fill(serial);
  await p.getByRole("button", { name: /Proceed to Issue/ }).click(); await settle(p, 900);
};
await openIssue("SN-778");
const nums = p.locator(".bom-drawer input[type=number]:visible");
await nums.nth(0).fill("-4"); await settle(p, 400);
ok("BOM issue: negative quantity shows 'cannot be negative' (not a silent 0)", /cannot be negative/.test(await bodyText()));
await nums.nth(0).fill("4"); await settle(p, 300);
const n0 = await stock("N-1"), b0 = await stock("BOLT-M8");
for (const re of [/^Issue Stock$/, /Confirm Issue/, /Save Durations/]) {
  const has = await p.evaluate((src) => [...document.querySelectorAll("button")].some((x) => x.offsetParent && new RegExp(src).test(x.innerText.trim())), re.source);
  if (has) { await burst(re, 1); await settle(p, 900); }
}
ok("BOM issue: destination popup open", await p.locator('[data-dest="direct"]').count() === 1);
await p.evaluate(() => { const bt = document.querySelector('[data-dest="direct"]'); for (let i = 0; i < 3; i++) bt && bt.click(); });
await settle(p, 1500);
const ms = ((await ls(p, "erp_machines")) || []).filter((m) => m.serialNo === "SN-778");
ok("Direct Production: 3 clicks in one task → ONE machine", ms.length === 1, `machines=${ms.length}`);
ok("Direct Production: stock issued once (N-1 −4, BOLT −8)", (await stock("N-1")) === n0 - 4 && (await stock("BOLT-M8")) === b0 - 8, `N-1 ${n0}->${await stock("N-1")} BOLT ${b0}->${await stock("BOLT-M8")}`);
ok("Direct Production: one BOM outward row", ((await ls(p, "erp_outward")) || []).filter((o) => o.type === "bom" && o.serialNo === "SN-778").length === 1);

// ── 4. Phone Back ────────────────────────────────────────────────────────────
await p.setViewportSize({ width: 360, height: 640 }); await settle(p, 600);
const url = p.url();
await openIssue("SN-BACK-1");
await p.goBack(); await settle(p, 700);
ok("BOM issue + Back → in-page 'Discard this entry?', still in the ERP", p.url() === url && await p.locator("[data-discard-confirm]").count() === 1 && await p.locator(".bom-drawer").count() === 1);
await p.locator("[data-discard-keep]").click(); await settle(p, 300);
ok("Keep editing → the BOM issue screen stays", await p.locator(".bom-drawer").count() === 1 && await p.locator("[data-discard-confirm]").count() === 0);
await p.goBack(); await settle(p, 700);
await p.locator("[data-discard-yes]").click(); await settle(p, 500);
ok("Back again → Discard → screen closed, nothing issued, still in the ERP", await p.locator(".bom-drawer").count() === 0 && p.url() === url
  && ((await ls(p, "erp_machines")) || []).every((m) => m.serialNo !== "SN-BACK-1"));

await go("Order Pipeline");
await p.getByRole("button", { name: /\+ New PO/ }).first().click(); await settle(p, 700);
await p.locator('input[placeholder="Qty"]:visible').first().fill("7").catch(() => {});
await p.goBack(); await settle(p, 700);
ok("New PO + Back → in-page 'Discard this entry?', PO still open", p.url() === url && await p.locator("[data-discard-confirm]").count() === 1
  && await p.locator('[role="dialog"][aria-label="Create purchase order"]').count() === 1);
await p.locator("[data-discard-yes]").click(); await settle(p, 500);
ok("Discard → PO closed, still in the ERP", await p.locator('[role="dialog"][aria-label="Create purchase order"]').count() === 0 && p.url() === url && await p.locator("#login-username").count() === 0);

// No trap: Back twice (no tap on the box) leaves the screen, still in the ERP.
await go("Outward");
await openIssue("SN-BACK-2");
await p.goBack(); await settle(p, 600);
ok("BOM issue: first Back asks", await p.locator("[data-discard-confirm]").count() === 1);
await p.goBack(); await settle(p, 700);
ok("BOM issue: second Back leaves the screen (no trap), still in the ERP", await p.locator(".bom-drawer").count() === 0
  && await p.locator("[data-discard-confirm]").count() === 0 && p.url() === url && await p.locator("#login-username").count() === 0);

// Desktop: the guard is off (no history entry, no "Discard this entry?").
await p.setViewportSize({ width: 1300, height: 900 }); await settle(p, 600);
await go("Order Pipeline");
const hBefore = await p.evaluate(() => history.length);
await p.getByRole("button", { name: /\+ New PO/ }).first().click(); await settle(p, 700);
ok("Desktop: opening New PO adds no history entry", (await p.evaluate(() => history.length)) === hBefore);
await p.keyboard.press("Escape"); await settle(p, 400);

ok("no page errors and no native confirm/alert", errs.length === 0, errs.join(" | "));
await done(b);
