// big-ui (2026-12-10, owner idea #4 approved 17:46): bigger buttons + "Saving…" / "Saved ✓".
// Btn (src/shared/ui/primitives.jsx) gains `busy` and `done`; SaveLabel is the same label for
// an existing save <button>. Render-level checks (react-dom/server) + the flash rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadJsx } from "./helpers/renderJsx.mjs";

const { render, P } = await loadJsx({ P: "src/shared/ui/primitives.jsx" });
const { Btn, SaveLabel, SAVED_MS, savedFlashStep } = P;
const btn = (props) => render(Btn, { children: "Save Item", ...props });

test("Btn idle: plain label, no state wrapper, not busy, 14px text, erp-btn height class", () => {
  const h = btn({ variant: "primary" });
  assert.match(h, />Save Item<\/button>$/);
  assert.doesNotMatch(h, /erp-btn-label|aria-busy|disabled/);
  assert.match(h, /class="erp-btn /);
  assert.match(h, /text-\[14px\]/);
  for (const size of ["xs", "sm", "md"]) assert.match(btn({ size }), /text-\[14px\]/, `size ${size} text is 14px`);
  assert.match(btn({ size: "xs" }), /erp-btn-xs/);
  assert.doesNotMatch(btn({}), /text-\[1[0-3]px\]/, "no button text under 14px");
});

test("Btn busy: spinner + 'Saving…', disabled, aria-busy, the action's words kept for screen readers", () => {
  const h = btn({ variant: "primary", busy: true });
  assert.match(h, /disabled=""/);
  assert.match(h, /aria-busy="true"/);
  assert.match(h, /data-btn-state="busy"/);
  assert.match(h, /class="erp-btn-spin" aria-hidden="true"/);
  assert.match(h, /Saving…/);
  assert.match(h, /<span class="sr-only">Save Item<\/span>/);
  assert.match(h, /cursor-progress/);
  assert.doesNotMatch(h, /opacity-40/, "a busy primary keeps its colour (it is working, not off)");
});

test("Btn busy with a label passed in shows that label", () => {
  assert.match(btn({ busy: true, busyLabel: "Receiving…" }), /Receiving…/);
  assert.doesNotMatch(btn({ busy: true, busyLabel: "Receiving…" }), /Saving…/);
});

test("Btn with busy={false}: normal label inside the state wrapper, enabled", () => {
  const h = btn({ busy: false, done: null });
  assert.match(h, /data-btn-state="idle"/);
  assert.match(h, />Save Item</);
  assert.doesNotMatch(h, /disabled|Saved ✓|sr-only/);
});

test("done never flashes on the first render (only a CHANGE to a new truthy value does)", () => {
  const h = btn({ done: { id: 1 } });
  assert.match(h, /data-btn-state="idle"/);
  assert.doesNotMatch(h, /Saved ✓/);
});

test("Saved ✓ rule: 1.2 s; starts on a new truthy value, stops on falsy, nothing when unchanged", () => {
  assert.equal(SAVED_MS, 1200);
  assert.equal(savedFlashStep(null, { id: 1 }), "start");
  const a = { id: 1 };
  assert.equal(savedFlashStep(a, a), "none");
  assert.equal(savedFlashStep(a, { id: 2 }), "start", "a second save flashes again");
  assert.equal(savedFlashStep(a, null), "stop");
  assert.equal(savedFlashStep(null, null), "none");
  assert.equal(savedFlashStep(false, true), "start");
});

test("SaveLabel (for existing save buttons): idle shows children, busy shows spinner + label", () => {
  assert.equal(render(SaveLabel, { busy: false, children: "Submit Inward" }),
    '<span class="erp-btn-label" data-btn-state="idle" aria-live="polite">Submit Inward</span>');
  const h = render(SaveLabel, { busy: true, busyLabel: "Submitting…", children: "Submit Inward" });
  assert.match(h, /erp-btn-spin/);
  assert.match(h, /Submitting…/);
  assert.match(h, /sr-only">Submit Inward/);
});

test("disabled primary: readable grey (no dark-red #7f1d1d on faded blue, no 40% fade)", () => {
  const h = btn({ variant: "primary", disabled: true });
  assert.doesNotMatch(h, /7f1d1d/i);
  assert.doesNotMatch(h, /opacity-40/);
  assert.match(h, /var\(--btn-off-bg/);
  assert.match(h, /var\(--btn-off-ink/);
  assert.match(btn({ variant: "ghost", disabled: true }), /opacity-40/, "other variants keep their disabled look");
  // light: #475569 on #E2E8F0, dark: #CBD5E1 on #1E293B — both >= 4.5:1
  const css = readFileSync(new URL("../src/shared/ui/consistency.css", import.meta.url), "utf8");
  const L = (hex) => { const v = hex.match(/\w\w/g).map((x) => parseInt(x, 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const ratio = (a, b) => { const [x, y] = [L(a), L(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const light = css.match(/--btn-off-bg: #(\w{6});[\s\S]*?--btn-off-ink: #(\w{6});/);
  const dark = css.match(/data-theme="dark"\] \{\s*--btn-off-bg: #(\w{6});[\s\S]*?--btn-off-ink: #(\w{6});/);
  assert.ok(light && dark, "both palettes define the disabled tokens");
  assert.ok(ratio(light[2], light[1]) >= 4.5, `light ${ratio(light[2], light[1]).toFixed(2)}`);
  assert.ok(ratio(dark[2], dark[1]) >= 4.5, `dark ${ratio(dark[2], dark[1]).toFixed(2)}`);
});

test("CSS: Btn 40px desktop / 44px phone (<=768px), reduced-motion safe spinner, no 9-11px in shared styles", () => {
  const css = readFileSync(new URL("../src/shared/ui/consistency.css", import.meta.url), "utf8");
  assert.match(css, /--btn-min-h: 40px;/);
  assert.match(css, /--btn-min-h-touch: 44px;/);
  assert.match(css, /@media screen and \(max-width: 768px\) \{\s*html body \.erp-btn:not\(\[class\*="min-h-"\]\), html body \.erp-btn\.erp-btn-xs:not\(\[class\*="min-h-"\]\) \{ min-height: var\(--btn-min-h-touch\); \}/);
  // a button that asks to be taller (Tailwind min-h-[44px] / min-h-[52px]) is never shrunk by the floor
  for (const m of css.matchAll(/min-height: var\(--btn-min-h(?:-touch|-xs)?\)/g)) {
    const sel = css.slice(css.lastIndexOf("}", m.index) + 1, m.index);
    assert.match(sel, /:not\(\[class\*="min-h-"\]\)/, `floor rule keeps explicit min-h: ${sel.trim().slice(-80)}`);
  }
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.erp-btn-spin \{ animation/, "the spinner only spins when motion is allowed");
  const shared = ["src/shared/ui/primitives.jsx", "src/shared/ui/tablet.css", "src/shared/components/priceHistory.css", "src/shared/components/UserProfileMenu.jsx"];
  for (const f of shared) {
    const s = readFileSync(new URL("../" + f, import.meta.url), "utf8");
    assert.doesNotMatch(s, /text-\[(9|10|11)(\.5)?px\]|font-size:\s*(9|10|11)(\.5)?px/, f);
  }
});
