// Big readable UI + save button states (2026-12-10, owner idea #4 approved 17:46). LOCAL TEST DATA ONLY.
//  (1) Item Master, Inward, Order Pipeline at 360 / 390 / 1366: no page-level sideways scroll, no text under 12 px,
//      every button >= 44 px on a phone, every <Btn> >= 40 px on desktop (compact xs >= 32 px).
//  (2) Item Master phone header at 430 and 480 px: every header action keeps its full label and is >= 44 px
//      ("+ Add Item" shrank to 26-78 px and read "Add It").
//  (3) Submit Inward: "Saved ✓" right after a real submit, the normal label back after ~1.2 s, the button keeps
//      its "Submit Inward" name throughout; the stock really moved.
import { launch, login, makeOk, settle } from "./lib/helpers.mjs";
const { ok, done } = makeOk();

const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  localStorage.setItem("erp_vendors", JSON.stringify([{ id: "v-acme", name: "Acme Tools", status: "preferred", priority: "Preferred", contact: "", phone: "", email: "", gst: "", address: "", city: "", notes: "", archived: false }]));
  const it = (code, name, unit, stock, min) => ({ id: code, code, name, unit, stock, min, max: 0, status: stock <= 0 ? "critical" : stock <= min ? "warning" : "safe", trend: [stock, stock, stock, stock, stock], history: [], location: "Rack M-2, Bin 4", lastPurchaseRate: 10, vendor: "Acme Tools", vendorId: "v-acme", vendorLinks: [{ vendorId: "v-acme", vendorName: "Acme Tools", role: "Preferred" }] });
  localStorage.setItem("erp_items", JSON.stringify({
    Mechanical: [it("BOLT-M8", "Bolt M8 x 40 hex head zinc plated", "Nos", 100, 10), it("BEARING-6204", "Bearing 6204", "Nos", 0, 4)],
    Hardware: [it("GREASE", "Grease", "Kg", 1, 2)],
  }));
  localStorage.setItem("erp_pos", JSON.stringify([{
    id: "PO-5", vendor: "Acme Tools", status: "ordered", date: "01 Dec 2026", orderedDate: "01 Dec 2026", eta: "05 Dec 2026", priority: "normal", amount: 250,
    lineItems: [{ code: "GREASE", name: "Grease", unit: "Kg", category: "Hardware", qty: 2, rate: 100, amount: 200 }],
    activityLog: [{ action: "Created PO", date: "01 Dec 2026" }],
  }]));
  for (const k of ["erp_followups", "erp_pending"]) localStorage.setItem(k, "[]");
  localStorage.setItem("erp_inward", JSON.stringify([{ id: 1, date: "08 Dec 2026", vendor: "Acme Tools", item: "Grease", code: "GREASE", unit: "Kg", qty: 2, notes: "—" }]));
};

const probe = (p, phone) => p.evaluate((phone) => {
  const main = document.querySelector("main");
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && +s.opacity > 0; };
  const own = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  const small = [...main.querySelectorAll("*")].filter((el) => own(el) && vis(el) && !el.closest("svg, .mr-paper, .rpt-sheet") && parseFloat(getComputedStyle(el).fontSize) < 11.95)
    .map((el) => `${parseFloat(getComputedStyle(el).fontSize)}px "${el.textContent.trim().slice(0, 20)}"`);
  const btns = [...main.querySelectorAll("button")].filter((b) => vis(b) && !b.closest("[aria-hidden='true']"));
  const h = (b) => b.getBoundingClientRect().height;
  const label = (b) => `${Math.round(h(b))}px "${(b.innerText || b.getAttribute("aria-label") || "").trim().slice(0, 18)}"`;
  const lowPhone = phone ? btns.filter((b) => h(b) < 43.5).map(label) : [];
  const lowBtn = btns.filter((b) => b.classList.contains("erp-btn") && h(b) < (phone ? 43.5 : b.classList.contains("erp-btn-xs") ? 31.5 : 39.5)).map(label);
  return { overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, small, lowPhone, lowBtn, n: btns.length };
}, phone);

const { b, p, errs } = await launch(seed, { width: 1366, height: 900 });
await login(p, "admin", "admin123");
const open = async (re) => { await p.setViewportSize({ width: 1366, height: 900 }); await settle(p, 300);
  await p.locator("button, a").filter({ hasText: re }).first().click(); await settle(p, 1000); };

