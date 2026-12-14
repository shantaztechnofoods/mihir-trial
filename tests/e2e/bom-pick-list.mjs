// Picture pick list at BOM issue (idea 6, 2026-12-11). LOCAL TEST DATA ONLY.
// Outward → Open BOM → serial → BOM drawer → "Pick list": parts in rack walking
// order, photo shown, tap ticks (local only, nothing saved), phone-sized targets,
// print shows only the list. Stock, BOM and machines must stay exactly the same.
import { launch, loginAdmin, settle, ls, makeOk } from "./lib/helpers.mjs";

const seed = () => {
  const pwd = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pwd("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  const c = document.createElement("canvas"); c.width = c.height = 48;
  const g = c.getContext("2d"); g.fillStyle = "#15803d"; g.fillRect(0, 0, 48, 48);
  const photo = c.toDataURL("image/png");
  const it = (id, code, name, location, extra = {}) => ({ id, code, name, unit: "Nos", stock: 50, min: 1, status: "safe", trend: [50, 50, 50, 50, 50], history: [], isCritical: false, outwardInputType: "checkbox", checkPoints: [], location, ...extra });
  localStorage.setItem("erp_items", JSON.stringify({
    Mechanical: [it(1, "PK-B", "Bearing", "Rack 10, Bin 1"), it(2, "PK-A", "Axle shaft", "Rack 2, Bin 10", { photo }), it(3, "PK-C", "Cover plate", "")],
    Electrical: [it(4, "PK-D", "Drive cable", "Rack 2, Bin 2", { stock: 1 }), it(5, "PK-E", "End switch", "Rack 1")],
  }));
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "PL-1": { label: "Pick Test Machine", items: [
    { code: "PK-C", qty: 1 }, { code: "PK-B", qty: 2 }, { code: "PK-A", qty: 1 }, { code: "PK-D", qty: 3 }, { code: "PK-E", qty: 1 }] } }));
  localStorage.setItem("erp_machines", "[]"); localStorage.setItem("erp_pending_handover_items", "[]");
};

const { ok, done } = makeOk();
const { b, p, errs } = await launch(seed, { width: 1200, height: 1000 });
const shots = process.env.SHOT_DIR || "/tmp";
await loginAdmin(p);
const before = { items: await ls(p, "erp_items"), boms: await ls(p, "erp_bomdefs"), machines: await ls(p, "erp_machines"), outward: await ls(p, "erp_outward_log") };

await p.locator("button, a").filter({ hasText: /^Outward/ }).first().click(); await settle(p, 1200);
await p.getByText("Open BOM →").first().click(); await settle(p, 800);
await p.locator("input[placeholder^='e.g. SHT']").fill("SN-PICK-1"); await p.getByRole("button", { name: /Proceed to Issue/ }).click(); await settle(p, 1200);

const openBtn = p.locator("[data-bom-pick-list-open]");
ok("BOM drawer shows a Pick list button", await openBtn.count() === 1 && /Pick list/.test(await openBtn.innerText()));
await openBtn.click(); await settle(p, 500);
const list = p.locator("[data-bom-pick-list]");
ok("Pick list opens", await list.count() === 1 && await list.isVisible());
const codes = await p.locator("[data-pick-line]").evaluateAll((els) => els.map((e) => e.getAttribute("data-pick-line")));
ok("parts are in rack walking order (Rack 1 → Rack 2 Bin 2 → Bin 10 → Rack 10 → no location)", JSON.stringify(codes) === JSON.stringify(["PK-E", "PK-D", "PK-A", "PK-B", "PK-C"]), JSON.stringify(codes));
const racks = await p.locator("[data-pick-rack]").evaluateAll((els) => els.map((e) => e.getAttribute("data-pick-rack")));
ok("rack headings in order, no-location group last", JSON.stringify(racks) === JSON.stringify(["Rack 1", "Rack 2", "Rack 10", "No location"]), JSON.stringify(racks));
const rowA = p.locator('[data-pick-line="PK-A"]');
ok("row shows name, code and location", /Axle shaft/.test(await rowA.innerText()) && /PK-A/.test(await rowA.innerText()) && /Rack 2, Bin 10/.test(await rowA.innerText()));
ok("item photo is shown and loads", await rowA.locator("img[data-pick-photo]").evaluate((i) => i.complete && i.naturalWidth > 0).catch(() => false));
ok("qty is BOM qty × units (Drive cable 3)", (await p.locator('[data-pick-line="PK-D"] [data-pick-qty]').innerText()).trim() === "3");
ok("short stock is flagged on the line", /Stock 1/.test(await p.locator('[data-pick-line="PK-D"]').innerText()));

