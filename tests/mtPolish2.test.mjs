// Machine Tracker polish 2 (2026-12-16; owner 2026-12-15 23:37: "पूरे मशीन ट्रैकर के अंदर वर्ल्ड क्लास मेरा
// मशीन ट्रैकर चाहिए"). UI only — review items 2, 3, 5, 6, 8, 9 of /home/claude/notes/mt-final/review.md.
// One test per item so none can come back. Owner hard rules re-checked: every card button stays on the
// card, no ⋯ More, no "Next:" on cards, no Done/Sent stamp, no machine reordering, no label changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { visualOrder, nextIndex, ROW_SELECTOR } from "../src/modules/machine-tracker/mtTabOrder.js";
import { laneTop, laneNext, laneTopWithDialog } from "../src/shared/ui/toastLane.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MP = read("src/modules/machine-tracker/MachinePage.jsx");
const P2 = read("src/modules/machine-tracker/mtPolish2.css");
const TAB = read("src/modules/machine-tracker/mtTabOrder.js");
const LANE_CSS = read("src/shared/ui/toastLane.css");
const TOASTER = read("src/shared/ui/AppToaster.jsx");
const INDEX = read("src/index.css");

test("item 3: Tab on a card follows the visual order (main → work → records → Delete); no button moves", () => {
  // the CSS order groups that decide the visual order are unchanged
  const pol = read("src/modules/machine-tracker/mtPolish.css");
  assert.match(pol, /\.mt-card-actions > \[data-act="main"\] \{ order: 10; \}/);
  assert.match(pol, /\.mt-card-actions > \[data-act="danger"\] \{ order: 40; margin-left: auto !important; \}/);
  // sorted by CSS order, ties in DOM order — what flexbox paints
  const els = [{ n: "Report", order: "20" }, { n: "Hold", order: "20" }, { n: "Delete", order: "40" }, { n: "Finish", order: "10" }, { n: "History", order: "30" }];
  assert.deepEqual(visualOrder(els).map((e) => e.n), ["Finish", "Report", "Hold", "History", "Delete"]);
  assert.equal(nextIndex(0, 5, false), 1);
  assert.equal(nextIndex(4, 5, false), -1, "past the last one, the browser Tab leaves the row");
  assert.equal(nextIndex(0, 5, true), -1, "Shift+Tab before the first leaves the row");
  assert.equal(ROW_SELECTOR, ".mt-card-actions");
  // keyboard only: focus is redirected only after a Tab key, never on a tap / click
  assert.match(TAB, /document\.addEventListener\("pointerdown", onPointer, true\)/);
  assert.match(TAB, /if \(!lastTab \|\| Date\.now\(\) - lastTab\.t > 500\) return;/);
  assert.doesNotMatch(TAB, /tabindex="?[1-9]|tabIndex\s*=\s*[1-9]/, "never a positive tabindex");
  assert.doesNotMatch(TAB, /\.style\.|\.remove\(\)|appendChild|insertBefore|\.hidden\s*=|setAttribute\(/, "never moves or hides a button");
  // wired once in MachinePage, as a pure addition
  assert.match(MP, /import "\.\/mtPolish2\.css"; import \{ useMtTabOrder \} from "\.\/mtTabOrder\.js";/);
  assert.match(MP, /\n  useMtTabOrder\(mtRootRef\);/);
});

test("item 3 guard: owner hard rules still hold on the card (no ⋯ More, no Next:, no Done/Sent stamp)", () => {
  assert.doesNotMatch(MP, /CardMoreMenu|data-card-more/);
  assert.doesNotMatch(MP, />Next: </);
  assert.doesNotMatch(MP, /data-done-stamp|✓ Sent<|✓ Done</);
});

test("item 8: laptop type floor — no text under 11 px on the board; a floor, never shrinks", () => {
  const block = P2.match(/@media screen and \(min-width: 768px\) \{([\s\S]*?)\n\}/);
  assert.ok(block, "laptop / tablet only");
  for (const cls of ["8px", "9px", "9\\.5px", "10px", "10\\.5px"]) assert.ok(block[1].includes(`.text-\\[${cls}\\]`), cls);
  assert.match(block[1], /:where\(\.text-\\\[7px\\\]/, "Tailwind sizes matched inside :where (so a bigger size elsewhere still wins)");
  for (const sel of [".mt-step-label", ".mt-await-pill", ".mjs-crit", ".rack-why"]) assert.ok(block[1].includes(sel), sel);
  assert.match(block[1], /font-size: 11px !important;/);
  assert.match(block[1], /\.tc-sheet, \.mr-paper/, "A4 previews keep their print scale");
  // mtUiPolish1 pins untouched: the 12 px timeline pill
  assert.match(read("src/modules/machine-tracker/mtPolish.css"), /\.mt-tl-jobs \{\s*min-height: 28px;[^}]*font-size: 12px;/);
});

test("item 6: phone journey line wraps (no ellipsis) and the build tag leaves the header", () => {
  const ph = P2.match(/\.mt-premium > \.page-header > \.flex-1 > h1 \+ p \{([^}]*)\}/);
  assert.ok(ph); assert.match(ph[1], /white-space: normal !important;/); assert.match(ph[1], /text-overflow: clip !important;/);
  assert.match(MP, /subtitle="Rack → Assembly → Mechanical → Electrical → Trial → Ready"/, "same journey text");
  // two lines must not make the compact (collapsed) header taller (tests/e2e/mt-compact-header.mjs: ≤ 64 px)
  assert.match(ph[1], /line-height: 18px !important; margin-top: 4px !important;/);
  assert.match(P2, /\[data-mt-hd="collapsed"\] \{\s*transform: translate3d\(0, calc\(-1 \* \(var\(--mt-hd-d, 0px\) \+ var\(--mt-hd-x\) \+ var\(--mt-hd-y\) \+ \(2 \* var\(--mt-hd-s, 11px\) - 22px\)\)\), 0\);/);
  const badge = P2.match(/body:has\(\.mt-premium > \.page-header\) #erp-build-badge \{([^}]*)\}/);
  // hunt A8 (2026-12-25): moved from the right gutter (over the cards at 390) to under the bottom tab bar
  assert.ok(badge); assert.match(badge[1], /bottom: 1px !important;/); assert.match(badge[1], /left: 50% !important;/); assert.match(badge[1], /writing-mode: horizontal-tb;/);
  assert.doesNotMatch(badge[1], /top: 42%|vertical-rl/, "never back in the card gutter");
  assert.doesNotMatch(badge[1], /display:\s*none/, "the tag is moved, never hidden");
});

test("item 2: dark mode — Trial Certificate shell dark, A4 paper + signature stay white; dark toast; dark tick boxes", () => {
  assert.match(INDEX, /:root\[data-theme="dark"\] body \.tc-form \{\s*color-scheme: dark;/);
  assert.match(INDEX, /:root\[data-theme="dark"\] body \.tc-form \.tc-sheet \{\s*color-scheme: light;\s*--p-tx1: #0C1B1E;/);
  assert.match(INDEX, /\.tc-form \[role="dialog"\],\n:root\[data-theme="dark"\] body \.tc-form :is\(header, footer\):not\(\.tc-sheet \*\) \{ background-color: var\(--p-s1/);
  assert.match(INDEX, /:not\(\[role="dialog"\], header, footer, input, select, textarea, canvas, \.tc-sheet, \.tc-sheet \*\)/, "paper and canvas excluded");
  // the original light-paper pin is still there (light ink for the paper)
  assert.match(INDEX, /:root\[data-theme="dark"\] \.tc-form \{\n  color-scheme: light;/);
  assert.match(LANE_CSS, /html\[data-theme="dark"\] body \[data-sonner-toaster\] \[data-sonner-toast\] \{\s*background: var\(--p-s2/);
  assert.match(P2, /html\[data-theme="dark"\] body :is\(\.mt-premium, \.pjc-tick, [^)]*\) input:is\(\[type="checkbox"\], \[type="radio"\]\):not\(\.tc-sheet \*\) \{\s*color-scheme: dark;/);
});

test("item 5: one toast lane below the header; close × inside the toast with a 44 px tap area", () => {
  assert.equal(laneTop(91, 900), 99, "8 px below a 91 px laptop header");
  assert.equal(laneTop(0, 900), 16, "no header in view → 16 px");
  assert.equal(laneTop(800, 900), 368, "a very tall header never pushes toasts below 40% of the screen");
  assert.equal(laneTopWithDialog(150, 844, true), 16, "dialog open → toasts at the top edge, never over the Accept signature box (fix 2026-12-16)");
  assert.equal(laneTopWithDialog(91, 900, false), 99, "no dialog → unchanged, just below the header");
  assert.match(read("src/shared/ui/toastLane.js"), /addEventListener\("click", queue/, "re-measures after the click that opens a dialog");
  assert.equal(laneNext(99, []), 99);
  assert.equal(laneNext(99, [191]), 199, "the next host stacks under a sonner toast");
  assert.match(TOASTER, /position="top-right"/);
  assert.match(TOASTER, /offset=\{\{ top: "var\(--toast-lane-top, 16px\)", right: 24 \}\}/);
  assert.match(TOASTER, /mobileOffset=\{\{ top: "var\(--toast-lane-top, 12px\)", left: 12, right: 12 \}\}/);
  assert.match(TOASTER, /useEffect\(\(\) => installToastLane\(\), \[\]\)/);
  assert.match(LANE_CSS, /html body \.toast-container \{\s*top: var\(--toast-lane-next, 16px\) !important;/);
  assert.match(LANE_CSS, /\[data-mt-toast-live\] > div \{\s*top: var\(--toast-lane-next, 16px\) !important;/);
  assert.match(LANE_CSS, /\[data-close-button\] \{\s*left: auto; right: 8px; top: 50%; transform: translateY\(-50%\);/);
  assert.match(LANE_CSS, /\[data-close-button\]::after \{\s*content: ""; position: absolute; inset: -6px;/);
  // the tracker toast itself (locked markup) is unchanged: still the live region, still its own Dismiss button
  assert.match(MP, /<div role="status" aria-live="polite" aria-atomic="true" data-mt-toast-live>/);
  assert.match(MP, /aria-label="Dismiss notification"/);
});
