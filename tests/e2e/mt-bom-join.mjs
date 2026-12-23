// tests/e2e/mt-bom-join.mjs — paired BOMs + join any Active Build (LOCAL TEST DATA ONLY).
// Owner approval 2026-12-18 19:08 "बाद में जाके एक ही मशीन बनते, TM और TR, वो अलग से ट्रायल में मर्ज होके जाना चाहिए"
// and 2026-12-21 11:38 "एडिट BOM में अगर मैंने ज्वाइन किया है तो ऑप्शन नहीं होना चाहिए। अगर नहीं ज्वाइन किए हुए ना तो
// वो मैं एक्टिव बिल्ड वाला कोई भी मशीन ज्वाइन कर सकता हूँ". Fails on the old code (no "Always joins with BOM", no
// auto-join, the Join list only shows machines waiting in Trial, the chip shows only the serial).
// Owner 2026-12-21 13:36 "इफ मशीन ऑलरेडी जॉइन है तो वो कार्ड में शो होना चाहिए कि कौन से मशीन के साथ जॉइन है": every joined card
// shows "Joined with: <model> · <name> (<serial>) — now in <department>" (one line per partner, ≥ 44 px, ≥ 12 px), and a tap
// scrolls to + highlights the partner card.
// At 390 and 1366 (Super Admin):
//   1. BOM edit → Linked machines → "Always joins with BOM" = TR15 → Save pairing → both BOMs carry one pair id.
//   2. Issue TM15 and TR15 from Outward with the SAME serial SZTM6000625 → the two machines are joined automatically,
//      have NO Join machine / Unjoin button, and the chip reads "Joined with TR15 · THEPLA ROASTING MACHINE (SZTM6000625)".
//   3. An unpaired machine accepted in Trial: its Join list shows unpaired Active Builds from OTHER departments (Mechanical,
//      Electrical, Assembly) and leaves out paired, already joined, rack and Ready machines; joining works, chip shows names.
//      A machine outside Trial that is not joined has no Join button (compact phone cards); once joined it may add a 3rd.
//   4. A joined group with one machine outside Trial: Trial → Ready is refused with the reason (no certificate opens).
import { launch, login, makeOk, settle, ls } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
const SERIAL = "SZTM6000625";

const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_trial", username: "trial", password: pw("trial123"), fullName: "Vikram (Trial)", role: "Production", status: "active", departments: ["Trial"] }]));
  const it = (id, code, name, stock) => ({ id, code, name, unit: "Nos", stock, min: 0, status: "safe", trend: [stock, stock, stock, stock, stock], history: [], isCritical: false, outwardInputType: "checkbox", checkPoints: [] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it(1, "BLT-1", "Bolt set", 50)] }));
  const dur = { Assembly: { minutes: 480 }, Mechanical: { minutes: 480 }, Electrical: { minutes: 480 }, Trial: { minutes: 240 } };
  const bom = (label, extra = {}) => ({ label, rackCapacity: 0, deptDurations: dur, items: [{ code: "BLT-1", qty: 1 }], ...extra });
  localStorage.setItem("erp_bomdefs", JSON.stringify({
    TM15: bom("THEPLA MAKING MACHINE"), TR15: bom("THEPLA ROASTING MACHINE"),
    "M-10": bom("KHAKHRA MAKING"), "R-10": bom("KHAKHRA ROASTING"), "X-1": bom("DOUGH BALL CUTTER"),
    TP20: bom("PURI PRESS", { joinPairGroup: "seed-pair" }), TQ20: bom("PURI FRYER", { joinPairGroup: "seed-pair" }),
  }));
  const m = (id, bomKey, label, sn, dept, o = {}) => ({ id, bomKey, bomLabel: label, serialNo: sn, stage: dept, status: "active", currentDepartment: dept, departmentEnteredAt: h(2), createdDate: "15 Dec 2026", history: [], ...o });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(21, "M-10", "KHAKHRA MAKING", "SZKM10A", "Mechanical"),
    m(22, "R-10", "KHAKHRA ROASTING", "SZKR10A", "Electrical"),
    m(23, "X-1", "DOUGH BALL CUTTER", "SZX1", "Assembly"),
    m(24, "R-10", "KHAKHRA ROASTING", "SZKR10B", "Trial", { trialGroupId: "seed-g1" }),
    m(25, "M-10", "KHAKHRA MAKING", "SZKM10B", "Trial", { trialGroupId: "seed-g1" }),
    m(26, "TP20", "PURI PRESS", "SZTP20A", "Trial"),
    m(27, "X-1", "DOUGH BALL CUTTER", "SZX2", "Ready", { status: "completed", completedDate: "2026-12-18" }),
    m(28, "X-1", "DOUGH BALL CUTTER", "SZX3", "Trial"),
  ]));
  for (const k of ["erp_handovers", "erp_pending_handover_items", "erp_pending", "erp_outward", "erp_dept_ratings", "erp_attachments", "erp_audit"]) localStorage.setItem(k, "[]");
};

