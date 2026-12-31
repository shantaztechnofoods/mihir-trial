// Store desk in Machine Tracker + "To give" list (owner 2026-12-31 10:16 + 10:25; rule 44 reworded).
// LOCAL TEST DATA ONLY (VITE_USE_SUPABASE=false build). The Store Manager role is given Machine Tracker with
// accept / finish off, exactly like Live's role (Role Management). At 1366 and 390:
//  a. Machine Tracker shows the store desk (To give + machines by department), never "No department assigned";
//  b. no production action for the store: no Accept / Finish / Put on hold / Report Issue / Change stage button;
//  c. the Production Rack View shows with Fill Rack;
//  d. tapping a department lists its machines (view only);
//  e. To give lists every open part owed by Stores: in stock -> Issue now (with a confirm step), else Waiting for stock;
//  f. Pending Stock shows the same To give list; Open Pending Stock goes there;
//  g. the default Store Manager (no Machine Tracker page) is unchanged; Production / Assembly logins are unchanged.
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, track, settle, waitSignedIn } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const rv = fs.readFileSync(new URL("./role-visibility.mjs", import.meta.url), "utf8");
const seedSrc = rv.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));

const extra = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const jobs = JSON.parse(localStorage.getItem("erp_pending_handover_items") || "[]");
  jobs.push({ id: 31, machineId: 1, description: "Part not issued at BOM Outward: Bolt M8", itemCode: "BOLT-M8", itemName: "Bolt M8", qty: 2, kind: "owed", assignedDepartment: "Stores", raisedInDepartment: "Stores", source: "not_issued", status: "open", raisedAt: h(5), receivedQty: 0, receipts: [] });
  jobs.push({ id: 32, machineId: 3, description: "Part not issued at BOM Outward: Gearbox", itemCode: "GBX", itemName: "Gearbox", qty: 5, kind: "owed", assignedDepartment: "Stores", raisedInDepartment: "Stores", source: "not_issued", status: "open", raisedAt: h(4), receivedQty: 0, receipts: [] });
  localStorage.setItem("erp_pending_handover_items", JSON.stringify(jobs));
};
const giveStoreMT = () => {
  const roles = JSON.parse(localStorage.getItem("erp_roles") || "{}");
  const sm = roles["Store Manager"];
  roles["Store Manager"] = { ...sm, pages: [...sm.pages, "machines"], actions: { ...sm.actions, machines: { ...sm.actions.machines, accept: false, finishTransfer: false, updateStage: false } } };
  localStorage.setItem("erp_roles", JSON.stringify(roles));
};

