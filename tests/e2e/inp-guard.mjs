// INP guard (perf/inp-*, 2026-11-27; owner: "every button must respond instantly").
// LOCAL TEST DATA ONLY. At 4x CPU throttle (calibrated like frame-budget: a slow
// CI runner is slowed less so every run lands on the same target speed), the key
// controls are clicked and the time from the input to the next paint is read
// from the browser's own Event Timing API (PerformanceObserver "event", the
// number INP is made of). Every key control must respond in <= INP_MAX_MS
// (150 ms). A control that misses is measured again (up to 3 tries — shared CI
// boxes are noisy); it fails only if every try misses. Runs alone in its shard.
//
// Key controls: the Light ↔ Dark switch (desktop and phone; it used to put a
// 200 ms transition on every element: ~550 ms at 4x), and the sidebar page
// switches the hunt (FINDINGS.md) measured. Data: go-live seed + 400 items and
// ~30 machines, so lists are a realistic size.
import fs from "fs";
import { BASE, makeOk, track, settle } from "./lib/helpers.mjs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";

const MAX = Number(process.env.INP_MAX_MS || 150);
const TRIES = Number(process.env.INP_TRIES || 3);
const TARGET_BENCH = Number(process.env.FRAME_TARGET_BENCH_MS || 510);
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const bulk = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const items = JSON.parse(localStorage.getItem("erp_items") || "{}");
  let id = 1000;
  for (const c of ["Mechanical", "Electrical", "Packaging", "Consumables"]) {
    items[c] = items[c] || [];
    for (let i = 0; i < 100; i++) { const st = (i * 7) % 60; items[c].push({ id: id++, code: `${c.slice(0, 3).toUpperCase()}-${i}`, name: `${c} part ${i}`, unit: "Nos", stock: st, min: 10, status: st === 0 ? "critical" : st < 10 ? "low" : "safe", trend: [st, st, st, st, st], history: [], isCritical: i % 13 === 0, rate: 100 + i }); }
  }
  localStorage.setItem("erp_items", JSON.stringify(items));
  const ms = JSON.parse(localStorage.getItem("erp_machines")); const hs = JSON.parse(localStorage.getItem("erp_handovers"));
  for (let i = 0; i < 26; i++) {
    const mid = 100 + i, waiting = i < 4, dep = waiting ? "Assembly" : ["Mechanical", "Electrical", "Trial"][i % 3];
    ms.push({ id: mid, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: `SN-${mid}`, stage: dep, status: "active", currentDepartment: dep, departmentEnteredAt: h(2 + i), createdDate: "28 Oct 2026", history: [], ...(waiting ? { pendingHandoverId: 300 + i } : {}) });
    if (waiting) hs.push({ id: 300 + i, machineId: mid, bomKey: "M-10", serialNo: `SN-${mid}`, fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: h(1), acceptTimeoutMinutes: 120, releaseRequired: true, releasedAt: h(1) });
  }
  localStorage.setItem("erp_machines", JSON.stringify(ms)); localStorage.setItem("erp_handovers", JSON.stringify(hs));
};
// Event Timing: every interaction's input → next paint, recorded from page start.
const observer = () => {
  window.__ev = [];
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) window.__ev.push({ n: e.name, d: e.duration, s: e.startTime }); })
      .observe({ type: "event", buffered: true, durationThreshold: 16 });
  } catch { /* old browser: no entries → the check below fails loudly */ }
};

const { ok, done } = makeOk();
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
let benchMs = 0;
const cpuBench = (p) => p.evaluate(() => {
  const t = [];
  for (let k = 0; k < 5; k++) {
    const s = performance.now(); let x = 0;
    for (let i = 0; i < 3e6; i++) x += Math.sqrt(i) * Math.sin(i);
    const a = []; for (let i = 0; i < 2e5; i++) a.push({ i, s: String(i) });
    a.sort((u, v) => v.i - u.i); t.push(performance.now() - s + (x > 0 ? 0 : 0));
  }
  return t.sort((a, b2) => a - b2)[2];
});

async function session(viewport, mobile) {
  const ctx = await b.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
  await ctx.addInitScript(observer);
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(`(${seedSrc})()`); await p.evaluate(bulk); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").waitFor({ timeout: 15000 });
  await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  await p.locator("#login-username").fill("admin"); await p.locator("#login-password").click(); await p.locator("#login-password").fill("admin123");
  await p.getByRole("button", { name: "Sign In" }).click();
  await p.locator("#login-username").waitFor({ state: "detached", timeout: 20000 }); await settle(p, 2500, 400);
  if (!benchMs) benchMs = await cpuBench(p);
  const rate = Math.min(4, Math.max(1, TARGET_BENCH / benchMs));
  console.log(`cpu benchmark ${benchMs.toFixed(1)} ms unthrottled; throttle ${rate.toFixed(2)}x (target ${TARGET_BENCH} ms)`);
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate });
  return { ctx, p, errs };
}

