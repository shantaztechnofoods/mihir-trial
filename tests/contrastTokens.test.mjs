// WCAG AA contrast + dark-mode token pins (feat/erp-contrast-dark, 2026-12-16).
// A browser contrast probe (ux-ui-audit probe-core.js, every page except Machine Tracker /
// Pending Jobs / Trial Certificate, light + dark, 390 + 1366) found form-field edges at 1.3-1.6:1,
// keyboard focus on fields at 1.1:1 (the focus rule lost on specificity), white words on the
// primary capsules at 3.6-4.3:1 under the white sheen, and five small text spots at 4.2-4.5:1.
// These tests pin the fixed values AND recompute their contrast, so a later edit that drifts a
// token back below AA fails here instead of in production.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const glass = read("src/shared/ui/glass.css");
const im = read("src/modules/item-master/item-master.css");
const um = read("src/modules/users-roles/usersRoles.css");
const dash = read("src/modules/dashboard/dashboard.css");
const pend = read("src/modules/pending-stock/pending-stock.css");

// ── WCAG 2.x relative-luminance math ──────────────────────────────────────
const hex = (h) => { h = h.replace("#", ""); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const over = (rgb, a, bg) => rgb.map((v, i) => v * a + bg[i] * (1 - a));
const rgba = (s) => { const m = s.match(/rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)/); return { rgb: [+m[1], +m[2], +m[3]], a: +m[4] }; };

// The :root (light) and :root[data-theme="dark"] token blocks at the top of glass.css.
const lightBlock = glass.slice(glass.indexOf(":root {"), glass.indexOf(':root[data-theme="dark"] {'));
const darkStart = glass.indexOf(':root[data-theme="dark"] {');
const darkBlock = glass.slice(darkStart, glass.indexOf("\n  }", darkStart));
const tok = (block, name) => { const m = block.match(new RegExp(`${name}:\\s*([^;]+);`)); assert.ok(m, `${name} is defined`); return m[1].trim(); };

// Surfaces the fields were measured on (page canvas, cards, tinted panels).
const LIGHT_SURFACES = ["#ffffff", "#fefeff", "#f2f5f7", "#e9ecef", "#eef3f4", "#e1e9eb"];
const DARK_SURFACES = ["#0b141b", "#0c141c", "#121b22", "#17232a", "#17242b", "#1a3236"];

test("field edge token: light rgba(20,40,50,.52), ≥3:1 (SC 1.4.11) on every measured surface", () => {
  const v = tok(lightBlock, "--g-field-line");
  assert.equal(v, "rgba(20, 40, 50, .52)");
  const { rgb, a } = rgba(v);
  for (const s of LIGHT_SURFACES) {
    const bg = hex(s); const fill = over([255, 255, 255], 0.78, bg); const edge = over(rgb, a, bg);
    const q = Math.max(ratio(edge, bg), ratio(edge, fill));
    assert.ok(q >= 3, `light field edge on ${s} = ${q.toFixed(2)}:1`);
  }
});

test("field edge token: dark rgba(255,255,255,.36), ≥3:1 (SC 1.4.11) on every measured surface", () => {
  const v = tok(darkBlock, "--g-field-line");
  assert.equal(v, "rgba(255, 255, 255, .36)");
  const { rgb, a } = rgba(v);
  for (const s of DARK_SURFACES) {
    const bg = hex(s); const fill = over([0, 0, 0], 0.22, bg); const edge = over(rgb, a, bg);
    const q = Math.max(ratio(edge, bg), ratio(edge, fill));
    assert.ok(q >= 3, `dark field edge on ${s} = ${q.toFixed(2)}:1`);
  }
});

