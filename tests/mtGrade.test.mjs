// Machine Tracker colour grade + type scale (owner 2026-12-15 23:37). CSS only.
// Pins the decisions so a later edit cannot quietly undo them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const G = read("src/shared/ui/mt-grade.css");
const W = read("src/world-ui.css");
const MAIN = read("src/main.jsx");

const hex = (h) => [0, 2, 4].map((i) => parseInt(h.replace("#", "").slice(i, i + 2), 16));
const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; const [r, g, b] = c.map(f); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const x = lum(hex(a)), y = lum(hex(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const tok = (block, name) => { const m = block.match(new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`)); assert.ok(m, name); return m[1]; };
const light = W.slice(W.indexOf(":root {"), W.indexOf("}", W.indexOf("--hold:")));
const darkAt = W.indexOf("--hold:", W.indexOf("Machine Tracker grade (2026-12-15): hold"));
const darkLine = W.slice(darkAt, W.indexOf("\n", darkAt));
// dark Petrol palette (:root[data-theme="dark"] --p-*), so var(--p-…) resolves the way the browser does
const darkP = W.slice(W.indexOf(':root[data-theme="dark"] {'), W.indexOf("}", W.indexOf(':root[data-theme="dark"] {')));
const pv = (n) => { const m = darkP.match(new RegExp(`--p-${n}:\\s*(#[0-9A-Fa-f]{6})`)); assert.ok(m, n); return m[1]; };
const dark = darkLine.replace(/var\(--p-(\w+)\)/g, (_, n) => pv(n));

test("mt-grade.css is imported last in main.jsx and is screen-only", () => {
  const imports = [...MAIN.matchAll(/^import '\.\/[^']+\.css'/gm)].map((m) => m[0]);
  assert.equal(imports[imports.length - 1], "import './shared/ui/mt-grade.css'");
  assert.match(G, /@media screen \{/);
});

test("one hold colour: the ON HOLD tile red, AA in light and dark", () => {
  assert.equal(tok(light, "--hold"), "#DC2626", "light hold = the current ON HOLD tile red");
  assert.ok(ratio(tok(light, "--hold-tx"), "#FFFFFF") >= 4.5);
  assert.ok(ratio(tok(light, "--hold-tx"), tok(light, "--hold-wash")) >= 4.5, "banner text on wash (was 3.80:1)");
  assert.ok(ratio(tok(light, "--hold"), "#FFFFFF") >= 3, "ring / dot on paper");
  assert.ok(ratio("#FFFFFF", tok(light, "--hold-solid")) >= 4.5, "white glyph on the tag");
  assert.ok(ratio(tok(dark, "--hold-tx"), "#0E1E21") >= 4.5);
  assert.ok(ratio(tok(dark, "--hold-tx"), tok(dark, "--hold-wash")) >= 4.5);
  assert.ok(ratio(tok(dark, "--hold"), "#0E1E21") >= 3);
  assert.ok(ratio("#FFFFFF", tok(dark, "--hold-solid")) >= 4.5);
  assert.match(G, /\.mt-tring\.is-hold \.mt-tring-val \{ stroke: var\(--hold\) !important; \}/, "the ring is no longer grey");
  assert.match(G, /\.mjs-hold \{\s*background: var\(--hold-wash\) !important; color: var\(--hold-tx\) !important;/);
});

test("dark hold words are the card's own hold ink (#667 --p-badTx) and dark --bad text is set once, by glass.css (#680)", () => {
  assert.match(darkLine, /--hold-tx: var\(--p-badTx\)/);
  assert.match(darkLine, /--hold-wash: var\(--p-badBg\)/);
  assert.doesNotMatch(G, /--bad\s*:/, "mt-grade.css never redefines --bad");
  const glass = read("src/shared/ui/glass.css");
  const m = glass.match(/--bad: (#[0-9a-fA-F]{6});/);
  assert.ok(m && ratio(m[1], "#0E1E21") >= 4.5, "dark --bad text is AA on the dark card");
});

test("type: 12/14/16/24, weights 400/500/600, nothing under 12px, tabular + slashed zero", () => {
  assert.match(W, /--mt-fs-meta: 12px; --mt-fs-sm: 14px; --mt-fs-md: 16px; --mt-fs-lg: 24px;/);
  assert.match(W, /--mt-fw-regular: 400; --mt-fw-medium: 500; --mt-fw-strong: 600;/);
  assert.match(G, /font-family: 'Inter MT'; font-style: normal; font-display: swap; font-weight: 400 600;/);
  for (const s of ["8px", "8\\.5px", "9px", "9\\.5px", "10px", "10\\.5px", "11px", "11\\.5px"])
    assert.ok(G.includes(`.text-\\[${s}\\]`), `text-[${s}] is lifted to 12px`);
  assert.doesNotMatch(G, /font-weight:\s*(700|800|900)/);
  assert.match(G, /"tnum" 1/);
  assert.match(G, /slashed-zero/);
  assert.match(G, /"zero" 1/);
});

test("surfaces: 1px border + 0.05 shadow + 16px radius, no blur; spacing tokens on the 4/8 grid", () => {
  assert.match(W, /--mt-r-card: 16px;/);
  assert.match(W, /--mt-shadow: 0 1px 2px rgba\(11, 18, 32, \.05\);/);
  assert.match(G, /border: 1px solid var\(--mt-border\) !important;/);
  assert.match(G, /backdrop-filter: none !important;/);
  const sp = W.match(/--mt-sp-1: 4px; --mt-sp-2: 8px; --mt-sp-3: 12px; --mt-sp-4: 16px; --mt-sp-6: 24px; --mt-sp-8: 32px;/);
  assert.ok(sp);
});

test("kept: the #92400e 12px pending pill pin, and the Active Builds card is not restyled", () => {
  const P = read("src/modules/machine-tracker/mtPolish.css");
  assert.match(P, /\.mt-await-pill \{ color: #92400e !important; font-size: 12px !important; \}/);
  assert.doesNotMatch(G, /\.mt-tl-jobs[^{]*\{[^}]*(color|font-size)/, "mt-grade never recolours or resizes the pinned pill");
  assert.doesNotMatch(G, /\.mt-list-card|\.mt-card-actions|\.mt-card\b/, "owner 00:08: no card-specific CSS while the card is restored");
});
