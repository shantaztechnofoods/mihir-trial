// Item Master Nickname + Admin "Export sheet" / "Import sheet" (owner 2027-01-01 15:16–15:37). LOCAL TEST DATA ONLY.
// Since owner 2027-01-01 18:08–18:11 they are the ONE "Export" and ONE "Import" in the header.
// Real-like rounds: (1) fresh start — 5000 nicknames + stock from xlsx (timed), (2) export chosen columns with data,
// edit Minimum Stock in the file and re-import (only that column changes), (3) blank template, (4) duplicates + bad
// values fixed inline / skipped + problem rows download, (5) stale-file warning, (6) undo, (7) non-admin sees no buttons,
// (8) a second full round from the CSV + header-offset file.
import { launch, login, loginAdmin, ls, makeOk, settle } from "./lib/helpers.mjs";
import { readFileSync } from "node:fs";
import * as XLSX from "xlsx";
const { ok, done } = makeOk();
const FX = new URL("../fixtures/item-import/", import.meta.url);
const shots = process.env.SHOT_DIR || "/tmp";

const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_buy", username: "buyer", password: pw("buyer123"), fullName: "Buyer", role: "Purchase Manager", status: "active" },
    { id: "u_store", username: "store", password: pw("store123"), fullName: "Store Keeper", role: "Store Manager", status: "active" },
  ]));
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: "OLD-1", code: "OLD-1", name: "Old demo bolt", unit: "Nos", stock: 3, min: 1, max: 0, status: "safe", trend: [3, 3, 3, 3, 3], history: [], location: "" }] }));
  for (const k of ["erp_pos", "erp_followups", "erp_inward", "erp_pending"]) localStorage.setItem(k, "[]");
};
const allItems = async (p) => Object.values((await ls(p, "erp_items")) || {}).flat();
const openIM = async (p) => { await p.locator("button, a").filter({ hasText: /^Item Master/ }).first().click(); await settle(p, 1200); };
const longTasks = (p) => p.evaluate(() => { window.__lt = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(e.duration); }).observe({ type: "longtask", buffered: false }); } catch {} });
const maxLong = (p) => p.evaluate(() => Math.round(Math.max(0, ...(window.__lt || []))));
const readDownload = async (dl) => XLSX.read(readFileSync(await dl.path()), { type: "buffer" });
const aoaOf = (wb, i = 0) => XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[i]], { header: 1, defval: "" });
const toXlsx = (aoa, extra) => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "Items"); if (extra) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(extra), "_erp_export"); return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }); };

async function importFile(p, file, { name, expect, viaChange = false } = {}) {
  await p.getByRole("button", { name: "Import", exact: true }).click(); await settle(p, 800);
  const t0 = Date.now();
  await p.locator('[data-testid="item-import-file"]').setInputFiles(typeof file === "string" ? file : { name, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: file });
  await p.locator('[data-testid="item-import-mapping"]').waitFor({ timeout: 20000 });
  const parseMs = Date.now() - t0;
  // compact check first ("Columns look right?"); "Change" opens the full editor where the checkbox confirms
  const mapText = (await p.locator('[data-testid="item-import-map-summary"]').innerText().catch(() => "")).replace(/\s+/g, " ");
  let mapping = [];
  if (!viaChange && !globalThis.__mapShot) { globalThis.__mapShot = 1; await p.screenshot({ path: `${shots}/item-import-columns-check-1366.png` }); }
  if (viaChange) {
    await p.locator('[data-testid="item-import-change-map"]').click(); await settle(p, 200);
    mapping = await p.evaluate(() => [...document.querySelectorAll('select[data-testid^="item-import-map-"]')].map((s) => s.value));
    await p.locator('[data-testid="item-import-confirm-map"]').check();
  }
  const t1 = Date.now();
  await p.locator(viaChange ? '[data-testid="item-import-to-preview"]' : '[data-testid="item-import-map-yes"]').click();
  await p.locator('[data-testid="item-import-summary"]').waitFor({ timeout: 20000 });
  const previewMs = Date.now() - t1;
  const summary = await p.locator('[data-testid="item-import-summary"]').innerText();
  if (expect) ok(`${expect.label}: preview ${expect.text}`, summary.replace(/\s+/g, " ").includes(expect.text), summary.replace(/\s+/g, " "));
  return { parseMs, previewMs, summary, mapping, mapText };
}
async function apply(p) {
  const t0 = Date.now();
  await p.locator('[data-testid="item-import-apply"]').click();
  await p.locator('[data-testid="item-import-done"]').waitFor({ timeout: 30000 });
  return { applyMs: Date.now() - t0, result: (await p.locator('[data-testid="item-import-result"]').innerText()).replace(/\s+/g, " ") };
}
const closeDialog = async (p) => { await p.keyboard.press("Escape"); await settle(p, 400); };

