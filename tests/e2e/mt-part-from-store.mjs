// 2026-12-24 (owner chat ~15:40 "fix the mistakes as you go"; fix/mt-bugs-a-1224, PR #737 watcher item 4):
// "Part received" on a part the store already holds issues it from stock (Issue now) — never a second inward.
//   - the dialog shows "Issues N from stock" and NO quantity box / verification / signature
//   - Confirm: stock goes down by the owed qty ONCE, the job is completed, no receipt is booked into stock
//   - "Came straight from the supplier" brings the normal Part received form back
// Real Machine Tracker screen, localStorage-mode build. LOCAL TEST DATA ONLY.
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, login, makeOk, ls, settle, track, revealInMore } from "./lib/helpers.mjs";
import { FIXED_WORKING_NOW } from "./lib/clock.mjs";

const seed = () => {
  const ago = (m) => new Date(Date.now() - m * 60e3).toISOString();
  const pwd = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pwd("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "N-1", qty: 4 }] } }));
  const base = { bomKey: "M-10", bomLabel: "Kneading Machine 10kg", status: "active", createdDate: "28 Oct 2026" };
  localStorage.setItem("erp_machines", JSON.stringify([
    { ...base, id: 1, serialNo: "SN-301", stage: "Mechanical", currentDepartment: "Mechanical", departmentEnteredAt: ago(60), history: [] },
  ]));
  localStorage.setItem("erp_handovers", "[]");
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    { id: 61, machineId: 1, description: "Part not issued at BOM Outward: Gearbox", itemCode: "GBX", itemName: "Gearbox", qty: 2, assignedDepartment: "Stores", raisedInDepartment: "Stores", kind: "owed", status: "open", raisedAt: ago(90), reason: "short in store", receivedQty: 0, receipts: [] },
    { id: 62, machineId: 1, description: "Part not issued at BOM Outward: Gearbox", itemCode: "GBX", itemName: "Gearbox", qty: 1, assignedDepartment: "Stores", raisedInDepartment: "Stores", kind: "owed", status: "open", raisedAt: ago(80), reason: "short in store", receivedQty: 0, receipts: [] },
  ]));
  // the store already holds the Gearbox (the Part arrived bell says "collect from Store")
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "GBX", name: "Gearbox", unit: "Nos", stock: 5, min: 1, status: "safe", trend: [5, 5, 5, 5, 5], history: [], isCritical: false }] }));
  for (const k of ["erp_checklist_templates", "erp_checklist_responses", "erp_dept_ratings", "erp_attachments", "erp_outward", "erp_pending"]) localStorage.setItem(k, "[]");
};

const { ok, done } = makeOk();
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
const errs = [];
const stockOf = async (p) => ((await ls(p, "erp_items")).Mechanical || []).find((i) => i.code === "GBX")?.stock;
const job = async (p, id) => (await ls(p, "erp_pending_handover_items")).find((i) => i.id === id);

for (const [vw, mobile] of [[{ width: 1440, height: 900 }, false], [{ width: 390, height: 844 }, true]]) {
  const tag = `[${vw.width}]`;
  const ctx = await b.newContext({ viewport: vw, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.clock.install({ time: FIXED_WORKING_NOW });
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(seed); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").waitFor({ timeout: 15000 });
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  await login(p, "admin", "admin123");
  await p.evaluate(() => { const x = [...document.querySelectorAll("button, a")].find((e) => /^Machine Tracker/.test((e.textContent || "").trim())); if (x) x.click(); });
  await settle(p, 1500);

  await (await revealInMore(p, '[data-card-jobs="1"]')).click(); await settle(p, 800);
  const row = (id) => p.locator(`[data-jobs-drawer] [data-job-row="${id}"]`);

  // job 61: in stock → issued from stock
  await row(61).locator("button", { hasText: /Part received/ }).click(); await settle(p, 600);
  ok(`${tag} in store: "Issues 2 from stock" shown`, (await p.locator("[data-receive-issue-line]").innerText().catch(() => "")).trim() === "Issues 2 from stock");
  ok(`${tag} in store: no quantity box, no verification, no signature`,
    await p.locator("[data-receive-qty-box]").count() === 0 && await p.locator("[data-receive-verify]").count() === 0 && await p.locator("[data-receive-sign]").count() === 0);
  ok(`${tag} in store: Confirm is enabled`, await p.locator("[data-job-submit]").isEnabled());
  await p.locator("[data-job-submit]").click(); await settle(p, 1200);
  const j61 = await job(p, 61);
  ok(`${tag} issued once: stock 5 → 3`, await stockOf(p) === 3, String(await stockOf(p)));
  ok(`${tag} job completed, no receipt booked into stock`, j61.status === "resolved" && !(j61.receipts || []).length, JSON.stringify({ s: j61.status, r: (j61.receipts || []).length }));

  // job 62: supplier tick brings the normal Part received form back
  await row(62).locator("button", { hasText: /Part received/ }).click(); await settle(p, 600);
  ok(`${tag} job 62 also offers the store issue`, await p.locator("[data-receive-issue-line]").count() === 1);
  await p.locator("[data-receive-from-supplier]").check(); await settle(p, 300);
  ok(`${tag} supplier tick: the receipt form is back, the issue line goes`,
    await p.locator("[data-receive-qty-box]").count() === 1 && await p.locator("[data-receive-sign]").count() === 1 && await p.locator("[data-receive-issue-line]").count() === 0);
  ok(`${tag} supplier wording: only the received quantity is added to stock`, /the received quantity is added to stock/.test(await p.locator("[data-receive-in-store]").innerText()));
  await ctx.close();
}
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
