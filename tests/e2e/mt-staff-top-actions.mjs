// 2026-12-18 (owner 11:04 IST: "ये 4 काम आपको शुरू तो करना है") — staff phone: the "Your machines" top card
// carries the SAME actions as the full "In your department" card (Finish / Checklist / Report Issue /
// Mark jobs done / Put on hold), so Report / Hold / Finish no longer need ~1,000 px of scrolling.
// Before: the top card had one button only (every top-act check below fails on the old code).
// Checks at 390 and 360, Mechanical + Electrical worker:
//   - top card buttons == full card buttons (same set, same disabled state; primary not repeated)
//   - each top button opens the same sheet as the full card's button
//   - Finish from the top card completes (hand-over created)
//   - held machine: no Finish / Put on hold in the top card (full card has none either)
//   - >=48px primary, >=44px secondaries, no text < 12px, jump chip not covered, no sideways scroll, no page errors
// LOCAL TEST DATA ONLY (localStorage-mode build).
import fs from "fs";
import { launch, login, gotoMachineTracker, makeOk, ls, settle } from "./lib/helpers.mjs";
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const mm = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/); const baseSeed = eval("(" + mm[0].replace("const seed = ", "").replace(/;\s*$/, "") + ")");
const seedWith = (held) => new Function(`(${baseSeed.toString()})();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  const us = JSON.parse(localStorage.getItem("erp_users"));
  us.push({ id: "u_elec", username: "elec", password: pw("elec123"), fullName: "Vijay (Electrical)", role: "Production", status: "active", departments: ["Electrical"] });
  localStorage.setItem("erp_users", JSON.stringify(us));
  const ms = JSON.parse(localStorage.getItem("erp_machines"));
  ${held ? `Object.assign(ms.find((x) => x.id === 1), { holdActive: true, holdReason: "Customer to confirm voltage", holdBy: "super_admin_001", holdAt: new Date().toISOString() });` : ""}
  localStorage.setItem("erp_machines", JSON.stringify(ms));`);

const { ok, done } = makeOk();
// full-card selector for each top-act key
const FULL = { finish: "data-staff-finish", checklist: "data-staff-during", issue: "data-staff-issue", hold: "data-staff-hold", jobs: "data-staff-jobs" };
const allErrs = [];

const sheetSig = (p) => p.evaluate(() => {
  const els = [...document.querySelectorAll(".modal-backdrop, [role=dialog], [data-hold-modal]")].filter((e) => e.getBoundingClientRect().height > 0);
  const el = els[els.length - 1]; if (!el) return null;
  return (el.innerText || "").split("\n").map((s) => s.trim()).filter((s) => s.length > 2).slice(0, 2).join(" / ") || "(dialog)";
});
const closeSheets = async (p) => {
  for (let i = 0; i < 4; i++) {
    if (!(await sheetSig(p))) return;
    await p.keyboard.press("Escape"); await settle(p, 300);
    if (!(await sheetSig(p))) return;
    const x = p.locator(".modal-backdrop [data-modal-close], [role=dialog] [data-modal-close], [aria-label='Close']").last();
    if (await x.count()) { await x.click({ force: true }).catch(() => {}); await settle(p, 300); }
  }
};
const fullState = (p, key, mid) => p.evaluate(([attr, mid]) => {
  const el = document.querySelector(`[data-staff-dashboard] [${attr}="${mid}"]`);
  return el ? { on: true, disabled: !!el.disabled } : { on: false };
}, [FULL[key], String(mid)]);

