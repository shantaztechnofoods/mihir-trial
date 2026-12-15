// Time ring around the machine photo (2026-12-06, owner option A). LOCAL TEST DATA ONLY.
// Staff "In your department" cards: ring present with tone + English aria-label,
// no page overflow at 360-412 and desktop, light and dark. SHOT_DIR saves screenshots.
import fs from "fs";
import { launch, login, makeOk } from "./lib/helpers.mjs";
const SHOTS = process.env.SHOT_DIR || "";
const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "N-1", qty: 4 }] } }));
  const dd = { Mechanical: { minutes: 600 } };
  const mk = (id, sn, hrs, extra = {}) => ({ id, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: sn, stage: "Mechanical", status: "active",
    currentDepartment: "Mechanical", departmentEnteredAt: h(hrs), deptDurations: dd, createdDate: "28 Oct 2026", history: [], ...extra });
  localStorage.setItem("erp_machines", JSON.stringify([
    mk(1, "SN-101", 2), mk(2, "SN-102", 7), mk(3, "SN-103", 9.5), mk(4, "SN-104", 13),
    mk(5, "SN-105", 4, { holdActive: true, holdReason: "Customer to confirm voltage", holdBy: "super_admin_001", holdAt: h(1) }),
  ]));
  localStorage.setItem("erp_handovers", "[]"); localStorage.setItem("erp_pending_handover_items", "[]");
  localStorage.setItem("erp_checklist_responses", "[]"); localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]");
};
const { ok, done } = makeOk();
// 2026-12-09 — the browser clock is pinned to a fixed Thursday working time
// (18:00 IST) before seeding: the 13 h card no longer crosses the Tuesday
// weekly off day (or any other closed day) depending on when the suite runs.
const FIXED_NOW = new Date("2026-12-10T18:00:00+05:30");
const { b, p, errs } = await launch(() => {});
await p.clock.install({ time: FIXED_NOW });
await p.reload({ waitUntil: "networkidle" });
await p.evaluate(seed);
await p.reload({ waitUntil: "networkidle" });
await p.locator("#login-username").waitFor({ timeout: 15000 }).catch(() => {});
await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
await login(p, "mech", "mech123");
await p.locator("button, a").filter({ hasText: /^Machine Tracker/ }).first().click().catch(() => {});
// Wait for the rings themselves, not a fixed 1200 ms (CI flake on main fabf604: getComputedStyle(null) because
// .mt-tring-val was not rendered yet). The suite expects 5 working cards, each ring with its value arc + track.
await p.waitForFunction(() => {
  const rings = document.querySelectorAll("[data-time-ring]");
  return rings.length >= 5 && [...rings].every((r) => r.querySelector(".mt-tring-val") && r.querySelector(".mt-tring-track"));
}, null, { timeout: 15000 }).catch(() => {});
const read = () => p.evaluate(() => {
  const rings = [...document.querySelectorAll("[data-time-ring]")].map((r) => {
    const v = r.querySelector(".mt-tring-val"); const rr = r.getBoundingClientRect();
    const ph = r.querySelector(".wu-photo")?.getBoundingClientRect(); const vr = v.getBoundingClientRect();
    return { id: r.dataset.timeRing, tone: r.dataset.ringTone, label: r.getAttribute("aria-label"), stroke: getComputedStyle(v).stroke,
      track: getComputedStyle(r.querySelector(".mt-tring-track")).stroke, w: rr.width, photo: ph ? [Math.round(ph.width), Math.round(ph.height)] : null,
      ringOutside: !!ph && vr.left < ph.left - 1 && vr.right > ph.right + 1 && vr.top < ph.top - 1 && vr.bottom > ph.bottom + 1, inView: rr.left >= 0 && rr.right <= innerWidth };
  });
  return { rings, hscroll: document.documentElement.scrollWidth > innerWidth + 1 };
});
// late ring pulses; reduced motion: it does not (checked before the screenshot style tag)
// null when there is no late ring: a miss is a clean FAIL, not a crash.
const lateAnim = () => p.evaluate(() => { const el = document.querySelector("[data-ring-tone='late'] .mt-tring-val"); return el ? getComputedStyle(el).animationName : null; });
// motion pack (2026-12-15, item 3): the late ring no longer pulses forever (it repainted the SVG every
// frame); it is red at rest and pulses once only when a machine TURNS late (.mt-turned-late).
ok("late ring is calm at rest (no endless pulse)", (await lateAnim()) === "none");
// The dot breathes on a full phone; on a lite phone (html.wu-lite: low memory / ≤ 4 cores — CI runners too) it is static.
ok("late dot: the one loop left is the chip's breathing dot (static on lite phones)", await p.evaluate(() => {
  const c = document.querySelector(".wu-timer.is-bad"); if (!c) return true;
  const a = getComputedStyle(c, "::after");
  return document.documentElement.classList.contains("wu-lite") ? a.animationName === "none" : a.animationIterationCount === "infinite";
}));
await p.emulateMedia({ reducedMotion: "reduce" }); await p.waitForTimeout(200);
ok("reduced motion: the late ring does not pulse", (await lateAnim()) === "none");
await p.emulateMedia({ reducedMotion: "no-preference" });
for (const theme of ["light", "dark"]) {
  await p.evaluate((t) => { localStorage.setItem("erp_theme_mode", t); document.documentElement.setAttribute("data-theme", t); }, theme);
  for (const [w, hgt] of [[360, 780], [390, 844], [412, 915], [1440, 900]]) {
    await p.setViewportSize({ width: w, height: hgt }); await p.waitForTimeout(500);
    const r = await read();
    const tones = Object.fromEntries(r.rings.map((x) => [x.id, x.tone]));
    ok(`${theme} ${w}px: a ring on each of the 5 working cards`, r.rings.length === 5, JSON.stringify(tones));
    ok(`${theme} ${w}px: tones follow the chip (green/green/amber/late/hold)`, tones[1] === "ok" && tones[2] === "ok" && tones[3] === "wait" && tones[4] === "late" && tones[5] === "hold", JSON.stringify(tones));
    ok(`${theme} ${w}px: ring tone = chip tone on every card`, await p.evaluate(() => [...document.querySelectorAll("[data-time-ring]")].every((r) => {
      const c = document.querySelector(`[data-staff-timer='${r.dataset.timeRing}']`); if (!c) return false;
      const chip = c.classList.contains("is-bad") ? "late" : c.classList.contains("is-wait") ? "wait" : "ok";
      return r.dataset.ringTone === "hold" || r.dataset.ringTone === chip; })));
    ok(`${theme} ${w}px: photo stays 64px, ring drawn outside it`, r.rings.every((x) => x.photo && x.photo[0] === 64 && x.photo[1] === 64 && x.ringOutside), JSON.stringify(r.rings.map((x) => [x.photo, x.ringOutside])));
    ok(`${theme} ${w}px: every ring has an English aria-label`, r.rings.every((x) => /^Time ring: /.test(x.label || "")));
    ok(`${theme} ${w}px: rings inside the screen, no sideways scroll`, !r.hscroll && r.rings.every((x) => x.inView));
    ok(`${theme} ${w}px: hold ring is grey, not the late red`, r.rings.find((x) => x.id === "5")?.stroke !== r.rings.find((x) => x.id === "4")?.stroke);
    if (SHOTS && (w === 390 || w === 1440)) {
      fs.mkdirSync(SHOTS, { recursive: true });
      // screenshots only: hide passing toasts, put the section at the top, let the ring fill and the pulse peak
      await p.addStyleTag({ content: "[data-sonner-toaster]{display:none!important} .mt-tring-val{animation:none!important}" });
      await p.evaluate(() => document.querySelector("[data-staff-section='In your department']")?.scrollIntoView({ block: "start" }));
      await p.waitForTimeout(1400);
      await p.screenshot({ path: `${SHOTS}/time-ring-${w}-${theme}.png` });
    }
  }
}
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