const { b, p, errs } = await launch(seed, { width: 1366, height: 900 });
p.on("dialog", (d) => d.accept());
await loginAdmin(p);
await openIM(p);

// ── ONE Export + ONE Import (owner 2027-01-01 18:08–18:11) ──
await p.screenshot({ path: `${shots}/item-header-one-io-1366.png`, clip: { x: 0, y: 0, width: 1366, height: 120 } });
ok("admin header: exactly one Export and one Import", await p.getByRole("button", { name: "Export", exact: true }).count() === 1 && await p.getByRole("button", { name: "Import", exact: true }).count() === 1);
ok("admin header: no Export sheet / Import sheet / Import Items buttons", await p.getByRole("button", { name: /^(Export sheet|Import sheet|Import Items)$/ }).count() === 0);
// old Import Items stays reachable inside Import as "Old format import"
await p.getByRole("button", { name: "Import", exact: true }).click(); await settle(p, 800);
await p.screenshot({ path: `${shots}/item-import-file-1366.png` });
await p.locator('[data-testid="item-import-old-format"]').click(); await settle(p, 600);
ok("Old format import opens the old Import Items dialog", await p.getByText("Import Items", { exact: true }).count() >= 1);
await closeDialog(p);
// Export dialog: 4 presets first, custom folded
await p.getByRole("button", { name: "Export", exact: true }).click(); await settle(p, 600);
ok("export presets: Stock, Minimum stock, Full item list, Blank template", (await p.locator('[data-testid="item-export-dialog"] .isio-preset-title').allInnerTexts()).join("|") === "Stock|Minimum stock|Full item list|Blank template");
ok("export: one primary Download Excel", (await p.locator('[data-testid="item-export-run"]').innerText()) === "Download Excel");
await p.screenshot({ path: `${shots}/item-export-presets-1366.png` });
// Full item list = the old Export file (same columns, item-master-<date>.xlsx)
await p.locator('[data-testid="item-export-preset-full"]').click();
const dlF = p.waitForEvent("download");
await p.locator('[data-testid="item-export-run"]').click();
const dF = await dlF; const fl = aoaOf(await readDownload(dF));
ok("Full item list = old Export columns + file name", fl[0].join(",") === "Code,Name,Category,Unit,Stock,Min,Rate ₹,Status,Critical,Vendor,Location" && /^item-master-\d{4}-\d{2}-\d{2}\.xlsx$/.test(dF.suggestedFilename()), `${fl[0].join(",")} ${dF.suggestedFilename()}`);
await settle(p, 300);

