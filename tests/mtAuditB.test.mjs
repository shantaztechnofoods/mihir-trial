// tests/mtAuditB.test.mjs — Machine Tracker audit 2026-12-23, batch B (phone view). Owner 2026-12-23 11:26:
// "aapke hisab se best decision le lo aap ohkey is me" and 11:31 "ha dal do next". Each test fails on the code
// before the fix (owner rule 14). The browser checks are in the e2e suites (mt-phone-cards, mt-my-work-today,
// overlap-guard, a11y-floor, role-visibility, page-smoke, mt-card-guards-3).
//   M3  each machine once on a staff phone (the slim "Your machines" cards hide; the full card keeps every button)
//   M4  the late / near-limit banner sits in the page flow under the header on a phone (never over the chips)
//   M5  My work today shows whole chips only (no word cut mid-way)
//   M11 Finish & Transfer and the BOM serial sheet do not open the phone keyboard on open
//   m2  long model names wrap (boarding pass, Join list)
//   m4  tap targets ≥ 44 px, check boxes ≥ 24 px
//   m5  the admin Today line drops the duplicated late / on hold words on a phone
//   m9  the banner dims (and cannot be tapped) under an open sheet
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const MP = read("modules/machine-tracker/MachinePage.jsx");
const OUT = read("modules/outward/OutwardPage.jsx");
const MWT = read("modules/machine-tracker/MyWorkToday.jsx");
const CSS = read("world-ui.css");
const BLOCK = CSS.slice(CSS.indexOf("MT audit batch B"));
const PHONE = BLOCK.slice(BLOCK.indexOf("@media (max-width: 767px) {"), BLOCK.indexOf("@keyframes mtb-in"));

test("batch B CSS block exists in the entry CSS (the MT page CSS chunk has no size headroom)", () => {
  assert.ok(CSS.includes("MT audit batch B"), "block present in world-ui.css");
  assert.ok(PHONE.length > 100, "phone block present");
});

test("M3: on a phone the staff slim cards hide; heads keep theirs; the full cards are untouched", () => {
  assert.match(PHONE, /\.mtx-mywork\.mtx-phone-only > \.mtx-cards, \.mtx-mywork\.mtx-phone-only > \.mtx-more \{ display: none !important; \}/);
  // the top cards only ever repeat the full card's actions (that is why hiding them loses no button)
  const tops = read("modules/machine-tracker/mtTopActions.js");
  assert.match(tops, /the SAME secondary\s*\n?\/\/ actions the full "In your department" card shows/);
  // the full staff cards still render every action
  for (const a of ["data-staff-accept", "data-staff-finish", "data-staff-issue", "data-staff-hold", "data-staff-jobs", "data-staff-during"]) assert.ok(MP.includes(a), a);
});

