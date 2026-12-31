// 2026-12-07 — owner bug: "Fill Rack" vanished (disabled) as soon as ONE BOM
// part was short in stock, so the machine could not be put on the rack at all.
// Owner rule: Fill Rack is ALWAYS offered. What is in stock is issued; the short
// quantity goes to the EXISTING pending path (BOM Outward "not issued" → Stores
// owed pending job), is shown on the rack slot and on the machine's card / jobs
// popup on the production line, and is received later through the existing
// "Part received" flow. The machine still moves from the rack to production.
// The same holds for Direct Production from the BOM screen when the rack is full.
// Companion static guard: chaukidar 14 (tests/chaukidar.test.mjs).
// LOCAL TEST DATA ONLY (localStorage-mode build).
import { launch, login, gotoMachineTracker, makeOk, ls, settle, signReceipt, revealInMore } from "./lib/helpers.mjs";

// (a) BOM M-10 needs Bolt set × 2 (20 in stock) and Frame 10kg × 3 (only 1 in
// stock → 2 short). Slot M-10-1#2 already holds SN-OCC, slot M-10-1#1 is empty,
// so after one fill the M-10 rack is full (used for (g)).
const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  const it = (id, code, name, stock) => ({ id, code, name, unit: "Nos", stock, min: 0, status: "safe", trend: [stock, stock, stock, stock, stock], history: [], isCritical: false, outwardInputType: "checkbox", checkPoints: [] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it(1, "BLT-1", "Bolt set", 20), it(2, "FRM-10", "Frame 10kg", 1)] }));
  const dur = { Assembly: { minutes: 480 }, Mechanical: { minutes: 480 }, Electrical: { minutes: 480 }, Trial: { minutes: 240 } };
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, deptDurations: dur, items: [{ code: "BLT-1", qty: 2 }, { code: "FRM-10", qty: 3 }] } }));
  const now = new Date().toISOString();
  localStorage.setItem("erp_machines", JSON.stringify([
    { id: 90, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-OCC", stage: "BOM Issued", status: "active", currentDepartment: "BOM Issued", departmentEnteredAt: now, rackSlot: "M-10-1#2", createdDate: "01 Dec 2026", history: [] },
  ]));
  for (const k of ["erp_handovers", "erp_pending_handover_items", "erp_pending", "erp_outward"]) localStorage.setItem(k, "[]");
};

const { ok, done } = makeOk();
const { b, p, errs } = await launch(seed, { width: 1440, height: 900 });
await login(p, "admin", "admin123");

// A click that never hangs the suite: a disabled / missing control is a FAIL
// line further down, not a 30 s timeout crash.
const tap = async (loc, timeout = 4000) => { try { await loc.first().click({ timeout }); await settle(p, 1200); return true; } catch { return false; } };
const visible = async (loc) => (await loc.count()) > 0 && await loc.first().isVisible().catch(() => false);
const stock = async (code) => Object.values((await ls(p, "erp_items")) || {}).flat().find((i) => i && i.code === code)?.stock;
const machineBy = async (sn) => ((await ls(p, "erp_machines")) || []).find((m) => m.serialNo === sn);
const jobsFor = async (m, code) => ((await ls(p, "erp_pending_handover_items")) || []).filter((j) => m && String(j.machineId) === String(m.id) && j.itemCode === code);
// After Issue Stock: step through the follow-up popups (critical confirm,
// durations, destination) until the machine exists or nothing is left to press.
const finishIssue = async (sn, { dest = null } = {}) => {
  for (let i = 0; i < 8 && !(await machineBy(sn)); i++) {
    if (await visible(p.locator("[data-bom-why]"))) { for (const l of await p.locator("[data-bom-why-line]").all()) await tap(l.locator('[data-bom-why-pick="Ordered"]')); await tap(p.locator("[data-bom-why-save]")); continue; }   // 2026-12-31 (owner 17:04): a real reason for each short part
    if (dest && await visible(p.locator(`[data-dest="${dest}"]`))) { await tap(p.locator(`[data-dest="${dest}"]`)); continue; }
    if (await visible(p.getByRole("button", { name: /Confirm Issue|Confirm Over-Issue/ }))) { await tap(p.getByRole("button", { name: /Confirm Issue|Confirm Over-Issue/ })); continue; }
    if (await visible(p.getByRole("button", { name: /Save Durations/ }))) { await tap(p.getByRole("button", { name: /Save Durations/ })); continue; }
    await p.waitForTimeout(500);
  }
};
const issueFromBom = async (sn, opts) => {
  await p.locator("input[placeholder^='e.g. SHT']").fill(sn);
  await tap(p.getByRole("button", { name: /Proceed to Issue/ }));
  await tap(p.getByRole("button", { name: /Issue Stock/ }));
  await finishIssue(sn, opts);
};

