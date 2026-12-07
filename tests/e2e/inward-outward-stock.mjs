// Owner flow (2026-12-07): Inward → stock goes UP → Outward (manual issue) → stock goes DOWN,
// checked end to end on the real screens in one run, so the store's core loop cannot break
// silently. Item Master shows the new number after each step; both logs keep their row; the
// item history and the audit trail record each move; an issue larger than the stock is
// refused and changes nothing. LOCAL TEST DATA ONLY (localStorage-mode build).
import { launch, loginAdmin, ls, makeOk, settle } from "./lib/helpers.mjs";
const { ok, done } = makeOk();

const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  const it = (code, name, unit, stock, min) => ({ id: code, code, name, unit, stock, min, max: 0, status: stock < min ? "low" : "safe", trend: [stock, stock, stock, stock, stock], history: [], location: "R1", lastPurchaseRate: 10, vendor: "", vendorLinks: [] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it("SHAFT-20", "Drive Shaft 20mm", "Nos", 10, 20)], Hardware: [it("WASHER-8", "Washer 8mm", "Nos", 500, 50)] }));
  for (const k of ["erp_inward", "erp_outward", "erp_pending", "erp_machines"]) localStorage.setItem(k, "[]");
};

const { b, p, errs } = await launch(seed, { width: 1440, height: 900 });
await loginAdmin(p);
const nav = async (name) => { await p.locator("button, a").filter({ hasText: name }).first().click(); await settle(p, 1200); };
const item = async (code) => { const all = await ls(p, "erp_items"); for (const arr of Object.values(all)) { const f = arr.find((i) => i.code === code); if (f) return f; } return null; };
const stock = async (code) => (await item(code))?.stock;
const audit = async () => (await ls(p, "erp_audit")) || [];
const row = (code) => p.locator("tr").filter({ has: p.locator("td", { hasText: new RegExp(`^${code}$`) }) }).first();
const rowShows = async (code, n) => new RegExp(`(^|\\D)${n}(\\D|$)`).test(await row(code).innerText());

// ── 1. Item Master shows the starting stock ──
await nav(/^Item Master/);
ok("Item Master shows SHAFT-20 with 10 in stock", await rowShows("SHAFT-20", 10), await row("SHAFT-20").innerText().catch(() => ""));

// ── 2. Inward 15 → stock 25 ──
await nav(/^Inward/);
const pick = async (placeholder, code) => { const box = p.locator(`input[placeholder='${placeholder}']`).first(); await box.click(); await box.fill(code); await settle(p, 400); await box.press("Enter"); await settle(p, 400); };
await pick("Search items by name or code…", "SHAFT-20");
await p.locator("input[placeholder='Enter quantity']").fill("15");
await p.locator("input[placeholder='e.g. INV-2026-0421']").fill("INV-E2E-1");
ok("Inward preview says 10 → 25 before saving", /After Inward[\s\S]*25/i.test(await p.locator("main, body").first().innerText()));
await p.getByRole("button", { name: /Submit Inward/ }).click(); await settle(p, 1200);
ok("stock went UP: 10 + 15 = 25", (await stock("SHAFT-20")) === 25, String(await stock("SHAFT-20")));
ok("status moved from low to safe (25 ≥ min 20)", (await item("SHAFT-20")).status === "safe", (await item("SHAFT-20")).status);
const inw = ((await ls(p, "erp_inward")) || []).filter((e) => e.code === "SHAFT-20");
ok("one inward log row: 15 Nos with the invoice note", inw.length === 1 && inw[0].qty === 15 && inw[0].notes === "INV-E2E-1", JSON.stringify(inw));
ok("Inward screen lists the new entry", await p.getByText("INV-E2E-1").count() > 0);
ok("item history records the inward (+15)", ((await item("SHAFT-20")).history || []).some((h) => h.change === 15), JSON.stringify((await item("SHAFT-20")).history));
ok("the other item is untouched", (await stock("WASHER-8")) === 500);

await nav(/^Item Master/);
ok("Item Master now shows 25", await rowShows("SHAFT-20", 25), await row("SHAFT-20").innerText().catch(() => ""));

// ── 3. Outward: an issue larger than the stock is refused ──
await nav(/^Outward/);
const manualPh = "Search inventory item by name or code…";
await pick(manualPh, "SHAFT-20");
const qtyBox = p.locator("input[placeholder='Enter quantity']").last();
await qtyBox.fill("40");
await p.getByRole("button", { name: /Issue Stock/ }).click(); await settle(p, 800);
ok("issuing 40 when 25 are in stock is refused with the available qty", await p.getByText(/Insufficient stock\. Available: 25/).count() > 0);
ok("refused issue leaves stock at 25 and no outward row", (await stock("SHAFT-20")) === 25 && ((await ls(p, "erp_outward")) || []).length === 0);

// ── 4. Outward 7 → stock 18 ──
await qtyBox.fill("7");
await p.getByRole("button", { name: /Issue Stock/ }).click(); await settle(p, 1200);
ok("stock went DOWN: 25 − 7 = 18", (await stock("SHAFT-20")) === 18, String(await stock("SHAFT-20")));
// Wait until the outward row is saved (store write can trail the stock update).
await p.waitForFunction(() => (JSON.parse(localStorage.getItem("erp_outward") || "[]")).length > 0, null, { timeout: 5000 }).catch(() => {});
const outw = ((await ls(p, "erp_outward")) || []).filter((e) => (e.items || []).some((x) => x.code === "SHAFT-20"));
ok("one manual outward row with 7 Nos", outw.length === 1 && outw[0].type === "manual" && outw[0].items[0].issueQty === 7, JSON.stringify(outw));
ok("item history records the outward (−7)", ((await item("SHAFT-20")).history || []).some((h) => h.change === -7), JSON.stringify((await item("SHAFT-20")).history));
ok("status falls back to low (18 < min 20)", (await item("SHAFT-20")).status !== "safe", (await item("SHAFT-20")).status);

await nav(/^Item Master/);
ok("Item Master now shows 18", await rowShows("SHAFT-20", 18), await row("SHAFT-20").innerText().catch(() => ""));

// ── 5. Audit trail ──
const a = await audit();
ok("audit has the manual outward of 7 SHAFT-20", a.some((x) => x.type === "outward_manual" && x.ref === "SHAFT-20"), JSON.stringify(a.map((x) => x.type)));
ok("audit has the inward stock move of SHAFT-20", a.some((x) => /inward/i.test(`${x.type} ${x.module} ${x.action}`) && JSON.stringify(x).includes("SHAFT-20")), JSON.stringify(a.map((x) => [x.type, x.module])));
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