test("M4: the arrival banner renders after the page header and, on a phone, never over the chips (docked above the tab bar since MT bugs B fix 6)", () => {
  const top = MP.indexOf("</Topbar>"), ban = MP.indexOf('<div className="arrival-banner" role="alert" data-arrival-banner');
  assert.ok(top > 0 && ban > top, "banner markup comes after </Topbar>");
  assert.ok(ban < MP.indexOf('<div className="p-4 sm:p-6 space-y-5">'), "and before the page content");
  // 2026-12-24 (owner 15:40, MT bugs B fix 6): fixed at the bottom (top: auto) — off the chips AND no page jump.
  assert.match(PHONE, /html body \.mt-premium > \.arrival-banner \{\s*position: fixed !important; top: auto !important; bottom: calc\(66px \+ env\(safe-area-inset-bottom, 0px\)\) !important;/);
});

test("M5: wholeChipClip hides only chips cut at an edge; the strip is clipped to it", async () => {
  assert.match(MWT, /export function wholeChipClip\(strip\)/);
  assert.match(MWT, /setProperty\("--mwt-clip-l"/);
  assert.match(MWT, /setProperty\("--mwt-clip-r"/);
  assert.match(PHONE, /\.mwt-body \{ clip-path: inset\(0 var\(--mwt-clip-r, 0px\) 0 var\(--mwt-clip-l, 0px\)\);/);
  const start = MWT.indexOf("export function wholeChipClip");
  const fn = new Function(`return ${MWT.slice(start + 7, MWT.indexOf("\n}\n", start) + 2)}`)();
  const chip = (left, right) => ({ getBoundingClientRect: () => ({ left, right }) });
  const strip = (chips) => ({ getBoundingClientRect: () => ({ left: 100, right: 400, width: 300 }), querySelectorAll: () => chips });
  // chips 100-260 whole, 266-480 cut on the right → hide from 266 (134 px)
  assert.deepEqual(fn(strip([chip(100, 260), chip(266, 480), chip(486, 600)])), { l: 0, r: 134 });
  // scrolled: one cut on the left (40-150 → hide 50 px), the rest whole
  assert.deepEqual(fn(strip([chip(40, 150), chip(156, 300), chip(306, 400)])), { l: 50, r: 0 });
  // a head's chip wider than the strip (343 px in a 297 px strip) is never hidden — hiding it blanked the whole strip
  // and made "Electrical: Pending jobs" untappable (mt-my-work-today-2, [390 prodHead])
  const narrow = (chips) => ({ getBoundingClientRect: () => ({ left: 16, right: 313, width: 297 }), querySelectorAll: () => chips });
  assert.deepEqual(fn(narrow([chip(16, 359), chip(365, 736), chip(742, 1104)])), { l: 0, r: 0 });
  assert.deepEqual(fn(narrow([chip(-710, -367), chip(-361, 10), chip(16, 378)])), { l: 0, r: 0 });
  assert.deepEqual(fn(null), { l: 0, r: 0 });
});

test("M11: no autofocus on a finger-driven phone for the Finish delay reason and the BOM serial box", () => {
  for (const [name, src] of [["MachinePage", MP], ["OutwardPage", OUT]]) {
    assert.match(src, /const fingerFirst = \(\) => \{ try \{ return !!\(typeof window !== "undefined" && window\.matchMedia && window\.matchMedia\("\(hover: none\) and \(pointer: coarse\)"\)\.matches\); \} catch \{ return false; \} \};/, name);
  }
  assert.match(MP, /placeholder="Reason"\s+rows=\{3\}\s+autoFocus=\{!fingerFirst\(\)\}/, "Finish delay reason");
  assert.match(OUT, /<input\s+autoFocus=\{!fingerFirst\(\)\}[^\n]*\n\s+value=\{pendingSerial\}/, "BOM serial box");
});

test("m2 / m4 / m5 / m9: wrap, tap sizes, fewer duplicate numbers, dimmed banner", () => {
  assert.match(BLOCK, /html body \.bp-ticket \.bp-model \{ white-space: normal;/);
  assert.match(BLOCK, /html body \[data-trial-join-pick\] \.truncate \{ white-space: normal;/);
  assert.match(PHONE, /html body \.ck-row input\.ck-box \{ width: 24px !important; height: 24px !important; \}/);
  assert.match(PHONE, /html body \[data-show-all-rows\] \{ min-height: 44px !important;/);
  assert.match(PHONE, /theme-switch:not\(\.theme-switch-full\) button\[aria-checked="true"\] \{ width: 44px !important; height: 44px !important; \}/);
  assert.match(read("modules/machine-tracker/mtCards3.css"), /\.mt-tl-jobs::before \{[^}]*height: 4[04]px/, "the 28 px jobs pill keeps its 44 px hit area");
  assert.match(PHONE, /\.mt-today \.mt-today-stats \[data-today-part="late"\], \.mt-today \.mt-today-stats \[data-today-part="held"\] \{ display: none; \}/);
  assert.match(BLOCK, /html:has\(\.modal-backdrop, \[aria-modal="true"\]\) \.arrival-banner \{ opacity: \.35 !important; pointer-events: none; \}/);
});