// ── (1) fresh start: 5000 nicknames + stock ──
await longTasks(p);
const r1 = await importFile(p, new URL("start_5000.xlsx", FX).pathname, { expect: { label: "start_5000.xlsx", text: "5000 new · 0 will change · 0 need fixing" } });
ok("compact check shows Nick Name → Nickname, Stock Qty → Stock", r1.mapText.includes("Nick Name → Nickname") && r1.mapText.includes("Stock Qty → Stock"), r1.mapText);
ok("virtualized preview renders only a window of rows", await p.locator('[data-testid="item-import-rows"] [data-row]').count() < 40);
await p.screenshot({ path: `${shots}/item-sheet-preview-5000-1366.png` });
const a1 = await apply(p);
ok("5000 created", /Created: 5000/.test(a1.result), a1.result);
const lt1 = await maxLong(p);
let items = await allItems(p);
ok("Item Master now holds 5000 + 1 items", items.length === 5001, String(items.length));
const sample = items.find((i) => i.nickname && i.stock === 0);
// owner 2027-01-02 16:36: nothing guessed — no Code → "No code yet" placeholder (never the nickname), no Category → Uncategorised
ok("empty stock → 0, unit blank, code = a No-code-yet placeholder (not the nickname), category Uncategorised", !!sample && sample.unit === "" && /^NC-[0-9A-Z]{10}$/.test(sample.code) && sample.code !== sample.nickname && sample.category === "Uncategorised", JSON.stringify({ c: sample?.code, cat: sample?.category }));
const hist = items.find((i) => i.nickname && i.stock > 0);
ok("opening stock recorded in history", hist?.history?.[0]?.event === "Opening stock");
const audit = (await ls(p, "erp_audit")) || [];
ok("audit: item_import_applied + stock_import_correction", audit.some((a) => a.type === "item_import_applied") && audit.some((a) => a.type === "stock_import_correction"));
console.log(`[timing] 5000 rows round 1 (xlsx): read+map ${r1.parseMs} ms · preview ${r1.previewMs} ms · apply ${a1.applyMs} ms · longest task ${lt1} ms`);
await closeDialog(p);

// ── (2) export with data (Nickname, Stock, Minimum Stock), edit min stock for 10 rows, re-import ──
await p.getByRole("button", { name: "Export", exact: true }).click(); await settle(p, 600);
await p.locator('[data-testid="item-export-custom"]').click(); await settle(p, 200);
ok("export dialog: Nickname is ticked and locked", await p.locator('[data-testid="item-export-dialog"] input[type=checkbox]').first().isDisabled());
const dlP = p.waitForEvent("download");
await p.locator('[data-testid="item-export-run"]').click();
const wb = await readDownload(await dlP);
const exp = aoaOf(wb);
ok("export: Nickname is the first column", exp[0][0] === "Nickname", exp[0].join(","));
ok("export: 5001 data rows", exp.length === 5002, String(exp.length));
ok("export: hidden _erp_export meta sheet", wb.SheetNames.includes("_erp_export"));
const minCol = exp[0].indexOf("Minimum Stock"), stockCol = exp[0].indexOf("Stock");
const edited = exp.map((r, i) => (i >= 1 && i <= 10 ? r.map((c, j) => (j === minCol ? 77 : c)) : r));
const before = new Map((await allItems(p)).map((i) => [i.code, i]));
const r2 = await importFile(p, toXlsx(edited, aoaOf(wb, 1)), { name: "min-edit.xlsx", expect: { label: "min stock re-import (old item without nickname = 1 error)", text: "0 new · 10 will change · 1 need fixing" }, viaChange: true });
ok("Change opened the full mapping editor (Nickname + Minimum Stock mapped)", r2.mapping.includes("nickname") && r2.mapping.includes("min"), r2.mapping.join(","));
await p.locator('[data-testid="item-import-skip-errors"]').click(); await settle(p, 300);
ok("Skip all → 0 need fixing", (await p.locator('[data-testid="item-import-summary"]').innerText()).replace(/\s+/g, " ").includes("0 need fixing"));
const a2 = await apply(p);
items = await allItems(p);
const changed = items.filter((i) => before.get(i.code) && (before.get(i.code).min !== i.min));
ok("only 10 items changed min stock to 77", changed.length === 10 && changed.every((i) => i.min === 77), String(changed.length));
ok("no stock changed by the min-stock import", items.every((i) => !before.get(i.code) || before.get(i.code).stock === i.stock));
ok("nothing else changed (unit, code, name)", items.every((i) => !before.get(i.code) || (before.get(i.code).unit === i.unit && before.get(i.code).name === i.name)));
console.log(`[timing] 5001-row re-import (min stock): read+map ${r2.parseMs} ms · preview ${r2.previewMs} ms · apply ${a2.applyMs} ms`);

