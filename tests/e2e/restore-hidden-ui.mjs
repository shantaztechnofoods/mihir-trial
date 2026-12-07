// Restore PR (owner yes 2026-12-07 17:29): features hidden / removed without the owner's
// yes come back. LOCAL TEST DATA ONLY. Proves, in the built app:
//   item 11  Item Master ATTENTION panel is open on load (desktop and phone)
//   item 16  Clear Demo Data is visible on a phone (375 px), no sideways scroll
//   item 12  Order Pipeline Low Stock column lists ALL 14 low items, no "+N more"
//   item 9   Store Manager (no Order Pipeline page) sees the PO tiles + Pending PO Approvals card
//   item 10  Production (pages: machines only) gets Low Stock / PO approval / Follow-Up alerts in the bell
//   item 8   Store Manager's ⋮ BOM menu shows View BOM / Duplicate / Archive; Duplicate is refused (no editBOM)
//   item 17  Store Manager issues a BOM without a serial (kit issue): stock goes down, no machine record
import { launch, login, loginAdmin, makeOk, ls, settle } from "./lib/helpers.mjs";

const LOW_N = 14;
const seed = () => {
  const pwd = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pwd("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_store", username: "store", password: pwd("store123"), fullName: "Store Keeper", role: "Store Manager", status: "active" },
    { id: "u_prod", username: "prod", password: pwd("prod123"), fullName: "Prod Worker", role: "Production", status: "active", departments: ["Assembly"] },
  ]));
  localStorage.removeItem("erp_roles");
  const low = Array.from({ length: 14 }, (_, i) => ({ id: 100 + i, code: `LS-${String(i + 1).padStart(2, "0")}`, name: `Low Part ${i + 1}`, unit: "Nos",
    stock: 5, min: 10, status: "warning", trend: [5, 5, 5, 5, 5], history: [], isCritical: false }));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [
    { id: 1, code: "KIT-A", name: "Kit Bolt", unit: "Nos", stock: 50, min: 1, status: "safe", trend: [50, 50, 50, 50, 50], history: [], isCritical: false },
    ...low,
  ] }));
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "KIT-1": { label: "Kit Model One", rackCapacity: 0, items: [{ code: "KIT-A", qty: 2 }] } }));
  localStorage.setItem("erp_machines", "[]");
  localStorage.setItem("erp_pos", JSON.stringify([{ id: "PO-9001", vendor: "Acme Steel", status: "pending", amount: 1200, date: "07/12/2026",
    lineItems: [{ code: "KIT-A", name: "Kit Bolt", qty: 10, rate: 120 }] }]));
  localStorage.setItem("erp_followups", JSON.stringify([{ id: "F-1", poId: "PO-7001", vendor: "Acme Steel", nextFollowUp: "2026-12-07" }]));
  localStorage.setItem("erp_vendors", JSON.stringify([{ id: "v1", name: "Acme Steel", category: "Steel", status: "preferred" }]));
  localStorage.setItem("erp_audit", "[]");
};
const nav = async (p, label) => { await p.locator("button, a").filter({ hasText: new RegExp(`^${label}`) }).first().click(); await settle(p, 1000); };

const { ok, done } = makeOk();

// ── Admin, desktop ─────────────────────────────────────────────────────────
{
  const { b, p, errs } = await launch(`(${seed})();`);
  await loginAdmin(p);
  await nav(p, "Item Master");
  ok("11: ATTENTION panel is expanded on load (desktop)", await p.locator("#erp-attention-body").waitFor({ state: "visible", timeout: 6000 }).then(() => true, () => false));
  ok("11: ATTENTION toggle says expanded", (await p.locator('[aria-controls="erp-attention-body"]').getAttribute("aria-expanded")) === "true");
  await nav(p, "Order Pipeline");
  const lowCodes = await p.evaluate(() => [...new Set((document.body.innerText.match(/LS-\d\d/g) || []))].length);
  ok(`12: Low Stock column lists all ${LOW_N} low items`, lowCodes === LOW_N, `${lowCodes} codes shown`);
  ok("12: no '+N more items' cut", await p.getByText(/more items$/).count() === 0);
  ok("admin: no page errors", errs.length === 0, errs.join(" | "));
  await b.close();
}

