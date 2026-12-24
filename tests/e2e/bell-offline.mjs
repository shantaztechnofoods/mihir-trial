// 2026-12-24 (watcher, PR #734): the bell panel loads on demand. If its chunk cannot load (offline / blocked), a tap on
// the bell must still show the alerts: a plain list of the same rows (App.jsx BellFallback), never nothing.
// LOCAL TEST DATA ONLY (localStorage-mode build).
import { launch, loginAdmin, settle, makeOk } from "./lib/helpers.mjs";
const { ok, done } = makeOk();
const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "BLT-1", name: "Bolt set", unit: "Nos", stock: 0, min: 10, max: 0, status: "critical", trend: [0, 0, 0, 0, 0], history: [] }] }));
  localStorage.setItem("erp_bomdefs", JSON.stringify({}));
  localStorage.setItem("erp_machines", JSON.stringify([{ id: 11, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-RD11", stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "2026-12-20", createdDate: "10 Dec 2026", history: [{ stage: "Ready", at: "2026-12-20T10:00:00+05:30" }] }]));
  for (const k of ["erp_handovers", "erp_pending_handover_items", "erp_pending", "erp_outward", "erp_audit"]) localStorage.setItem(k, "[]");
  localStorage.setItem("erp_ready_seen_super_admin_001", String(Date.now()));
};
const { b, p, errs } = await launch(seed);
await p.route(/\/assets\/NotificationPanel-[^/]*\.js$/, (r) => r.abort());   // the panel chunk never arrives
await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
await loginAdmin(p); await settle(p, 1500);
const bell = p.locator('button[aria-label^="Notifications"]').first();
const label = await bell.getAttribute("aria-label");
ok("the bell has alerts (badge)", /Notifications, \d+ new/.test(label || ""), label);
await p.context().setOffline(true);
await bell.evaluate((e) => e.click()); await settle(p, 1500);
const fb = p.locator("[data-bell-fallback]");
ok("offline + panel chunk blocked: the bell still opens a list", await fb.count() === 1);
const rows = fb.locator("[data-bell-fallback-row]");
ok("…with the alert rows (title + description)", await rows.count() >= 2 && /Machine Ready/.test(await fb.innerText()) && /Ready/.test(await fb.innerText()), await fb.innerText().catch(() => ""));
ok("…row text at least 12 px", await rows.first().evaluate((r) => [...r.querySelectorAll("div")].every((d) => parseFloat(getComputedStyle(d).fontSize) >= 12)));
const close = fb.getByRole("button", { name: "Close" });
ok("…Close is at least 44 px tall", ((await close.boundingBox()) || { height: 0 }).height >= 43.5);
await close.evaluate((e) => e.click()); await settle(p, 500);
ok("…Close closes it", await fb.count() === 0);
// Back online and the chunk allowed again: the real panel opens.
await p.context().setOffline(false); await p.unroute(/\/assets\/NotificationPanel-[^/]*\.js$/);
await p.evaluate(() => window.dispatchEvent(new Event("online")));
await bell.evaluate((e) => e.click()); await settle(p, 2500);
ok("online: the real bell panel opens", await p.locator('[role="dialog"][aria-label="Notifications"]:not([data-bell-fallback])').count() === 1);
ok("no page errors", errs.filter((e) => !/NotificationPanel|Failed to fetch|ERR_INTERNET|net::/i.test(e)).length === 0, errs.join(" | "));
await done(b);
