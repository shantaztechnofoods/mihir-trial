// Stores as an assignee + who wrote each pending job (owner 2026-12-31 17:04 / 17:21 / 17:23:
// "मैकेनिकल से मैंने करवाई थी कंप्लेंट रेज, के पतरा नहीं है। तो असेंबली वालों को क्यों आई नोटिफिकेशन ... उसमें स्टोर का नाम
// भी डाल दो"). LOCAL TEST DATA ONLY (VITE_USE_SUPABASE=false build). At 1366 and 390:
//  a. Mechanical (mech) opens Report Issue on its machine: "Who must do it" offers Stores (part needed);
//     typing "sheet missing" picks Stores by itself; sending says "Stores called";
//  b. the job is saved for Stores, kind fault, raised in Mechanical by mech (no database change);
//  c. Work to complete on mech's screen lists it under "I raised" with "From Mechanical · Ramesh";
//  d. the Assembly login gets no "Stores called" bell row (it is not theirs); the store login does;
//  e. the store desk lists it under "Part missing — no item code" with who / when / S/N, and
//     Give / Close (confirm step) closes it through the existing Part received;
//  f. no sideways scroll on the phone, no page errors.
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, track, settle, waitSignedIn } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const rv = fs.readFileSync(new URL("./role-visibility.mjs", import.meta.url), "utf8");
const seedSrc = rv.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
const SHOT = "/mnt/user-data/outputs/pending-stores-1231";
let canShot = !!process.env.SHOT_ALL || fs.existsSync("/mnt/user-data/outputs");
try { if (canShot) fs.mkdirSync(SHOT, { recursive: true }); } catch { canShot = false; /* no output folder on CI */ }
const shot = async (p, name) => { if (!canShot) return; try { await p.screenshot({ path: `${SHOT}/${name}.png` }); } catch { /* ignore */ } };

const giveStoreMT = () => {
  const roles = JSON.parse(localStorage.getItem("erp_roles") || "{}");
  const sm = roles["Store Manager"];
  roles["Store Manager"] = { ...sm, pages: [...sm.pages, "machines"], actions: { ...sm.actions, machines: { ...sm.actions.machines, accept: false, finishTransfer: false, updateStage: false } } };
  localStorage.setItem("erp_roles", JSON.stringify(roles));
};

// One browser context per width; the localStorage data carries over between the logins.
async function context(width, height) {
  const phone = width < 768;
  const ctx = await b.newContext({ viewport: { width, height }, ...(phone ? { isMobile: true, hasTouch: true } : {}), ...(phone && canShot ? { recordVideo: { dir: `${SHOT}/video`, size: { width, height } } } : {}) });
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(`(${seedSrc})()`);
  await p.reload({ waitUntil: "networkidle" }); await p.locator("#login-username").waitFor({ timeout: 15000 });
  await p.evaluate(giveStoreMT); await p.reload({ waitUntil: "networkidle" });
  return { p, ctx, errs, phone };
}
async function login(p, user, pass) {
  await p.evaluate(() => { for (const k of Object.keys(sessionStorage)) sessionStorage.removeItem(k); for (const k of Object.keys(localStorage)) if (/session|current_user|auth/i.test(k) && !/erp_users|erp_roles/.test(k)) localStorage.removeItem(k); });
  await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").waitFor({ timeout: 15000 });
  await p.locator("#login-username").fill(user); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass);
  await p.getByRole("button", { name: "Sign In" }).click(); await waitSignedIn(p);
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
}
const navTo = async (p, phone, label) => {
  if (phone) { await p.locator("[data-nav-more]:visible, .nav-menu-btn:visible").first().click(); await settle(p, 500); }
  const it = p.locator("aside button.sb-item").filter({ hasText: new RegExp(`^\\s*${label}`) }).first();
  if (!(await it.count())) return false;
  await it.click(); await settle(p, 1500); return true;
};
const jobs = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("erp_pending_handover_items") || "[]"));
const bellText = (p) => p.evaluate(() => {
  const n = JSON.parse(localStorage.getItem("erp_pending_handover_items") || "[]").length;
  return { n, text: [...document.querySelectorAll("[data-notif-item], [data-notification], .notif-item")].map((e) => e.innerText).join(" | ") };
});