// ── (6) undo the min-stock import ──
await p.locator('[data-testid="item-import-undo"]').click(); await settle(p, 1200);
items = await allItems(p);
ok("undo restored every min stock exactly", items.every((i) => !before.get(i.code) || before.get(i.code).min === i.min));
ok("audit: item_import_undone", ((await ls(p, "erp_audit")) || []).some((a) => a.type === "item_import_undone"));
await closeDialog(p);

// ── (3) blank template ──
await p.getByRole("button", { name: "Export", exact: true }).click(); await settle(p, 600);
await p.locator('[data-testid="item-export-preset-blank"]').click();
const dl3 = p.waitForEvent("download");
await p.locator('[data-testid="item-export-run"]').click();
const tpl = aoaOf(await readDownload(await dl3));
ok("blank template: headers only, Nickname first", tpl.length === 1 && tpl[0][0] === "Nickname", JSON.stringify(tpl));
// saved template
await p.getByRole("button", { name: "Export", exact: true }).click(); await settle(p, 600);
await p.locator('[data-testid="item-export-custom"]').click(); await settle(p, 200);
await p.getByLabel("Template name").fill("Min stock sheet");
await p.getByRole("button", { name: "Save template" }).click();
ok("saved template shows as a choice", await p.getByRole("radio", { name: /^Min stock sheet/ }).count() === 1);
await closeDialog(p);

// ── (4) duplicates + bad values: fixed inline / skipped ──
const r4 = await importFile(p, new URL("errors_mix.xlsx", FX).pathname, { expect: { label: "errors_mix.xlsx", text: "25 will change · 18 need fixing" } });
ok("problem rows pinned on top", (await p.locator('[data-testid="item-import-rows"] [data-row]').first().getAttribute("class")).includes("is-error"));
await p.screenshot({ path: `${shots}/item-import-preview-problems-1366.png` });
ok("Apply is disabled while errors remain", await p.locator('[data-testid="item-import-apply"]').isDisabled());
const dl4 = p.waitForEvent("download");
await p.locator('[data-testid="item-import-download-errors"]').click();
const prob = aoaOf(await readDownload(await dl4));
ok("problem rows download has Row + Problem columns", prob[0][0] === "Row" && prob[0].at(-1) === "Problem" && prob.length > 18, String(prob.length));
await p.locator('[data-testid="item-import-show"]').selectOption("error"); await settle(p, 300);
// fix row 88 ("10 pcs") inline
await p.locator('[data-row="88"]').getByRole("button", { name: "Fix", exact: true }).click();
await p.locator('[data-testid="item-import-edit-stock"]').fill("10");
await p.locator('[data-testid="item-import-edit-save"]').click(); await settle(p, 300);
let sum = (await p.locator('[data-testid="item-import-summary"]').innerText()).replace(/\s+/g, " ");
ok("inline fix fixed one row without re-reading the file", sum.includes("17 need fixing"), sum);
for (let k = 0; k < 3; k++) {   // skip three one by one, then the rest with Skip all error rows
  await p.locator('[data-testid="item-import-rows"] [data-row]').first().getByRole("button", { name: "Skip", exact: true }).click(); await settle(p, 150);
}
await p.locator('[data-testid="item-import-skip-errors"]').click(); await settle(p, 300);
sum = (await p.locator('[data-testid="item-import-summary"]').innerText()).replace(/\s+/g, " ");
// skipping one row of a duplicate pair makes its partner valid, so fewer than 17 rows end up skipped
ok("every remaining error skipped or resolved → 0 need fixing", sum.includes("0 need fixing") && /\b1[0-7] skipped/.test(sum), sum);
const newN = Number(sum.match(/^(\d+) new/)[1]);
await p.locator('[data-testid="item-import-show"]').selectOption("warning"); await settle(p, 300);
ok("near-duplicates shown in yellow (warnings tab has rows)", await p.locator('[data-testid="item-import-rows"] .has-warn').count() > 0);
ok("Apply enabled after fixing / skipping", !(await p.locator('[data-testid="item-import-apply"]').isDisabled()));
const a4 = await apply(p);
ok("errors_mix applied: created = New in the preview, 25 updated", a4.result.includes(`Created: ${newN}`) && /Updated: 25/.test(a4.result), a4.result);
ok("fixed row 88 imported with stock 10", (await allItems(p)).find((i) => i.nickname === "Bearing 6301 Open NTN")?.stock === 10);
await closeDialog(p);

