// Null rows (2026-12-09, hardening H2). LOCAL TEST DATA ONLY.
// One null row in a cached list used to white-screen the whole app: with
// erp_machines = [null] signing in showed "Something went wrong. Tap to reload"
// and the sidebar had 0 buttons (App.jsx sidebar badge read m.status of null).
// Rows are now cleaned once where the stores load (readLocalJson / fetchAllRows).
//  1. the exact [null] seed signs in and the sidebar is visible, no page error;
//  2. every cached list holding null / non-object rows (plus a null BOM definition
//     and a BOM whose lines hold a null) — every page the admin sees still renders.
import { launch, login, settle, makeOk } from "./lib/helpers.mjs";
const { ok, done } = makeOk();

const pwd = (s) => Buffer.from(s, "utf8").toString("base64");
const ADMIN = JSON.stringify([{ id: "super_admin_001", username: "admin", password: pwd("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]);
const LIST_KEYS = ["erp_machines", "erp_pos", "erp_vendors", "erp_outward", "erp_inward", "erp_pending", "erp_followups", "erp_handovers",
  "erp_checklist_templates", "erp_checklist_responses", "erp_pending_handover_items", "erp_attachments", "erp_dept_ratings"];

const broken = (p) => p.evaluate(() => {
  const t = document.body.innerText;
  if (/Something went wrong\. Tap to reload/.test(t)) return "whole-app error screen shown";
  if (/Something went wrong on this page/.test(t)) return "page error boundary shown";
  if (document.querySelector("[data-safe-boundary]")) return "block error boundary shown: " + document.querySelector("[data-safe-boundary]").getAttribute("data-safe-boundary");
  return "";
});
const sidebarButtons = (p) => p.locator("aside button.sb-item:visible").count();

// ── 1. erp_machines = [null] (the audit's exact repro) ──
{
  const { b, p, errs } = await launch(new Function(`localStorage.clear();
    localStorage.setItem("erp_users", ${JSON.stringify(ADMIN)});
    localStorage.setItem("erp_machines", "[null]");`));
  await login(p, "admin", "admin123");
  const bad = await broken(p);
  ok("[null] machines: signs in without the error screen", !bad, bad);
  const n = await sidebarButtons(p);
  ok("[null] machines: the sidebar is visible with its pages", n > 3, `${n} sidebar buttons`);
  ok("[null] machines: Machine Tracker is in the sidebar", await p.locator("aside button.sb-item:visible").filter({ hasText: /Machine Tracker/ }).count() > 0);
  ok("[null] machines: no browser page error", errs.length === 0, errs.join(" ; "));
  await b.close();
}

// ── 2. null rows in every cached list + a null BOM + a BOM line that is null ──
{
  const seed = `localStorage.clear();
    localStorage.setItem("erp_users", ${JSON.stringify(ADMIN)});
    for (const k of ${JSON.stringify(LIST_KEYS)}) localStorage.setItem(k, JSON.stringify([null, 7, "x"]));
    localStorage.setItem("erp_items", JSON.stringify({ Hardware: [null, { code: "H-1", name: "Bolt", unit: "pcs", stock: 10, min: 2, rate: 5, status: "ok", category: "Hardware" }] }));
    localStorage.setItem("erp_bomdefs", JSON.stringify({ NULLBOM: null, TB1: { label: "Test BOM", color: "#2640B0", items: [null, { code: "H-1", qty: 2 }] } }));`;
  const { b, p, errs } = await launch(new Function(seed), { width: 1280, height: 900 });
  await login(p, "admin", "admin123");
  const bad = await broken(p);
  ok("dirty caches: signs in without the error screen", !bad, bad);
  const labels = await p.locator("aside button.sb-item:visible").allInnerTexts();
  const pages = [...new Set(labels.map((l) => l.split("\n")[0].trim()).filter(Boolean))];
  ok("dirty caches: the sidebar lists pages", pages.length > 3, pages.join(" | "));
  for (const label of pages) {
    const before = errs.length;
    await p.locator("aside button.sb-item:visible").filter({ hasText: label }).first().click();
    await settle(p, 1300);
    const why = await broken(p);
    ok(`dirty caches: ${label} renders`, !why, why);
    ok(`dirty caches: ${label} — no page error`, errs.length === before, errs.slice(before).join(" ; "));
  }
  // The BOM card on Outward counts only the real line (null line dropped, null BOM skipped).
  await p.locator("aside button.sb-item:visible").filter({ hasText: /^Outward/ }).first().click().catch(() => {});
  await settle(p, 1300);
  const body = await p.locator("main").innerText().catch(() => "");
  ok("Outward: the BOM with a null line shows its one real component", /1 component\b/.test(body) && /TB1/.test(body), body.slice(0, 200).replace(/\s+/g, " "));
  ok("Outward: the null BOM definition is skipped", !/NULLBOM/.test(body));
  await b.close();
}
await done({ close: async () => {} });
