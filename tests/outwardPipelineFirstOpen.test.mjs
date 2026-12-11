// WP8 (2026-12-11) — faster first open of Outward and Order Pipeline, and the
// Manual Outward draft (audit 04-5, 04-6, 07-6). Each check fails on the code
// before this change: the BOM editor and the PO wizard were static imports of
// their page, and Manual Outward lost what was typed on a refresh.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  OUTWARD_DRAFT_MAX_AGE_MS, OUTWARD_DRAFT_RESTORED_TEXT, outwardDraftKey, outwardDraftHasInput,
  writeOutwardDraft, readOutwardDraft, clearOutwardDraft,
} from "../src/modules/outward/outwardDraft.js";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const memStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m }; };

// ── 04-5: Outward draws without the BOM editor code ─────────────────────────
test("Outward: BOM editor parts are not static imports of the page", () => {
  const src = read("src/modules/outward/OutwardPage.jsx");
  const staticBom = src.match(/^import\s*\{([^}]*)\}\s*from\s*"\.\.\/bom\/index\.js";/m);
  assert.ok(staticBom, "the small BOM helpers still come from ../bom/index.js");
  for (const n of ["BOMDrawer", "BOMPasteLines", "BomChecklistSlots", "BomLineCheckPointsModal"]) {
    assert.ok(!new RegExp(`\\b${n}\\b`).test(staticBom[1]), `${n} must not be a static import (it loads after the page draws)`);
  }
  assert.match(src, /import\s*\{\s*BOMDrawer,\s*BOMPasteLines,\s*BomChecklistSlots,\s*BomLineCheckPointsModal\s*\}\s*from\s*"\.\/lazyBom\.jsx";/);
  // Same components, same JSX: the page still draws them where it did.
  for (const n of ["<BOMDrawer", "<BOMPasteLines", "<BomChecklistSlots", "<BomLineCheckPointsModal"]) assert.ok(src.includes(n), n);
});

test("Outward lazyBom: dynamic import through bom/index.js, Suspense, offline-safe, warmed when idle", () => {
  const src = read("src/modules/outward/lazyBom.jsx");
  assert.match(src, /await import\("\.\.\/bom\/index\.js"\)/);
  assert.ok(!/^import[^;]*from\s*"\.\.\/bom\//m.test(src), "no static import of the bom folder");
  assert.match(src, /importWithReload\(loadBomEditor\)/);
  assert.match(src, /lazyWithOfflineRetry\([^)]*\)[^;]*\{ quiet: true \}/);
  assert.match(src, /<Suspense fallback=\{null\}>/);
  assert.match(src, /requestIdleCallback/);
  assert.match(src, /browserSaysOffline\(\)/);
  for (const n of ["BOMDrawer", "BOMPasteLines", "BomChecklistSlots", "BomLineCheckPointsModal"]) {
    assert.match(src, new RegExp(`export const ${n}\\s*=\\s*lazyPart\\("${n}"\\)`));
  }
});

// ── 04-6: Order Pipeline draws without the PO wizard code ──────────────────
test("Order Pipeline: POModal comes from lazyPOModal.jsx, not a static import", () => {
  const page = read("src/modules/order-pipeline/OrderPipelinePage.jsx");
  assert.ok(!/from\s*"\.\/POModal\.jsx"/.test(page), "OrderPipelinePage must not import ./POModal.jsx statically");
  assert.match(page, /import\s*\{\s*POModal\s*\}\s*from\s*"\.\/lazyPOModal\.jsx";/);
  assert.ok(page.includes("<POModal"), "the page still draws the wizard");
  const lazy = read("src/modules/order-pipeline/lazyPOModal.jsx");
  assert.match(lazy, /import\("\.\/POModal\.jsx"\)/);
  assert.ok(!/^import[^;]*from\s*"\.\/POModal\.jsx"/m.test(lazy));
  assert.match(lazy, /<Suspense fallback=\{null\}>/);
  assert.match(lazy, /\{ quiet: true \}/);
  assert.match(lazy, /requestIdleCallback/);
});

// ── 07-6: Manual Outward draft ──────────────────────────────────────────────
test("Outward draft: typed entry survives, per user, never the department alone", () => {
  const st = memStorage(); const now = 1_000_000;
  assert.equal(writeOutwardDraft(st, "u1", { manualCode: "BLT-1", manualQty: "7", manualDept: "Production", manualNotes: "" }, now), true);
  assert.deepEqual(readOutwardDraft(st, "u1", now + 1000), { manualCode: "BLT-1", manualQty: "7", manualDept: "Production", manualNotes: "" });
  assert.equal(readOutwardDraft(st, "u2", now + 1000), null, "another user never sees it");
  // Department alone is kept for the next issue on purpose: it is not a draft.
  assert.equal(outwardDraftHasInput({ manualDept: "Production" }), false);
  assert.equal(writeOutwardDraft(st, "u1", { manualDept: "Production" }, now), false);
  assert.equal(st.getItem(outwardDraftKey("u1")), null, "an empty form removes the draft");
  assert.equal(OUTWARD_DRAFT_RESTORED_TEXT, "Restored your unsaved entry from earlier");
});

test("Outward draft: a day-old or broken draft is ignored; clear removes it", () => {
  const st = memStorage(); const now = 5_000_000;
  writeOutwardDraft(st, "u1", { manualCode: "FRM-10", manualQty: "2" }, now);
  assert.equal(readOutwardDraft(st, "u1", now + OUTWARD_DRAFT_MAX_AGE_MS + 1), null);
  st.setItem(outwardDraftKey("u1"), "{not json"); assert.equal(readOutwardDraft(st, "u1", now), null);
  writeOutwardDraft(st, "u1", { manualCode: "FRM-10" }, now);
  clearOutwardDraft(st, "u1"); assert.equal(readOutwardDraft(st, "u1", now), null);
  assert.equal(readOutwardDraft(null, "u1"), null); assert.equal(writeOutwardDraft(null, "u1", {}), false);
});

test("OutwardPage wires the draft: read on open (not embedded), write on change, clear on issue and Clear", () => {
  const src = read("src/modules/outward/OutwardPage.jsx");
  assert.match(src, /useState\(\(\) => \(embedded \? null : readOutwardDraft\(draftStorage\(\), userKey\)\)\)/);
  assert.match(src, /writeOutwardDraft\(draftStorage\(\), userKey, \{ manualCode, manualQty, manualDept, manualNotes \}\)/);
  assert.equal((src.match(/clearOutwardDraft\(draftStorage\(\), userKey\)/g) || []).length, 2, "cleared after Issue Stock and on Clear");
  assert.match(src, /data-outward-draft-restored/);
  // Nothing is issued from a draft: the submit handler is still only the button / Enter.
  assert.ok(!/readOutwardDraft[\s\S]{0,200}handleManualSubmit\(/.test(src));
  const app = read("src/app/App.jsx");
  assert.match(app, /const outwardPageProps = \{[\s\S]{0,1500}userKey: currentUser\?\.id \|\| ""/);
});