// ── (b) the empty rack slot offers Fill Rack although Frame 10kg is short ──
await gotoMachineTracker(p);
const SLOT = "M-10-1#1";
const slot = p.locator(`[data-slot="${SLOT}"]`).first();
ok("(a) seed: slot M-10-1#1 is empty, M-10-1#2 holds SN-OCC", await slot.getAttribute("data-slot-state") === "empty" && await p.locator('[data-slot="M-10-1#2"]').first().getAttribute("data-serial") === "SN-OCC");
// Open the details panel with the slot's own click (a pointer click at the
// centre would land on the nested face ＋ Fill Rack button instead).
const openPanel = async () => { await slot.evaluate((el) => el.click()).catch(() => {}); await settle(p, 800); };
const face = p.locator(`[data-rack-fill="${SLOT}"]`);
const faceOn = await face.count() === 1 && await face.isEnabled();
ok("(b) rack face shows ＋ Fill Rack, ENABLED, with one part short", faceOn, faceOn ? "" : await face.count() ? `disabled; why: ${await p.locator(`[data-rack-fill-why="${SLOT}"]`).innerText().catch(() => "")}` : "missing");
await openPanel();
const panelFill = p.locator('.rack-panel [data-action="fill"]');
ok("(b) rack details panel shows ＋ Fill Rack, ENABLED", await panelFill.count() === 1 && await panelFill.isEnabled());
const filled = await tap(panelFill) && await visible(p.locator("input[placeholder^='e.g. SHT']"));
ok("(b) Fill Rack opens the M-10 BOM (serial first)", filled);

// ── (c) filling issues what is in stock; the short 2 become ONE pending job ──
if (filled) await issueFromBom("SN-SHORT-1");
const m1 = await machineBy("SN-SHORT-1");
ok("(c) machine SN-SHORT-1 created on that rack (BOM Issued, slot M-10-1#1)", !!m1 && m1.stage === "BOM Issued" && m1.rackSlot === SLOT, JSON.stringify(m1 && [m1.stage, m1.rackSlot]));
ok("(c) stock in hand was issued: Bolt set 20→18, Frame 10kg 1→0 (never negative)", await stock("BLT-1") === 18 && await stock("FRM-10") === 0, `BLT-1=${await stock("BLT-1")} FRM-10=${await stock("FRM-10")}`);
const j1s = await jobsFor(m1, "FRM-10"); const j1 = j1s[0];
ok("(c) exactly ONE pending job for the short part, none for the full part", j1s.length === 1 && (await jobsFor(m1, "BLT-1")).length === 0, JSON.stringify(j1s.map((j) => [j.itemCode, j.qty])));
ok("(c) it is the existing not-issued path: Stores, owed, open, qty = short 2", !!j1 && Number(j1.qty) === 2 && j1.assignedDepartment === "Stores" && j1.kind === "owed" && j1.status === "open" && /^Part not issued at BOM Outward/.test(j1.description || ""), j1 ? `${j1.assignedDepartment} · ${j1.kind} · ${j1.status} · qty ${j1.qty} · ${j1.description}` : "no job");
ok("(c) the shortfall is not tracked twice (no Pending Stock row for SN-SHORT-1)", !((await ls(p, "erp_pending")) || []).some((r) => r && (r.serialNo === "SN-SHORT-1" || (m1 && r.issueId && r.issueId === m1.issueId))));
ok("(c) audit: pending_item_raised for SN-SHORT-1", ((await ls(p, "erp_audit")) || []).some((a) => a.type === "pending_item_raised" && a.serialNo === "SN-SHORT-1"));

// ── (d) the rack slot names the missing part ──
await p.keyboard.press("Escape").catch(() => {});
await gotoMachineTracker(p);
const slotTxt = (await slot.innerText().catch(() => "")).replace(/\s+/g, " ");
ok("(d) slot now holds SN-SHORT-1 and says 1 part missing", await slot.getAttribute("data-serial") === "SN-SHORT-1" && await slot.locator("[data-bom-ready]").getAttribute("data-bom-ready").catch(() => null) === "1", slotTxt);
ok("(d) slot face names the missing part (Frame 10kg)", /Frame 10kg|FRM-10/.test(slotTxt), slotTxt);
await openPanel();
const panelTxt = (await p.locator(".rack-panel").first().innerText().catch(() => "")).replace(/\s+/g, " ");
ok("(d) rack panel lists Frame 10kg as not issued / pending", /not issued/i.test(panelTxt) && /Frame 10kg|FRM-10/.test(panelTxt), /not issued/i.test(panelTxt) ? "" : panelTxt.slice(0, 300));