async function run(user, pass, width, mid, { held = false, finish = true } = {}) {
  const tag = `${user} ${width}${held ? " held" : ""}`;
  const { b, p, errs } = await launch(seedWith(held));
  await login(p, user, pass); await gotoMachineTracker(p);
  await p.setViewportSize({ width, height: 844 }); await settle(p, 800);
  const card = p.locator(`[data-mywork-card="${mid}"]`);
  await card.waitFor({ timeout: 10000 }).catch(() => {}); await p.locator(`[data-staff-dashboard] [data-mt-mid="${mid}"]`).first().waitFor({ timeout: 10000 }).catch(() => {}); await settle(p, 400);   // panel waits for idleReady, board renders one beat later
  ok(`${tag}: machine ${mid} is in the top "Your machines" card`, await card.count() === 1);
  const row = card.locator(`[data-top-acts="${mid}"]`);
  const keys = await row.locator("[data-top-act]").evaluateAll((els) => els.map((e) => ({ key: e.getAttribute("data-top-act"), disabled: e.disabled })));
  const primary = await card.locator("[data-mywork-next]").getAttribute("data-next-step").catch(() => null);
  ok(`${tag}: top card shows more than one action (was one)`, keys.length >= 1, JSON.stringify({ keys, primary }));
  // parity with the full card, key by key
  for (const key of Object.keys(FULL)) {
    const f = await fullState(p, key, mid);
    const t = keys.find((k) => k.key === key);
    const inTop = !!t || primary === key;
    ok(`${tag}: ${key} — in top card ⇔ on full card (${f.on ? "shown" : "hidden"})`, inTop === f.on, JSON.stringify({ t, f, primary }));
    if (t && f.on) ok(`${tag}: ${key} — same enabled/disabled state`, t.disabled === f.disabled);
  }
  if (held) ok(`${tag}: held — no Finish and no Put on hold in the top card`, !keys.some((k) => k.key === "finish" || k.key === "hold"));
  // sizes, text, overlap, sideways scroll
  const geo = await p.evaluate((mid) => {
    const c = document.querySelector(`[data-mywork-card="${mid}"]`);
    const prim = c.querySelector("[data-mywork-next]");
    const acts = [...c.querySelectorAll("[data-top-act]")];
    const small = [...c.querySelectorAll("[data-top-acts] *, [data-mywork-next] *, [data-top-act], [data-mywork-next]")].filter((e) => e.childNodes && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12);
    const chips = [...document.querySelectorAll("[data-mt-jump]")].map((e) => e.getBoundingClientRect());
    const over = acts.some((a) => { const r = a.getBoundingClientRect(); return chips.some((q) => r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top); });
    const outside = acts.some((a) => { const r = a.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 1; });
    // 2 per row on a phone: count distinct rows (by top edge) and the action area height
    const tops = [...new Set(acts.map((a) => Math.round(a.getBoundingClientRect().top)))];
    const perRow = tops.map((t) => acts.filter((a) => Math.round(a.getBoundingClientRect().top) === t).length);
    const area = acts.length ? Math.max(...acts.map((a) => a.getBoundingClientRect().bottom)) - Math.min(...acts.map((a) => a.getBoundingClientRect().top)) : 0;
    const clipped = acts.some((a) => { const s = a.querySelector("span"); return s && (s.scrollWidth > s.clientWidth + 1 || a.scrollWidth > a.clientWidth + 1); });
    return { n: acts.length, rows: tops.length, perRow, area: Math.round(area), clipped, prim: prim ? prim.getBoundingClientRect().height : null, minAct: acts.length ? Math.min(...acts.map((a) => a.getBoundingClientRect().height)) : null, small: small.length, over, outside, sx: document.documentElement.scrollWidth <= innerWidth + 2 };
  }, mid);
  ok(`${tag}: primary button >= 48px`, geo.prim == null || geo.prim >= 48, JSON.stringify(geo));
  ok(`${tag}: action buttons >= 44px, inside the screen`, (geo.minAct == null || geo.minAct >= 44) && !geo.outside, JSON.stringify(geo));
  // owner watcher 2026-12-18: one-per-line pushed "Put on hold" below the fold at 360 — 2 per row, 3 buttons ≤ ~100 px
  ok(`${tag}: actions sit 2 per row (no row of 1 except the last)`, geo.n < 2 || geo.perRow.slice(0, -1).every((k) => k === 2) && geo.perRow[geo.perRow.length - 1] <= 2, JSON.stringify(geo));
  if (geo.n === 3) ok(`${tag}: 3 actions take ≤ 100 px (2 rows)`, geo.rows === 2 && geo.area <= 100, JSON.stringify(geo));
  ok(`${tag}: no clipped button label`, !geo.clipped, JSON.stringify(geo));
  ok(`${tag}: no text under 12px in the top card actions`, geo.small === 0, JSON.stringify(geo));
  ok(`${tag}: jump chip not covered`, !geo.over);
  ok(`${tag}: no sideways scroll`, geo.sx);
  if (process.env.SHOT_DIR) await card.screenshot({ path: `${process.env.SHOT_DIR}/top-acts-${user}-${width}${held ? "-held" : ""}.png` }).catch(() => {});
  // each top button opens the same sheet as the full card's button
  for (const k of keys.filter((x) => !x.disabled)) {
    await closeSheets(p);
    await row.locator(`[data-top-act="${k.key}"]`).click(); await settle(p, 600);
    const top = await sheetSig(p);
    await closeSheets(p);
    const full = p.locator(`[data-staff-dashboard] [${FULL[k.key]}="${mid}"]`).first();
    await full.scrollIntoViewIfNeeded().catch(() => {}); await full.click(); await settle(p, 600);
    const viaFull = await sheetSig(p);
    await closeSheets(p);
    ok(`${tag}: ${k.key} from the top card opens the same sheet as the full card`, !!top && top === viaFull, `${top} | ${viaFull}`);
  }
  // Finish from the top card completes
  if (finish && !held) {
    await p.evaluate(() => window.scrollTo(0, 0)); await settle(p, 300);
    const fin = primary === "finish" ? card.locator("[data-mywork-next]") : row.locator('[data-top-act="finish"]');
    ok(`${tag}: a Finish button is in the top card`, await fin.count() === 1);
    await fin.click(); await settle(p, 800);
    await p.locator("button", { hasText: /^Finish & Transfer → / }).last().click(); await settle(p, 1400);
    const hs = await ls(p, "erp_handovers"); const ms = await ls(p, "erp_machines");
    const hNew = (hs || []).find((h) => h.machineId === mid && h.status === "pending");
    ok(`${tag}: Finish from the top card completes (hand-over created, machine linked)`, !!hNew && ms.find((m) => m.id === mid)?.pendingHandoverId === hNew.id, JSON.stringify(hNew || null));
  }
  ok(`${tag}: no page errors`, errs.length === 0, errs.join(" | "));
  allErrs.push(...errs);
  await b.close();
}

await run("mech", "mech123", 390, 1);
await run("mech", "mech123", 360, 1);
await run("elec", "elec123", 390, 3);
await run("elec", "elec123", 360, 3);
await run("mech", "mech123", 390, 1, { held: true, finish: false });
await done({ close: async () => {} });