// One click → the slowest interaction (input → next paint) that started after it.
async function inp(p, act) {
  const t0 = await p.evaluate(() => performance.now());
  await act();
  await p.waitForTimeout(700);
  return p.evaluate((t0) => Math.round(Math.max(0, ...window.__ev.filter((e) => e.s >= t0 - 5).map((e) => e.d))), t0);
}
const rows = [];
async function gate(label, p, act, undo) {
  let best = Infinity; const all = [];
  for (let t = 0; t < TRIES; t++) {
    if (t && undo) { await undo(); await p.waitForTimeout(500); }
    const ms = await inp(p, act); all.push(ms);
    if (ms > 0) best = Math.min(best, ms);
    if (best <= MAX) break;
  }
  rows.push([label, best, all.join("/")]);
  ok(`${label}: ${best} ms to next paint (≤ ${MAX})${all.length > 1 ? `  tries ${all.join("/")}` : ""}`, best <= MAX && best !== Infinity);
}
// perf/list-render: report-only samples for a popup button. Each sample = the click's INP
// (input → next paint) and "open" = click → the dialog is on screen and painted (a frame after
// it attaches), which also counts work React does in a transition after the click. Median of
// SAMPLES, printed for the before / after comparison; never fails the run.
const SAMPLES = Number(process.env.INP_SAMPLES || 5);
const samples = [];
async function sample(label, p, open, dialog, close) {
  const inps = [], opens = [];
  for (let k = 0; k < SAMPLES; k++) {
    const t0 = await p.evaluate(() => performance.now());
    await open();
    await dialog.waitFor({ state: "visible", timeout: 10000 });
    const shown = await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(performance.now())))));
    await p.waitForTimeout(500);
    inps.push(await p.evaluate((t0) => Math.round(Math.max(0, ...window.__ev.filter((e) => e.s >= t0 - 5).map((e) => e.d))), t0));
    opens.push(Math.round(shown - t0));
    await close(); await p.waitForTimeout(500);
  }
  const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  samples.push([label, med(inps), med(opens), inps.join("/"), opens.join("/")]);
  console.log(`SAMPLE ${label}: INP median ${med(inps)} ms (${inps.join("/")}), open median ${med(opens)} ms (${opens.join("/")})`);
}
const nav = async (p, mobile, label) => {
  if (mobile) { await p.locator('[aria-label="All pages"]').first().click(); await p.waitForTimeout(400); }
  await p.locator("aside button.sb-item").filter({ hasText: label }).first().click();
};

