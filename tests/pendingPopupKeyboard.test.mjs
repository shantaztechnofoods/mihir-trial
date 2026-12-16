// 2026-12-15 — fix/pending-popups-keyboard (keyboard / screen reader only, no stock or
// rule change). On Pending Stock the two popups — "View BOM" and "Pending Stock
// Confirmation" — had no Escape handler (the app shell leaves Esc to each popup: see the
// "modals/drawers have their own Esc handlers" note in src/app/App.jsx), so a keyboard
// user was stuck behind the backdrop; their ✕ buttons (and the toast's) had no name, so
// a screen reader read "button". Fails on origin/main 1bd136b.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/modules/pending-stock/PendingPage.jsx", import.meta.url), "utf8");

test("Esc closes the confirmation popup first, then View BOM; never while an issue is saving", () => {
  const eff = src.match(/useEffect\(\(\) => \{\s*if \(!confirmFulfill && !viewBOM\) return undefined;[\s\S]*?\}, \[confirmFulfill, viewBOM\]\);/);
  assert.ok(eff, "an Escape effect bound to the two popups");
  const body = eff[0];
  assert.match(body, /e\.key !== "Escape"/);
  assert.match(body, /if \(confirmFulfill\) \{ if \(!busyRef\.current\) setConfirmFulfill\(null\); return; \}/);
  assert.match(body, /setViewBOM\(null\);/);
  assert.match(body, /window\.addEventListener\("keydown", h\);/);
  assert.match(body, /return \(\) => window\.removeEventListener\("keydown", h\);/, "listener removed on close");
  assert.match(src, /import React, \{ useState, useRef, useMemo, useEffect \} from "react";/);
});

test("both popups are named dialogs and every ✕ has a name", () => {
  assert.match(src, /role="dialog" aria-modal="true" aria-label=\{`BOM \$\{viewBOM\}`\}/);
  assert.match(src, /role="dialog" aria-modal="true" aria-label="Pending Stock Confirmation"/);
  assert.match(src, /onClick=\{\(\) => setViewBOM\(null\)\} aria-label="Close"/);
  assert.match(src, /onClick=\{\(\) => setConfirmFulfill\(null\)\} aria-label="Close"/);
  assert.match(src, /onClick=\{\(\) => setToast\(null\)\} aria-label="Close message"/);
  // no unnamed ✕ button left on the page
  const xButtons = [...src.matchAll(/<button\b[^>]*>\s*✕\s*<\/button>/g)].map((m) => m[0]);
  for (const b of xButtons) assert.match(b, /aria-label=/, b.slice(0, 120));
});
