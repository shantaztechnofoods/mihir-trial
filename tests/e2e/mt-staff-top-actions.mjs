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
// 2026-12-23 (MT audit M3): the phone shows each machine ONCE (the full card); see run() below.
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

// MT audit 2026-12-23 (M3, owner 11:26 "aapke hisab se best decision le lo"): the phone listed every machine twice
// (slim top card + full card). Now each machine shows ONCE on a phone — the full card, which always had every
// action the slim card mirrored (mtTopActions.js). This run keeps the 2026-12-18 guarantees on that one card:
// every action there and tappable, >= 44 px, no text < 12 px, no clipped label, Finish completes, the card
// starts inside the first screen, and nothing is listed twice.
async function run(user, pass, width, mid, { held = false, finish = true } = {}) {
  const tag = `${user} ${width}${held ? " held" : ""}`;
  const { b, p, errs } = await launch(seedWith(held));
  await login(p, user, pass); await gotoMachineTracker(p);
  await p.setViewportSize({ width, height: 844 }); await settle(p, 800);
  const full = p.locator(`[data-staff-dashboard] .wu-card[data-mt-mid="${mid}"]`).first();
  await full.waitFor({ timeout: 10000 }).catch(() => {}); await p.locator("[data-mywork]").first().waitFor({ timeout: 10000 }).catch(() => {}); await settle(p, 400);
  const seen = await p.evaluate((mid) => [...document.querySelectorAll(`[data-mywork-card="${mid}"], [data-staff-dashboard] .wu-card[data-mt-mid="${mid}"]`)]
    .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).length, String(mid));
  ok(`${tag}: machine ${mid} is listed once (was twice: slim top card + full card)`, seen === 1, String(seen));
  ok(`${tag}: the "Your machines" header stays (summary, Today, Machines chip)`, await p.locator("[data-mywork] [data-mywork-summary]").isVisible().catch(() => false));
  const acts = await p.evaluate(([mid, FULL]) => {
    const c = document.querySelector(`[data-staff-dashboard] .wu-card[data-mt-mid="${mid}"]`); if (!c) return null;
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const on = {}; for (const [k, attr] of Object.entries(FULL)) { const e = c.querySelector(`[${attr}="${mid}"]`); on[k] = e && vis(e) ? { disabled: !!e.disabled, h: Math.round(e.getBoundingClientRect().height) } : null; }
    const btns = [...c.querySelectorAll("button")].filter(vis);
    const small = [...c.querySelectorAll("*")].filter((e) => vis(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).map((e) => e.textContent.trim().slice(0, 30));
    const tiny = btns.filter((e) => e.closest("[data-staff-actions]") && e.getBoundingClientRect().height < 44).map((e) => e.innerText.trim().slice(0, 30));
    const outside = btns.some((e) => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 1; });
    const clipped = btns.filter((e) => e.closest("[data-staff-actions]") && e.scrollWidth > e.clientWidth + 1).map((e) => e.innerText.trim().slice(0, 30));
    return { on, small, tiny, outside, clipped, top: Math.round(c.getBoundingClientRect().top), sx: document.documentElement.scrollWidth <= innerWidth + 1 };
  }, [String(mid), FULL]);
  ok(`${tag}: the card shows its actions`, !!acts && Object.values(acts.on).some(Boolean), JSON.stringify(acts && acts.on));
  if (acts) {
    ok(`${tag}: Report Issue is on the card`, !!acts.on.issue, JSON.stringify(acts.on));
    if (held) ok(`${tag}: held — no Finish and no Put on hold on the card`, !acts.on.finish && !acts.on.hold, JSON.stringify(acts.on));
    else ok(`${tag}: Finish and Put on hold are on the card`, !!acts.on.finish && !!acts.on.hold, JSON.stringify(acts.on));
    ok(`${tag}: action buttons >= 44px, inside the screen`, acts.tiny.length === 0 && !acts.outside, JSON.stringify(acts));
    ok(`${tag}: no clipped button label`, acts.clipped.length === 0, JSON.stringify(acts.clipped));
    ok(`${tag}: no text under 12px on the card`, acts.small.length === 0, JSON.stringify(acts.small));
    ok(`${tag}: no sideways scroll`, acts.sx);
  }
  // the first machine card starts inside the first screen (the reason the 2026-12-18 top card existed)
  await p.evaluate(() => { window.scrollTo(0, 0); const r = document.querySelector(".mt-premium"); if (r) r.scrollTop = 0; }); await settle(p, 300);
  const first = await p.evaluate(() => { const c = document.querySelector("[data-staff-dashboard] .wu-card"); return c ? Math.round(c.getBoundingClientRect().top) : null; });
  ok(`${tag}: the first machine card starts inside the first screen`, first != null && first < 844, String(first));
  if (process.env.SHOT_DIR) await full.screenshot({ path: `${process.env.SHOT_DIR}/top-acts-${user}-${width}${held ? "-held" : ""}.png` }).catch(() => {});
  // Finish from the (one) card completes
  if (finish && !held) {
    const fin = p.locator(`[data-staff-dashboard] [data-staff-finish="${mid}"]`).first();
    ok(`${tag}: a Finish button is on the card`, await fin.count() === 1);
    await fin.scrollIntoViewIfNeeded().catch(() => {}); await fin.click(); await settle(p, 800);
    await p.locator("button", { hasText: /^Finish & Transfer → / }).last().click(); await settle(p, 1400);
    const hs = await ls(p, "erp_handovers"); const ms = await ls(p, "erp_machines");
    const hNew = (hs || []).find((h) => h.machineId === mid && h.status === "pending");
    ok(`${tag}: Finish completes (hand-over created, machine linked)`, !!hNew && ms.find((m) => m.id === mid)?.pendingHandoverId === hNew.id, JSON.stringify(hNew || null));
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
