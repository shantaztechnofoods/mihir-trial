// Machine Tracker phone compact header (owner item 4, 2026-12-15 23:20: "4 5 6 7 करना है").
// On a phone (<= 430 px) the top bar collapses to a slim "Machine Tracker" + ⋯ strip while the
// worker scrolls down, and comes back on scroll up. UI only: no handler, permission or data change.
// The browser check is tests/e2e/mt-compact-header.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nextHeaderCollapsed, createHeaderController, MT_HD_GESTURE_MS, MT_HD_PHONE_QUERY, MT_HD_TOP_ZONE, MT_HD_STEP } from "../src/modules/machine-tracker/mtHeader.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MP = read("src/modules/machine-tracker/MachinePage.jsx");
const CSS = read("src/modules/machine-tracker/mtHeader.css");
const HOOK = read("src/modules/machine-tracker/mtHeader.js");
const MOTION = read("src/modules/machine-tracker/mtMotion.js");
const MOTION_CSS = read("src/modules/machine-tracker/mtMotion.css");
const MORE = HOOK;   // the ⋯ is built by ensureMoreButton in mtHeader.js

// the CSS with every @media block (and its nested rules) removed
const stripMedia = (css) => {
  let out = "", i = 0;
  while (i < css.length) {
    const at = css.indexOf("@media", i);
    if (at < 0) { out += css.slice(i); break; }
    out += css.slice(i, at);
    let j = css.indexOf("{", at), depth = 1; j++;
    while (j < css.length && depth) { if (css[j] === "{") depth++; else if (css[j] === "}") depth--; j++; }
    i = j;
  }
  return out;
};
const S = (o) => ({ collapsed: false, y: 400, dy: 0, phone: true, gesture: true, ...o });

test("item 4: a finger scroll DOWN past the top zone collapses the phone header", () => {
  assert.equal(nextHeaderCollapsed(S({ dy: 20 })), true);
  assert.equal(nextHeaderCollapsed(S({ dy: MT_HD_STEP })), true);
});

test("item 4: any scroll UP brings the full header back (even a programmatic one)", () => {
  assert.equal(nextHeaderCollapsed(S({ collapsed: true, dy: -20 })), false);
  assert.equal(nextHeaderCollapsed(S({ collapsed: true, dy: -20, gesture: false })), false);
});

test("item 4: the top of the page always shows the full header", () => {
  assert.equal(nextHeaderCollapsed(S({ collapsed: true, y: 0, dy: 30 })), false);
  assert.equal(nextHeaderCollapsed(S({ collapsed: true, y: MT_HD_TOP_ZONE, dy: 30 })), false);
  assert.equal(nextHeaderCollapsed(S({ y: MT_HD_TOP_ZONE + 1, dy: 30 })), true);
});

test("item 4: a programmatic scroll down (scrollIntoView, tile jump, test script) never hides the header buttons", () => {
  assert.equal(nextHeaderCollapsed(S({ dy: 300, gesture: false })), false);
  assert.equal(nextHeaderCollapsed(S({ collapsed: true, dy: 300, gesture: false })), true, "keeps the state it had");
});