// ── (5) stale-file warning: export, stock changes in the ERP, re-import the old file ──
await p.getByRole("button", { name: "Export", exact: true }).click(); await settle(p, 600);
await p.locator('[data-testid="item-export-preset-stock"]').click();
const dl5 = p.waitForEvent("download");
await p.locator('[data-testid="item-export-run"]').click();
const wb5 = await readDownload(await dl5);
const e5 = aoaOf(wb5); const sc = e5[0].indexOf("Stock");
const target = e5[1][0];
await p.evaluate((nick) => { const g = JSON.parse(localStorage.getItem("erp_items")); for (const l of Object.values(g)) for (const i of l) if (i.nickname === nick) i.stock = Number(i.stock) + 5; localStorage.setItem("erp_items", JSON.stringify(g)); }, target);
await p.reload({ waitUntil: "networkidle" }); await settle(p, 1200); await openIM(p);
const e5b = e5.map((r, i) => (i === 1 ? r.map((c, j) => (j === sc ? 999 : c)) : r));
await importFile(p, toXlsx(e5b, aoaOf(wb5, 1)), { name: "stale.xlsx" });
ok("stale-file warning shown for the row whose stock moved after export", await p.locator('[data-testid="item-import-stale"]').count() === 1);
await closeDialog(p);

// ── (8) second full round: CSV + header-offset xlsx of the same 5000 → all No change ──
const r8 = await importFile(p, new URL("start_5000_headeroffset.xlsx", FX).pathname, { expect: { label: "header on row 4", text: "0 need fixing" } });
ok("header row 4 detected", await p.locator('[data-testid="item-import-summary"]').count() === 1);
await closeDialog(p);
const r9 = await importFile(p, new URL("start_5000.csv", FX).pathname);
ok("start_5000.csv: preview 0 new", r9.summary.replace(/\s+/g, " ").startsWith("0 new ·"), r9.summary);
console.log(`[timing] 5000-row CSV round 2: read+map ${r9.parseMs} ms · preview ${r9.previewMs} ms; header-offset: read+map ${r8.parseMs} ms · preview ${r8.previewMs} ms`);
await closeDialog(p);