async function open(user, pass, width, height, storeMT) {
  const phone = width < 768;
  const ctx = await b.newContext({ viewport: { width, height }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(`(${seedSrc})()`); await p.evaluate(extra);
  await p.reload({ waitUntil: "networkidle" }); await p.locator("#login-username").waitFor({ timeout: 15000 });
  if (storeMT) { await p.evaluate(giveStoreMT); await p.reload({ waitUntil: "networkidle" }); await p.locator("#login-username").waitFor({ timeout: 15000 }); }
  await p.locator("#login-username").fill(user); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass);
  await p.getByRole("button", { name: "Sign In" }).click(); await waitSignedIn(p);
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  return { p, ctx, errs, phone };
}
const navTo = async (p, phone, label) => {
  if (phone) { await p.locator("[data-nav-more]:visible, .nav-menu-btn:visible").first().click(); await settle(p, 500); }
  const it = p.locator("aside button.sb-item").filter({ hasText: new RegExp(`^\\s*${label}`) }).first();
  if (!(await it.count())) return false;
  await it.click(); await settle(p, 1500); return true;
};
const visibleButtons = (p, re) => p.evaluate((src) => { const r = new RegExp(src); return [...document.querySelectorAll("main button, main [role=button]")].filter((e) => { const x = e.getBoundingClientRect(); return x.width > 0 && x.height > 0 && r.test((e.innerText || e.getAttribute("aria-label") || "").trim()); }).map((e) => (e.innerText || "").trim().slice(0, 40)); }, re.source);

for (const [W, H] of [[1366, 900], [390, 844]]) {
  const { p, ctx, errs, phone } = await open("store", "store123", W, H, true);
  ok(`${W}: store login with Machine Tracker opens it`, await navTo(p, phone, "Machine Tracker"));
  await p.locator("[data-store-desk]").waitFor({ timeout: 8000 }).catch(() => {});
  ok(`${W}: a. store desk shows, never "No department assigned"`, await p.locator("[data-store-desk]").isVisible() && (await p.locator("[data-staff-no-dept]").count()) === 0);
  const prod = await visibleButtons(p, /^(Accept into|✓ Accept|Finish|Put on hold|Report Issue|Change stage|Send to|Release)/);
  ok(`${W}: b. no production action button for the store`, prod.length === 0, JSON.stringify(prod));
  await p.locator("[data-mt-rack-section]").waitFor({ timeout: 8000 }).catch(() => {});
  ok(`${W}: c. the Production Rack View shows`, await p.locator("[data-mt-rack-section]").isVisible().catch(() => false));
  const fill = await p.locator("[data-mt-rack-section] button", { hasText: /Fill Rack/ }).count();
  ok(`${W}: c. Fill Rack is offered on the rack`, fill > 0, `fill buttons ${fill}`);
  await p.locator('[data-store-dept="Mechanical"]').click(); await settle(p, 400);
  const listed = await p.locator('[data-store-dept-list="Mechanical"] [data-store-machine]').count();
  if (process.env.SHOT_DIR) { await p.locator("[data-store-desk]").scrollIntoViewIfNeeded(); await p.screenshot({ path: `${process.env.SHOT_DIR}/store-desk-${W}.png` }); }
  ok(`${W}: d. tapping Mechanical lists its machines`, listed >= 1, `machines ${listed}`);
  const rows = await p.evaluate(() => [...document.querySelectorAll("[data-store-desk] [data-store-to-give-row]")].map((r) => ({ id: r.getAttribute("data-store-to-give-row"), ready: r.getAttribute("data-ready"), t: r.innerText.replace(/\s+/g, " ").slice(0, 90) })));
  ok(`${W}: e. To give lists both owed parts`, rows.length === 2, JSON.stringify(rows));
  ok(`${W}: e. Bolt in stock -> ready, Gearbox short -> Waiting for stock`, rows.some((r) => r.id === "31" && r.ready === "1") && rows.some((r) => r.id === "32" && r.ready === "0" && /Waiting for stock/.test(r.t)), JSON.stringify(rows));
  ok(`${W}: e. Issue now only on the ready part`, (await p.locator("[data-store-desk] [data-store-give]").count()) === 1);
  await p.locator('[data-store-desk] [data-store-give="31"]').click(); await settle(p, 300);
  ok(`${W}: e. Issue now asks to confirm first (nothing issued yet)`, await p.locator("[data-store-desk] button", { hasText: /^Confirm issue × 2$/ }).isVisible());
  await p.locator("[data-store-desk] button", { hasText: /^Cancel$/ }).first().click(); await settle(p, 300);
  if (phone) ok(`${W}: no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await p.locator("[data-store-open-pending]").click(); await settle(p, 1500);
  ok(`${W}: f. Open Pending Stock goes there and shows To give`, await p.locator("h1, h2").filter({ hasText: /^Pending Stock$/ }).first().isVisible().catch(() => false) && await p.locator("[data-store-to-give]").isVisible());
  ok(`${W}: no page errors`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}

// g. defaults unchanged
{
  const { p, ctx, errs } = await open("store", "store123", 1366, 900, false);
  const mt = await p.locator("aside button.sb-item").filter({ hasText: /^\s*Machine Tracker/ }).count();
  ok("g. default Store Manager still has no Machine Tracker page", mt === 0);
  await navTo(p, false, "Pending Stock");
  ok("g. default Store Manager sees To give in Pending Stock", await p.locator("[data-store-to-give]").isVisible());
  ok("g. no page errors", errs.length === 0, errs.join(" | "));
  await ctx.close();
}
for (const [u, pass] of [["mech", "mech123"], ["staff", "staff123"]]) {
  const { p, ctx, errs } = await open(u, pass, 1366, 900, false);
  await p.waitForTimeout(800);
  ok(`g. ${u}: no store desk (department login unchanged)`, (await p.locator("[data-store-desk]").count()) === 0);
  ok(`g. ${u}: no page errors`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}
await done(b);