test("item 4: laptop / tablet never collapses", () => {
  assert.equal(MT_HD_PHONE_QUERY, "(max-width: 430px)");
  assert.equal(nextHeaderCollapsed(S({ phone: false, dy: 50 })), false);
  assert.equal(nextHeaderCollapsed(S({ phone: false, collapsed: true, dy: 50 })), false);
  // every CSS rule of the collapse sits inside the phone media query; the ⋯ button is display:none outside it
  const outside = stripMedia(CSS.replace(/\/\*[\s\S]*?\*\//g, ""));
  assert.match(outside, /\.mt-hd-more \{ display: none; \}/);
  assert.doesNotMatch(outside, /data-mt-hd/);
  for (const m of CSS.match(/@media[^{]*/g)) assert.match(m, /max-width: 430px/);
});

test("item 4: small jitters keep the current state", () => {
  assert.equal(nextHeaderCollapsed(S({ collapsed: true, dy: 1 })), true);
  assert.equal(nextHeaderCollapsed(S({ collapsed: false, dy: -1 })), false);
});

test("item 4: transform + opacity only, and prefers-reduced-motion switches instantly", () => {
  const props = [...CSS.matchAll(/transition:\s*([^;]+);/g)].map((m) => m[1]).filter((t) => t !== "none");
  for (const t of props) for (const part of t.split(",")) assert.match(part.trim(), /^(transform|opacity|visibility|box-shadow) /, `only transform / opacity animate: ${part}`);
  assert.doesNotMatch(CSS, /(^|[^-])(height|max-height|padding|margin-top|top)\s*\d*ms/, "no layout property animates");
  const rm = CSS.slice(CSS.indexOf("prefers-reduced-motion: reduce"));
  assert.ok(rm.length > 30, "a reduced-motion block exists");
  assert.match(rm, /\[data-mt-hd="collapsed"\] > \.page-header-actions/);
  assert.match(rm, /\[data-mt-hd="collapsed"\] > \.mt-hd-more/);
  assert.match(rm, /transition: none;/);
});

test("item 4: every top button stays in the page; collapsed ones are hidden, never removed, and ⋯ re-opens them", () => {
  // MachinePage keeps Reports / Departments called / Settings exactly as they were, under the same gates
  assert.match(MP, /\{canView\("reports"\) && \(\s*<button type="button" data-reports-menu/);
  assert.match(MP, /\{!staffMode && \(\(\) => \{/);
  assert.match(MP, /\{canConfigureDept\(canDo\) && \(\s*<button data-mt-settings/);
  // the Topbar line is unchanged; the ⋯ goes into the header through a portal (no shared file changed)
  assert.match(MP, /<Topbar title="Machine Tracker" subtitle="Rack → Assembly → Mechanical → Electrical → Trial → Ready">/);
  assert.doesNotMatch(MP, /mtHeader|data-mt-hd/, "MachinePage.jsx is not touched (it is at its line cap)");
  assert.match(MOTION, /useLayoutEffect\(\(\) => installCompactHeader\(rootRef\.current\), \[rootRef\]\);/, "useMtMotion installs it on the scroll box (before the first paint, 2026-12-26 MT CLS)");
  assert.match(MOTION_CSS, /^@import "\.\/mtHeader\.css";/, "the CSS is the first rule of mtMotion.css");
  assert.match(MORE, /head\.appendChild\(btn\);/);
  // collapsed: hidden with visibility (not display:none, not removed), ⋯ shown
  assert.match(CSS, /\[data-mt-hd="collapsed"\] > \.page-header-actions,[^{]*\{\s*opacity: 0; visibility: hidden; pointer-events: none;/);
  assert.match(CSS, /\[data-mt-hd="collapsed"\] > \.mt-hd-more \{\s*opacity: 1; visibility: visible; pointer-events: auto;/);
  // ⋯ only expands the header: no handler, no store, no permission
  assert.match(MORE, /export const MT_HD_MORE_LABEL = "Show all top buttons";/);
  assert.match(MORE, /btn\.setAttribute\("aria-label", MT_HD_MORE_LABEL\);/);
  assert.doesNotMatch(HOOK, /stores\/|canDo\(|handle[A-Z]|localStorage|[Ss]upabase/);
  // keyboard focus on a header button brings the full bar back
  assert.match(HOOK, /addEventListener\("focusin", onFocusIn\)/);
});

test("item 4: the ⋯ button is a 44 px tap target", () => {
  assert.match(CSS, /\.mt-hd-more \{[^}]*width: 44px;[^}]*min-height: 44px;/);
});

test("item 4 (Guardian, PR #660): after ⋯ the glide still running cannot collapse the bar again; a NEW finger scroll can", () => {
  let t = 1000; const ctl = createHeaderController(() => t);
  ctl.start(0);
  ctl.gesture(); t += 50;
  assert.equal(ctl.scroll(300, true), true, "finger scroll down collapses");
  t += 100;
  assert.equal(ctl.expand(), false, "⋯ opens the full bar");
  t += 100;   // still inside MT_HD_GESTURE_MS of the last finger move: the glide goes on
  assert.ok(t - 1000 < MT_HD_GESTURE_MS);
  assert.equal(ctl.scroll(500, true), false, "the glide after ⋯ keeps the bar open");
  assert.equal(ctl.scroll(795, true), false, "even far down (CI saw scroll 795)");
  ctl.gesture(); t += 20;
  assert.equal(ctl.scroll(900, true), true, "a new finger scroll down collapses again");
  assert.equal(ctl.scroll(850, true), false, "scroll up opens");
});

test("item 4: the controller never collapses without a gesture or on a laptop", () => {
  let t = 0; const ctl = createHeaderController(() => t);
  ctl.start(0);
  assert.equal(ctl.scroll(400, true), false, "programmatic scroll");
  ctl.gesture();
  assert.equal(ctl.scroll(800, false), false, "laptop");
  t += MT_HD_GESTURE_MS + 1;
  assert.equal(ctl.scroll(1200, true), false, "gesture too old");
});

test("item 4: focus on the ⋯ itself does not open the bar (its click does), so the tap is never re-targeted", () => {
  assert.match(HOOK, /closest\("\[data-mt-hd-more\]"\)\) return;/);
  assert.match(MORE, /btn\.addEventListener\("click", \(e\) => \{\s*onOpen\(\);/);
  assert.match(MORE, /ensureMoreButton\(h, expand\);/);
});