for (const [W, H] of [[1366, 900], [390, 844]]) {
  const { p, ctx, errs, phone } = await context(W, H);
  // ── a. Mechanical reports "sheet missing" ──
  await login(p, "mech", "mech123");
  ok(`${W}: mech opens Machine Tracker`, await navTo(p, phone, "Machine Tracker"));
  const rb = p.locator('[data-staff-issue="1"]').first();
  await rb.waitFor({ timeout: 10000 }).catch(() => {});
  ok(`${W}: a. Report Issue on SN-101 (Mechanical)`, await rb.isVisible().catch(() => false));
  await rb.scrollIntoViewIfNeeded().catch(() => {}); await rb.click(); await settle(p, 900);
  await p.locator("#raise-desc").waitFor({ timeout: 8000 }).catch(() => {});
  const opts = await p.locator("#raise-dept option").allInnerTexts();
  ok(`${W}: a. "Who must do it" offers the other departments and Stores (part needed)`, opts.includes("Stores (part needed)") && opts.includes("Assembly") && !opts.includes("Mechanical"), JSON.stringify(opts));
  await p.locator("#raise-desc").fill("Patra sheet missing for side cover"); await settle(p, 400);
  ok(`${W}: a. "sheet missing" picks Stores by itself`, await p.locator("#raise-dept").inputValue() === "Stores", await p.locator("#raise-dept").inputValue());
  await shot(p, `report-issue-${W}`);
  await p.locator("[data-raise-send]").click(); await settle(p, 1200);
  ok(`${W}: a. the toast says Stores called`, /Stores called/.test(await p.locator("body").innerText()));
  // ── b. saved for Stores ──
  const j = (await jobs(p)).find((x) => /Patra sheet missing/.test(x.description || ""));
  ok(`${W}: b. job saved for Stores, kind fault, raised in Mechanical by mech`, !!j && j.assignedDepartment === "Stores" && j.kind === "fault" && j.raisedInDepartment === "Mechanical" && !!j.raisedBy, JSON.stringify(j));
  // ── c. Work to complete (mech) ──
  await settle(p, 800);
  const wtc = p.locator("[data-work-to-complete]");
  await wtc.waitFor({ timeout: 8000 }).catch(() => {});
  ok(`${W}: c. Work to complete shows on mech's screen`, await wtc.isVisible().catch(() => false));
  if (await wtc.count()) {
    await p.locator('[data-work-tab="iRaised"]').click(); await settle(p, 300);
    const row = p.locator(`[data-work-row="${j && j.id}"]`);
    const t = await row.innerText().catch(() => "");
    ok(`${W}: c. "I raised" lists it with For Stores · From Mechanical · Ramesh`, /For Stores/.test(t) && /From Mechanical/.test(t) && /Ramesh/.test(t), t.replace(/\s+/g, " "));
    const box = await p.locator('[data-work-tab="iRaised"]').boundingBox();
    ok(`${W}: c. tabs are at least 44 px tall`, !!box && box.height >= 44, JSON.stringify(box));
    await wtc.scrollIntoViewIfNeeded(); await shot(p, `work-to-complete-${W}`);
  }
  if (phone) ok(`${W}: f. no sideways scroll (mech)`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

  // ── d. bell: Assembly gets nothing, store gets the call ──
  await login(p, "staff", "staff123"); await settle(p, 1200);
  const a = await p.evaluate(() => document.body.innerText);
  ok(`${W}: d. Assembly sees no "Stores called" for the sheet`, !/Stores called: M-10 · S\/N SN-101/.test(a));
  await login(p, "store", "store123");
  ok(`${W}: store opens Machine Tracker`, await navTo(p, phone, "Machine Tracker"));
  // ── e. store desk: Part missing — no item code ──
  const free = p.locator("[data-store-free-parts]");
  await free.waitFor({ timeout: 10000 }).catch(() => {});
  ok(`${W}: e. "Part missing — no item code" shows on the store desk`, await free.isVisible().catch(() => false));
  const fr = p.locator(`[data-store-free-row="${j && j.id}"]`);
  const ft = (await fr.innerText().catch(() => "")).replace(/\s+/g, " ");
  ok(`${W}: e. the row says what, from Mechanical, who, and the S/N`, /Patra sheet missing/.test(ft) && /From Mechanical/.test(ft) && /Ramesh/.test(ft) && /S\/N SN-101/.test(ft), ft);
  await fr.scrollIntoViewIfNeeded().catch(() => {}); await shot(p, `store-free-parts-${W}`);
  const give = p.locator(`[data-store-free-give="${j && j.id}"]`);
  ok(`${W}: e. Give / Close is offered (44 px)`, await give.isVisible().catch(() => false) && ((await give.boundingBox())?.height || 0) >= 44);
  if (await give.count()) {
    await give.click(); await settle(p, 300);
    ok(`${W}: e. it asks to confirm first`, await p.locator(`[data-store-free-confirm="${j.id}"]`).isVisible());
    await p.locator(`[data-store-free-confirm="${j.id}"]`).click(); await settle(p, 1500);
    const after = (await jobs(p)).find((x) => String(x.id) === String(j.id));
    ok(`${W}: e. the job is received (closed for the store list)`, !!after && !!after.receivedAt, JSON.stringify(after && { status: after.status, receivedAt: after.receivedAt }));
    ok(`${W}: e. the row leaves the list`, await p.locator(`[data-store-free-row="${j.id}"]`).count() === 0);
  }
  const mrow = p.locator('[data-store-dept="Mechanical"]');
  if (await mrow.count()) { await mrow.click(); await settle(p, 400); }
  if (phone) ok(`${W}: f. no sideways scroll (store)`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  ok(`${W}: f. no page errors`, errs.length === 0, errs.join(" | "));
  await ctx.close();
}
await done(b);