// ── (9) near-duplicate choice (owner 2027-01-02 11:46): yellow mark, Add to existing pre-selected, switch to Create
// new per row, bulk Add all / Create all new, apply updates the existing item (nickname kept), undo ──
{
  const pool = (await allItems(p)).filter((i) => / /.test(i.nickname || "") && !/[^A-Za-z0-9 ]/.test(i.nickname));
  const [ia, ib] = [pool[0], pool[1]];
  const va = ia.nickname.toLowerCase().replace(/ /g, "-"), vb = ib.nickname.toLowerCase().replace(/ /g, "_");
  const n0 = (await allItems(p)).length;
  await importFile(p, toXlsx([["Nickname", "Stock"], [va, 321], [vb, 654], ["Brand New Part XYZ 9", 1]]), { name: "near.xlsx", expect: { label: "near-duplicates default to Add to existing", text: "1 new · 2 will change · 0 need fixing" } });
  const marks = await p.locator('[data-testid="item-import-near-mark"]').allInnerTexts();
  ok("yellow mark on both near-duplicate rows: Looks like existing item … — add to it?", marks.length === 2 && marks.every((m) => /^Looks like existing item .+ — add to it\?$/.test(m.trim())) && marks.some((m) => m.includes(ia.nickname)), marks.join(" | "));
  ok("near-duplicate rows are marked yellow", await p.locator('[data-testid="item-import-rows"] .is-near.has-warn').count() === 2);
  ok("Add to existing item is pre-selected on every near-duplicate row", (await p.locator('[data-testid="item-import-near-add"]').evaluateAll((els) => els.map((e) => e.checked))).join() === "true,true");
  ok("bulk control shown for the near-duplicate rows", (await p.locator('[data-testid="item-import-near-bulk"]').innerText()).includes("2 rows look like existing items"));
  await p.screenshot({ path: `${shots}/item-import-near-duplicate-1366.png` });
  const sumNow = async () => (await p.locator('[data-testid="item-import-summary"]').innerText()).replace(/\s+/g, " ");
  await p.locator('[data-row="3"] [data-testid="item-import-near-new"]').check(); await settle(p, 200);
  ok("switching one row to Create new item: 2 new · 1 will change", (await sumNow()).startsWith("2 new · 1 will change"), await sumNow());
  await p.locator('[data-testid="item-import-near-new-all"]').click(); await settle(p, 200);
  ok("Create all new: 3 new · 0 will change", (await sumNow()).startsWith("3 new · 0 will change"), await sumNow());
  await p.locator('[data-testid="item-import-near-add-all"]').click(); await settle(p, 200);
  ok("Add all to existing: back to 1 new · 2 will change", (await sumNow()).startsWith("1 new · 2 will change"), await sumNow());
  // phone: the two-option choice fits inside its row, 44 px taps
  await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 400);
  const fit = await p.evaluate(() => [...document.querySelectorAll('[data-testid="item-import-near-choice"]')].map((c) => { const r = c.getBoundingClientRect(), row = c.closest(".isio-prow").getBoundingClientRect(); const segs = [...c.querySelectorAll(".isio-seg")].map((s) => s.getBoundingClientRect()); const mark = c.parentElement.querySelector('[data-testid="item-import-near-mark"]'); return r.right <= row.right + 0.5 && r.bottom <= row.bottom + 0.5 && segs.every((s) => s.height >= 44 && s.right <= row.right + 0.5) && mark.scrollHeight <= mark.clientHeight + 1; }));
  ok("390px: near-duplicate choice fits its row with 44 px taps, the yellow mark text is not cut", fit.length === 2 && fit.every(Boolean), JSON.stringify(fit));
  ok("390px: no side scroll with the near-duplicate choice", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await p.screenshot({ path: `${shots}/item-import-near-duplicate-390.png` });
  await p.setViewportSize({ width: 1366, height: 900 }); await settle(p, 400);
  await p.locator('[data-row="3"] [data-testid="item-import-near-new"]').check(); await settle(p, 200);
  const a9 = await apply(p);
  ok("near import applied: Created 2, Updated 1", /Created: 2/.test(a9.result) && /Updated: 1/.test(a9.result), a9.result);
  let after9 = await allItems(p);
  const ia2 = after9.find((i) => i.code === ia.code);
  ok("Add to existing: the existing item got the stock, its nickname spelling kept, no duplicate item", ia2?.stock === 321 && ia2?.nickname === ia.nickname && !after9.some((i) => i.nickname === va), JSON.stringify({ s: ia2?.stock, n: ia2?.nickname }));
  ok("Create new item: a new item with the typed nickname", after9.some((i) => i.nickname === vb && i.stock === 654) && after9.length === n0 + 2, String(after9.length - n0));
  await p.locator('[data-testid="item-import-undo"]').click(); await settle(p, 1200);
  after9 = await allItems(p);
  ok("undo (24 h) restores the existing item's stock", after9.find((i) => i.code === ia.code)?.stock === ia.stock);
  await closeDialog(p);
}

