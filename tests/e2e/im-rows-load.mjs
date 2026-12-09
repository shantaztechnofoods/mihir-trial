// Item Master loads every row on a laptop (2026-12-09, watcher on #542). LOCAL TEST DATA ONLY.
// A design-polish rule once made the table scroll inside its own short box with
// overscroll blocked: on 1366x900 / 1366x768 the "more rows" marker never came on
// screen and the list stopped at 30 of 200. Guard: seed 200 items, wheel-scroll over
// the table, expect all 200 rows, and expect the table NOT to be its own vertical scroller.
import { launch, loginAdmin, settle, makeOk } from "./lib/helpers.mjs";
const { ok, done } = makeOk();
const seed = () => {
  const pwd = (s) => btoa(unescape(encodeURIComponent(s))); localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pwd("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  const rows = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, code: `RL-${String(i).padStart(3, "0")}`, name: `Row load part ${i}`, unit: "Nos", stock: 10 + i, min: 1, status: "safe", trend: [1, 1, 1, 1, 1], history: [], isCritical: false }));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: rows }));
};
let last;
for (const [w, h] of [[1366, 900], [1366, 768]]) {
  const { b, p, errs } = await launch(seed, { width: w, height: h }); last = b;
  await loginAdmin(p);
  await p.locator("aside button.sb-item").filter({ hasText: /^\s*Item Master/ }).first().click(); await settle(p, 1500);
  const box = p.locator(".wu-imtable-box").first(); await box.waitFor({ timeout: 10000 });
  const inner = await p.evaluate(() => { const s = document.querySelector(".wu-imtable-box > .overflow-x-auto"); return s ? s.scrollHeight - s.clientHeight : -1; });
  ok(`${w}x${h}: the table is not its own vertical scroll box`, inner <= 1, `inner overflow ${inner}px`);
  const count = () => p.locator(".wu-imtable-box tbody tr:not([data-more-rows])").count();
  let n = 0;
  for (let i = 0; i < 120 && n < 200; i++) {
    const r = await box.boundingBox(); await p.mouse.move(r.x + r.width / 2, Math.min(h - 40, Math.max(40, r.y + 40)));
    await p.mouse.wheel(0, 900); await p.waitForTimeout(120); n = await count();
  }
  ok(`${w}x${h}: all 200 rows load by wheel-scrolling over the table`, n === 200, `rows ${n}`);
  ok(`${w}x${h}: the header row is still in the table`, (await p.locator(".wu-imtable-box thead th").count()) > 5);
  ok(`${w}x${h}: no page errors`, errs.length === 0, errs.join(" | "));
  await b.close();
}
await done(last);