// ── (1) three pages × three widths ──
for (const [name, re] of [["Item Master", /^Item Master/], ["Inward", /^Inward/], ["Order Pipeline", /^Order Pipeline/]]) {
  await open(re);
  for (const [w, hgt] of [[360, 740], [390, 844], [1366, 900]]) {
    await p.setViewportSize({ width: w, height: hgt }); await settle(p, 700);
    const r = await probe(p, w <= 768);
    ok(`${name} ${w}: no sideways page scroll`, !r.overflow);
    ok(`${name} ${w}: no text under 12 px`, r.small.length === 0, r.small.slice(0, 5).join(", "));
    if (w <= 768) ok(`${name} ${w}: every button >= 44 px tall (${r.n} buttons)`, r.n > 0 && r.lowPhone.length === 0, r.lowPhone.slice(0, 5).join(", "));
    ok(`${name} ${w}: every Btn meets its height (40 desktop / 44 phone)`, r.lowBtn.length === 0, r.lowBtn.slice(0, 5).join(", "));
  }
}

// ── (2) Item Master phone header at 430 / 480 ──
await open(/^Item Master/);
for (const w of [430, 480]) {
  await p.setViewportSize({ width: w, height: 900 }); await settle(p, 700);
  const hb = await p.evaluate(() => [...document.querySelectorAll(".page-header-actions > button")].filter((x) => x.offsetParent).map((x) => {
    const r = x.getBoundingClientRect(); return { t: x.innerText.trim(), w: Math.round(r.width), h: Math.round(r.height), clip: x.scrollWidth > x.clientWidth + 1, right: r.right };
  }));
  const add = hb.find((x) => /Add Item/.test(x.t));
  ok(`Item Master ${w}: "+ Add Item" shows its full label`, !!add && add.t.includes("+ Add Item") && !add.clip && add.w >= 100, JSON.stringify(add));
  ok(`Item Master ${w}: every header action >= 44 px tall, unclipped and on screen`, hb.length >= 3 && hb.every((x) => x.h >= 44 && !x.clip && x.right <= w + 1), JSON.stringify(hb));
  ok(`Item Master ${w}: no sideways page scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
}

// ── (3) Submit Inward: Saved ✓ for ~1.2 s, then the normal label ──
await open(/^Inward/);
const box = p.locator("input[placeholder='Search items by name or code…']").first();
await box.click(); await box.fill("GREASE"); await settle(p, 400); await box.press("Enter"); await settle(p, 400);
await p.locator("input[placeholder='Enter quantity']").fill("3");
const submit = p.getByRole("button", { name: /Submit Inward/ });
const stockOf = () => p.evaluate(() => JSON.parse(localStorage.getItem("erp_items")).Hardware.find((i) => i.code === "GREASE").stock);
const before = await stockOf();
await submit.click();
const t0 = Date.now();
const doneSeen = await p.waitForFunction(() => document.querySelector('[data-btn-state="done"]')?.textContent.includes("Saved ✓"), null, { timeout: 2000 }).then(() => true).catch(() => false);
ok("Submit Inward: the button reads \"Saved ✓\" right after the submit", doneSeen);
ok("Submit Inward: the button keeps its \"Submit Inward\" name while it says Saved ✓", await submit.count() === 1);
ok("Submit Inward: \"Saved ✓\" is not covered by the green ✓ layer", await p.evaluate(() => {
  const t = document.querySelector('[data-btn-state="done"]')?.closest("button")?.querySelector(".wu-savetick");
  return !t || getComputedStyle(t).display === "none"; }));
await p.waitForFunction(() => document.querySelector("[data-btn-state]")?.getAttribute("data-btn-state") === "idle", null, { timeout: 4000 }).catch(() => {});
const back = Date.now() - t0;
ok("Submit Inward: the normal label is back after ~1.2 s", (await submit.innerText()).trim() === "Submit Inward" && back >= 900 && back < 3000, `${back} ms`);
ok("Submit Inward: the stock really moved (+3)", (await stockOf()) === before + 3, `${before} → ${await stockOf()}`);

ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