test("every field rule uses the field token, never the old faint edges", () => {
  assert.match(glass, /rgba\(255, 255, 255, \.78\) !important; border-color: var\(--g-field-line\) !important;/, "light resting field rule");
  assert.match(glass, /rgba\(0, 0, 0, \.22\) !important; border-color: var\(--g-field-line\) !important;/, "dark resting field rule");
  assert.match(glass, /\[data-page="item-master"\] :is\(input, select\):not\(\[type="checkbox"\]\):not\(\[type="radio"\]\) \{ border-color: var\(--g-field-line\) !important;/, "Item Master field rule");
  assert.doesNotMatch(glass, /border-color: rgba\(20, 40, 50, \.14\) !important; border-radius: 12px;/);
  assert.doesNotMatch(glass, /background-color: rgba\(0, 0, 0, \.22\) !important; border-color: rgba\(255, 255, 255, \.12\) !important;/);
  assert.match(um, /\.um-page \.um-searchbox \{ border-color: var\(--g-field-line/, "User Management search box edge");
  assert.match(um, /\.um-page \.um-searchbox:focus-within \{ border-color: var\(--um-pri\); \}/, "search box keeps its focus edge");
});

test("keyboard focus on a field shows the accent edge: focus rules carry the resting rule's selector weight (Machine Tracker keeps its own a11yTouch focus)", () => {
  const FIELDS = ':is(input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="color"]), select, textarea):where(:not(.lg-input, .tc-form *, .mr-paper *)):where(:not(:is(.mt-premium, .rcs-view-backdrop, .rcs-sheet-backdrop, .mjs-backdrop, [data-trial-join-sheet]) *))';
  const light = `html body :is(.app-shell, .modal-backdrop) ${FIELDS}:focus-visible {`;
  const dark = `html[data-theme="dark"] body :is(.app-shell, .modal-backdrop) ${FIELDS}:focus-visible {`;
  assert.ok(glass.includes(light), "light focus rule with the heavy selector");
  assert.ok(glass.includes(dark), "dark focus rule with the heavy selector");
  const after = (s) => glass.slice(glass.indexOf(s), glass.indexOf("}", glass.indexOf(s) + s.length));
  assert.match(after(light), /border-color: var\(--action\) !important/);
  assert.match(after(dark), /border-color: var\(--p-ring\) !important/);
  // the focus rules come after the resting rules, so at equal weight they win
  assert.ok(glass.indexOf(light) > glass.indexOf("border-color: var(--g-field-line) !important; box-shadow: inset 0 1px 2px rgba(0, 0, 0, .3);"));
  // accent edges against the field surroundings
  assert.ok(ratio(hex("#2f5beA"), hex("#f2f5f7")) >= 3, "light --action edge");
  assert.ok(ratio(hex("#7ab8ff"), hex("#0b141b")) >= 3, "dark --p-ring edge (#7ab8ff, glass.css dark)");
});

// White words on the primary capsule: sheen(t) over lerp(top, bottom, t), worst over the label band.
const worstOnCapsule = (top, bottom, sheen) => {
  let w = 99;
  for (let t = 0.25; t <= 0.75 + 1e-9; t += 0.01) {
    const base = hex(top).map((v, i) => v + (hex(bottom)[i] - v) * t);
    const o = t < 0.52 ? sheen * (1 - t / 0.52) : 0;
    w = Math.min(w, ratio([255, 255, 255], base.map((v) => v + (255 - v) * o)));
  }
  return w;
};

test("primary capsule: light --g-cta #3d66e8→#2a4fd6 + .12 sheen keeps white words ≥4.5:1 (was 3.67)", () => {
  assert.equal(tok(lightBlock, "--g-cta"), "linear-gradient(180deg, #3d66e8 0%, #2a4fd6 100%)");
  assert.equal(tok(lightBlock, "--g-cta-sheen"), "linear-gradient(180deg, rgba(255, 255, 255, .12) 0%, rgba(255, 255, 255, 0) 52%)");
  assert.ok(worstOnCapsule("#3d66e8", "#2a4fd6", 0.12) >= 4.5);
  assert.ok(worstOnCapsule("#4b74f2", "#2a4fd6", 0.26) < 4.5, "the old values really failed");
});

test("primary capsule: dark --g-cta #1f6fd6→#0a56b8 keeps white words ≥4.5:1 (was 3.62)", () => {
  assert.equal(tok(darkBlock, "--g-cta"), "linear-gradient(180deg, #1f6fd6 0%, #0a56b8 100%)");
  assert.ok(worstOnCapsule("#1f6fd6", "#0a56b8", 0.12) >= 4.5);
});

test("coloured capsules (Issue Stock amber, Submit Inward / header green) use the .10 sheen and stay ≥4.5:1", () => {
  assert.equal(tok(lightBlock, "--g-cap-sheen"), "linear-gradient(180deg, rgba(255, 255, 255, .10) 0%, rgba(255, 255, 255, 0) 52%)");
  assert.equal((glass.match(/var\(--g-cap-sheen\)/g) || []).length, 2);
  assert.match(glass, /var\(--g-cap-sheen\), linear-gradient\(180deg, #15803d 0%, #0f6e35 100%\)/);
  assert.equal((glass.match(/var\(--g-cta-sheen\), var\(--g-cta\)/g) || []).length, 2, "both primary capsule rules");
  assert.doesNotMatch(glass, /rgba\(255, 255, 255, \.26\) 0%, rgba\(255, 255, 255, 0\) 52%/, "no .26 sheen left on a capsule");
  for (const [top, bot] of [["#b45309", "#b45309"], ["#15803d", "#15803d"], ["#15803d", "#0f6e35"]]) assert.ok(worstOnCapsule(top, bot, 0.10) >= 4.5, `${top}`);
});

test("the card sheen token --g-sheen is not redefined by this change (no name clash)", () => {
  assert.doesNotMatch(lightBlock, /--g-sheen:/);
  assert.doesNotMatch(darkBlock, /--g-sheen:/);
});

test("small text fixes: each colour pinned and ≥4.5:1 on the background it was measured on", () => {
  const cases = [
    [im, /\.im-chip \{[^}]*color: #166534; \}/, "#166534", "#e8f6ed", "Item Master Safe chip (was #15803d 4.49)"],
    [im, /\.im-chip\[data-im-chip="warning"\] \{ background: rgba\(217, 119, 6, \.12\); color: #92400e; \}/, "#92400e", "#fbf0e6", "Item Master Low chip (was #b45309 4.47)"],
    [um, /--um-tx3: #5b6474;/, "#5b6474", "#eef0f4", "User Management counts (was #667085 4.36)"],
    [um, /\.rm-head \[style\*="color: rgb\(180, 83, 9\)"\] \{ color: #92400e !important; \}/, "#92400e", "#f0f0f0", "Role card Production badge (was 4.41)"],
    [um, /\.rm-grid span\.text-pink-300 \{ color: #9d174d !important; \}/, "#9d174d", "#f1d2e4", "Built-in pill (was 4.34)"],
    [dash, /\.status-strip-blue span\.rounded-full\[style\*="color: rgb\(37, 99, 235\)"\] \{ color: #1d4ed8 !important; \}/, "#1d4ed8", "#e2e9f6", "Active Machines count (was 4.24)"],
    [pend, /\.pending-kpi \.text-green-500 \{ color: #166534 !important; \}/, "#166534", "#e6f2ee", "Can Issue Now (was 4.37)"],
  ];
  for (const [src, re, fg, bg, name] of cases) {
    assert.match(src, re, name);
    assert.ok(ratio(hex(fg), hex(bg)) >= 4.5, `${name}: ${ratio(hex(fg), hex(bg)).toFixed(2)}:1`);
  }
});

test("light-only overrides stay light-only (dark mode keeps its own remaps)", () => {
  assert.match(um, /html:not\(\[data-theme="dark"\]\) \.um-page \.rm-head/);
  assert.match(um, /html:not\(\[data-theme="dark"\]\) body \.um-page \.rm-grid span\.text-pink-300/);
  assert.match(dash, /html:not\(\[data-theme="dark"\]\) \.status-strip-blue/);
  assert.match(pend, /html:not\(\[data-theme="dark"\]\) body \.app-shell \.pending-kpi \.text-green-500/);
});

test("Item Master: keyboard focus shows the accent edge (the page's #root field rule no longer hides it)", () => {
  const S = '#root [data-page="item-master"] :is(input, select):not([type="checkbox"]):not([type="radio"])';
  const rest = `html body ${S} { border-color: var(--g-field-line) !important;`;
  const light = `html body ${S}:focus-visible { border-color: var(--action) !important; }`;
  const dark = `html[data-theme="dark"] body ${S}:focus-visible { border-color: var(--p-ring) !important; }`;
  for (const [s, n] of [[rest, "resting rule"], [light, "light focus rule"], [dark, "dark focus rule"]]) assert.ok(glass.includes(s), n);
  // same #root weight + :focus-visible, and declared after the resting rule, so focus wins
  assert.ok(glass.indexOf(light) > glass.indexOf(rest) && glass.indexOf(dark) > glass.indexOf(rest));
  // the accent edge against the Item Master surfaces measured (light canvas / card, dark canvas / card)
  for (const bg of ["#f2f5f7", "#ffffff"]) assert.ok(ratio(hex("#2f5bea"), hex(bg)) >= 3, `light ${bg}`);
  for (const bg of ["#0b141b", "#13262a"]) assert.ok(ratio(hex("#7ab8ff"), hex(bg)) >= 3, `dark ${bg}`);
});
