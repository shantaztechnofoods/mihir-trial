// Keyboard access for clickable rows / cards (2026-12-07). Tab reaches the Outward BOM card,
// Enter and Space open the SAME serial popup a mouse click opens; Enter on the card's own
// ⋮ button does not open it; the focus ring shows for keyboard focus only. Same for an
// Item Master row (opens the item detail popup). Local-mode UI against a production build.
// LOCAL TEST DATA ONLY.
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
const BASE = process.env.E2E_BASE || "http://localhost:5183/";
const b = await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const results = [];
const ok = (name, cond, note = "") => { results.push([!!cond, name]); console.log(`${cond ? "PASS" : "FAIL"}  ${name}${note ? "  — " + note : ""}`); };
const seed = () => {
  const enc = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: enc("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  const it = (id, code, name) => ({ id, code, name, unit: "Nos", stock: 50, min: 1, status: "safe", trend: [50, 50, 50, 50, 50], history: [], isCritical: false, outwardInputType: "checkbox", checkPoints: [] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it(1, "NC-1", "Bolt set")] }));
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "X-1": { label: "Test Machine", items: [{ code: "NC-1", qty: 2 }] } }));
  localStorage.setItem("erp_machines", "[]"); localStorage.setItem("erp_pending_handover_items", "[]");
};
const errs = [];
const p = await (await b.newContext({ viewport: { width: 1200, height: 1000 } })).newPage();
p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(seed); await p.reload({ waitUntil: "networkidle" });
await p.locator("#login-username").fill("admin"); await p.locator("#login-password").click(); await p.locator("#login-password").fill("admin123");
await p.getByRole("button", { name: "Sign In" }).click(); await p.waitForTimeout(1500);
const goTo = async (label) => { await p.locator("button, a").filter({ hasText: new RegExp("^" + label) }).first().click(); await p.waitForTimeout(1000); };
// Press Tab from the top of the page until `sel` has focus (or give up after `max` presses).
const tabTo = async (sel, max = 250) => {
  await p.evaluate(() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); });
  for (let i = 1; i <= max; i++) {
    await p.keyboard.press("Tab");
    if (await p.evaluate((s) => !!document.activeElement?.matches?.(s), sel)) return i;
  }
  return 0;
};
const ring = () => p.evaluate(() => { const cs = getComputedStyle(document.activeElement); return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) || 0 }; });

// ── Outward BOM card ──────────────────────────────────────────────────────────────────
await goTo("Outward");
const CARD = '[data-bom-card="X-1"]';
const serialTitle = p.getByText("X-1 — Test Machine", { exact: true });
const serialInput = p.getByPlaceholder("e.g. SHT-KM10-2024-001");
const cancel = async () => { await p.getByRole("button", { name: "Cancel", exact: true }).click(); await p.waitForTimeout(300); };

ok("BOM card is a named button", await p.getByRole("button", { name: "Open BOM X-1" }).count() === 1);
// role="button" matches index.css `[role="button"] { font-weight: 600 }`; the card must keep its old (inherited) weight.
const sameWeight = (sel) => p.evaluate((s) => { const el = document.querySelector(s); return !!el && getComputedStyle(el).fontWeight === getComputedStyle(el.parentElement).fontWeight; }, sel);
ok("BOM card text weight unchanged (inherits, not 600)", await sameWeight(CARD));
// Mouse first: what does a click open?
await p.locator(CARD).click({ position: { x: 20, y: 20 } }); await p.waitForTimeout(400);
const clickOpened = await serialTitle.isVisible().catch(() => false);
const clickText = clickOpened ? await p.locator(".modal-backdrop").last().innerText() : "";
ok("mouse click on the BOM card opens the serial popup", clickOpened);
ok("no focus ring after a mouse click on the card", await p.evaluate((s) => !document.querySelector(s)?.matches(":focus-visible"), CARD));
if (clickOpened) await cancel();

const presses = await tabTo(CARD);
ok("Tab reaches the BOM card", presses > 0, `after ${presses} Tab presses`);
const r = await ring();
ok("focused BOM card shows the existing focus ring", r.style !== "none" && r.width >= 2, JSON.stringify(r));
await p.keyboard.press("Enter"); await p.waitForTimeout(400);
ok("Enter on the BOM card opens the serial popup", await serialTitle.isVisible().catch(() => false));
ok("Enter opens the same popup as a click", clickText && (await p.locator(".modal-backdrop").last().innerText()) === clickText);
ok("serial box is focused and empty (Enter did not leak into it)", await serialInput.evaluate((el) => el === document.activeElement && el.value === ""));
await cancel();

await p.locator(CARD).focus();
await p.keyboard.press(" "); await p.waitForTimeout(400);
ok("Space on the BOM card opens the serial popup", await serialTitle.isVisible().catch(() => false));
ok("serial box is empty after Space", (await serialInput.inputValue().catch(() => "x")) === "");
await cancel();

await p.locator(CARD).getByRole("button", { name: "BOM actions" }).focus();
await p.keyboard.press("Enter"); await p.waitForTimeout(300);
ok("Enter on the card's ⋮ button opens its menu, not the serial popup",
   (await serialTitle.count()) === 0 && await p.locator(CARD).getByRole("menu").count() === 1);
await p.keyboard.press("Escape"); await p.locator(CARD).getByRole("button", { name: "BOM actions" }).click().catch(() => {}); await p.waitForTimeout(200);

// ── Item Master row ───────────────────────────────────────────────────────────────────
await goTo("Item Master");
const ROW = 'tr[role="button"][aria-label="NC-1 Bolt set: open item details"]';
const backdrops = () => p.locator(".modal-backdrop").count();
ok("Item Master row text weight unchanged (inherits, not 600)", await sameWeight(ROW));
const before = await backdrops();
await p.locator(ROW).click({ position: { x: 10, y: 10 } }); await p.waitForTimeout(400);
const clickedOpen = (await backdrops()) > before;
const rowClickText = clickedOpen ? await p.locator(".modal-backdrop").last().innerText() : "";
ok("mouse click on an Item Master row opens the item popup", clickedOpen);
if (clickedOpen) { await p.keyboard.press("Escape"); await p.waitForTimeout(300); if ((await backdrops()) > before) { await p.locator(".modal-backdrop").last().click({ position: { x: 5, y: 5 } }); await p.waitForTimeout(300); } }
ok("item popup closed again", (await backdrops()) === before);
const rowPresses = await tabTo(ROW);
ok("Tab reaches the Item Master row", rowPresses > 0, `after ${rowPresses} Tab presses`);
const rr = await ring();
ok("focused row shows the existing focus ring", rr.style !== "none" && rr.width >= 2, JSON.stringify(rr));
await p.keyboard.press("Enter"); await p.waitForTimeout(400);
ok("Enter on the row opens the same item popup as a click",
   (await backdrops()) > before && (await p.locator(".modal-backdrop").last().innerText()) === rowClickText);

ok("no page errors", errs.length === 0, errs.join(" | "));
await b.close();
const failed = results.filter(([g]) => !g).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