// ── (10) no guessed fields (owner 2027-01-02 16:27 / 16:36): a Nickname + Stock file says plainly what new items get;
// they show "No code yet" / Uncategorised; a later file WITH Code / Item Name / Category fills them by nickname ──
{
  const nicks = ["NG Pump Seal 1", "NG Pump Seal 2", "NG Pump Seal 3"];
  await importFile(p, toXlsx([["Nickname", "Stock"], ...nicks.map((n, i) => [n, i + 1])]), { name: "items-nick-stock.xlsx", expect: { label: "nickname + stock only", text: "3 new · 0 will change · 0 need fixing" } });
  const def = (await p.locator('[data-testid="item-import-defaults"]').innerText()).replace(/\s+/g, " ");
  ok("preview says plainly: 3 new items — no Code in file: No code yet; no Category: Uncategorised", def.startsWith('3 new items — no Code in file: they will show "No code yet"; no Category: "Uncategorised"'), def);
  await p.screenshot({ path: `${shots}/item-import-no-guess-1366.png` });
  const a10 = await apply(p);
  ok("nickname + stock import applied: Created 3", /Created: 3/.test(a10.result), a10.result);
  await closeDialog(p);
  let all10 = await allItems(p);
  const ng = all10.filter((i) => nicks.includes(i.nickname));
  ok("new items: placeholder codes (never the nickname), Uncategorised, name = nickname, unit blank", ng.length === 3 && ng.every((i) => /^NC-[0-9A-Z]{10}$/.test(i.code) && i.category === "Uncategorised" && i.name === i.nickname && i.unit === ""), JSON.stringify(ng.map((i) => [i.code, i.category])));
  ok("no item got the guessed category Mechanical from this import", !all10.some((i) => nicks.includes(i.nickname) && i.category === "Mechanical"));
  // Item Master: search by nickname finds the item, the Code column says "No code yet"
  await p.getByLabel("Search items").fill("NG Pump Seal 1"); await settle(p, 800);
  const codeCell = (await p.locator("tbody tr td.im-c-code").first().innerText().catch(() => "")).trim();
  ok("Item Master list: searchable by nickname, Code shows No code yet", codeCell === "No code yet", codeCell);
  await p.screenshot({ path: `${shots}/item-master-no-code-yet-1366.png` });
  await p.getByLabel("Search items").fill(""); await settle(p, 400);
  // export writes an empty Code cell for them
  await p.getByRole("button", { name: "Export", exact: true }).click(); await settle(p, 600);
  await p.locator('[data-testid="item-export-preset-stock"]').click();
  const dl10 = p.waitForEvent("download");
  await p.locator('[data-testid="item-export-run"]').click();
  const e10 = aoaOf(await readDownload(await dl10)); const cc = e10[0].indexOf("Code");
  const r10 = e10.find((r) => r[0] === nicks[0]);
  ok("export: a No-code-yet item has an empty Code cell", cc > 0 && r10 && r10[cc] === "", JSON.stringify(r10));
  // later file with Code / Item Name / Category, matched by nickname → fills them (3 will change)
  await importFile(p, toXlsx([["Nickname", "Code", "Item Name", "Category"], ...nicks.map((n, i) => [n.toLowerCase(), `PS-${i + 1}`, `Pump seal size ${i + 1}`, "Seals"])]), { name: "fill-codes.xlsx", expect: { label: "later import fills code / name / category", text: "0 new · 3 will change · 0 need fixing" } });
  ok("preview shows Code: No code yet → PS-1", (await p.locator('[data-testid="item-import-rows"]').innerText()).includes("Code: No code yet → PS-1"));
  const f10 = await apply(p);
  ok("fill import applied: Updated 3", /Updated: 3/.test(f10.result), f10.result);
  all10 = await allItems(p);
  ok("codes, names and category filled by nickname", nicks.every((n, i) => { const it = all10.find((x) => x.nickname === n); return it && it.code === `PS-${i + 1}` && it.name === `Pump seal size ${i + 1}` && it.category === "Seals"; }), JSON.stringify(all10.filter((x) => nicks.includes(x.nickname)).map((x) => [x.code, x.name, x.category])));
  await p.locator('[data-testid="item-import-undo"]').click(); await settle(p, 1200);
  all10 = await allItems(p);
  ok("undo of the fill puts No code yet / Uncategorised back", all10.filter((x) => nicks.includes(x.nickname)).every((x) => /^NC-/.test(x.code) && x.category === "Uncategorised"));
  await closeDialog(p);
  // audit: two columns that look like Stock → the compact check names the ignored one; an HSN column is not mapped
  await p.getByRole("button", { name: "Import", exact: true }).click(); await settle(p, 800);
  await p.locator('[data-testid="item-import-file"]').setInputFiles({ name: "two-stock.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: toXlsx([["Nickname", "HSN Code", "Opening Stock", "Closing Stock"], ["NG Pump Seal 1", "8484", 1, 2]]) });
  await p.locator('[data-testid="item-import-mapping"]').waitFor({ timeout: 20000 });
  const conf = (await p.locator('[data-testid="item-import-map-conflict"]').allInnerTexts()).join(" | ");
  const pairs = (await p.locator('[data-testid="item-import-map-summary"]').innerText()).replace(/\s+/g, " ");
  ok("compact check names the second Stock column (used / ignored)", conf.includes('Two columns look like Stock: "Opening Stock" is used, "Closing Stock" is ignored'), conf);
  ok("HSN Code is not mapped to Code", !pairs.includes("HSN Code →"), pairs);
  await closeDialog(p);
}

// dark theme: preview rows (errors + warnings), tabs, pills and buttons keep readable contrast (>= 3:1)
await p.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
await importFile(p, new URL("errors_mix.xlsx", FX).pathname);
const lowDark = await p.evaluate(() => {
  const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = (el) => { let c = [14, 30, 33]; const stack = []; for (let e = el; e; e = e.parentElement) stack.unshift(getComputedStyle(e).backgroundColor); for (const s of stack) { const [r, g, b, a = 1] = rgb(s); if (a > 0) c = c.map((v, i) => v * (1 - a) + [r, g, b][i] * a); } return c; };
  const bad = [];
  for (const el of document.querySelectorAll(".isio-dialog *")) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const fg = rgb(getComputedStyle(el).color); const bg = bgOf(el);
    const [a, b] = [lum(fg) + 0.05, lum(bg) + 0.05]; const r = Math.max(a, b) / Math.min(a, b);
    if (r < 3) bad.push(`${el.className || el.tagName}: ${r.toFixed(2)}`);
  }
  return bad;
});
ok("dark theme: every text in the import preview >= 3:1", lowDark.length === 0, lowDark.slice(0, 5).join(" | "));
await p.screenshot({ path: `${shots}/item-sheet-preview-dark-1366.png` });
await closeDialog(p);
await p.evaluate(() => document.documentElement.removeAttribute("data-theme"));

// phone width: dialog fits, no side scroll
await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 600);
await p.getByRole("button", { name: "Import", exact: true }).click().catch(() => {});
await settle(p, 600);
ok("390px: import dialog has no side scroll", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
await p.screenshot({ path: `${shots}/item-sheet-import-390.png` });
await closeDialog(p);

ok("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
await b.close();

// ── (7) non-admin: buyer keeps the old one-tap Export (no Import); store login gets neither ──
for (const [u, pw] of [["buyer", "buyer123"], ["store", "store123"]]) {
  const s = await launch(seed, { width: 1366, height: 900 });
  await login(s.p, u, pw); await settle(s.p, 1500);
  await s.p.locator("button, a").filter({ hasText: /^Item Master/ }).first().click().catch(() => {}); await settle(s.p, 1200);
  ok(`${u}: no Export sheet / Import sheet / Import Items / Import buttons`, await s.p.getByRole("button", { name: /^(Export sheet|Import sheet|Import Items|Import)$/ }).count() === 0);
  const nExp = await s.p.getByRole("button", { name: "Export", exact: true }).count();
  if (u === "buyer") {
    ok("buyer: one Export", nExp === 1);
    const dlB = s.p.waitForEvent("download", { timeout: 15000 });
    await s.p.getByRole("button", { name: "Export", exact: true }).click();
    const d = await dlB;
    ok("buyer: Export is the old one-tap download (no dialog)", /^item-master-/.test(d.suggestedFilename()) && await s.p.locator('[data-testid="item-export-dialog"]').count() === 0, d.suggestedFilename());
  } else ok("store login: no Export", nExp === 0);
  await s.b.close();
}
done({ close: async () => {} });