// ── Admin, phone 375 px ────────────────────────────────────────────────────
{
  const { b, p, errs } = await launch(`(${seed})();`, { width: 375, height: 800 });
  await loginAdmin(p);
  await p.evaluate(() => { const btn = [...document.querySelectorAll("button")].find((x) => /More|All pages/.test(x.textContent || "")); btn?.click(); });
  await settle(p, 500);
  await nav(p, "Item Master");
  const clear = p.getByRole("button", { name: /Clear Demo Data/ });
  ok("16: Clear Demo Data is visible on a 375 px phone", await clear.count() === 1 && await clear.isVisible());
  const box = await clear.boundingBox().catch(() => null);
  ok("16: Clear Demo Data sits inside the screen", !!box && box.x >= 0 && box.x + box.width <= 376, JSON.stringify(box));
  ok("16: + Add Item still visible next to it", await p.getByRole("button", { name: /\+ Add Item/ }).isVisible());
  ok("16: no sideways page scroll", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  ok("11: ATTENTION panel is expanded on load (phone)", await p.locator("#erp-attention-body").waitFor({ state: "visible", timeout: 6000 }).then(() => true, () => false));
  ok("phone: no page errors", errs.length === 0, errs.join(" | "));
  await b.close();
}

// ── Store Manager (outward.bom, no editBOM, no Order Pipeline page) ────────
{
  const { b, p, errs } = await launch(`(${seed})();`);
  await login(p, "store", "store123");
  await nav(p, "Dashboard");
  ok("9: Store Manager sees the 'Pending POs' tile", await p.getByText("Pending POs", { exact: true }).count() >= 1);
  ok("9: Store Manager sees the 'Open PO Value' tile", await p.getByText("Open PO Value", { exact: true }).count() >= 1);
  ok("9: Store Manager sees the Pending PO Approvals card with the PO", await p.getByText("Pending PO Approvals").count() >= 1 && await p.getByText("PO-9001").count() >= 1);
  ok("9: no 'Open Pipeline' jump for a role without Order Pipeline", await p.getByText("Open Pipeline →").count() === 0);

  await nav(p, "Outward");
  await p.locator('button[title="BOM actions"]').first().click(); await settle(p, 300);
  const menu = p.locator('[role="menu"]');
  ok("8: ⋮ menu shows View BOM", await menu.getByText("View BOM").count() === 1);
  ok("8: ⋮ menu shows Duplicate BOM", await menu.getByText("Duplicate BOM").count() === 1);
  ok("8: ⋮ menu shows Archive BOM", await menu.getByText("Archive BOM").count() === 1);
  // (guarded clicks: on main the entries are missing, and the suite must still reach items 17 and 10)
  if (await menu.getByText("Duplicate BOM").count()) { await menu.getByText("Duplicate BOM").click(); await settle(p, 500); }
  else { await p.keyboard.press("Escape"); await settle(p, 200); }
  const defs = await ls(p, "erp_bomdefs");
  ok("8: Duplicate without editBOM is refused (no copy written)", Object.keys(defs).length === 1, Object.keys(defs).join(","));
  ok("8: refusal is explained", await p.getByText(/Edit BOM permission/).count() >= 1);
  await p.keyboard.press("Escape"); await settle(p, 200);

  // 17: kit issue (no serial) from View BOM
  await p.locator('button[title="BOM actions"]').first().click(); await settle(p, 300);
  const viewBom = p.locator('[role="menu"]').getByText(/View BOM|Edit BOM/);
  if (await viewBom.count()) { await viewBom.first().click(); }
  else { await p.locator('[role="menu"]').getByText("Open BOM (Issue)").click(); }   // main: serial path only
  await settle(p, 800);
  ok("17: drawer has no 'issue locked' note for an outward.bom login", await p.locator(".bom-drawer [data-issue-locked]").count() === 0);
  ok("8: drawer has no Edit BOM button without editBOM", await p.locator(".bom-drawer").getByRole("button", { name: /Edit BOM/ }).count() === 0);
  const drawerEl = p.locator(".bom-drawer").last();
  const issueBtn = drawerEl.getByRole("button", { name: /Issue Stock/ }).last();
  const canIssue = await issueBtn.count() === 1 && await issueBtn.isEnabled().catch(() => false);
  ok("17: Issue Stock button is offered without a serial", canIssue);
  if (canIssue) { await issueBtn.click(); await settle(p, 400); }
  const confirm = drawerEl.getByRole("button", { name: /Confirm Issue|Confirm Over-Issue/ }).last();
  if (await confirm.count()) { await confirm.click(); await settle(p, 1200); }
  const items = await ls(p, "erp_items");
  const kit = (items.Mechanical || []).find((i) => i.code === "KIT-A");
  ok("17: kit issue moved stock (50 → 48)", kit && Number(kit.stock) === 48, `stock ${kit && kit.stock}`);
  ok("17: no machine record was created", ((await ls(p, "erp_machines")) || []).length === 0);
  const outw = (await ls(p, "erp_outward")) || [];
  ok("17: an outward entry without serial was logged", Array.isArray(outw) && outw.some((e) => e.ref === "KIT-1" && !e.serialNo), JSON.stringify(outw).slice(0, 200));
  ok("store: no page errors", errs.length === 0, errs.join(" | "));
  await b.close();
}

// ── Production (pages: machines only) ──────────────────────────────────────
{
  const { b, p, errs } = await launch(`(${seed})();`);
  await login(p, "prod", "prod123");
  const bell = p.locator('button[aria-label^="Notifications"]').first();
  ok("10: Production has a bell", await bell.count() === 1);
  await bell.click(); await settle(p, 500);
  const panel = p.locator('[role="dialog"][aria-label="Notifications"]');
  ok("10: Production bell shows Low Stock alerts", await panel.getByText(/Low Stock: Low Part/).count() >= 1);
  ok("10: Production bell shows the PO approval alert", await panel.getByText(/PO Approval Needed: PO-9001/).count() === 1);
  ok("10: Production bell shows the Follow-Up alert", await panel.getByText(/Follow-Up Due: PO-7001/).count() === 1);
  await p.keyboard.press("Escape"); await settle(p, 300);
  ok("production: no page errors", errs.length === 0, errs.join(" | "));
  await b.close();
}

await done({ close: async () => {} });   // every browser above is already closed
