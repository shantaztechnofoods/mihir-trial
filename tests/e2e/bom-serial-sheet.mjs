// 2026-12-23 (MT audit M1) — the BOM "Enter serial" sheet closes like every
// other sheet. Before: Esc and a tap on the dimmed backdrop did nothing, and the
// phone's Back left the ERP (about:blank). Now:
//   * nothing typed → Esc, a backdrop tap or Back closes the sheet; the user stays in the ERP;
//   * a typed serial → Esc / backdrop keep it (never lost by a stray tap);
//     Back asks "Discard this entry?" (Keep editing keeps the serial).
// LOCAL TEST DATA ONLY (localStorage-mode build).
import { launch, loginAdmin, settle, makeOk } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  const it = (code, name, unit, stock) => ({ id: code, code, name, unit, stock, min: 1, max: 0, status: "safe", trend: [stock, stock, stock, stock, stock], history: [], location: "R1", lastPurchaseRate: 10, vendor: "", vendorLinks: [] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it("BOLT-M8", "Bolt M8", "Nos", 100), it("N-1", "Nut N1", "Nos", 10)] }));
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "N-1", qty: 4 }, { code: "BOLT-M8", qty: 8 }] } }));
  localStorage.setItem("erp_machines", "[]"); localStorage.setItem("erp_outward", "[]"); localStorage.setItem("erp_inward", "[]");
};
const { b, p, errs } = await launch(seed, { width: 1300, height: 900 });
p.on("dialog", (d) => { errs.push(`native dialog: ${d.message().slice(0, 80)}`); d.dismiss().catch(() => {}); });
await loginAdmin(p);
await p.evaluate(() => { const x = [...document.querySelectorAll("nav button, nav a, aside button, aside a")].find((e) => /^Outward/.test((e.textContent || "").trim())); if (x) x.click(); });
await settle(p, 1200);

const sheet = () => p.locator("[data-serial-sheet]").count();
const open = async () => { await p.getByText("Open BOM").first().click(); await settle(p, 600); };
const serialBox = () => p.locator('[data-serial-sheet] input').first();

// Desktop: Esc and the backdrop close it (nothing typed)
await open();
ok("desktop: Open BOM opens the serial sheet", await sheet() === 1);
ok("desktop: the sheet is a labelled dialog", await p.locator('[data-serial-sheet] [role=dialog][aria-label^="Enter serial"]').count() === 1);
await p.keyboard.press("Escape"); await settle(p, 400);
ok("desktop: Esc closes the serial sheet", await sheet() === 0);
await open();
await p.mouse.click(8, 8); await settle(p, 400);
ok("desktop: a tap on the dimmed backdrop closes it", await sheet() === 0);
await open();
await serialBox().fill("SN-TYPED-1");
await p.keyboard.press("Escape"); await settle(p, 300);
await p.mouse.click(8, 8); await settle(p, 300);
ok("desktop: with a typed serial, Esc and backdrop keep the sheet and the serial", await sheet() === 1 && (await serialBox().inputValue()) === "SN-TYPED-1");
await p.getByRole("button", { name: /^Cancel$/ }).last().click(); await settle(p, 300);
ok("desktop: Cancel still closes it", await sheet() === 0);

// Phone: Back closes it and stays in the ERP
await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 500);
const url = p.url();
const inApp = async () => p.url() === url && await p.locator("#login-username").count() === 0 && await p.locator("main").count() > 0;
await open();
ok("phone: serial sheet open", await sheet() === 1);
await p.goBack(); await settle(p, 600);
ok("phone: Back closes the serial sheet (nothing typed)", await sheet() === 0);
ok("phone: …and stays in the ERP (not about:blank, not logged out)", await inApp(), p.url());
await open();
await p.keyboard.press("Escape"); await settle(p, 400);
ok("phone: Esc closes it too", await sheet() === 0);
await open();
await p.mouse.click(8, 8); await settle(p, 400);
ok("phone: a backdrop tap closes it", await sheet() === 0);
await open();
await serialBox().fill("SN-TYPED-2");
await p.goBack(); await settle(p, 600);
ok("phone: Back with a typed serial asks 'Discard this entry?'", await p.locator("[data-discard-confirm]").count() === 1 && await sheet() === 1);
await p.keyboard.press("Escape"); await settle(p, 300);
ok("phone: Esc on that question keeps editing (serial kept)", await p.locator("[data-discard-confirm]").count() === 0 && await sheet() === 1 && (await serialBox().inputValue()) === "SN-TYPED-2");
await p.goBack(); await settle(p, 600);
await p.locator("[data-discard-confirm] button", { hasText: /Discard/ }).click(); await settle(p, 400);
ok("phone: Discard closes the sheet and stays in the ERP", await sheet() === 0 && await inApp());
// Proceed still works after all of this
await open();
await serialBox().fill("SN-PROCEED-1");
await p.getByRole("button", { name: /Proceed to Issue/ }).click(); await settle(p, 900);
ok("phone: Proceed to Issue still opens the BOM issue screen", await sheet() === 0 && await p.locator(".bom-drawer").count() > 0);
ok("no page errors / native dialogs", errs.length === 0, errs.join(" | "));
await done(b);
