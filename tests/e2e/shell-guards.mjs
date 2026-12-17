// Shell guards (2026-12-17, owner 11:15 "kabhi bhi esi galti dobara na ho"). LOCAL TEST DATA ONLY.
// From an owner Live screenshot (Machine Tracker, admin, 1920 px):
//  (1) Only ONE bell on the screen. The Machine Tracker "Departments called" button showed a second
//      bell with a different number (5) next to the notification bell (6) — now a phone icon + "Called".
//  (2) The sidebar menu fades at its top edge, so a scrolled section heading is never sliced in half.
//  (3) The build tag never overlaps the sidebar's Collapse button or leaves the screen.
import { launch, loginAdmin, gotoMachineTracker, makeOk, settle } from "./lib/helpers.mjs";
const { ok, done } = makeOk();

for (const vp of [{ width: 1920, height: 963 }, { width: 1366, height: 768 }]) {
  const tag = `${vp.width}`;
  const { b, p } = await launch(undefined, vp);
  await loginAdmin(p); await settle(p, 1500);
  const bells = () => p.evaluate(() => [...document.querySelectorAll("svg.lucide-bell")].filter((s) => s.getBoundingClientRect().width > 0).length);
  ok(`${tag} Dashboard: exactly one bell icon on screen`, (await bells()) === 1, `found ${await bells()}`);
  await gotoMachineTracker(p);
  ok(`${tag} Machine Tracker: exactly one bell icon on screen`, (await bells()) === 1, `found ${await bells()}`);
  const called = p.locator("[data-mt-called-btn]");
  ok(`${tag} Departments-called button shows the word "Called"`, (await called.count()) === 1 && /Called/.test(await called.innerText()));
  ok(`${tag} Departments-called button keeps its name`, (await called.count()) === 1 && /Departments called/.test((await called.getAttribute("aria-label")) || ""));

  const mask = await p.evaluate(() => { const n = document.querySelector(".app-sidebar nav"); const cs = n && getComputedStyle(n); return cs ? (cs.maskImage || cs.webkitMaskImage || "none") : "none"; });
  ok(`${tag} sidebar menu fades at the top (no sliced heading)`, /gradient/.test(mask), mask);

  const geo = await p.evaluate(() => {
    const bd = document.getElementById("erp-build-badge"); const col = document.querySelector(".app-sidebar .sb-collapse");
    if (!bd || !col) return null; const a = bd.getBoundingClientRect(), c = col.getBoundingClientRect();
    return { top: a.top, bottom: a.bottom, colBottom: c.bottom, vh: innerHeight, shown: getComputedStyle(bd).display !== "none" };
  });
  ok(`${tag} build tag sits below the Collapse button`, !geo || !geo.shown || geo.top >= geo.colBottom + 2, JSON.stringify(geo));
  ok(`${tag} build tag stays on screen`, !geo || !geo.shown || geo.bottom <= geo.vh + 0.5, JSON.stringify(geo));
  if (vp.width === 1366) { await done(b); }
  await b.close();
}
