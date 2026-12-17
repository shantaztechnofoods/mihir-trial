// Data-safety hunt #11 (2026-12-17, owner 16:40) — Vendor import never creates a vendor twice.
// LOCAL TEST DATA ONLY.
//
// The import window read the vendor list when the file was chosen; a vendor added meanwhile (on another
// device / tab) was created AGAIN when Import was tapped, and the window closed before the import ran.
// Now the import runs under an in-flight lock, re-checks every row against a FRESH list right before
// writing, and the window stays open ("Importing…") until it is done.
//
// For 390 / 1366 / 1920: admin opens Vendors → Import, picks a one-row file ("Acme Tools", new), then
// "another device" saves Acme Tools (written straight into the vendor store), then Import is tapped:
// exactly ONE Acme Tools must exist (old code: two), the window closes only after the import, no page
// error, no sideways scroll. Staff (Mechanical) at the same widths: no Vendors Import control (unchanged).
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, track, settle } from "./lib/helpers.mjs";
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const { ok, done } = makeOk();
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
const EXPECTED = [/\[BOOT\] Supabase NOT configured/, /Failed to load resource: net::ERR_/];

async function open(user, pass, width) {
  const mobile = width < 500;
  const ctx = await b.newContext({ viewport: { width, height: mobile ? 844 : 900 }, isMobile: mobile, hasTouch: mobile });
  const p = await ctx.newPage(); const errs = [];
  p.on("pageerror", (e) => errs.push("pageerror: " + String(e).slice(0, 200)));
  p.on("console", (m) => { if (m.type() === "error" && !EXPECTED.some((r) => r.test(m.text()))) errs.push("console.error: " + m.text().slice(0, 200)); });
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(`(${seedSrc})()`); await p.evaluate(() => localStorage.setItem("erp_vendors", "[]"));
  await p.reload({ waitUntil: "networkidle" }); await p.waitForTimeout(400);
  await p.locator("#login-username").fill(user); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass);
  await p.getByRole("button", { name: "Sign In" }).click(); await p.locator("#login-username").waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  await settle(p, 1500);
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  return { p, ctx, errs };
}
const gotoPage = async (p, label) => {
  const allPages = p.locator('[aria-label="All pages"]:visible');
  if (await allPages.count()) { await allPages.first().click(); await p.waitForTimeout(400); }
  const item = p.locator("aside button.sb-item").filter({ hasText: new RegExp(`^\\s*${label}`) }).first();
  if (!(await item.count())) return false;
  await item.click(); await settle(p, 1200);
  return true;
};
const vendorsNamed = (p, name) => p.evaluate((n) => JSON.parse(localStorage.getItem("erp_vendors") || "[]").filter((v) => String(v.name).trim().toLowerCase() === n.toLowerCase()).length, name);
const noSideScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const SHOT = process.env.SHOT_DIR || "/tmp";
const CSV = Buffer.from("Vendor Name,Mobile Number\nAcme Tools,9876543210\n");

for (const width of [390, 1366, 1920]) {
  const { p, ctx, errs } = await open("admin", "admin123", width);
  ok(`${width} admin: Vendors opens`, await gotoPage(p, "Vendors"));
  await p.locator("button").filter({ hasText: /^\s*⬆?\s*Import\s*$/ }).first().click();
  const dlg = p.locator("div.rounded-2xl").filter({ hasText: "Import Vendors" }).last();
  await dlg.waitFor({ timeout: 8000 });
  await dlg.locator("input[type=file]").setInputFiles({ name: "vendors.csv", mimeType: "text/csv", buffer: CSV });
  await dlg.getByText(/1 new/).first().waitFor({ timeout: 8000 });
  ok(`${width} admin: preview says Acme Tools is new`, await dlg.getByText("Acme Tools").first().isVisible());
  await p.screenshot({ path: `${SHOT}/import-modal-admin-${width}.png` }).catch(() => {});
  // Another device (a second tab: local mode syncs tabs through the storage event) saves the same
  // vendor while this window is open.
  // The other tab opens a plain same-origin file (a stylesheet), not the app, so nothing there
  // writes its own copy of the list back.
  const cssUrl = await p.evaluate(() => [...document.querySelectorAll("link[rel=stylesheet]")].map((l) => l.href).find((h) => h.startsWith(location.origin)) || location.origin + "/index.html");
  const other = await ctx.newPage();
  await other.goto(cssUrl, { waitUntil: "domcontentloaded" });
  await other.evaluate(() => {
    const list = JSON.parse(localStorage.getItem("erp_vendors") || "[]");
    list.push({ id: "v_other_device", name: "Acme Tools", phone: "", status: "active", priority: "Approved", paymentTerms: "30 days" });
    localStorage.setItem("erp_vendors", JSON.stringify(list));
  });
  await other.close();
  await p.waitForFunction(() => JSON.parse(localStorage.getItem("erp_vendors") || "[]").some((v) => v.id === "v_other_device"), null, { timeout: 5000 }).catch(() => {});
  await settle(p, 600);
  const importBtn = dlg.getByRole("button", { name: /^Import 1 Vendor$/ });
  ok(`${width} admin: Import button visible and inside the screen`, await importBtn.isVisible() && (await importBtn.boundingBox()).x + 10 < width);
  await importBtn.click();
  await dlg.waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  await settle(p, 800);
  ok(`${width} admin: the import window closed after the import finished`, !(await p.getByText("Import Vendors").first().isVisible().catch(() => false)));
  const n = await vendorsNamed(p, "Acme Tools");
  ok(`${width} admin: exactly ONE "Acme Tools" after the import (old code made a second one)`, n === 1, `count ${n}`);
  const merged = await p.evaluate(() => JSON.parse(localStorage.getItem("erp_vendors") || "[]").find((v) => v.name === "Acme Tools"));
  ok(`${width} admin: the existing vendor got the blank mobile filled`, merged && merged.phone === "9876543210", JSON.stringify(merged));
  ok(`${width} admin: no sideways scroll`, await noSideScroll(p));
  ok(`${width} admin: no browser error`, errs.length === 0, errs.join(" ; "));
  await p.screenshot({ path: `${SHOT}/vendors-after-import-admin-${width}.png` }).catch(() => {});
  await ctx.close();

  const s = await open("mech", "mech123", width);
  const opened = await gotoPage(s.p, "Vendors");
  const importVisible = opened ? await s.p.locator("button").filter({ hasText: /^\s*⬆?\s*Import\s*$/ }).first().isVisible().catch(() => false) : false;
  ok(`${width} staff: no Vendor Import control (unchanged)`, !importVisible);
  await s.p.screenshot({ path: `${SHOT}/staff-${opened ? "vendors" : "home"}-${width}.png` }).catch(() => {});
  ok(`${width} staff: no sideways scroll`, await noSideScroll(s.p));
  ok(`${width} staff: no browser error`, s.errs.length === 0, s.errs.join(" ; "));
  await s.ctx.close();
}
await done(b);
