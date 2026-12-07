// Settings: a clear or change back after a save in the SAME visit is kept (2026-12-07, PR #520).
// The holiday entry box puts form-only keys in the form that the save drops, so the form's
// starting copy used to stay at page-open; a later clear back to that value looked "untouched"
// and the saved value won (the field snapped back with "Saved" shown).
// Also: a key another tab saved while this form had edits is still kept.
// LOCAL TEST DATA ONLY (localStorage-mode build; tab B's write = "another admin").
import { launch, loginAdmin, makeOk, settle, BASE } from "./lib/helpers.mjs";
const { ok, done } = makeOk();
const { b, p, errs } = await launch(null, { width: 1280, height: 900 });
await loginAdmin(p);
const stored = () => p.evaluate(() => JSON.parse(localStorage.getItem("erp_settings") || "{}"));
const tab = async (re) => { await p.locator("button").filter({ hasText: re }).first().click(); await settle(p, 500); };
const save = async () => { await p.locator("button").filter({ hasText: /Save Changes/ }).first().click(); await settle(p, 1200); };
const footer = () => p.locator('input[placeholder^="e.g. This is a computer-generated report"]');
const currency = () => p.locator("select").filter({ has: p.locator('option[value="USD ($)"]') }).first();

await p.locator("button, a").filter({ hasText: /^Settings$/ }).first().click(); await settle(p, 1000);
// 1. Use the holiday box (form-only keys) and save.
await tab(/Department Workflow/);
await p.locator('input[aria-label="Holiday date"]').fill("2027-01-26");
await p.locator('input[aria-label="Holiday name"]').fill("Republic Day");
await p.locator("button").filter({ hasText: /\+ Add holiday/ }).first().click(); await settle(p, 400);
await save();
ok("holiday saved", JSON.stringify(await stored()).includes("2027-01-26"));

// 2. Footer: set, save, clear back to the page-open value, save.
await tab(/Report Settings/);
const orig = await footer().inputValue();
await footer().fill("TEMP NOTE"); await save();
ok("footer set and saved", (await stored()).report?.footerNote === "TEMP NOTE");
await footer().fill(orig); await save();
ok("deliberate clear after a save in the same visit is stored", (await stored()).report?.footerNote === orig, JSON.stringify((await stored()).report?.footerNote));
ok("the form keeps showing the cleared value", (await footer().inputValue()) === orig, JSON.stringify(await footer().inputValue()));

// 3. Currency: change, save, change back, save.
await tab(/Inventory/);
const cur0 = await currency().inputValue();
await currency().selectOption("GBP (£)"); await save();
await currency().selectOption(cur0); await save();
ok("change back to the earlier value after a save is stored", (await stored()).currency === cur0, (await stored()).currency);

// 4. Another tab saves a key while this form has edits: both survive.
await currency().selectOption("USD ($)");
const B = await p.context().newPage(); await B.goto(BASE, { waitUntil: "domcontentloaded" });
await B.evaluate(() => { const s = JSON.parse(localStorage.getItem("erp_settings") || "{}"); localStorage.setItem("erp_settings", JSON.stringify({ ...s, waGroupNumbers: "919800000001" })); });
await B.close(); await p.waitForTimeout(800);
await save();
const s = await stored();
ok("this form's edit and the other tab's key are both saved", s.currency === "USD ($)" && s.waGroupNumbers === "919800000001", `${s.currency} ${s.waGroupNumbers}`);
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