// ── (e) the machine still moves from the rack to production ──
await tap(p.locator('.rack-panel [data-action="assemble"]'));
if (await visible(p.locator("[data-start-checklist]"))) ok("(e) no Assembly checklist is seeded — none expected", false);
const m1b = await machineBy("SN-SHORT-1");
ok("(e) Assemble works with the part still pending: SN-SHORT-1 is in Assembly", !!m1b && m1b.stage === "Assembly", JSON.stringify(m1b && m1b.stage));
ok("(e) audit: production_started for SN-SHORT-1", JSON.stringify((await ls(p, "erp_audit")) || []).includes("production_started"));
await p.keyboard.press("Escape").catch(() => {});
if (await p.locator(".rack-panel").count()) await tap(p.locator('.rack-panel button[aria-label="Close"]'), 1500);
await tap(p.locator('[data-summary-card="active"]'), 3000);
const cardMissing = m1 ? (await p.locator(`[data-card-missing="${m1.id}"]`).innerText().catch(() => "")) : "";
const chip = m1 ? await revealInMore(p, p.locator(`[data-card-jobs="${m1.id}"]`)) : p.locator("[data-none]");
const opened = await tap(chip);
const drawerTxt = opened ? (await p.locator("[data-jobs-drawer]").innerText().catch(() => "")).replace(/\s+/g, " ") : "";
ok("(e) production card or its Pending Jobs popup shows Frame 10kg pending", /Frame 10kg|FRM-10/.test(cardMissing) || /Frame 10kg|FRM-10/.test(drawerTxt), `card="${cardMissing}" drawer="${drawerTxt.slice(0, 200)}"`);
const row = j1 ? p.locator(`[data-jobs-drawer] [data-job-row="${j1.id}"]`) : p.locator("[data-none]");
ok("(e) popup row for the short part is a PART job with 📦 Part received", await row.count() === 1 && await row.locator("button", { hasText: /Part received/ }).count() === 1);

// ── (f) Part received later closes it; stock ends right ──
const recvOpen = await tap(row.locator("button", { hasText: /Part received/ }));
if (recvOpen) {
  ok("(f) receipt defaults to the short quantity 2", (await p.locator("[data-receive-qty]").inputValue().catch(() => "")) === "2");
  await p.locator("[data-receive-qty]").fill("2");
  await p.locator("[data-receive-check]").check().catch(() => {}); await signReceipt(p);
  await tap(p.locator("[data-job-submit]"));
} else ok("(f) Part received opens the receipt sheet", false);
const j1r = j1 ? ((await ls(p, "erp_pending_handover_items")) || []).find((j) => j.id === j1.id) : null;
ok("(f) job closed by the receipt (received 2, resolved)", !!j1r && j1r.status === "resolved" && Number(j1r.receivedQty) === 2, JSON.stringify(j1r && [j1r.status, j1r.receivedQty]));
ok("(f) stock right: received 2 went into the machine — Frame 10kg stays 0, Bolt set 18", await stock("FRM-10") === 0 && await stock("BLT-1") === 18, `FRM-10=${await stock("FRM-10")} BLT-1=${await stock("BLT-1")}`);
const fitted = ((await ls(p, "erp_outward")) || []).filter((e) => e && e.serialNo === "SN-SHORT-1").flatMap((e) => e.items || []).filter((x) => x.code === "FRM-10").reduce((s, x) => s + (Number(x.issueQty) || 0), 0);
ok("(f) SN-SHORT-1 got the full BOM quantity of Frame 10kg (1 at fill + 2 received = 3)", fitted === 3, `issued ${fitted}`);
const audit = (await ls(p, "erp_audit")) || [];
ok("(f) audit: pending_item_received + pending_item_completed_on_receipt", audit.some((a) => a.type === "pending_item_received" && a.serialNo === "SN-SHORT-1") && audit.some((a) => a.type === "pending_item_completed_on_receipt" && a.serialNo === "SN-SHORT-1"));
await p.keyboard.press("Escape").catch(() => {});
if (await p.locator("[data-jobs-drawer]").count()) await tap(p.locator("[data-jobs-drawer] button[aria-label='Close']"), 1500);
ok("(f) card no longer says the part is missing", !m1 || await p.locator(`[data-card-missing="${m1.id}"]`).count() === 0);

// ── (g) rack full → Direct Production from the BOM with a short part ──
await gotoMachineTracker(p);
const full = (await p.locator('[data-slot^="M-10-1#"]').evaluateAll((xs) => xs.map((x) => x.getAttribute("data-slot-state")))).every((s) => s && s !== "empty");
ok("(g) the M-10 rack is full (both slots taken)", full);
await tap(p.locator("button, a").filter({ hasText: /^Outward/ }));
await tap(p.getByText("Open BOM →"));
if (await visible(p.locator("input[placeholder^='e.g. SHT']"))) await issueFromBom("SN-SHORT-2", { dest: "direct" });
const m2 = await machineBy("SN-SHORT-2");
ok("(g) Direct Production created SN-SHORT-2 in Assembly, off the rack", !!m2 && m2.stage === "Assembly" && !m2.rackSlot, JSON.stringify(m2 && [m2.stage, m2.rackSlot]));
const j2s = await jobsFor(m2, "FRM-10");
ok("(g) the short Frame 10kg × 3 became ONE Stores owed not-issued job on SN-SHORT-2", j2s.length === 1 && Number(j2s[0].qty) === 3 && j2s[0].assignedDepartment === "Stores" && j2s[0].kind === "owed" && j2s[0].status === "open" && /^Part not issued at BOM Outward/.test(j2s[0].description || ""), JSON.stringify(j2s.map((j) => [j.assignedDepartment, j.kind, j.status, j.qty, j.description])));
ok("(g) Bolt set issued (18→16), Frame 10kg not driven negative (0)", await stock("BLT-1") === 16 && await stock("FRM-10") === 0, `BLT-1=${await stock("BLT-1")} FRM-10=${await stock("FRM-10")}`);

ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);