await rowA.click(); await settle(p, 200);
ok("tap ticks the part", (await rowA.getAttribute("aria-pressed")) === "true" && (await p.locator("[data-pick-count]").innerText()).trim() === "1/5");
await rowA.click(); await settle(p, 200);
ok("second tap unticks it", (await rowA.getAttribute("aria-pressed")) === "false" && (await p.locator("[data-pick-count]").innerText()).trim() === "0/5");
await p.locator('[data-pick-line="PK-E"]').click(); await settle(p, 200);

// Phone: big targets, no sideways scroll.
await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 400);
const rowH = await p.locator("[data-pick-line]").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
ok("every row is a big tap target (>= 56px) at 390px", rowH.every((h) => h >= 56), JSON.stringify(rowH));
const cb = await p.locator("[data-pick-close]").boundingBox();
ok("Close is >= 44x44 at 390px", cb && cb.width >= 44 && cb.height >= 44, JSON.stringify(cb));
ok("no sideways scroll at 390px", await p.evaluate(() => { const l = document.querySelector("[data-bom-pick-list]"); return document.documentElement.scrollWidth <= window.innerWidth + 1 && l.scrollWidth <= l.clientWidth + 1; }));
const hit = await p.evaluate(() => { const r = document.querySelector('[data-pick-line="PK-C"]'); r.scrollIntoView({ block: "center" }); const b = r.getBoundingClientRect(); const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!e && r.contains(e); });
ok("last row is reachable and on top at 390px", hit);
await p.screenshot({ path: `${shots}/bom-pick-list-390.png` });

// Print: only the list shows.
await p.emulateMedia({ media: "print" }); await settle(p, 300);
const pr = await p.evaluate(() => ({
  root: getComputedStyle(document.getElementById("root")).display,
  list: getComputedStyle(document.querySelector("[data-bom-pick-list]")).display,
  box: getComputedStyle(document.querySelector(".bpl-print-box")).display,
  close: getComputedStyle(document.querySelector("[data-pick-close]")).display,
}));
ok("print hides the app and shows only the pick list with tick boxes", pr.root === "none" && pr.list !== "none" && pr.box === "block" && pr.close === "none", JSON.stringify(pr));
await p.emulateMedia({ media: "screen" }); await settle(p, 200);
await p.setViewportSize({ width: 1200, height: 1000 }); await settle(p, 300);

await p.locator("[data-pick-close]").click(); await settle(p, 300);
ok("Close returns to the BOM drawer (still open)", await list.count() === 0 && await openBtn.count() === 1);
await openBtn.click(); await settle(p, 300);
ok("ticks are not kept after closing (local only)", (await p.locator("[data-pick-count]").innerText()).trim() === "0/5");
await p.keyboard.press("Escape"); await settle(p, 300);
ok("Escape closes only the pick list", await list.count() === 0 && await openBtn.count() === 1);

const after = { items: await ls(p, "erp_items"), boms: await ls(p, "erp_bomdefs"), machines: await ls(p, "erp_machines"), outward: await ls(p, "erp_outward_log") };
ok("no stock, BOM, machine or outward change", JSON.stringify(before) === JSON.stringify(after));
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