const goto = async (p, re, wait) => {
  await p.evaluate((src) => { const r = new RegExp(src); const b = [...document.querySelectorAll("button, a")].find((x) => r.test((x.textContent || "").trim())); if (b) b.click(); }, re.source);
  if (wait) await p.locator(wait).first().waitFor({ timeout: 25000 }).catch(() => {});
  await settle(p, 1200);
};
const tap = async (p, loc, timeout = 5000) => { try { await loc.first().click({ timeout }); await settle(p, 900); return true; } catch { return false; } };
const visible = async (loc) => (await loc.count()) > 0 && await loc.first().isVisible().catch(() => false);
const machineBy = async (p, bomKey, sn) => ((await ls(p, "erp_machines")) || []).find((x) => x.bomKey === bomKey && x.serialNo === sn);

const openBomEdit = async (p, key) => {
  const btns = p.locator('button[title="BOM actions"]'); const n = await btns.count(); let idx = -1;
  for (let i = 0; i < n && idx < 0; i++) {
    const t = await btns.nth(i).evaluate((el) => { let e = el; for (let k = 0; k < 3 && e; k++) e = e.parentElement; return e ? e.innerText : ""; });
    if (new RegExp(`(^|\\s)${key}(\\s|$)`).test(t)) idx = i;
  }
  if (idx < 0) return false;
  await btns.nth(idx).click(); await settle(p, 300);
  await p.getByRole("menu").getByText("Edit BOM").click(); await settle(p, 800);
  await p.getByRole("button", { name: /Edit BOM/ }).first().click(); await settle(p, 600);
  await p.locator('[data-bom-edit-tab="links"]').click(); await settle(p, 300);
  return true;
};
const issue = async (p, key, sn) => {
  await goto(p, /^Outward/, `[data-bom-card="${key}"]`);
  await tap(p, p.locator(`[data-bom-card="${key}"]`));
  await p.locator("input[placeholder^='e.g. SHT']").fill(sn);
  await tap(p, p.getByRole("button", { name: /Proceed to Issue/ }));
  await tap(p, p.getByRole("button", { name: /Issue Stock/ }));
  for (let i = 0; i < 8 && !(await machineBy(p, key, sn)); i++) {
    if (await visible(p.locator('[data-dest="direct"]'))) { await tap(p, p.locator('[data-dest="direct"]')); continue; }
    if (await visible(p.getByRole("button", { name: /Confirm Issue|Confirm Over-Issue/ }))) { await tap(p, p.getByRole("button", { name: /Confirm Issue|Confirm Over-Issue/ })); continue; }
    if (await visible(p.getByRole("button", { name: /Save Durations/ }))) { await tap(p, p.getByRole("button", { name: /Save Durations/ })); continue; }
    await p.waitForTimeout(500);
  }
  return machineBy(p, key, sn);
};
const showAll = async (p) => { for (let i = 0; i < 4; i++) { const more = p.getByRole("button", { name: /^Show all/ }); if (!(await more.count())) break; await more.first().click().catch(() => {}); await settle(p, 500); } };
// The card control of machine id (Active Builds card or detail), scrolled into view.
const ctl = (p, sel) => p.locator(sel).first();
const smallText = (p, root) => p.evaluate((sel) => {
  const s = document.querySelector(sel); if (!s) return ["missing"];
  return [...s.querySelectorAll("*")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && e.getBoundingClientRect().width > 0 && parseFloat(getComputedStyle(e).fontSize) < 12).map((e) => e.textContent.trim().slice(0, 24));
}, root);