// ── Desktop 1440 ─────────────────────────────────────────────────────────
{
  const { ctx, p, errs } = await session({ width: 1440, height: 900 }, false);
  const sw = (id) => p.locator(`.page-header [data-theme-switch='compact'] [data-theme-option='${id}']`).first();
  for (const page of ["Dashboard", "Machine Tracker"]) {
    await nav(p, false, page); await settle(p, 2000, 300);
    // A mouse reaches the switch before it clicks (hover readies the dark sheet).
    const tap = async (id) => { await sw(id).hover(); await p.waitForTimeout(250); await sw(id).click(); };
    await gate(`1440 ${page}: theme Light → Dark`, p, () => tap("dark"), () => tap("light"));
    await p.waitForTimeout(400);
    await gate(`1440 ${page}: theme Dark → Light`, p, () => tap("light"), () => tap("dark"));
    await p.waitForTimeout(400);
  }
  // Item Master (400 items): sort headers, status chip and Category select answer
  // in the next frame; the rows follow (perf/inp-item-master).
  await nav(p, false, "Item Master"); await settle(p, 2000, 300);
  {
    const tap = async (id) => { await sw(id).hover(); await p.waitForTimeout(250); await sw(id).click(); };
    await gate("1440 Item Master: theme Light → Dark", p, () => tap("dark"), () => tap("light"));
    await p.waitForTimeout(400);
    await gate("1440 Item Master: theme Dark → Light", p, () => tap("light"), () => tap("dark"));
    await p.waitForTimeout(400);
  }
  const th = (t) => p.locator("th").filter({ hasText: t }).first();
  await gate("1440 Item Master: sort by Stock", p, () => th("Stock").click(), () => th("Stock").click());
  await gate("1440 Item Master: sort by Code", p, () => th("Code").click(), () => th("Code").click());
  const chip = (t) => p.locator("button").filter({ hasText: new RegExp(`^${t} \\(`) }).first();
  await gate("1440 Item Master: Low chip", p, () => chip("Low").click(), () => chip("All").click());
  await chip("All").click(); await p.waitForTimeout(400);
  const cat = p.locator("select[aria-label=Category]");
  await gate("1440 Item Master: Category select", p, async () => { await cat.focus(); await p.keyboard.press("ArrowDown"); }, async () => { await cat.focus(); await p.keyboard.press("ArrowUp"); });
  // Sidebar page switch: the highlight paints at once, the page follows as a
  // React transition (perf/inp-nav). Each page was opened once above or here first.
  for (const page of ["Settings", "Audit Trail", "Vendors", "Inward"]) { await nav(p, false, page); await settle(p, 1500, 300); }
  for (const [from, to] of [["Inward", "Item Master"], ["Item Master", "Machine Tracker"], ["Machine Tracker", "Dashboard"], ["Dashboard", "Settings"]]) {
    await gate(`1440 Sidebar: ${from} → ${to}`, p, () => nav(p, false, to), async () => { await nav(p, false, from); await settle(p, 1500, 300); });
    await settle(p, 1500, 300);
  }
  // A popup rendered at the top of a page no longer restyles the whole page
  // (perf/inp-modal-order: space-y / divide selectors without `~`).
  await nav(p, false, "Item Master"); await settle(p, 1500, 300);
  const addItem = p.locator("button").filter({ hasText: "+ Add Item" }).first();
  await gate("1440 Item Master: + Add Item opens", p, () => addItem.click(), async () => { await p.keyboard.press("Escape"); await p.waitForTimeout(400); });
  await p.keyboard.press("Escape"); await p.waitForTimeout(400);
  // perf/list-render (04-speed 04-7): "+ Add Vendor" answers in the next frame. The page used to
  // rebuild every derived list (400 flattened items, PO counts, on-time per vendor) and paint a
  // full-screen blur on each open; the audit measured 104–496 ms.
  await nav(p, false, "Vendors"); await settle(p, 1500, 300);
  const addVendor = p.locator("button").filter({ hasText: "+ Add Vendor" }).first();
  await gate("1440 Vendors: + Add Vendor opens", p, () => addVendor.click(), async () => { await p.keyboard.press("Escape"); await p.waitForTimeout(400); });
  await p.keyboard.press("Escape"); await p.waitForTimeout(400);
  const esc = async () => { await p.keyboard.press("Escape"); };
  await sample("1440 Vendors: + Add Vendor", p, () => addVendor.click(), p.getByRole("dialog", { name: "Add new vendor" }), esc);
  await nav(p, false, "Item Master"); await settle(p, 1500, 300);
  await sample("1440 Item Master: + Add Item", p, () => addItem.click(), p.getByRole("dialog", { name: "Add inventory item" }), esc);
  // perf/item-master-popup-dim: the Edit Item popup (same AddItemModal, dimmed instead of blurred).
  const editItem = p.locator('button[aria-label^="Edit item: "]').first();
  await sample("1440 Item Master: Edit item", p, () => editItem.click(), p.getByRole("dialog", { name: "Edit inventory item" }), esc);
  ok("1440: no browser errors", errs.length === 0, errs.join(" ; "));
  await ctx.close();
}

// ── Phone 390 ────────────────────────────────────────────────────────────
{
  const { ctx, p, errs } = await session({ width: 390, height: 844 }, true);
  const btn = () => p.locator(".page-header [data-theme-switch='compact'] button:visible").first();
  await gate("390 Dashboard: theme switch (tap)", p, () => btn().click(), () => btn().click());
  await p.waitForTimeout(400);
  await gate("390 Dashboard: theme switch back (tap)", p, () => btn().click(), () => btn().click());
  const menu = p.locator('[aria-label="All pages"]').first();
  await gate("390 Dashboard: ☰ All pages opens", p, () => menu.click(), async () => { await p.keyboard.press("Escape"); await p.locator(".nav-backdrop").click({ timeout: 1000 }).catch(() => {}); await p.waitForTimeout(400); });
  ok("390: no browser errors", errs.length === 0, errs.join(" ; "));
  await ctx.close();
}

