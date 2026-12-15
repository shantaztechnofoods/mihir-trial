// 2026-12-16 — role sweep (phone keyboard / screen reader / tap size). Fails on main before the fix.
// On a phone the closed "All pages" drawer was only slid off screen, so Tab walked through ~20
// invisible menu controls before the page; opening it left focus behind the backdrop; the ☰
// "Open navigation" button (Department Staff's only way to the menu and Sign Out) and the
// drawer's bell / search were 36 × 36. UI behaviour and size only — no handler, page or role change.
import test from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";

const SB = () => readSrc("src/app/layout/Sidebar.jsx");

test("phone drawer: closed = inert, on the same 767.98px line as the CSS; desktop never inert", () => {
  const src = SB();
  assert.match(src, /window\.matchMedia\("\(max-width: 767\.98px\)"\)/);
  assert.match(src, /if \(!isPhone\) \{ el\.removeAttribute\("inert"\); return undefined; \}/);
  assert.match(src, /if \(!mobileOpen\) \{ el\.setAttribute\("inert", ""\); return undefined; \}/);
  assert.match(src, /<aside ref=\{asideRef\} data-phone-drawer=/);
});

test("phone drawer: opening focuses the current page entry, Tab stays inside, closing restores the opener", () => {
  const src = SB();
  assert.match(src, /el\.querySelector\("button\.sb-item\[aria-current=page\]"\)/);
  assert.match(src, /document\.addEventListener\("keydown", onKey\)/);
  assert.match(src, /opener\.focus\(\{ preventScroll: true \}\)/);
  // a bell / search / profile panel opened from the drawer keeps its own focus
  assert.match(src, /cur\.closest\("\[role=dialog\], \[role=alertdialog\], \[aria-modal=true\], \[role=menu\], \[role=listbox\]"\)/);
});

test("phone: ☰ Open navigation, drawer bell / search and page entries are at least 44px", () => {
  const css = readSrc("src/shared/ui/touch.css");
  const i = css.indexOf("Phone menu taps: 44px");
  assert.ok(i > 0, "the phone menu taps block exists");
  const block = css.slice(css.indexOf("@media screen and (max-width: 767.98px) {", i), css.indexOf("\n}\n", i) + 2);
  assert.match(block, /\.nav-menu-btn \{ width: 44px !important; height: 44px !important; \}/);
  assert.match(block, /\.app-sidebar :is\(\.sb-iconbtn, \.sb-search\) \{ min-width: 44px; min-height: 44px; \}/);
  assert.match(block, /\.app-sidebar \.sb-item \{ min-height: 44px; \}/);
});