for (const [W, H] of [[390, 844], [1366, 900]]) {
  const tag = `[${W}] `;
  const { b, p, errs } = await launch(seed, { width: 1200, height: 1000 });
  await login(p, "admin", "admin123");

  // ── 1. pair TM15 + TR15 in BOM edit ──
  await goto(p, /^Outward/, '[data-bom-card="TM15"]');
  await p.setViewportSize({ width: W, height: H }); await settle(p, 600);
  const opened = await openBomEdit(p, "TM15");
  ok(tag + "BOM edit opens on the Linked machines tab", opened && await visible(p.locator("[data-bom-join-pair-step]")));
  ok(tag + "BOM edit shows \"Always joins with BOM\" (not paired yet)", /Always joins with BOM/.test(await p.locator("[data-bom-join-pair-step]").innerText().catch(() => "")) && /Not paired/.test(await p.locator("[data-bom-join-pair-current]").innerText().catch(() => "")));
  const sel = p.locator("[data-bom-join-pair-step] [data-bom-join-pair-select]");
  ok(tag + "pair picker is at least 44 px tall", ((await sel.boundingBox().catch(() => null)) || { height: 0 }).height >= 44, JSON.stringify(await sel.evaluate((e) => [e.getBoundingClientRect().height, getComputedStyle(e).height, getComputedStyle(e).minHeight, getComputedStyle(e).maxHeight]).catch(() => null)));
  ok(tag + "pair picker lists other BOMs, not itself", await sel.locator("option[value='TR15']").count() === 1 && await sel.locator("option[value='TM15']").count() === 0);
  await sel.selectOption("TR15").catch(() => {}); await settle(p, 200);
  await tap(p, p.locator("[data-bom-join-pair-save]"));
  ok(tag + "Save pairing says it is shown on both BOMs", /always joins with TR15/i.test(await p.locator("[data-bom-join-pair-msg]").innerText().catch(() => "")));
  const bd = (await ls(p, "erp_bomdefs")) || {};
  ok(tag + "both BOMs carry the same pair id (mirrored)", !!bd.TM15?.joinPairGroup && bd.TM15.joinPairGroup === bd.TR15?.joinPairGroup, JSON.stringify([bd.TM15?.joinPairGroup, bd.TR15?.joinPairGroup]));
  ok(tag + "audit bom_join_pair_updated written", ((await ls(p, "erp_audit")) || []).some((a) => a.type === "bom_join_pair_updated" && a.ref === "TM15"));
  ok(tag + "BOM edit text is 12 px or larger in the pairing block", (await smallText(p, "[data-bom-join-pair-step]")).length === 0, JSON.stringify(await smallText(p, "[data-bom-join-pair-step]")));
  // leave edit mode (nothing else changed) and close the drawer
  await tap(p, p.getByRole("button", { name: /✕ Cancel/ }), 2500);
  await tap(p, p.getByRole("button", { name: /✕ Close/ }), 2500);

  // ── 2. issue both with the same serial → auto-joined ──
  const tm = await issue(p, "TM15", SERIAL);
  const tr = await issue(p, "TR15", SERIAL);
  ok(tag + "TM15 and TR15 issued with the same serial", !!tm && !!tr, JSON.stringify([tm?.id, tr?.id]));
  let joined = null;
  for (let i = 0; i < 10; i++) {
    const a = await machineBy(p, "TM15", SERIAL), c = await machineBy(p, "TR15", SERIAL);
    if (a?.trialGroupId && a.trialGroupId === c?.trialGroupId) { joined = [a, c]; break; }
    await p.waitForTimeout(400);
  }
  ok(tag + "paired machines are joined automatically (one group id)", !!joined);
  ok(tag + "audit machine_pair_auto_joined written", ((await ls(p, "erp_audit")) || []).some((a) => a.type === "machine_pair_auto_joined"));

  await goto(p, /^Machine Tracker/, ".mt-premium");
  await settle(p, 900);
  await showAll(p);
  const group = (ids) => p.locator(ids.map((id) => `[data-mt-group]:has([data-mt-group-member="${id}"])`).join(""));
  const inGroup = (id) => p.evaluate((id) => !!document.querySelector(`[data-mt-group] [data-mt-group-member="${id}"]`), id);
  if (joined) {
    const [a, c] = joined;
    const g = p.locator(`[data-mt-group]:has([data-mt-group-member="${a.id}"])`);
    ok(tag + "paired machines show as ONE merged card", (await g.count()) === 1 && await g.locator(`[data-mt-group-member="${c.id}"]`).count() === 1);
    ok(tag + "merged card title: TM15 + TR15", ((await g.locator("[data-mt-group-title]").textContent().catch(() => "")) || "").trim() === "TM15 + TR15");
    const ser = ((await g.locator("[data-mt-group-serial]").allTextContents().catch(() => [])) || []).map((t) => t.replace(/\s+/g, " "));
    ok(tag + "both serials (and names) under the title", ser.length === 2 && ser.some((t) => /TM15 · THEPLA MAKING MACHINE · S\/N SZTM6000625/.test(t)) && ser.some((t) => /TR15 · THEPLA ROASTING MACHINE · S\/N SZTM6000625/.test(t)), JSON.stringify(ser));
    ok(tag + "same department → the normal step bar", await g.locator("[data-mt-group-stepper]").count() === 1 && await g.locator("[data-mt-group-depts]").count() === 0);
    ok(tag + "paired machines have NO Join machine / Unjoin button", (await p.locator(`[data-trial-join="${a.id}"], [data-trial-join="${c.id}"], [data-trial-unjoin="${a.id}"], [data-trial-unjoin="${c.id}"]`).count()) === 0);
    ok(tag + "each member keeps its own Finish for its own department (Assembly → Mechanical)", (await g.locator('button[data-act="main"]').allTextContents()).filter((t) => /Finish → Mechanical/.test(t)).length === 2);
    ok(tag + "each member keeps History / Edit serials / Customer report", await g.locator(`[data-mt-mid="${a.id}"] [data-card-history]`).count() === 1 && await g.locator(`[data-mt-mid="${c.id}"] [data-machine-serials-btn]`).count() === 1 && await g.locator(`[data-mt-mid="${c.id}"] [data-card-customer-report]`).count() === 1);
    ok(tag + "merged card text is 12 px or larger (header)", (await smallText(p, `[data-mt-group]:has([data-mt-group-member="${a.id}"]) .mjg-head`)).length === 0, JSON.stringify(await smallText(p, `[data-mt-group]:has([data-mt-group-member="${a.id}"]) .mjg-head`)));
  }
  ok(tag + "a paired machine whose partner is not issued shows \"Joins TQ20 automatically\", no Join", /Joins TQ20 automatically/.test(await ctl(p, '[data-paired-join-pending="26"]').textContent().catch(() => "") || "") && (await p.locator('[data-trial-join="26"]').count()) === 0);

  // ── both members in Trial (seeded 24 + 25): ONE Finish → Ready, no member Finish → Ready ──
  const g12 = group([24, 25]);
  ok(tag + "seeded Trial pair is one merged card", (await g12.count()) === 1);
  ok(tag + "merged card has exactly ONE Finish → Ready (enabled)", (await g12.getByRole("button", { name: /Finish → Ready/ }).count()) === 1 && await g12.locator("[data-mt-group-finish]").isEnabled().catch(() => false));
  await g12.locator("[data-mt-group-finish]").scrollIntoViewIfNeeded().catch(() => {});
  const fb = await g12.locator("[data-mt-group-finish]").boundingBox().catch(() => null);
  ok(tag + "group Finish → Ready is >= 44 px tall and inside the screen width", !!fb && fb.height >= 44 && fb.x >= 0 && fb.x + fb.width <= W + 1, JSON.stringify(fb));
  await g12.locator("[data-mt-group-finish]").click().catch(() => {}); await settle(p, 900);
  ok(tag + "group Finish → Ready opens the ONE shared Trial Certificate (both machines listed)", await visible(p.locator(".tc-form")) && /2 machines|SZKR10B[\s\S]*SZKM10B|SZKM10B[\s\S]*SZKR10B/.test(await p.locator(".tc-form").first().textContent().catch(() => "") || ""));
  await p.keyboard.press("Escape").catch(() => {}); await settle(p, 500);
  if (await visible(p.locator(".tc-form"))) { await tap(p, p.getByRole("button", { name: /^(Close|Cancel)$/ }), 2000); }
  ok(tag + "no sideways scroll with merged cards", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

  // ── Unjoin splits the merged card back into two cards ──
  // 2026-12-23 (owner 11:26, MT audit M8): Unjoin asks inside the page ("Keep joined" / "Unjoin"), never window.confirm
  let nativeDialog = false; const onDialog = (d) => { nativeDialog = true; d.dismiss().catch(() => {}); }; p.on("dialog", onDialog);
  await ctl(p, '[data-trial-unjoin="24"]').scrollIntoViewIfNeeded().catch(() => {});
  await tap(p, ctl(p, '[data-trial-unjoin="24"]')); await settle(p, 600);
  ok(tag + "Unjoin asks inside the page (Keep joined / Unjoin), no browser pop-up", await visible(p.locator("[data-unjoin-ask]")) && !nativeDialog);
  await tap(p, p.locator("[data-unjoin-no]")); await settle(p, 500);
  ok(tag + "Keep joined closes the question and changes nothing", !(await visible(p.locator("[data-unjoin-ask]"))) && await inGroup(24));
  await tap(p, ctl(p, '[data-trial-unjoin="24"]')); await settle(p, 600);
  await tap(p, p.locator("[data-unjoin-yes]")); await settle(p, 800); await showAll(p);
  p.off("dialog", onDialog);
  ok(tag + "no native dialog during Unjoin", !nativeDialog);
  ok(tag + "Unjoin splits it: 24 and 25 are two separate cards again", (await group([24, 25]).count()) === 0 && !(await inGroup(24)) && !(await inGroup(25)) && await p.locator('[data-mt-mid="24"]').count() === 1 && await p.locator('[data-mt-mid="25"]').count() === 1);

  // ── unpaired machine accepted in Trial: Join list from every department ──
  ok(tag + "a not-joined machine outside Trial has no Join button (compact card)", (await p.locator('[data-trial-join="21"], [data-trial-join="22"], [data-trial-join="23"]').count()) === 0);
  const jb = ctl(p, '[data-trial-join="28"]');
  await jb.scrollIntoViewIfNeeded().catch(() => {});
  ok(tag + "unpaired Trial machine shows Join machine", await jb.isVisible().catch(() => false));
  ok(tag + "Join machine is at least 44 px tall", ((await jb.boundingBox().catch(() => null)) || { height: 0 }).height >= 44);
  await tap(p, jb);
  const sheet = p.locator("[data-trial-join-sheet]");
  ok(tag + "Join sheet opens", await visible(sheet));
  const ids = await p.locator("[data-trial-join-pick]").evaluateAll((els) => els.map((e) => e.getAttribute("data-trial-join-pick")));
  const tmId = String(joined?.[0]?.id || "x"), trId = String(joined?.[1]?.id || "y");
  ok(tag + "list shows unpaired Active Builds from other departments (M-10 Mechanical, R-10 Electrical, X-1 Assembly)", ["21", "22", "23"].every((x) => ids.includes(x)), ids.join(","));
  ok(tag + "list leaves out paired-BOM machines (TP20, TM15, TR15)", !ids.includes("26") && !ids.includes(tmId) && !ids.includes(trId), ids.join(","));
  ok(tag + "list leaves out Ready machines (27) and itself", !ids.includes("27") && !ids.includes("28"), ids.join(","));
  ok(tag + "each row shows the department (Electrical)", /Electrical/.test(await ctl(p, '[data-trial-join-pick="22"]').textContent().catch(() => "") || ""));
  ok(tag + "Join sheet text is 12 px or larger (new text)", (await smallText(p, "[data-trial-join-sheet] ul")).length === 0, JSON.stringify(await smallText(p, "[data-trial-join-sheet] ul")));
  ok(tag + "no sideways scroll with the sheet open", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await tap(p, p.locator('[data-trial-join-pick="21"]'));
  await settle(p, 600); await showAll(p);
  const log = (await ls(p, "erp_machines")) || [];
  const g21 = log.find((x) => x.id === 21)?.trialGroupId, g28 = log.find((x) => x.id === 28)?.trialGroupId;
  ok(tag + "Trial + Mechanical machines joined (one group id), departments unchanged", !!g21 && g21 === g28 && log.find((x) => x.id === 21)?.currentDepartment === "Mechanical" && log.find((x) => x.id === 28)?.currentDepartment === "Trial");
  const gx = group([21, 28]);
  ok(tag + "they show as one merged card", (await gx.count()) === 1);
  const dl = ((await gx.locator("[data-mt-group-dept]").allTextContents().catch(() => [])) || []).map((t) => t.replace(/\s+/g, " ").trim());
  ok(tag + "different departments → one line per member (X-1: Trial, M-10: Mechanical)", dl.includes("X-1: Trial") && dl.includes("M-10: Mechanical"), JSON.stringify(dl));
  ok(tag + "ONE Finish → Ready, disabled, says it waits for M-10 in Mechanical", (await gx.getByRole("button", { name: /Finish → Ready/ }).count()) === 1 && !(await gx.locator("[data-mt-group-finish]").isEnabled().catch(() => true)) && /Waits for M-10 \(Mechanical\)/.test(await gx.locator("[data-mt-group-wait]").textContent().catch(() => "") || ""));
  ok(tag + "the Mechanical member keeps its own Finish → Electrical inside the card", (await gx.locator('[data-mt-mid="21"] button[data-act="main"]').textContent().catch(() => "") || "").includes("Finish → Electrical"));
  ok(tag + "Unjoin is offered for the cross-department group", await visible(p.locator('[data-trial-unjoin="21"]')));

  // ── the joined Mechanical member adds R-10 (Electrical) as the 3rd ──
  const jb2 = ctl(p, '[data-trial-join="21"]');
  ok(tag + "joined card with room and an eligible machine shows Join (on the member)", await visible(jb2));
  if (await visible(jb2)) { await jb2.scrollIntoViewIfNeeded().catch(() => {}); await tap(p, jb2); await tap(p, p.locator('[data-trial-join-pick="22"]')); await settle(p, 600); await showAll(p); }
  const g22 = ((await ls(p, "erp_machines")) || []).find((x) => x.id === 22)?.trialGroupId;
  ok(tag + "3rd machine joins the group (max 3)", !!g22 && g22 === g21);
  ok(tag + "group of 3 is one card with 3 members", (await group([21, 22, 28]).count()) === 1);
  ok(tag + "group of 3 is full: no more Join machine", (await p.locator('[data-trial-join="21"], [data-trial-join="22"], [data-trial-join="28"]').count()) === 0);
  ok(tag + "merged card fits the screen (no sideways scroll)", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  ok(tag + "no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
  await b.close();

  // ── Trial staff: "Joined with: … — now in …" on the department card; a tap shows the partner card ──
  {
    const st = `[${W} trial staff] `;
    const { b: b2, p: q, errs: e2 } = await launch(seed, { width: 1200, height: 1000 });
    await login(q, "trial", "trial123");
    await goto(q, /^Machine Tracker/, ".mt-premium");
    await q.setViewportSize({ width: W, height: H }); await settle(q, 900); await showAll(q);
    const line = q.locator('[data-trial-joined-partner="25"]:visible').first();
    await line.scrollIntoViewIfNeeded().catch(() => {});
    const txt = ((await line.textContent().catch(() => "")) || "").replace(/\s+/g, " ");
    ok(st + "joined card says: Joined with: M-10 · KHAKHRA MAKING (SZKM10B) — now in Trial", /Joined with: M-10 · KHAKHRA MAKING \(SZKM10B\) — now in Trial/.test(txt), txt);
    const lb = await line.boundingBox().catch(() => null);
    ok(st + "joined line is >= 44 px tall and fits the screen", !!lb && lb.height >= 44 && lb.x >= 0 && lb.x + lb.width <= W + 1, JSON.stringify(lb));
    ok(st + "joined line text is 12 px or larger", await line.evaluate((e) => [...e.querySelectorAll("span")].every((x) => !x.textContent.trim() || parseFloat(getComputedStyle(x).fontSize) >= 12)).catch(() => false));
    await line.click().catch(() => {});
    const fl = await q.waitForFunction(() => { const e = document.querySelector("[data-join-flash]"); if (!e) return null; const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight ? [...e.attributes].filter((a) => /^data-/.test(a.name)).map((a) => a.value).join(",") : null; }, null, { timeout: 2500 }).then((h) => h.jsonValue()).catch(() => null);
    ok(st + "tapping it scrolls to and highlights the partner card (25)", !!fl && /(^|,)25(,|$)/.test(fl), String(fl));
    ok(st + "no sideways scroll", await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    ok(st + "no page errors", e2.length === 0, e2.slice(0, 3).join(" | "));
    await b2.close();
  }
}
await done({ close: async () => {} });