console.log("\nsample | INP median ms | open median ms | INP all | open all");
for (const r of samples) console.log(r.join(" | "));

// ── Report-only: first open of Outward and Order Pipeline (perf WP8, audit 04-5 / 04-6) ──
// A fresh sign-in at the same CPU throttle, then the page is clicked at once (its
// code may still be loading). Printed, never gated: "open" = click until the
// page's main control is painted, "LoAF" = long animation frames (> 50 ms) in the
// 3 s after the click (count / total / longest). Then, on the same page, the
// wizard's open time ("+ New PO" / "+ New BOM": click until the dialog is drawn).
const loafObserver = () => {
  window.__loaf = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__loaf.push({ s: e.startTime, d: e.duration }); }).observe({ type: "long-animation-frame", buffered: true }); } catch { /* not supported */ }
};
const median = (a) => { const v = a.filter((x) => Number.isFinite(x)).sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : NaN; };
const firstOpen = [];
async function coldOpen(page, ready, dialogBtn, dialog) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(loafObserver);
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  try {
    await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(`(${seedSrc})()`); await p.evaluate(bulk); await p.reload({ waitUntil: "networkidle" });
    await p.locator("#login-username").waitFor({ timeout: 15000 });
    await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
    const rate = Math.min(4, Math.max(1, TARGET_BENCH / (benchMs || TARGET_BENCH / 4)));
    const cdp = await ctx.newCDPSession(p); await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    await p.locator("#login-username").fill("admin"); await p.locator("#login-password").click(); await p.locator("#login-password").fill("admin123");
    await p.getByRole("button", { name: "Sign In" }).click();
    await p.locator("#login-username").waitFor({ state: "detached", timeout: 20000 });
    const item = p.locator("aside button.sb-item").filter({ hasText: page }).first();
    await item.waitFor({ timeout: 15000 });
    const t0 = await p.evaluate(() => performance.now());
    await item.click();
    await ready(p).waitFor({ timeout: 20000 });
    const open = Math.round(await p.evaluate(() => performance.now()) - t0);
    await p.waitForTimeout(3000);
    const lo = await p.evaluate((t0) => window.__loaf.filter((e) => e.s >= t0 - 5 && e.s <= t0 + 3000).map((e) => e.d), t0);
    await settle(p, 3000, 400);
    const btn = dialogBtn(p); let dlg = NaN;
    if (await btn.count()) {
      const t1 = await p.evaluate(() => performance.now());
      await btn.click(); await dialog(p).waitFor({ timeout: 15000 });
      dlg = Math.round(await p.evaluate(() => performance.now()) - t1);
    }
    firstOpen.push({ page, open, n: lo.length, total: Math.round(lo.reduce((x, y) => x + y, 0)), max: Math.round(Math.max(0, ...lo)), dlg, errs: errs.length });
  } catch (e) {
    console.log(`first open ${page}: not measured (${String(e).slice(0, 120)})`);
  }
  await ctx.close();
}
for (let k = 0; k < 3; k++) {
  await coldOpen("Outward", (p) => p.getByRole("heading", { name: /BOM Outward/ }).first(),
    (p) => p.locator("button").filter({ hasText: "+ New BOM" }).first(), (p) => p.getByRole("dialog").first());
  await coldOpen("Order Pipeline", (p) => p.locator("button").filter({ hasText: "+ New PO" }).first(),
    (p) => p.locator("button").filter({ hasText: "+ New PO" }).first(), (p) => p.getByRole("dialog", { name: "Create purchase order" }).first());
}
console.log("\nfirst open (report-only, 1440) | open ms | LoAF n / total / max ms | dialog open ms | errors");
for (const r of firstOpen) console.log(`${r.page} | ${r.open} | ${r.n} / ${r.total} / ${r.max} | ${r.dlg} | ${r.errs}`);
for (const page of ["Outward", "Order Pipeline"]) {
  const rs = firstOpen.filter((r) => r.page === page);
  if (rs.length) console.log(`MEDIAN ${page}: open ${median(rs.map((r) => r.open))} ms · LoAF total ${median(rs.map((r) => r.total))} ms · longest ${median(rs.map((r) => r.max))} ms · dialog ${median(rs.map((r) => r.dlg))} ms`);
}
ok("first open: no browser errors on Outward / Order Pipeline", firstOpen.every((r) => r.errs === 0), firstOpen.filter((r) => r.errs).map((r) => r.page).join(", "));

console.log("\ncontrol | best ms | tries");
for (const [l, ms, all] of rows) console.log(`${l} | ${ms} | ${all}`);
await done(b);
