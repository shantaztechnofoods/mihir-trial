// App-like feel, phase 1 (owner 2026-12-25 16:49) — pure rules + wiring guards.
// Browser behaviour is proven by tests/e2e/app-feel.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { popAction, tagState, pathFrom, resolvePath, canRestore, pressTarget, PAGE_KEY, OVERLAY_SELECTOR } from "../src/shared/appFeel/appFeelCore.js";

const can = (ok) => (p) => ok.includes(p);

test("Back: the entry of the page on screen is left to MT / BackGuard / the sheet", () => {
  assert.deepEqual(popAction({ statePage: "items", current: "items", overlayOpen: false, canOpen: can(["items"]) }), { type: "none" });
  assert.deepEqual(popAction({ statePage: undefined, current: "items", overlayOpen: true, canOpen: can([]) }), { type: "none" });
});
test("Back: goes to the previous page", () => {
  assert.deepEqual(popAction({ statePage: "dashboard", current: "items", overlayOpen: false, canOpen: can(["dashboard", "items"]) }), { type: "go", page: "dashboard" });
});
test("Back: with a sheet / dialog / menu open it stays on the page (closes the overlay)", () => {
  assert.deepEqual(popAction({ statePage: "dashboard", current: "items", overlayOpen: true, canOpen: can(["dashboard", "items"]) }), { type: "stay" });
});
test("Back: a page this login cannot open is stepped over, never shown", () => {
  assert.deepEqual(popAction({ statePage: "dashboard", current: "machines", overlayOpen: false, canOpen: can(["machines"]) }), { type: "skip" });
});
test("history entries pushed by MT popups / BackGuard get the page tag, never lose their own keys", () => {
  assert.deepEqual(tagState({ erpPopup: 1 }, "machines"), { erpPopup: 1, [PAGE_KEY]: "machines" });
  assert.deepEqual(tagState({ erpEntryGuard: 1 }, "outward"), { erpEntryGuard: 1, [PAGE_KEY]: "outward" });
  assert.deepEqual(tagState(null, "items"), { [PAGE_KEY]: "items" });
  assert.deepEqual(tagState({ [PAGE_KEY]: "a", x: 1 }, "b"), { [PAGE_KEY]: "a", x: 1 }, "an existing tag is kept");
  assert.equal(tagState("str", "b"), "str");
  assert.deepEqual(tagState({ y: 1 }, undefined), { y: 1 });
});

// Minimal element tree for the scroll-memory path helpers.
const el = (children = []) => { const n = { children, parentElement: null }; children.forEach((c) => { c.parentElement = n; }); return n; };
test("scroll memory: child-index path round-trips, outside root → null", () => {
  const target = el(); const mid = el([el(), target]); const root = el([el(), el(), mid]);
  const path = pathFrom(root, target);
  assert.deepEqual(path, [2, 1]);
  assert.equal(resolvePath(root, path), target);
  assert.equal(resolvePath(root, [9, 9]), null);
  assert.equal(pathFrom(root, el()), null);
});
test("scroll memory: restores only once the page is tall enough", () => {
  assert.equal(canRestore({ scrollHeight: 2000, clientHeight: 800 }, 600), true);
  assert.equal(canRestore({ scrollHeight: 1000, clientHeight: 800 }, 600), false, "still loading");
  assert.equal(canRestore(null, 600), false);
  assert.equal(canRestore({ scrollHeight: 2000, clientHeight: 800 }, 0), false);
});
test("press: buttons press, disabled ones never", () => {
  const mk = (attrs = {}) => ({ disabled: !!attrs.disabled, getAttribute: (k) => attrs[k] ?? null });
  const btn = mk(); assert.equal(pressTarget({ closest: () => btn }), btn);
  assert.equal(pressTarget({ closest: () => mk({ disabled: true }) }), null);
  assert.equal(pressTarget({ closest: () => mk({ "aria-disabled": "true" }) }), null);
  assert.equal(pressTarget({ closest: () => null }), null);
  assert.equal(pressTarget(null), null);
});
test("overlay list covers sheets, dialogs, the phone menu and the discard box", () => {
  for (const s of [".modal-backdrop", '[role="dialog"][aria-modal="true"]', '[role="alertdialog"]', ".nav-backdrop", "[data-discard-confirm]"]) assert.ok(OVERLAY_SELECTOR.includes(s), s);
});

// Wiring guards
const app = readFileSync(new URL("../src/app/App.jsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/shared/appFeel/appFeel.css", import.meta.url), "utf8");
const rt = readFileSync(new URL("../src/shared/appFeel/appFeel.js", import.meta.url), "utf8");
test("App loads app-feel lazily (own chunk, entry/App budgets untouched) and reports every page change", () => {
  assert.match(app, /import\("\.\.\/shared\/appFeel\/appFeel\.js"\)/);
  assert.doesNotMatch(app, /^import .*appFeel/m, "never a static import");
  assert.match(app, /appFeel\.current\?\.onPage\(activePage\)/);
});
test("MT popups keep their own Back (no spare sheet entry on the Machine Tracker page)", () => {
  assert.match(rt, /nav\(\)\.page === "machines"\) return;/);
});
test("press CSS: buttons only (never wide role=button rows), zero specificity, no !important, reduced motion has no scale", () => {
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ""), /role="button"\]\)?:where\(\[data-af-press/);
  assert.doesNotMatch(css, /!important/);
  assert.match(css, /touch-action: manipulation/);
  assert.match(css, /:where\(button\):where\(\[data-af-press\]\)/);
  assert.match(css, /prefers-reduced-motion: reduce\)[\s\S]*transform: none/);
});
test("installable: manifest (standalone + 192/512/maskable icons) and iOS tags", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest" \/>/);
  assert.match(html, /<link rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png" \/>/);
  assert.match(html, /<meta name="theme-color"/);
  const m = JSON.parse(readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(m.display, "standalone"); assert.equal(m.start_url, "/");
  const sizes = m.icons.map((i) => i.sizes + ":" + i.purpose);
  for (const s of ["192x192:any", "512x512:any", "512x512:maskable"]) assert.ok(sizes.includes(s), s);
  for (const i of m.icons) assert.ok(existsSync(new URL("../public" + i.src, import.meta.url)), i.src);
  assert.ok(existsSync(new URL("../public/icons/apple-touch-icon.png", import.meta.url)));
});
