// Item media guard (owner report 2026-12-07). Item photo + design/drawing upload (af60845, 1c3d657),
// item-detail view (af60845) and the per-line PO "📎 Design" attach with an extra PO PDF page (eb5e168)
// were all wiped once by 2b71bbc and restored by b6d0746 — nothing caught it, because no test covered
// them. These checks pin the wiring; tests/e2e/item-media.mjs walks the real screens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";
import { buildPOHtml } from "../src/utils/poTemplate.js";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const line = (o = {}) => ({ code: "BRG-1", name: "Bearing", unit: "Nos", qty: 2, rate: 5, amount: 10, ...o });

// ── PO PDF: attached designs ────────────────────────────────────────────────
test("PO PDF: a line with attachDesign + an image drawing gets an 'Attached Design' page with the image inline", () => {
  const html = buildPOHtml({ id: "PO-9", lineItems: [line({ designFile: PNG, designName: "brg.png", attachDesign: true })] });
  assert.match(html, /Attached Design 1 of 1/);
  assert.ok(html.includes(`<img src="${PNG}"`), "drawing image is not inlined in the PO PDF");
  assert.match(html, /page-break-before:always/);
});

test("PO PDF: a PDF drawing is linked (browsers cannot inline it)", () => {
  const url = "https://x.supabase.co/storage/v1/object/public/item-media/designs/a-brg.pdf";
  const html = buildPOHtml({ id: "PO-9", lineItems: [line({ designFile: url, designName: "brg.pdf", attachDesign: true })] });
  assert.match(html, /Open PDF design/);
  assert.ok(html.includes(`href="${url}"`));
});

test("PO PDF: unticked lines (and lines with no drawing) add no page — old POs print exactly as before", () => {
  const plain = buildPOHtml({ id: "PO-9", lineItems: [line()] });
  const unticked = buildPOHtml({ id: "PO-9", lineItems: [line({ designFile: PNG, designName: "brg.png", attachDesign: false })] });
  const tickedNoFile = buildPOHtml({ id: "PO-9", lineItems: [line({ designFile: "", attachDesign: true })] });
  assert.doesNotMatch(plain, /Attached Design/);
  assert.equal(unticked, plain);
  assert.equal(tickedNoFile, plain);
});

test("PO PDF: one page per ticked line, numbered", () => {
  const html = buildPOHtml({ id: "PO-9", lineItems: [
    line({ code: "A", designFile: PNG, attachDesign: true }),
    line({ code: "B", designFile: PNG, attachDesign: false }),
    line({ code: "C", designFile: PNG, attachDesign: true }),
  ] });
  assert.match(html, /Attached Design 1 of 2/);
  assert.match(html, /Attached Design 2 of 2/);
  assert.doesNotMatch(html, /Attached Design 3/);
});

// ── Wiring that no pure test can see ────────────────────────────────────────
test("storage: uploadItemMedia uploads to the item-media bucket (local mode: data URL)", () => {
  const s = readSrc("src/utils/storage.js");
  assert.match(s, /export const MEDIA_BUCKET = "item-media"/);
  assert.match(s, /export async function uploadItemMedia\(folder, file\)/);
  assert.match(s, /isSupabaseEnabled\(\)/, "upload must stay gated — the local path keeps offline dev working");
  assert.match(s, /readAsDataURL\(file\)/);
});

test("Add/Edit item: two separate uploads (photos / designs) and the save carries photo, designFile, designName", () => {
  const s = readSrc("src/modules/item-master/AddItemModal.jsx");
  assert.match(s, /uploadItemMedia\("photos", file\)/);
  assert.match(s, /uploadItemMedia\("designs", file\)/);
  assert.match(s, /photo, designFile, designName,/, "AddItemModal save no longer sends the media fields");
  assert.match(s, /useState\(initialValues\?\.photo/, "Edit no longer pre-fills the saved photo");
  assert.match(s, /useState\(initialValues\?\.designFile/, "Edit no longer pre-fills the saved drawing");
  assert.match(s, /accept="image\/\*,application\/pdf"/, "drawing upload must accept PDF");
  for (const txt of ["Item Media (optional)", "Item Photo", "Design / Drawing"]) assert.ok(s.includes(txt), `"${txt}" is gone from the item form`);
});

test("itemsStore: media round-trips photo / design_file / design_name", () => {
  const s = readSrc("src/stores/itemsStore.js");
  assert.match(s, /photo:\s+r\.photo \|\| ""/);
  assert.match(s, /designFile:\s+r\.design_file \|\| ""/);
  assert.match(s, /designName:\s+r\.design_name \|\| ""/);
  assert.equal((s.match(/design_file: (item|updatedItem)\.designFile/g) || []).length, 2, "create AND update must write design_file");
  assert.match(s, /mediaStripped/, "a pre-016 schema must still warn instead of silently dropping media (e0de4a4)");
});

test("Item detail: shows the photo and a View Design link", () => {
  const s = readSrc("src/modules/item-master/ItemDetailModal.jsx");
  // Security 2026-12-11: both now pass through the shared URL allow-list (tests/securityXss.test.mjs).
  assert.match(s, /<img src=\{safeImageSrc\(item\.photo\)\}/);
  assert.match(s, /href=\{safeMediaHref\(item\.designFile\) \|\| undefined\}/);
  assert.ok(s.includes("View Design"));
});

test("PO wizard: every way a line is added snapshots the drawing, and the 📎 Design column toggles attachDesign", () => {
  const m = readSrc("src/modules/order-pipeline/POModal.jsx");
  assert.equal((m.match(/designFile: (inv|it)\.designFile \|\| "", designName: (inv|it)\.designName \|\| "", attachDesign: false/g) || []).length, 3,
    "+ Add, vendor low-stock + Add and Add All must all carry designFile / attachDesign");
  assert.ok(m.includes('"📎 Design"'), "the 📎 Design column header is gone");
  assert.match(m, /attachDesign: !x\.attachDesign/);
  const op = readSrc("src/modules/order-pipeline/OrderPipelinePage.jsx");
  assert.match(op, /designFile: item\.designFile \|\| "", designName: item\.designName \|\| "", attachDesign: false/, "Order Now line lost the drawing snapshot");
});
